from sqlalchemy import Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class Store(Base, TimestampMixin):
    """商场内的品牌门店 / 专柜。"""

    __tablename__ = "stores"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(64), unique=True)
    # 楼层展示名：Ground Floor / Level 1 / Level 2 / Level 3
    floor: Mapped[str] = mapped_column(String(32), index=True)
    floor_order: Mapped[int] = mapped_column(default=0)
    unit_code: Mapped[str] = mapped_column(String(32))
    open_hours: Mapped[str] = mapped_column(String(64))
    supports_pickup: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    category: Mapped[str | None] = mapped_column(String(32))
    tagline: Mapped[str | None] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text)
    logo_url: Mapped[str | None] = mapped_column(String(512))
    cover_url: Mapped[str | None] = mapped_column(String(512))

    products = relationship("Product", back_populates="store", lazy="selectin")
