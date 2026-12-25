"""add user role and product active

Revision ID: 9b2f4c1d7e11
Revises: e1e2c3e78611
Create Date: 2026-12-25 16:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '9b2f4c1d7e11'
down_revision: str | None = 'e1e2c3e78611'
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("role", sa.String(length=16), nullable=False, server_default="customer"),
    )
    op.add_column(
        "products",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )


def downgrade() -> None:
    op.drop_column("products", "is_active")
    op.drop_column("users", "role")
