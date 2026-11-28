from __future__ import annotations

from flask import request
from flask_jwt_extended import get_current_user, jwt_required

from ...services import (
    finance_service, import_service, budget_service, dashboard_service,
    enable_banking_service,
)
from ...utils.responses import created, error, ok
from . import bp


# ── Catalogues ─────────────────────────────────────────────────────────────────

@bp.get("/catalogues")
@jwt_required()
def catalogues():
    user = get_current_user()
    return ok(finance_service.get_catalogues(user.id))


# ── Accounts ───────────────────────────────────────────────────────────────────

@bp.get("/accounts")
@jwt_required()
def list_accounts():
    user = get_current_user()
    accounts = finance_service.list_accounts(user.id)
    return ok([finance_service.account_to_dict(a) for a in accounts])


@bp.post("/accounts")
@jwt_required()
def create_account():
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    if not body.get("name"):
        return error("MISSING_FIELDS", "name es obligatorio")
    account = finance_service.create_account(user.id, body)
    return created(finance_service.account_to_dict(account))


@bp.put("/accounts/<account_id>")
@jwt_required()
def update_account(account_id):
    user = get_current_user()
    account = finance_service.get_account(user.id, account_id)
    if not account:
        return error("NOT_FOUND", "Cuenta no encontrada", 404)
    body = request.get_json(silent=True) or {}
    account = finance_service.update_account(account, body)
    return ok(finance_service.account_to_dict(account))


@bp.delete("/accounts/<account_id>")
@jwt_required()
def delete_account(account_id):
    user = get_current_user()
    account = finance_service.get_account(user.id, account_id)
    if not account:
        return error("NOT_FOUND", "Cuenta no encontrada", 404)
    finance_service.delete_account(account)
    return ok({"message": "Cuenta eliminada"})


# ── Import ─────────────────────────────────────────────────────────────────────

@bp.post("/import/excel")
@jwt_required()
def import_excel():
    user = get_current_user()
    if "file" not in request.files:
        return error("MISSING_FILE", "Se requiere un fichero en el campo 'file'")
    f = request.files["file"]
    if not f.filename:
        return error("MISSING_FILE", "Fichero vacío")

    try:
        result = import_service.import_ing_excel(f.read(), user.id)
    except Exception as exc:
        return error("IMPORT_ERROR", f"Error procesando el fichero: {exc}", 422)

    return ok(result)


# ── Transactions ───────────────────────────────────────────────────────────────

@bp.get("/transactions")
@jwt_required()
def list_transactions():
    user = get_current_user()
    filters = {
        "q":          request.args.get("q", "").strip(),
        "account_id": request.args.get("account_id"),
        "type_id":    request.args.get("type_id"),
        "class_id":   request.args.get("class_id"),
        "category_id":request.args.get("category_id"),
        "date_from":  request.args.get("date_from"),
        "date_to":    request.args.get("date_to"),
        "amount_min": request.args.get("amount_min"),
        "amount_max": request.args.get("amount_max"),
        "page":       request.args.get("page", 1),
        "per_page":   request.args.get("per_page", 50),
    }
    result = finance_service.list_transactions(user.id, filters)
    return ok(result["items"], meta={
        "total": result["total"],
        "sum": result["sum"],
        "page": result["page"],
        "per_page": result["per_page"],
        "pages": result["pages"],
    })


@bp.get("/transactions/all")
@jwt_required()
def list_all_transactions():
    user = get_current_user()
    filters = {
        "q":           request.args.get("q", "").strip(),
        "status":      request.args.get("status", "all"),
        "account_id":  request.args.get("account_id"),
        "type_id":     request.args.get("type_id"),
        "class_id":    request.args.get("class_id"),
        "category_id": request.args.get("category_id"),
        "date_from":   request.args.get("date_from"),
        "date_to":     request.args.get("date_to"),
        "amount_min":  request.args.get("amount_min"),
        "amount_max":  request.args.get("amount_max"),
        "page":        request.args.get("page", 1),
        "per_page":    request.args.get("per_page", 50),
    }
    result = finance_service.list_all_transactions(user.id, filters)
    return ok(result["items"], meta={
        "total": result["total"],
        "page": result["page"],
        "per_page": result["per_page"],
        "pages": result["pages"],
    })


@bp.get("/transactions/pending")
@jwt_required()
def list_pending():
    user = get_current_user()
    pending = finance_service.list_pending(user.id)
    count = finance_service.count_pending(user.id)
    return ok(
        [finance_service.tx_to_dict(t) for t in pending],
        meta={"total": count},
    )


@bp.put("/transactions/<tx_id>/categorize")
@jwt_required()
def categorize(tx_id):
    user = get_current_user()
    tx = finance_service.get_transaction(user.id, tx_id)
    if not tx:
        return error("NOT_FOUND", "Transacción no encontrada", 404)

    body = request.get_json(silent=True) or {}
    for field in ("type_id", "class_id", "category_id"):
        if not body.get(field):
            return error("MISSING_FIELDS", f"{field} es obligatorio")

    tx = finance_service.categorize_transaction(tx, body)
    return ok(finance_service.tx_to_dict(tx))


@bp.post("/transactions/categorize-bulk")
@jwt_required()
def categorize_bulk():
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    items = body.get("items", [])
    if not items:
        return error("MISSING_FIELDS", "Se requiere 'items'")
    count = finance_service.categorize_bulk(user.id, items)
    return ok({"categorized": count})


@bp.post("/transactions/<tx_id>/split")
@jwt_required()
def split(tx_id):
    user = get_current_user()
    tx = finance_service.get_transaction(user.id, tx_id)
    if not tx:
        return error("NOT_FOUND", "Transacción no encontrada", 404)
    if tx.is_split:
        return error("ALREADY_SPLIT", "Esta transacción ya está spliteada")

    body = request.get_json(silent=True) or {}
    splits = body.get("splits", [])
    if len(splits) < 2:
        return error("INVALID_SPLIT", "Se necesitan al menos 2 splits")

    try:
        children = finance_service.split_transaction(tx, splits)
    except ValueError as exc:
        return error(str(exc), "Los importes de los splits no cuadran con el total")

    return created({
        "parent": finance_service.tx_to_dict(tx),
        "splits": [finance_service.tx_to_dict(c) for c in children],
    })


@bp.put("/transactions/<tx_id>")
@jwt_required()
def update_transaction(tx_id):
    user = get_current_user()
    tx = finance_service.get_transaction(user.id, tx_id)
    if not tx:
        return error("NOT_FOUND", "Transacción no encontrada", 404)
    if tx.is_split:
        return error("IS_SPLIT_PARENT", "Edita directamente cada split, no el padre")
    body = request.get_json(silent=True) or {}
    tx = finance_service.update_transaction(tx, body)
    return ok(finance_service.tx_to_dict(tx))


@bp.post("/transactions/<tx_id>/unsplit")
@jwt_required()
def unsplit(tx_id):
    user = get_current_user()
    tx = finance_service.get_transaction(user.id, tx_id)
    if not tx:
        return error("NOT_FOUND", "Transacción no encontrada", 404)
    try:
        tx = finance_service.unsplit_transaction(tx)
    except ValueError:
        return error("NOT_SPLIT", "Esta transacción no está spliteada")
    return ok(finance_service.tx_to_dict(tx))


@bp.delete("/transactions/<tx_id>")
@jwt_required()
def delete_transaction(tx_id):
    user = get_current_user()
    tx = finance_service.get_transaction(user.id, tx_id)
    if not tx:
        return error("NOT_FOUND", "Transacción no encontrada", 404)
    finance_service.delete_transaction(tx)
    return ok({"message": "Transacción eliminada"})


# ── Budgets ────────────────────────────────────────────────────────────────────

@bp.get("/budgets")
@jwt_required()
def list_budgets():
    user = get_current_user()
    year = request.args.get("year", type=int)
    month = request.args.get("month", type=int)  # opcional
    if not year:
        return error("MISSING_FIELDS", "year es obligatorio")
    budgets = budget_service.list_budgets(user.id, year, month)
    return ok([budget_service.budget_to_dict(b) for b in budgets])


@bp.post("/budgets")
@jwt_required()
def create_budgets():
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    if not body.get("year") or not body.get("class_id") or not body.get("category_id"):
        return error("MISSING_FIELDS", "year, class_id y category_id son obligatorios")
    created_list = budget_service.create_budgets(user.id, body)
    return created([budget_service.budget_to_dict(b) for b in created_list])


@bp.put("/budgets/<budget_id>")
@jwt_required()
def update_budget(budget_id):
    user = get_current_user()
    b = budget_service.get_budget(user.id, budget_id)
    if not b:
        return error("NOT_FOUND", "Presupuesto no encontrado", 404)
    body = request.get_json(silent=True) or {}
    b = budget_service.update_budget(b, body)
    return ok(budget_service.budget_to_dict(b))


@bp.delete("/budgets/<budget_id>")
@jwt_required()
def delete_budget(budget_id):
    user = get_current_user()
    b = budget_service.get_budget(user.id, budget_id)
    if not b:
        return error("NOT_FOUND", "Presupuesto no encontrado", 404)
    budget_service.delete_budget(b)
    return ok({"message": "Presupuesto eliminado"})


@bp.get("/budgets/comparison")
@jwt_required()
def budget_comparison():
    user = get_current_user()
    year = request.args.get("year", type=int)
    month = request.args.get("month", type=int)  # opcional → vista anual
    if not year:
        return error("MISSING_FIELDS", "year es obligatorio")
    return ok(budget_service.comparison(user.id, year, month))


# ── Dashboard & resumen anual ────────────────────────────────────────────────

@bp.get("/dashboard")
@jwt_required()
def dashboard():
    user = get_current_user()
    year = request.args.get("year", type=int) or __import__("datetime").date.today().year
    return ok(dashboard_service.dashboard(user.id, year))


@bp.get("/budgets/annual")
@jwt_required()
def budgets_annual():
    user = get_current_user()
    year = request.args.get("year", type=int)
    if not year:
        return error("MISSING_FIELDS", "year es obligatorio")
    return ok(budget_service.annual_summary(user.id, year))


@bp.get("/budgets/category-timeline")
@jwt_required()
def budget_category_timeline():
    user = get_current_user()
    cat = request.args.get("category_id")
    year = request.args.get("year", type=int)
    month = request.args.get("month", type=int)
    if not (cat and year and month):
        return error("MISSING_FIELDS", "category_id, year y month son obligatorios")
    return ok(budget_service.category_timeline(
        user.id, cat, year, month,
        request.args.get("type_id"), request.args.get("class_id")))


# ── Open Banking (Enable Banking PSD2) ───────────────────────────────────────

def _client_ip() -> str | None:
    fwd = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
    return fwd or request.remote_addr or None


@bp.get("/banking/status")
@jwt_required()
def banking_status():
    user = get_current_user()
    return ok(enable_banking_service.get_status(user.id))


@bp.get("/banking/aspsps")
@jwt_required()
def banking_aspsps():
    country = request.args.get("country", "ES")
    try:
        return ok(enable_banking_service.list_aspsps(country))
    except enable_banking_service.EnableBankingError as exc:
        return error("BANKING_ERROR", str(exc), 502)


@bp.post("/banking/auth/start")
@jwt_required()
def banking_auth_start():
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    try:
        res = enable_banking_service.start_auth(
            user.id,
            aspsp_name=body.get("aspsp_name", "ING"),
            country=body.get("country", "ES"),
            psu_type=body.get("psu_type", "personal"),
            valid_days=body.get("valid_days"),
            psu_ip=_client_ip(),
        )
        return ok(res)
    except enable_banking_service.EnableBankingError as exc:
        return error("BANKING_ERROR", str(exc), 422)


@bp.post("/banking/auth/complete")
@jwt_required()
def banking_auth_complete():
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    code_or_url = body.get("code") or body.get("callback_url") or ""
    if not code_or_url.strip():
        return error("MISSING_FIELDS", "Pega la URL de redirección o el código de autorización")
    try:
        res = enable_banking_service.complete_session(
            user.id,
            code_or_url,
            aspsp_name=body.get("aspsp_name", "ING"),
            country=body.get("country", "ES"),
        )
        return created(res)
    except enable_banking_service.EnableBankingError as exc:
        return error("BANKING_ERROR", str(exc), 422)


@bp.post("/banking/connections/<connection_id>/sync")
@jwt_required()
def banking_sync(connection_id):
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    try:
        res = enable_banking_service.sync_connection(
            user.id,
            connection_id,
            date_from_override=body.get("date_from") or None,
            dry_run=bool(body.get("dry_run", False)),
            psu_ip=_client_ip(),
        )
        return ok(res)
    except enable_banking_service.EnableBankingError as exc:
        return error("BANKING_ERROR", str(exc), 422)


@bp.delete("/banking/connections/<connection_id>")
@jwt_required()
def banking_delete_connection(connection_id):
    user = get_current_user()
    if not enable_banking_service.delete_connection(user.id, connection_id):
        return error("NOT_FOUND", "Conexión bancaria no encontrada", 404)
    return ok({"message": "Conexión bancaria desvinculada"})
