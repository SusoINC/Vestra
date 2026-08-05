from __future__ import annotations

import uuid
from datetime import date as date_type, timedelta
from decimal import Decimal

from sqlalchemy import select

from ..extensions import db
from ..models.vehicle import (
    MaintenanceAlert, MaintenanceType, ServiceRecord, Vehicle,
)

# Umbrales para marcar un mantenimiento como "próximo"
SOON_DAYS = 45
SOON_KM = 1500


def _f(v) -> float | None:
    return float(v) if v is not None else None


def _add_months(d: date_type, months: int) -> date_type:
    """Suma meses conservando el día (recortado al último día del mes destino)."""
    total = d.month - 1 + months
    y, m = d.year + total // 12, total % 12 + 1
    last = [31, 29 if (y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)) else 28,
            31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return date_type(y, m, min(d.day, last))


# ── Catálogo ─────────────────────────────────────────────────────────────────

def _type_dict(t: MaintenanceType) -> dict:
    return {
        "id": t.id, "name": t.name, "category": t.category,
        "interval_km": t.interval_km, "interval_months": t.interval_months,
        "description": t.description, "applies_fuel": t.applies_fuel,
    }


def list_types(fuel_type: str | None = None) -> list[dict]:
    q = select(MaintenanceType).order_by(MaintenanceType.sort_order, MaintenanceType.name)
    rows = db.session.execute(q).scalars().all()
    if fuel_type:
        rows = [t for t in rows if not t.applies_fuel or t.applies_fuel == fuel_type]
    return [_type_dict(t) for t in rows]


def create_type(data: dict) -> dict:
    t = MaintenanceType(
        id=str(uuid.uuid4()), name=data["name"],
        category=data.get("category"),
        interval_km=data.get("interval_km"),
        interval_months=data.get("interval_months"),
        description=data.get("description"),
        applies_fuel=data.get("applies_fuel"),
        prescriptive=False, sort_order=99,
    )
    db.session.add(t)
    db.session.commit()
    return _type_dict(t)


# ── Ritmo de uso ─────────────────────────────────────────────────────────────

def km_per_day(v: Vehicle) -> float | None:
    """Km/día a partir de los repostajes con odómetro (para predecir vencimientos)."""
    pts = sorted(
        [(l.log_date, l.odometer_km) for l in v.fuel_logs if l.log_date and l.odometer_km],
        key=lambda x: x[0])
    if len(pts) < 2:
        return None
    days = (pts[-1][0] - pts[0][0]).days
    km = pts[-1][1] - pts[0][1]
    return round(km / days, 2) if days > 0 and km > 0 else None


# ── Historial ────────────────────────────────────────────────────────────────

def _record_dict(r: ServiceRecord) -> dict:
    return {
        "id": r.id,
        "vehicle_id": r.vehicle_id,
        "maintenance_type_id": r.maintenance_type_id,
        "type_name": r.maintenance_type.name if r.maintenance_type else None,
        "category": r.maintenance_type.category if r.maintenance_type else None,
        "service_date": r.service_date.isoformat() if r.service_date else None,
        "odometer_km": r.odometer_km,
        "cost": _f(r.cost),
        "workshop": r.workshop,
        "notes": r.notes,
        "transaction_id": r.transaction_id,
    }


def list_records(user_id: str, vehicle_id: str) -> list[dict]:
    rows = db.session.execute(
        select(ServiceRecord).join(Vehicle, Vehicle.id == ServiceRecord.vehicle_id)
        .where(Vehicle.user_id == user_id, ServiceRecord.vehicle_id == vehicle_id)
    ).scalars().all()
    out = [_record_dict(r) for r in rows]
    out.sort(key=lambda r: (r["service_date"] or "", r["odometer_km"] or 0), reverse=True)
    return out


def create_record(user_id: str, vehicle_id: str, data: dict) -> dict | None:
    v = db.session.execute(
        select(Vehicle).where(Vehicle.id == vehicle_id, Vehicle.user_id == user_id)
    ).scalars().first()
    if not v:
        return None
    r = ServiceRecord(
        id=str(uuid.uuid4()), vehicle_id=vehicle_id,
        maintenance_type_id=data["maintenance_type_id"],
        service_date=date_type.fromisoformat(data["service_date"])
        if isinstance(data.get("service_date"), str) else (data.get("service_date") or date_type.today()),
        odometer_km=data.get("odometer_km"),
        cost=Decimal(str(data["cost"])) if data.get("cost") not in (None, "") else None,
        workshop=data.get("workshop"),
        notes=data.get("notes"),
        transaction_id=data.get("transaction_id"),
    )
    db.session.add(r)
    # El odómetro del servicio también actualiza el km del vehículo si es el más alto
    if r.odometer_km and (v.current_km is None or r.odometer_km > v.current_km):
        v.current_km = r.odometer_km
    db.session.commit()
    return _record_dict(r)


def delete_record(user_id: str, record_id: str) -> bool:
    r = db.session.execute(
        select(ServiceRecord).join(Vehicle, Vehicle.id == ServiceRecord.vehicle_id)
        .where(ServiceRecord.id == record_id, Vehicle.user_id == user_id)
    ).scalars().first()
    if not r:
        return False
    db.session.delete(r)
    db.session.commit()
    return True


# ── Estado de mantenimientos y alertas ───────────────────────────────────────

def _status_for(t: MaintenanceType, last: ServiceRecord | None,
                cur_km: int | None, kmd: float | None, today: date_type) -> dict:
    """Próximo vencimiento de un tipo: por km, por fecha, o lo que llegue antes."""
    row = {
        "type_id": t.id, "name": t.name, "category": t.category,
        "interval_km": t.interval_km, "interval_months": t.interval_months,
        "last_date": last.service_date.isoformat() if last and last.service_date else None,
        "last_km": last.odometer_km if last else None,
        "due_km": None, "due_date": None, "km_left": None, "days_left": None,
        "status": "unknown", "reason": None,
    }
    if last is None:
        row["status"] = "unknown"      # sin histórico no se puede predecir
        return row

    # Vencimiento por kilómetros
    if t.interval_km and last.odometer_km:
        row["due_km"] = last.odometer_km + t.interval_km
        if cur_km is not None:
            row["km_left"] = row["due_km"] - cur_km

    # Vencimiento por tiempo
    if t.interval_months and last.service_date:
        row["due_date"] = _add_months(last.service_date, t.interval_months).isoformat()
        row["days_left"] = (date_type.fromisoformat(row["due_date"]) - today).days

    # Días estimados hasta alcanzar el km objetivo (con el ritmo real de uso)
    est_days = None
    if row["km_left"] is not None and kmd:
        est_days = int(row["km_left"] / kmd)
        row["est_days_km"] = est_days

    # El criterio que vence antes manda
    candidates = [(d, why) for d, why in
                  ((row["days_left"], "fecha"), (est_days, "km")) if d is not None]
    if candidates:
        days, why = min(candidates, key=lambda x: x[0])
        row["reason"] = why
        row["status"] = "overdue" if days < 0 else ("soon" if days <= SOON_DAYS else "ok")
    elif row["km_left"] is not None:
        row["reason"] = "km"
        row["status"] = ("overdue" if row["km_left"] < 0
                         else "soon" if row["km_left"] <= SOON_KM else "ok")
    return row


def vehicle_maintenance(user_id: str, vehicle_id: str) -> dict | None:
    """Estado de todos los mantenimientos aplicables a un vehículo."""
    v = db.session.execute(
        select(Vehicle).where(Vehicle.id == vehicle_id, Vehicle.user_id == user_id)
    ).scalars().first()
    if not v:
        return None

    types = db.session.execute(
        select(MaintenanceType).order_by(MaintenanceType.sort_order, MaintenanceType.name)
    ).scalars().all()
    types = [t for t in types if not t.applies_fuel or t.applies_fuel == v.fuel_type]

    records = list(v.service_records)
    last_by_type: dict[str, ServiceRecord] = {}
    for r in records:
        cur = last_by_type.get(r.maintenance_type_id)
        if cur is None or (r.service_date or date_type.min) > (cur.service_date or date_type.min):
            last_by_type[r.maintenance_type_id] = r

    odos = [l.odometer_km for l in v.fuel_logs if l.odometer_km is not None]
    cur_km = max(odos) if odos else v.current_km
    kmd = km_per_day(v)
    today = date_type.today()

    items = [_status_for(t, last_by_type.get(t.id), cur_km, kmd, today) for t in types]
    dismissed = {
        a.maintenance_type_id for a in v.maintenance_alerts if a.dismissed
    }
    for it in items:
        it["dismissed"] = it["type_id"] in dismissed

    order = {"overdue": 0, "soon": 1, "ok": 2, "unknown": 3}
    items.sort(key=lambda x: (order.get(x["status"], 9),
                              x["days_left"] if x["days_left"] is not None else 9999))
    return {
        "vehicle_id": v.id,
        "current_km": cur_km,
        "km_per_day": kmd,
        "km_per_month": round(kmd * 30, 1) if kmd else None,
        "items": items,
        "counts": {
            "overdue": sum(1 for i in items if i["status"] == "overdue" and not i["dismissed"]),
            "soon": sum(1 for i in items if i["status"] == "soon" and not i["dismissed"]),
            "tracked": sum(1 for i in items if i["status"] != "unknown"),
        },
    }


def dismiss(user_id: str, vehicle_id: str, type_id: str, undo: bool = False) -> bool:
    """Silencia (o reactiva) un mantenimiento para un vehículo."""
    v = db.session.execute(
        select(Vehicle).where(Vehicle.id == vehicle_id, Vehicle.user_id == user_id)
    ).scalars().first()
    if not v:
        return False
    a = db.session.execute(
        select(MaintenanceAlert).where(
            MaintenanceAlert.vehicle_id == vehicle_id,
            MaintenanceAlert.maintenance_type_id == type_id)
    ).scalars().first()
    if a is None:
        a = MaintenanceAlert(id=str(uuid.uuid4()), vehicle_id=vehicle_id,
                             maintenance_type_id=type_id, alert_type="both")
        db.session.add(a)
    a.dismissed = not undo
    db.session.commit()
    return True


def alerts_summary(user_id: str) -> list[dict]:
    """Alertas abiertas de todos los vehículos (para el garaje/dashboard)."""
    vehicles = db.session.execute(
        select(Vehicle).where(Vehicle.user_id == user_id)
    ).scalars().all()
    out = []
    for v in vehicles:
        st = vehicle_maintenance(user_id, v.id)
        if not st:
            continue
        out.append({
            "vehicle_id": v.id, "nickname": v.nickname,
            "overdue": st["counts"]["overdue"], "soon": st["counts"]["soon"],
            "items": [i for i in st["items"]
                      if i["status"] in ("overdue", "soon") and not i["dismissed"]],
        })
    return out
