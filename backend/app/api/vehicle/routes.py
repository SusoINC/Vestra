from __future__ import annotations

from flask import request
from flask_jwt_extended import get_current_user, jwt_required

from ...services import vehicle_service as svc
from ...services import maintenance_service as msvc
from ...utils.responses import created, error, ok
from . import bp


# ── Vehículos ────────────────────────────────────────────────────────────────

@bp.get("")
@jwt_required()
def list_vehicles():
    user = get_current_user()
    return ok(svc.list_vehicles(user.id))


@bp.post("")
@jwt_required()
def create_vehicle():
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    if not body.get("nickname"):
        return error("MISSING_FIELDS", "El nombre del vehículo es obligatorio")
    v = svc.create_vehicle(user.id, body)
    return created(svc._vehicle_summary(v))


@bp.get("/<vehicle_id>")
@jwt_required()
def get_vehicle(vehicle_id):
    user = get_current_user()
    stats = svc.vehicle_stats(user.id, vehicle_id)
    if not stats:
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    return ok(stats)


@bp.put("/<vehicle_id>")
@jwt_required()
def update_vehicle(vehicle_id):
    user = get_current_user()
    v = svc.get_vehicle(user.id, vehicle_id)
    if not v:
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    v = svc.update_vehicle(v, request.get_json(silent=True) or {})
    return ok(svc._vehicle_summary(v))


@bp.delete("/<vehicle_id>")
@jwt_required()
def delete_vehicle(vehicle_id):
    user = get_current_user()
    v = svc.get_vehicle(user.id, vehicle_id)
    if not v:
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    svc.delete_vehicle(v)
    return ok({"message": "Vehículo eliminado"})


# ── Mantenimiento ────────────────────────────────────────────────────────────

@bp.get("/maintenance/types")
@jwt_required()
def maintenance_types():
    return ok(msvc.list_types(request.args.get("fuel_type")))


@bp.post("/maintenance/types")
@jwt_required()
def create_maintenance_type():
    body = request.get_json(silent=True) or {}
    if not body.get("name"):
        return error("MISSING_FIELDS", "name es obligatorio")
    return created(msvc.create_type(body))


@bp.get("/maintenance/alerts")
@jwt_required()
def maintenance_alerts():
    user = get_current_user()
    return ok(msvc.alerts_summary(user.id))


@bp.get("/<vehicle_id>/maintenance")
@jwt_required()
def vehicle_maintenance(vehicle_id):
    user = get_current_user()
    st = msvc.vehicle_maintenance(user.id, vehicle_id)
    if st is None:
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    return ok(st)


@bp.get("/<vehicle_id>/services")
@jwt_required()
def list_services(vehicle_id):
    user = get_current_user()
    return ok(msvc.list_records(user.id, vehicle_id))


@bp.post("/<vehicle_id>/services")
@jwt_required()
def create_service(vehicle_id):
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    if not body.get("maintenance_type_id"):
        return error("MISSING_FIELDS", "maintenance_type_id es obligatorio")
    row = msvc.create_record(user.id, vehicle_id, body)
    if row is None:
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    return created(row)


@bp.delete("/services/<record_id>")
@jwt_required()
def delete_service(record_id):
    user = get_current_user()
    if not msvc.delete_record(user.id, record_id):
        return error("NOT_FOUND", "Registro no encontrado", 404)
    return ok({"message": "Registro eliminado"})


@bp.post("/<vehicle_id>/maintenance/<type_id>/dismiss")
@jwt_required()
def dismiss_maintenance(vehicle_id, type_id):
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    if not msvc.dismiss(user.id, vehicle_id, type_id, undo=bool(body.get("undo"))):
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    return ok({"message": "Actualizado"})


# ── Valoración de mercado ────────────────────────────────────────────────────

@bp.get("/<vehicle_id>/valuations")
@jwt_required()
def list_valuations(vehicle_id):
    user = get_current_user()
    return ok(svc.list_valuations(user.id, vehicle_id))


@bp.post("/<vehicle_id>/valuations")
@jwt_required()
def add_valuation(vehicle_id):
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    if body.get("value") in (None, ""):
        return error("MISSING_FIELDS", "value es obligatorio")
    row = svc.add_valuation(user.id, vehicle_id, body)
    if row is None:
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    return created(row)


@bp.delete("/valuations/<valuation_id>")
@jwt_required()
def delete_valuation(valuation_id):
    user = get_current_user()
    if not svc.delete_valuation(user.id, valuation_id):
        return error("NOT_FOUND", "Valoración no encontrada", 404)
    return ok({"message": "Valoración eliminada"})


@bp.get("/<vehicle_id>/valuations/estimate")
@jwt_required()
def estimate_valuation(vehicle_id):
    """Propone un valor a partir de la mediana de comparables a la venta. No guarda nada."""
    user = get_current_user()
    v = svc.get_vehicle(user.id, vehicle_id)
    if not v:
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    result = svc.fetch_market_value(v)
    if not result.get("value"):
        return error("NO_COMPARABLES", result.get("message", "No se encontraron comparables"), 422)
    return ok(result)


# ── Repostajes ───────────────────────────────────────────────────────────────

@bp.get("/<vehicle_id>/fuel")
@jwt_required()
def list_fuel(vehicle_id):
    user = get_current_user()
    if not svc.get_vehicle(user.id, vehicle_id):
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    return ok(svc.list_fuel_logs(user.id, vehicle_id))


@bp.post("/<vehicle_id>/fuel")
@jwt_required()
def create_fuel(vehicle_id):
    user = get_current_user()
    body = request.get_json(silent=True) or {}
    if not body.get("log_date"):
        return error("MISSING_FIELDS", "La fecha es obligatoria")
    log = svc.create_fuel_log(user.id, vehicle_id, body)
    if not log:
        return error("NOT_FOUND", "Vehículo no encontrado", 404)
    return created({"id": log.id})


@bp.put("/fuel/<log_id>")
@jwt_required()
def update_fuel(log_id):
    user = get_current_user()
    log = svc.get_fuel_log(user.id, log_id)
    if not log:
        return error("NOT_FOUND", "Repostaje no encontrado", 404)
    svc.update_fuel_log(log, request.get_json(silent=True) or {})
    return ok({"id": log.id})


@bp.delete("/fuel/<log_id>")
@jwt_required()
def delete_fuel(log_id):
    user = get_current_user()
    log = svc.get_fuel_log(user.id, log_id)
    if not log:
        return error("NOT_FOUND", "Repostaje no encontrado", 404)
    svc.delete_fuel_log(log)
    return ok({"message": "Repostaje eliminado"})
