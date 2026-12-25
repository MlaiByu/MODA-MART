from sqlalchemy import ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class StoreInventory(Base):
    """门店实时库存：stock 为在库数，reserved_stock 为下单预占数，可售 = stock - reserved_stock。"""

    __tablename__ = "store_inventories"
    __table_args__ = (UniqueConstraint("store_id", "sku_id", name="uq_store_sku"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id"), index=True)
    sku_id: Mapped[int] = mapped_column(ForeignKey("product_skus.id", ondelete="CASCADE"), index=True)
    stock: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reserved_stock: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    @property
    def available(self) -> int:
        return max(self.stock - self.reserved_stock, 0)
