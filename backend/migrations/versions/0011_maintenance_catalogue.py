"""Catálogo de mantenimientos (mecánicos + legales) y filtro por combustible

Revision ID: 0011
Revises: 0010
"""
from __future__ import annotations

from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: Union[str, None] = "0010"
branch_labels = None
depends_on = None


# (id, nombre, categoría, interval_km, interval_months, combustible, descripción)
# combustible None = aplica a todos. Intervalos orientativos de uso mixto español.
TYPES = [
    # ── Motor y fluidos ──────────────────────────────────────────────────────
    ("oil",         "Aceite y filtro",        "fluids",  15000, 12,  None,       "Cambio de aceite motor y filtro"),
    ("air_filter",  "Filtro de aire",         "engine",  30000, 24,  None,       None),
    ("cabin_filter", "Filtro de habitáculo",  "engine",  30000, 24,  None,       "Filtro antipolen"),
    ("fuel_filter", "Filtro de combustible",  "engine",  40000, 24,  "diesel",   None),
    ("spark_plugs", "Bujías",                 "engine",  60000, 48,  "gasoline", None),
    ("timing_belt", "Correa de distribución", "engine",  120000, 120, None,      "Crítico: su rotura destroza el motor"),
    ("aux_belt",    "Correa auxiliar",        "engine",  90000, 72,  None,       None),
    ("coolant",     "Refrigerante",           "fluids",  60000, 48,  None,       "Anticongelante"),
    ("gearbox_oil", "Aceite de cambio",       "fluids",  100000, 96, None,       None),
    # ── Frenos y rodaje ──────────────────────────────────────────────────────
    ("brake_pads_f", "Pastillas delanteras",  "brakes",  40000, None, None,      None),
    ("brake_pads_r", "Pastillas traseras",    "brakes",  60000, None, None,      None),
    ("brake_discs", "Discos de freno",        "brakes",  80000, None, None,      None),
    ("brake_fluid", "Líquido de frenos",      "brakes",  60000, 24,  None,       "Higroscópico: caduca por tiempo"),
    ("tires",       "Neumáticos",             "tires",   40000, 72,  None,       "Cambio por desgaste o por antigüedad"),
    ("alignment",   "Alineación y equilibrado", "tires", 20000, None, None,      None),
    ("shocks",      "Amortiguadores",         "tires",   100000, None, None,     None),
    # ── Otros ────────────────────────────────────────────────────────────────
    ("battery",     "Batería",                "electrical", None, 60, None,      None),
    ("clutch",      "Embrague",               "engine",  150000, None, None,     None),
    ("ac_service",  "Aire acondicionado",     "electrical", None, 24, None,      "Recarga de gas y revisión"),
    # ── Legales (por fecha) ──────────────────────────────────────────────────
    ("itv",         "ITV",                    "legal",   None, 12,  None,        "Turismos: exenta 4 años, luego bienal hasta los 10, después anual"),
    ("insurance",   "Seguro",                 "legal",   None, 12,  None,        "Renovación de la póliza"),
    ("road_tax",    "Impuesto de circulación", "legal",  None, 12,  None,        "IVTM municipal"),
]


def upgrade() -> None:
    op.add_column("maintenance_types", sa.Column("applies_fuel", sa.String(16)))
    op.add_column("maintenance_types", sa.Column("sort_order", sa.Integer, server_default="0"))

    mt = sa.table(
        "maintenance_types",
        sa.column("id", sa.String), sa.column("name", sa.String),
        sa.column("category", sa.String), sa.column("interval_km", sa.Integer),
        sa.column("interval_months", sa.Integer), sa.column("description", sa.Text),
        sa.column("prescriptive", sa.Boolean), sa.column("applies_fuel", sa.String),
        sa.column("sort_order", sa.Integer),
    )
    op.bulk_insert(mt, [
        {"id": tid, "name": name, "category": cat, "interval_km": km,
         "interval_months": months, "description": desc, "prescriptive": True,
         "applies_fuel": fuel, "sort_order": i}
        for i, (tid, name, cat, km, months, fuel, desc) in enumerate(TYPES)
    ])


def downgrade() -> None:
    ids = ", ".join(f"'{t[0]}'" for t in TYPES)
    op.execute(f"DELETE FROM maintenance_types WHERE id IN ({ids})")
    op.drop_column("maintenance_types", "sort_order")
    op.drop_column("maintenance_types", "applies_fuel")
