"""Añade external_uid en accounts para vincular cuentas de Open Banking (Enable Banking)

Permite mapear cada cuenta bancaria existente (por IBAN) con el identificador
interno `uid` que devuelve Enable Banking al autorizar una sesión PSD2.
No modifica ni borra ningún dato existente.

Revision ID: 0013
Revises: 0012
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "accounts",
        sa.Column("external_uid", sa.String(length=128), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("accounts", "external_uid")
