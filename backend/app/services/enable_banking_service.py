"""Integración Open Banking (PSD2) con Enable Banking.

Añade una segunda vía de entrada automática de movimientos bancarios (paralela al
importador de Excel ING, que permanece intacto). Todos los movimientos nuevos se
insertan como pendientes (type_id/class_id/category_id = NULL) para revisión
explícita en Pending.jsx.
"""
from __future__ import annotations

import hashlib
import os
import re
import time
import uuid
from collections import Counter, defaultdict
from datetime import date as date_type, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import parse_qs, urlparse

import jwt
import requests
from flask import current_app
from sqlalchemy import func, select

from ..extensions import db
from ..models.finance import Account, BankConnection, Transaction, TxCategory
from . import finance_service
from .import_service import _extract_company

PROVIDER = "enable_banking"
DEFAULT_VALIDITY_SECONDS = 180 * 86400  # 180 días (máximo PSD2 en ING ES)


class EnableBankingError(RuntimeError):
    """Error controlado en la comunicación o configuración con Enable Banking."""


# ── Configuración y autenticación RS256 ──────────────────────────────────────

def _cfg(key: str, default: str = "") -> str:
    try:
        return current_app.config.get(key) or os.environ.get(key, default)
    except RuntimeError:
        return os.environ.get(key, default)


def is_configured() -> bool:
    app_id = _cfg("ENABLE_BANKING_APP_ID")
    key_path = _cfg("ENABLE_BANKING_KEY_PATH", "/opt/vestra/enable_banking.pem")
    return bool(app_id and key_path and os.path.isfile(key_path))


def _make_jwt() -> str:
    app_id = _cfg("ENABLE_BANKING_APP_ID")
    key_path = _cfg("ENABLE_BANKING_KEY_PATH", "/opt/vestra/enable_banking.pem")
    if not app_id or not os.path.isfile(key_path):
        raise EnableBankingError(
            "Enable Banking no está configurado en el servidor (falta App ID o clave .pem)."
        )
    with open(key_path, "rb") as fh:
        private_key = fh.read()
    now = int(time.time())
    return jwt.encode(
        {
            "iss": "enablebanking.com",
            "aud": "api.enablebanking.com",
            "iat": now,
            "exp": now + 300,
        },
        private_key,
        algorithm="RS256",
        headers={"kid": app_id},
    )


def _request(
    method: str,
    path: str,
    *,
    params: dict | None = None,
    json_body: dict | None = None,
    psu_ip: str | None = None,
    timeout: int = 25,
) -> dict:
    base = _cfg("ENABLE_BANKING_BASE_URL", "https://api.enablebanking.com").rstrip("/")
    headers = {
        "Authorization": f"Bearer {_make_jwt()}",
        "Accept": "application/json",
    }
    if json_body is not None:
        headers["Content-Type"] = "application/json"
    if psu_ip:
        headers["psu-ip-address"] = psu_ip

    try:
        resp = requests.request(
            method, f"{base}{path}",
            params=params, json=json_body, headers=headers, timeout=timeout,
        )
    except requests.RequestException as exc:
        raise EnableBankingError(f"Error de red con Enable Banking: {exc}") from exc

    if resp.status_code >= 400:
        detail = resp.text[:400]
        try:
            err = resp.json()
            detail = err.get("message") or err.get("detail") or err.get("error") or detail
        except Exception:
            pass
        raise EnableBankingError(f"Enable Banking ({resp.status_code}): {detail}")

    return resp.json() if resp.content else {}


# ── Helpers de cuentas, fechas y normalización ───────────────────────────────

def _norm_iban(iban: str | None) -> str:
    return re.sub(r"\s+", "", (iban or "")).upper()


def _find_matching_account(user_id: str, iban: str, external_uid: str | None) -> Account | None:
    """Enlaza primero por external_uid, luego por IBAN exacto, luego por sufijo."""
    if external_uid:
        acc = db.session.execute(
            select(Account).where(
                Account.user_id == user_id,
                Account.external_uid == external_uid,
            )
        ).scalars().first()
        if acc:
            return acc

    norm = _norm_iban(iban)
    if not norm:
        return None

    accounts = db.session.execute(
        select(Account).where(Account.user_id == user_id, Account.active == True)
    ).scalars().all()

    for a in accounts:
        if _norm_iban(a.iban) == norm:
            return a

    # Fallback por sufijo de cuenta (ING a veces exportaba .xls sin prefijo ES)
    suffix = norm[-16:] if len(norm) >= 16 else norm
    for a in accounts:
        a_norm = _norm_iban(a.iban)
        if a_norm and (a_norm.endswith(suffix) or norm.endswith(a_norm)):
            return a
    return None


def get_account_cutoff_date(user_id: str, account_id: str) -> date_type:
    """Fecha de corte por defecto = máxima op_date existente en la cuenta
    (categorizados o sin categorizar). Si la cuenta está vacía, 30 días atrás."""
    max_dt = db.session.execute(
        select(func.max(Transaction.op_date)).where(
            Transaction.user_id == user_id,
            Transaction.account_id == account_id,
            Transaction.parent_id == None,
        )
    ).scalar()
    if max_dt:
        return max_dt
    return date_type.today() - timedelta(days=30)


def _connection_to_dict(conn: BankConnection, user_id: str) -> dict:
    now = datetime.now(timezone.utc)
    expires = conn.token_expires_at
    days_left = None
    effective_status = conn.status
    if expires:
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        days_left = max(0, int((expires - now).total_seconds() // 86400))
        if expires <= now and effective_status == "active":
            effective_status = "expired"

    linked = db.session.execute(
        select(Account).where(
            Account.user_id == user_id,
            Account.bank_connection_id == conn.id,
            Account.active == True,
        ).order_by(Account.name)
    ).scalars().all()

    return {
        "id": conn.id,
        "provider": conn.provider,
        "institution_id": conn.institution_id,
        "institution_name": conn.institution_name,
        "status": effective_status,
        "session_id": conn.requisition_id,
        "expires_at": expires.isoformat() if expires else None,
        "days_left": days_left,
        "last_sync_at": conn.last_sync_at.isoformat() if conn.last_sync_at else None,
        "accounts": [
            {
                "id": a.id,
                "name": a.name,
                "iban": a.iban,
                "balance": float(a.balance),
                "external_uid": a.external_uid,
                "default_date_from": get_account_cutoff_date(user_id, a.id).isoformat(),
            }
            for a in linked
        ],
    }


# ── Estado, bancos disponibles y autorización OAuth/PSD2 ─────────────────────

def get_status(user_id: str) -> dict:
    conns = db.session.execute(
        select(BankConnection).where(
            BankConnection.user_id == user_id,
            BankConnection.provider == PROVIDER,
        ).order_by(BankConnection.last_sync_at.desc().nullslast())
    ).scalars().all()
    return {
        "configured": is_configured(),
        "redirect_url": _cfg("ENABLE_BANKING_REDIRECT_URL", "https://localhost/bank/callback"),
        "connections": [_connection_to_dict(c, user_id) for c in conns],
    }


def list_aspsps(country: str = "ES") -> list[dict]:
    data = _request("GET", "/aspsps", params={"country": country.upper()})
    out = []
    for a in data.get("aspsps", []):
        if "personal" not in (a.get("psu_types") or ["personal"]):
            continue
        out.append({
            "name": a.get("name"),
            "country": a.get("country"),
            "bic": a.get("bic"),
            "maximum_consent_validity": a.get("maximum_consent_validity"),
            "beta": bool(a.get("beta")),
        })
    # Priorizar ING arriba del selector
    out.sort(key=lambda x: (0 if (x["name"] or "").upper() == "ING" else 1, (x["name"] or "").lower()))
    return out


def start_auth(
    user_id: str,
    aspsp_name: str = "ING",
    country: str = "ES",
    psu_type: str = "personal",
    valid_days: int | None = None,
    psu_ip: str | None = None,
) -> dict:
    """Inicia flujo de autorización PSD2 y devuelve la URL oficial del banco."""
    redirect_url = _cfg("ENABLE_BANKING_REDIRECT_URL", "https://localhost/bank/callback")

    # Consultar validez máxima del banco para pedir siempre el máximo permitido (180d en ING)
    max_sec = DEFAULT_VALIDITY_SECONDS
    try:
        aspsps = _request("GET", "/aspsps", params={"country": country.upper()}).get("aspsps", [])
        for a in aspsps:
            if a.get("name") == aspsp_name and a.get("maximum_consent_validity"):
                max_sec = int(a["maximum_consent_validity"])
                break
    except EnableBankingError:
        pass

    req_sec = min(valid_days * 86400, max_sec) if valid_days else max_sec
    # Margen de seguridad de 1 hora para no superar nunca el máximo exacto del banco
    req_sec = max(86400, req_sec - 3600)
    valid_until = (datetime.now(timezone.utc) + timedelta(seconds=req_sec)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
    state = f"vestra-{uuid.uuid4().hex[:16]}"

    payload = {
        "access": {"valid_until": valid_until},
        "aspsp": {"name": aspsp_name, "country": country.upper()},
        "state": state,
        "redirect_url": redirect_url,
        "psu_type": psu_type,
    }
    res = _request("POST", "/auth", json_body=payload, psu_ip=psu_ip)
    return {
        "url": res.get("url"),
        "authorization_id": res.get("authorization_id"),
        "state": state,
        "valid_until": valid_until,
        "valid_days": round(req_sec / 86400),
        "redirect_url": redirect_url,
        "aspsp_name": aspsp_name,
        "country": country.upper(),
    }


def _extract_code(code_or_url: str) -> str:
    raw = (code_or_url or "").strip()
    if not raw:
        raise EnableBankingError("Debes pegar la URL de redirección o el código de autorización.")
    if "://" in raw or "?" in raw or "code=" in raw:
        parsed = urlparse(raw if "://" in raw else f"https://dummy/?{raw.lstrip('?')}")
        qs = parse_qs(parsed.query)
        if "error" in qs:
            msg = qs.get("error_description", qs["error"])[0]
            raise EnableBankingError(f"El banco rechazó la autorización: {msg}")
        if "code" in qs and qs["code"]:
            return qs["code"][0].strip()
    return raw


def complete_session(
    user_id: str,
    code_or_url: str,
    aspsp_name: str = "ING",
    country: str = "ES",
) -> dict:
    """Intercambia el code del callback por una sesión activa y vincula cuentas por IBAN."""
    code = _extract_code(code_or_url)
    res = _request("POST", "/sessions", json_body={"code": code})

    session_id = res.get("session_id")
    if not session_id:
        raise EnableBankingError("Enable Banking no devolvió session_id.")

    aspsp = res.get("aspsp") or {}
    inst_name = aspsp.get("name") or aspsp_name
    inst_country = (aspsp.get("country") or country or "ES").upper()
    inst_id = f"{inst_name}|{inst_country}"

    valid_until_str = (res.get("access") or {}).get("valid_until")
    expires_at = None
    if valid_until_str:
        try:
            expires_at = datetime.fromisoformat(valid_until_str.replace("Z", "+00:00"))
        except ValueError:
            expires_at = datetime.now(timezone.utc) + timedelta(days=180)
    else:
        expires_at = datetime.now(timezone.utc) + timedelta(days=180)

    # Reutilizar conexión existente para este banco si es una renovación
    conn = db.session.execute(
        select(BankConnection).where(
            BankConnection.user_id == user_id,
            BankConnection.provider == PROVIDER,
            BankConnection.institution_id == inst_id,
        )
    ).scalars().first()

    if not conn:
        conn = BankConnection(
            id=str(uuid.uuid4()),
            user_id=user_id,
            provider=PROVIDER,
            institution_id=inst_id,
            institution_name=f"{inst_name} ({inst_country})",
        )
        db.session.add(conn)

    conn.requisition_id = session_id
    conn.status = "active"
    conn.token_expires_at = expires_at
    db.session.flush()

    linked_summary = []
    for item in res.get("accounts") or []:
        uid = item.get("uid")
        acc_id_obj = item.get("account_id") or {}
        iban = _norm_iban(acc_id_obj.get("iban"))
        if not uid:
            continue

        account = _find_matching_account(user_id, iban, uid)
        created_new = False
        if not account:
            cash_type = (item.get("cash_account_type") or "").upper()
            acc_type = "savings" if cash_type == "SVGS" else "checking"
            label = item.get("name") or item.get("product") or f"{inst_name} {iban[-4:] if iban else ''}".strip()
            account = Account(
                id=str(uuid.uuid4()),
                user_id=user_id,
                name=label[:255],
                type=acc_type,
                iban=iban or None,
                country=inst_country,
                balance=Decimal("0"),
                active=True,
            )
            db.session.add(account)
            db.session.flush()
            created_new = True
        elif iban and not account.iban:
            account.iban = iban

        account.external_uid = uid
        account.bank_connection_id = conn.id
        linked_summary.append({
            "id": account.id,
            "name": account.name,
            "iban": account.iban,
            "external_uid": uid,
            "matched_existing": not created_new,
            "default_date_from": get_account_cutoff_date(user_id, account.id).isoformat(),
        })

    db.session.commit()
    return {
        "connection": _connection_to_dict(conn, user_id),
        "linked_accounts": linked_summary,
    }


def delete_connection(user_id: str, connection_id: str) -> bool:
    """Desvincula la conexión bancaria sin borrar cuentas ni movimientos."""
    conn = db.session.execute(
        select(BankConnection).where(
            BankConnection.id == connection_id,
            BankConnection.user_id == user_id,
            BankConnection.provider == PROVIDER,
        )
    ).scalars().first()
    if not conn:
        return False

    # Limpiar referencia en cuentas (las cuentas y sus movimientos se conservan intactos)
    accounts = db.session.execute(
        select(Account).where(Account.bank_connection_id == conn.id)
    ).scalars().all()
    for a in accounts:
        a.bank_connection_id = None
        a.external_uid = None

    # Intentar cerrar sesión en Enable Banking (best-effort)
    if conn.requisition_id:
        try:
            _request("DELETE", f"/sessions/{conn.requisition_id}")
        except EnableBankingError:
            pass

    db.session.delete(conn)
    db.session.commit()
    return True


# ── Motor de sugerencias basado en histórico del usuario ─────────────────────

def _norm_text(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "").strip().lower())


def _build_history_suggester(user_id: str):
    """Construye índice de sugerencias a partir de las transacciones ya categorizadas
    del usuario (por comercio normalizado). Nunca auto-aplica: solo rellena suggested_*_id."""
    rows = db.session.execute(
        select(
            Transaction.company,
            Transaction.type_id,
            Transaction.class_id,
            Transaction.category_id,
        ).where(
            Transaction.user_id == user_id,
            Transaction.is_split == False,
            Transaction.category_id != None,
            Transaction.company != None,
            Transaction.company != "",
        )
    ).all()

    counts: dict[str, Counter] = defaultdict(Counter)
    for company, t_id, cl_id, cat_id in rows:
        key = _norm_text(company)
        if len(key) >= 3 and key != ".":
            counts[key][(t_id, cl_id, cat_id)] += 1

    best_by_company: dict[str, tuple[str | None, str | None, str | None]] = {
        k: counter.most_common(1)[0][0]
        for k, counter in counts.items()
    }
    # Claves más largas primero para matching por substring
    sorted_keys = sorted(
        (k for k in best_by_company if len(k) >= 4),
        key=len,
        reverse=True,
    )

    def suggest(company: str, description: str) -> tuple[str | None, str | None, str | None] | None:
        c_norm = _norm_text(company)
        if c_norm in best_by_company:
            return best_by_company[c_norm]
        haystack = f"{c_norm} {_norm_text(description)}".strip()
        if not haystack:
            return None
        for k in sorted_keys:
            if k in haystack:
                return best_by_company[k]
        return None

    return suggest


# ── Descarga de saldos y movimientos + parseo + deduplicación ────────────────

def _fetch_balance(uid: str, psu_ip: str | None = None) -> Decimal | None:
    try:
        data = _request("GET", f"/accounts/{uid}/balances", psu_ip=psu_ip)
    except EnableBankingError:
        return None

    balances = data.get("balances") or []
    if not balances:
        return None

    # Preferencia: saldo contable cierre/intradía (CLBD/ITBD) sobre disponible
    priority = {"CLBD": 0, "ITBD": 1, "XPCD": 2, "ITAV": 3, "CLAV": 4}
    balances.sort(key=lambda b: priority.get(b.get("balance_type") or "", 99))
    chosen = balances[0]
    amt_str = (chosen.get("balance_amount") or {}).get("amount")
    if amt_str is None:
        return None
    try:
        val = Decimal(str(amt_str))
        if chosen.get("credit_debit_indicator") == "DBIT" and val > 0:
            val = -val
        return val.quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return None


def _fetch_transactions_raw(
    uid: str,
    date_from: date_type,
    date_to: date_type | None = None,
    psu_ip: str | None = None,
) -> list[dict]:
    all_txs: list[dict] = []
    continuation_key: str | None = None
    pages = 0

    while pages < 20:
        pages += 1
        params: dict[str, str] = {"date_from": date_from.isoformat()}
        if date_to:
            params["date_to"] = date_to.isoformat()
        if continuation_key:
            params["continuation_key"] = continuation_key

        data = _request("GET", f"/accounts/{uid}/transactions", params=params, psu_ip=psu_ip)
        all_txs.extend(data.get("transactions") or [])
        continuation_key = data.get("continuation_key")
        if not continuation_key:
            break

    return all_txs


def _is_bogus_counterparty(name: str, account_iban: str = "") -> bool:
    """Detecta valores inútiles que algunos bancos (p. ej. ING en recibos domiciliados)
    meten en creditor/debtor.name, como los últimos dígitos de la propia cuenta del usuario."""
    clean = re.sub(r"\s+", "", name or "")
    if not clean:
        return True
    # Solo dígitos/guiones/puntos (ej. '1720814434' = nº de cuenta propia en recibos ING)
    if re.fullmatch(r"[\d\-./]+", clean):
        return True
    norm_iban = _norm_iban(account_iban)
    if norm_iban and len(clean) >= 8 and clean.upper() in norm_iban:
        return True
    return False


def _parse_eb_transaction(raw: dict, uid: str, account_iban: str = "") -> dict | None:
    status = (raw.get("status") or "BOOK").upper()
    is_pending_bank = status != "BOOK"

    # Preferir value_date para alinear con la columna "F. VALOR" del Excel de ING
    date_str = raw.get("value_date") or raw.get("booking_date") or raw.get("transaction_date")
    if not date_str:
        return None
    try:
        op_date = date_type.fromisoformat(str(date_str)[:10])
    except ValueError:
        return None

    amt_obj = raw.get("transaction_amount") or {}
    raw_amt = amt_obj.get("amount")
    if raw_amt is None:
        return None
    try:
        amount = abs(Decimal(str(raw_amt))).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return None

    cdi = (raw.get("credit_debit_indicator") or "").upper()
    if cdi == "DBIT":
        amount = -amount
    elif cdi != "CRDT":
        # Si el banco ya devolvió signo sin indicador, respetarlo
        try:
            amount = Decimal(str(raw_amt)).quantize(Decimal("0.01"))
        except (InvalidOperation, ValueError):
            pass

    remit = raw.get("remittance_information") or []
    if isinstance(remit, str):
        remit = [remit]
    remit_text = " · ".join(str(x).strip() for x in remit if str(x).strip())

    creditor = (raw.get("creditor") or {}).get("name") or ""
    debtor = (raw.get("debtor") or {}).get("name") or ""
    counterparty = (creditor if amount < 0 else debtor).strip()
    if _is_bogus_counterparty(counterparty, account_iban):
        counterparty = ""
    note = (raw.get("note") or "").strip()

    description = remit_text or note or counterparty or "Movimiento bancario"
    company = counterparty or _extract_company(description)

    # Identificador único determinista para deduplicación API vs API
    entry_ref = (raw.get("entry_reference") or "").strip()
    tx_id = (raw.get("transaction_id") or "").strip()
    if entry_ref:
        external_id = f"eb:{entry_ref}"[:250]
    elif tx_id:
        external_id = f"eb:{tx_id}"[:250]
    else:
        bal_after = ((raw.get("balance_after_transaction") or {}).get("balance_amount") or {}).get("amount", "")
        key = f"{uid}|{op_date.isoformat()}|{amount}|{description}|{bal_after}"
        external_id = f"eb:h:{hashlib.md5(key.encode()).hexdigest()[:24]}"

    return {
        "op_date": op_date,
        "booking_date": raw.get("booking_date"),
        "value_date": raw.get("value_date"),
        "amount": amount,
        "company": (company or "")[:255],
        "description": description,
        "external_id": external_id,
        "status": status,
        "is_pending_bank": is_pending_bank,
    }


def _sync_account(
    user_id: str,
    account: Account,
    *,
    date_from: date_type,
    dry_run: bool,
    suggest_fn,
    cat_labels: dict[str, str],
    psu_ip: str | None = None,
) -> dict:
    # Pedimos 2 días extra al banco por si la fecha valor difiere de la fecha contable,
    # pero luego filtramos estrictamente por `op_date >= date_from` y deduplicamos.
    fetch_from = date_from - timedelta(days=2)
    bank_balance = _fetch_balance(account.external_uid, psu_ip=psu_ip)
    raw_txs = _fetch_transactions_raw(account.external_uid, fetch_from, psu_ip=psu_ip)

    # Cargar movimientos existentes en ventana para deduplicación rápida y 1-a-1
    existing_ext_ids = set(
        db.session.execute(
            select(Transaction.external_id).where(
                Transaction.user_id == user_id,
                Transaction.external_id != None,
                Transaction.op_date >= fetch_from - timedelta(days=5),
            )
        ).scalars().all()
    )

    # Movimientos no-API (Excel / legacy / manual) en ventana para evitar duplicar en solape
    existing_non_api = db.session.execute(
        select(Transaction.id, Transaction.op_date, Transaction.amount, Transaction.source).where(
            Transaction.user_id == user_id,
            Transaction.account_id == account.id,
            Transaction.parent_id == None,
            Transaction.source != PROVIDER,
            Transaction.op_date >= fetch_from - timedelta(days=3),
        )
    ).all()

    used_non_api_ids: set[str] = set()
    seen_ext_in_batch: set[str] = set()

    counts = {
        "fetched": len(raw_txs),
        "new": 0,
        "duplicate_api": 0,
        "duplicate_excel": 0,
        "pending_bank": 0,
        "before_cutoff": 0,
    }
    preview_items: list[dict] = []

    for raw in raw_txs:
        p = _parse_eb_transaction(raw, account.external_uid, account.iban or "")
        if not p:
            continue

        if p["is_pending_bank"]:
            counts["pending_bank"] += 1
            preview_items.append({
                "status": "pending_bank",
                "op_date": p["op_date"].isoformat(),
                "amount": float(p["amount"]),
                "company": p["company"],
                "description": p["description"],
                "suggestion": None,
            })
            continue

        if p["op_date"] < date_from:
            counts["before_cutoff"] += 1
            continue

        # Capa 1: ya sincronizado por Enable Banking
        if p["external_id"] in existing_ext_ids or p["external_id"] in seen_ext_in_batch:
            counts["duplicate_api"] += 1
            preview_items.append({
                "status": "duplicate_api",
                "op_date": p["op_date"].isoformat(),
                "amount": float(p["amount"]),
                "company": p["company"],
                "description": p["description"],
                "suggestion": None,
            })
            continue

        # Capa 2: ya existía por Excel / legacy / manual (mismo importe, ±2 días, 1-a-1)
        matched_excel_id = None
        for tx_id, ex_date, ex_amt, _ex_src in existing_non_api:
            if tx_id in used_non_api_ids:
                continue
            if ex_amt == p["amount"] and abs((ex_date - p["op_date"]).days) <= 2:
                matched_excel_id = tx_id
                break

        if matched_excel_id:
            used_non_api_ids.add(matched_excel_id)
            counts["duplicate_excel"] += 1
            preview_items.append({
                "status": "duplicate_excel",
                "op_date": p["op_date"].isoformat(),
                "amount": float(p["amount"]),
                "company": p["company"],
                "description": p["description"],
                "suggestion": None,
            })
            continue

        # Movimiento genuinamente NUEVO
        seen_ext_in_batch.add(p["external_id"])
        sug = suggest_fn(p["company"], p["description"])
        counts["new"] += 1
        preview_items.append({
            "status": "new",
            "op_date": p["op_date"].isoformat(),
            "amount": float(p["amount"]),
            "company": p["company"],
            "description": p["description"],
            "suggestion": cat_labels.get(sug[2]) if (sug and sug[2]) else None,
        })

        if not dry_run:
            tx = Transaction(
                id=str(uuid.uuid4()),
                user_id=user_id,
                account_id=account.id,
                source=PROVIDER,
                external_id=p["external_id"],
                op_date=p["op_date"],
                amount=p["amount"],
                company=p["company"] or None,
                description=p["description"],
                comment=None,
                # Siempre pendiente — requiere revisión explícita del usuario
                type_id=None,
                class_id=None,
                category_id=None,
                suggested_type_id=sug[0] if sug else None,
                suggested_class_id=sug[1] if sug else None,
                suggested_category_id=sug[2] if sug else None,
                is_split=False,
                is_recurring=False,
            )
            db.session.add(tx)

    if not dry_run and bank_balance is not None:
        account.balance = bank_balance

    # Ordenar vista previa: nuevos primero y fecha más reciente arriba dentro de cada grupo
    order_rank = {"new": 0, "pending_bank": 1, "duplicate_excel": 2, "duplicate_api": 3}
    preview_items.sort(key=lambda r: r["op_date"], reverse=True)
    preview_items.sort(key=lambda r: order_rank.get(r["status"], 9))

    return {
        "account_id": account.id,
        "account_name": account.name,
        "iban": account.iban,
        "date_from": date_from.isoformat(),
        "current_balance": float(account.balance),
        "bank_balance": float(bank_balance) if bank_balance is not None else None,
        "counts": counts,
        "items": preview_items[:100],
    }


def sync_connection(
    user_id: str,
    connection_id: str,
    *,
    date_from_override: str | None = None,
    dry_run: bool = False,
    psu_ip: str | None = None,
) -> dict:
    """Sincroniza todas las cuentas vinculadas de una conexión.
    Si dry_run=True NO modifica la base de datos y devuelve una vista previa completa."""
    conn = db.session.execute(
        select(BankConnection).where(
            BankConnection.id == connection_id,
            BankConnection.user_id == user_id,
            BankConnection.provider == PROVIDER,
        )
    ).scalars().first()
    if not conn:
        raise EnableBankingError("Conexión bancaria no encontrada.")

    accounts = db.session.execute(
        select(Account).where(
            Account.user_id == user_id,
            Account.bank_connection_id == conn.id,
            Account.external_uid != None,
            Account.active == True,
        ).order_by(Account.name)
    ).scalars().all()

    if not accounts:
        raise EnableBankingError("Esta conexión no tiene cuentas bancarias vinculadas.")

    override_dt: date_type | None = None
    if date_from_override:
        try:
            override_dt = date_type.fromisoformat(date_from_override[:10])
        except ValueError as exc:
            raise EnableBankingError("Formato de fecha inválido (usa YYYY-MM-DD).") from exc

    suggest_fn = _build_history_suggester(user_id)
    cat_labels = {
        c.id: f"{c.icon or ''} {c.label}".strip()
        for c in db.session.execute(select(TxCategory)).scalars().all()
    }

    results = []
    total_new = 0
    total_skipped = 0

    try:
        for acc in accounts:
            acc_cutoff = override_dt or get_account_cutoff_date(user_id, acc.id)
            res = _sync_account(
                user_id,
                acc,
                date_from=acc_cutoff,
                dry_run=dry_run,
                suggest_fn=suggest_fn,
                cat_labels=cat_labels,
                psu_ip=psu_ip,
            )
            results.append(res)
            total_new += res["counts"]["new"]
            total_skipped += (
                res["counts"]["duplicate_api"]
                + res["counts"]["duplicate_excel"]
                + res["counts"]["pending_bank"]
            )

        if not dry_run:
            conn.last_sync_at = datetime.now(timezone.utc)
            conn.status = "active"
            db.session.commit()
    except EnableBankingError as exc:
        if not dry_run and ("401" in str(exc) or "403" in str(exc) or "expired" in str(exc).lower()):
            conn.status = "expired"
            db.session.commit()
        raise

    return {
        "dry_run": dry_run,
        "connection": _connection_to_dict(conn, user_id),
        "total_new": total_new,
        "total_skipped": total_skipped,
        "pending_total": finance_service.count_pending(user_id),
        "accounts": results,
    }


def sync_all_active_connections() -> list[dict]:
    """Para el cron nocturno: sincroniza todas las conexiones activas de Enable Banking."""
    now = datetime.now(timezone.utc)
    conns = db.session.execute(
        select(BankConnection).where(
            BankConnection.provider == PROVIDER,
            BankConnection.status == "active",
        )
    ).scalars().all()

    report = []
    for conn in conns:
        expires = conn.token_expires_at
        if expires:
            if expires.tzinfo is None:
                expires = expires.replace(tzinfo=timezone.utc)
            if expires <= now:
                conn.status = "expired"
                db.session.commit()
                report.append({"connection_id": conn.id, "status": "expired"})
                continue

        try:
            res = sync_connection(conn.user_id, conn.id, dry_run=False)
            report.append({
                "connection_id": conn.id,
                "institution": conn.institution_name,
                "status": "ok",
                "new": res["total_new"],
                "skipped": res["total_skipped"],
            })
        except Exception as exc:
            report.append({
                "connection_id": conn.id,
                "institution": conn.institution_name,
                "status": "error",
                "error": str(exc),
            })
    return report
