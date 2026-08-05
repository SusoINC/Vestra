"""Valoración de mercado de vehículos

Revision ID: 0010
Revises: 0009
"""
from __future__ import annotations

from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: Union[str, None] = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("vehicles", sa.Column("purchase_price", sa.Numeric(12, 2)))
    op.add_column("vehicles", sa.Column("purchase_date", sa.Date))
    op.add_column("vehicles", sa.Column("market_search", sa.String(255)))

    op.create_table(
        "vehicle_valuations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("vehicle_id", sa.String(36), sa.ForeignKey("vehicles.id"), nullable=False),
        sa.Column("valuation_date", sa.Date, nullable=False),
        sa.Column("value", sa.Numeric(12, 2), nullable=False),
        sa.Column("source", sa.String(24), server_default="manual"),
        sa.Column("sample_size", sa.Integer),
        sa.Column("note", sa.String(255)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_vehicle_valuations_vehicle", "vehicle_valuations",
                    ["vehicle_id", "valuation_date"])


def downgrade() -> None:
    op.drop_index("ix_vehicle_valuations_vehicle", table_name="vehicle_valuations")
    op.drop_table("vehicle_valuations")
    op.drop_column("vehicles", "market_search")
    op.drop_column("vehicles", "purchase_date")
    op.drop_column("vehicles", "purchase_price")
