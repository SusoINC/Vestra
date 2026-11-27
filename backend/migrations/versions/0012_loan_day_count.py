"""Convención de devengo de intereses por préstamo

Las hipotecas liquidan con mes idealizado (TIN/12) y el crédito al consumo con
días reales sobre base 365 (I = C·R·T/365) y un primer periodo corto desde la
fecha de contratación. Mezclarlos desviaba la cuota ~1 € en ambos sentidos.

Revision ID: 0012
Revises: 0011
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "loans",
        sa.Column("day_count", sa.String(length=8), nullable=False,
                  server_default="months"),
    )


def downgrade() -> None:
    op.drop_column("loans", "day_count")
