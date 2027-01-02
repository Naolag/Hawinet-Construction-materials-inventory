import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

TransactionType = Literal[
    "RECEIPT",
    "SALE",
    "CUSTOMER_RETURN",
    "SUPPLIER_RETURN",
    "ADJUSTMENT_IN",
    "ADJUSTMENT_OUT",
]


class InventoryItemUnitInput(BaseModel):
    unit_id: uuid.UUID
    conversion_factor: Decimal = Field(gt=0, max_digits=20, decimal_places=6)
    can_purchase: bool
    can_sell: bool
    purchase_price: Decimal | None = Field(
        default=None, ge=0, max_digits=20, decimal_places=6
    )
    selling_price: Decimal | None = Field(
        default=None, ge=0, max_digits=20, decimal_places=6
    )

    @model_validator(mode="after")
    def require_a_use(self):
        if not self.can_purchase and not self.can_sell:
            raise ValueError("A unit must be enabled for purchase or sale")
        return self


class InventoryItemCreate(BaseModel):
    product_id: uuid.UUID | None = None
    product_variant_id: uuid.UUID | None = None
    stock_unit_id: uuid.UUID
    units: list[InventoryItemUnitInput] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_owner_and_stock_unit(self):
        if (self.product_id is None) == (self.product_variant_id is None):
            raise ValueError("Provide exactly one of product_id or product_variant_id")
        unit_ids = [unit.unit_id for unit in self.units]
        if len(unit_ids) != len(set(unit_ids)):
            raise ValueError("Each unit can be listed only once")
        stock_units = [
            unit for unit in self.units if unit.unit_id == self.stock_unit_id
        ]
        if len(stock_units) != 1 or stock_units[0].conversion_factor != Decimal("1"):
            raise ValueError("The stock unit must be included with conversion_factor 1")
        return self


class InventoryItemUnitUpdate(BaseModel):
    conversion_factor: Decimal | None = Field(
        default=None, gt=0, max_digits=20, decimal_places=6
    )
    can_purchase: bool | None = None
    can_sell: bool | None = None
    purchase_price: Decimal | None = Field(
        default=None, ge=0, max_digits=20, decimal_places=6
    )
    selling_price: Decimal | None = Field(
        default=None, ge=0, max_digits=20, decimal_places=6
    )
    is_active: bool | None = None

    @model_validator(mode="after")
    def require_a_change(self):
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided")
        for field in ("conversion_factor", "can_purchase", "can_sell", "is_active"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null")
        return self


class InventoryItemActiveUpdate(BaseModel):
    is_active: bool


class InventoryItemUnitResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    inventory_item_unit_id: uuid.UUID
    inventory_item_id: uuid.UUID
    unit_id: uuid.UUID
    conversion_factor: Decimal
    can_purchase: bool
    can_sell: bool
    purchase_price: Decimal | None
    selling_price: Decimal | None
    created_at: datetime
    is_active: bool


class InventoryItemResponse(BaseModel):
    inventory_item_id: uuid.UUID
    product_id: uuid.UUID | None
    product_variant_id: uuid.UUID | None
    stock_unit_id: uuid.UUID
    created_at: datetime
    is_active: bool
    units: list[InventoryItemUnitResponse]
    current_stock: Decimal


class TransactionLineInput(BaseModel):
    inventory_item_id: uuid.UUID
    unit_id: uuid.UUID
    quantity: Decimal = Field(gt=0, max_digits=20, decimal_places=6)
    unit_price: Decimal | None = Field(
        default=None, ge=0, max_digits=20, decimal_places=6
    )
    original_transaction_item_id: uuid.UUID | None = None


class InventoryTransactionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    transaction_type: TransactionType
    reference_number: str | None = Field(default=None, max_length=100)
    notes: str | None = None
    items: list[TransactionLineInput] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_return_references(self):
        is_return = self.transaction_type in {"CUSTOMER_RETURN", "SUPPLIER_RETURN"}
        for item in self.items:
            if is_return and item.original_transaction_item_id is None:
                raise ValueError(
                    "Each return line must reference its original transaction line"
                )
            if not is_return and item.original_transaction_item_id is not None:
                raise ValueError(
                    "Only return lines can reference an original transaction line"
                )
        return self


class InventoryTransactionUpdate(BaseModel):
    reference_number: str | None = Field(default=None, max_length=100)
    notes: str | None = None
    items: list[TransactionLineInput] | None = None

    @model_validator(mode="after")
    def validate_items_if_supplied(self):
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided")
        if "items" in self.model_fields_set:
            if self.items is None:
                raise ValueError(
                    "items cannot be null; omit it to leave lines unchanged"
                )
            if not self.items:
                raise ValueError("A transaction must contain at least one line")
        return self


class TransactionLineResponse(BaseModel):
    transaction_item_id: uuid.UUID
    inventory_item_id: uuid.UUID
    unit_id: uuid.UUID
    quantity: Decimal
    conversion_factor: Decimal
    stock_quantity: Decimal
    returnable_stock: Decimal | None = None
    unit_price: Decimal | None
    line_total: Decimal | None
    original_transaction_item_id: uuid.UUID | None


class TransactionPaymentCreate(BaseModel):
    amount: Decimal = Field(gt=0, max_digits=20, decimal_places=6)
    payment_method: str | None = None
    reference_number: str | None = Field(default=None, max_length=100)
    notes: str | None = None


class TransactionPaymentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    recorded_by: uuid.UUID | None
    payment_id: uuid.UUID
    inventory_transaction_id: uuid.UUID
    amount: Decimal
    payment_method: str | None
    reference_number: str | None
    notes: str | None
    payment_date: datetime
    created_at: datetime


class ReverseTransaction(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    request_id: uuid.UUID
    reason: str = Field(min_length=1, max_length=500)


class InventoryTransactionResponse(BaseModel):
    created_by: uuid.UUID | None
    posted_by: uuid.UUID | None
    cancelled_by: uuid.UUID | None
    cancelled_at: datetime | None
    reverses_id: uuid.UUID | None
    reversed_by_id: uuid.UUID | None
    inventory_transaction_id: uuid.UUID
    transaction_type: TransactionType
    transaction_date: datetime
    reference_number: str | None
    notes: str | None
    status: Literal["DRAFT", "POSTED", "VOID"]
    created_at: datetime
    posted_at: datetime | None
    items: list[TransactionLineResponse]
    payments: list[TransactionPaymentResponse]
    total: Decimal | None
    paid_total: Decimal
    balance_due: Decimal | None
    credit_total: Decimal
    refund_due: Decimal


class CreateDraft(InventoryTransactionCreate):
    request_id: uuid.UUID


class SubmitTransaction(CreateDraft):
    post: bool
    initial_payment: TransactionPaymentCreate | None = None

    @model_validator(mode="after")
    def validate_payment(self):
        if self.initial_payment and (not self.post or self.transaction_type != "SALE"):
            raise ValueError("Initial payment requires a posted sale")
        return self


class RecordPayment(TransactionPaymentCreate):
    request_id: uuid.UUID
