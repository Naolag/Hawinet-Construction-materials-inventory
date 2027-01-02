import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class InventoryItem(Base):
    __tablename__ = "inventory_items"
    __table_args__ = (
        CheckConstraint(
            "((product_id IS NOT NULL AND product_variant_id IS NULL) OR "
            "(product_id IS NULL AND product_variant_id IS NOT NULL))",
            name="inventory_item_owner_check",
        ),
        Index(
            "inventory_item_product_unique",
            "product_id",
            unique=True,
            postgresql_where=text("product_id IS NOT NULL"),
        ),
        Index(
            "inventory_item_variant_unique",
            "product_variant_id",
            unique=True,
            postgresql_where=text("product_variant_id IS NOT NULL"),
        ),
    )

    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    product_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("products.product_id", ondelete="RESTRICT")
    )
    product_variant_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_variants.product_variant_id", ondelete="RESTRICT"),
    )
    stock_unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("measurement_units.unit_id", ondelete="RESTRICT"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, server_default=text("true"), nullable=False
    )


class InventoryItemUnit(Base):
    __tablename__ = "inventory_item_units"
    __table_args__ = (
        UniqueConstraint(
            "inventory_item_id", "unit_id", name="inventory_item_units_unique"
        ),
        CheckConstraint(
            "conversion_factor > 0", name="inventory_item_units_conversion_check"
        ),
        CheckConstraint(
            "can_purchase OR can_sell", name="inventory_item_units_usage_check"
        ),
        CheckConstraint(
            "(purchase_price IS NULL OR purchase_price >= 0) AND "
            "(selling_price IS NULL OR selling_price >= 0)",
            name="inventory_item_units_price_check",
        ),
    )

    inventory_item_unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("inventory_items.inventory_item_id", ondelete="RESTRICT"),
        nullable=False,
    )
    unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("measurement_units.unit_id", ondelete="RESTRICT"),
        nullable=False,
    )
    conversion_factor: Mapped[Decimal] = mapped_column(
        Numeric, server_default=text("1"), nullable=False
    )
    can_purchase: Mapped[bool] = mapped_column(
        Boolean, server_default=text("false"), nullable=False
    )
    can_sell: Mapped[bool] = mapped_column(
        Boolean, server_default=text("false"), nullable=False
    )
    purchase_price: Mapped[Decimal | None] = mapped_column(Numeric)
    selling_price: Mapped[Decimal | None] = mapped_column(Numeric)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, server_default=text("true"), nullable=False
    )


class InventoryTransaction(Base):
    __tablename__ = "inventory_transactions"
    reverses_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("inventory_transactions.inventory_transaction_id"), unique=True
    )
    created_by: Mapped[uuid.UUID | None]
    posted_by: Mapped[uuid.UUID | None]
    cancelled_by: Mapped[uuid.UUID | None]
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint(
            "transaction_type IN ('RECEIPT','SALE','CUSTOMER_RETURN',"
            "'SUPPLIER_RETURN','ADJUSTMENT_IN','ADJUSTMENT_OUT')",
            name="inventory_transaction_type_check",
        ),
        CheckConstraint(
            "status IN ('DRAFT','POSTED','VOID')",
            name="inventory_transaction_status_check",
        ),
        CheckConstraint(
            "status <> 'POSTED' OR posted_at IS NOT NULL",
            name="inventory_transaction_posted_check",
        ),
        Index("inventory_transactions_date_idx", "transaction_date"),
        Index("inventory_transactions_status_idx", "status"),
        Index("inventory_transactions_type_idx", "transaction_type"),
    )

    inventory_transaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    transaction_type: Mapped[str] = mapped_column(String, nullable=False)
    transaction_date: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    reference_number: Mapped[str | None] = mapped_column(String)
    notes: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(
        String, server_default=text("'DRAFT'"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class InventoryTransactionItem(Base):
    __tablename__ = "inventory_transaction_items"
    __table_args__ = (
        CheckConstraint(
            "quantity > 0", name="inventory_transaction_items_quantity_check"
        ),
        CheckConstraint(
            "conversion_factor > 0",
            name="inventory_transaction_items_conversion_check",
        ),
        CheckConstraint(
            "unit_price IS NULL OR unit_price >= 0",
            name="inventory_transaction_items_price_check",
        ),
        ForeignKeyConstraint(
            ["inventory_item_id", "unit_id"],
            ["inventory_item_units.inventory_item_id", "inventory_item_units.unit_id"],
            name="inventory_transaction_item_allowed_unit_fkey",
            ondelete="RESTRICT",
        ),
        Index("inventory_transaction_items_inventory_idx", "inventory_item_id"),
        Index(
            "inventory_transaction_items_transaction_idx", "inventory_transaction_id"
        ),
        Index(
            "inventory_transaction_items_original_idx",
            "original_transaction_item_id",
        ),
    )

    transaction_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    inventory_transaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "inventory_transactions.inventory_transaction_id", ondelete="RESTRICT"
        ),
        nullable=False,
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("inventory_items.inventory_item_id", ondelete="RESTRICT"),
        nullable=False,
    )
    unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("measurement_units.unit_id", ondelete="RESTRICT"),
        nullable=False,
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    conversion_factor: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    stock_quantity: Mapped[Decimal | None] = mapped_column(
        Numeric, Computed("quantity * conversion_factor", persisted=True)
    )
    unit_price: Mapped[Decimal | None] = mapped_column(Numeric)
    return_value: Mapped[Decimal | None] = mapped_column(Numeric)
    line_total: Mapped[Decimal | None] = mapped_column(
        Numeric,
        Computed("coalesce(return_value, quantity * unit_price)", persisted=True),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    original_transaction_item_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "inventory_transaction_items.transaction_item_id", ondelete="RESTRICT"
        ),
    )


class InventoryTransactionPayment(Base):
    __tablename__ = "inventory_transaction_payments"
    recorded_by: Mapped[uuid.UUID | None]
    __table_args__ = (
        CheckConstraint(
            "amount > 0", name="inventory_transaction_payments_amount_check"
        ),
        Index(
            "inventory_transaction_payments_transaction_idx",
            "inventory_transaction_id",
        ),
    )

    payment_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    inventory_transaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "inventory_transactions.inventory_transaction_id", ondelete="RESTRICT"
        ),
        nullable=False,
    )
    amount: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    payment_method: Mapped[str | None] = mapped_column(Text)
    reference_number: Mapped[str | None] = mapped_column(String)
    notes: Mapped[str | None] = mapped_column(Text)
    payment_date: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class InventoryStockBalance(Base):
    __tablename__ = "inventory_stock_balances"

    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True
    )
    product_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    product_variant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    stock_unit_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    current_stock: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
