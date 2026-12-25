"""add shipping fee to orders

Revision ID: e1e2c3e78611
Revises: 771d594d7731
Create Date: 2026-12-24 20:10:14.229273

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = 'e1e2c3e78611'
down_revision: str | None = '771d594d7731'
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "orders",
        sa.Column("shipping_fee", sa.Numeric(10, 2), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("orders", "shipping_fee")
