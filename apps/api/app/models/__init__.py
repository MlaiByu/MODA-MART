"""导入全部模型，保证 Alembic metadata 完整。"""

from app.models.ai import KnowledgeDoc, ProductEmbedding
from app.models.base import Base, TimestampMixin
from app.models.cart_order import CartItem, Order, OrderItem
from app.models.catalog import Category, Product, ProductSku
from app.models.inventory import StoreInventory
from app.models.store import Store
from app.models.support import SupportTicket
from app.models.user import User

__all__ = [
    "Base",
    "CartItem",
    "Category",
    "KnowledgeDoc",
    "Order",
    "OrderItem",
    "Product",
    "ProductEmbedding",
    "ProductSku",
    "Store",
    "StoreInventory",
    "SupportTicket",
    "TimestampMixin",
    "User",
]
