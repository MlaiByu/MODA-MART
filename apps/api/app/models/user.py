from sqlalchemy import Boolean, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin

# 角色：普通顾客 / 管理员 / 运营
ROLE_CUSTOMER = "customer"
ROLE_ADMIN = "admin"
ROLE_OPERATOR = "operator"
ADMIN_ROLES = frozenset({ROLE_ADMIN, ROLE_OPERATOR})


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    name: Mapped[str] = mapped_column(String(64))
    role: Mapped[str] = mapped_column(String(16), default=ROLE_CUSTOMER, server_default=ROLE_CUSTOMER, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
