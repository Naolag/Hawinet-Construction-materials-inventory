import uuid
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory import (
    InventoryItem,
    InventoryItemUnit,
    InventoryTransaction,
    InventoryTransactionItem,
    InventoryTransactionPayment,
)
from app.models.measurement_unit import MeasurementUnit
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.repositories.inventory import InventoryRepository
from app.repositories.product import ProductRepository
from app.schemas.inventory import (
    InventoryItemCreate,
    InventoryItemResponse,
    InventoryItemUnitInput,
    InventoryItemUnitResponse,
    InventoryTransactionCreate,
    InventoryTransactionResponse,
    InventoryTransactionUpdate,
    TransactionLineInput,
    TransactionLineResponse,
    TransactionPaymentCreate,
    TransactionPaymentResponse,
)


class InventoryError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class InventoryService:
    def __init__(self):
        self.repository = InventoryRepository()
        self.product_repository = ProductRepository()

    async def _active_unit(self, db: AsyncSession, unit_id: uuid.UUID):
        result = await db.execute(
            select(MeasurementUnit).where(
                MeasurementUnit.unit_id == unit_id,
                MeasurementUnit.is_active.is_(True),
            )
        )
        return result.scalar_one_or_none()

    async def _validate_owner(
        self,
        db: AsyncSession,
        product_id: uuid.UUID | None,
        product_variant_id: uuid.UUID | None,
    ) -> None:
        if product_id is not None:
            if await self.product_repository.get_by_id(db, product_id) is None:
                raise InventoryError(404, "Active product not found")
            return

        result = await db.execute(
            select(ProductVariant)
            .join(Product, Product.product_id == ProductVariant.product_id)
            .where(
                ProductVariant.product_variant_id == product_variant_id,
                Product.is_active.is_(True),
            )
        )
        if result.scalar_one_or_none() is None:
            raise InventoryError(404, "Active product variant not found")

    async def _validate_item_owner_active(
        self,
        db: AsyncSession,
        item: InventoryItem,
    ) -> None:
        product_id = item.product_id
        if item.product_variant_id is not None:
            result = await db.execute(
                select(ProductVariant.product_id).where(
                    ProductVariant.product_variant_id == item.product_variant_id
                )
            )
            product_id = result.scalar_one_or_none()
        if product_id is None:
            raise InventoryError(404, "Inventory item owner not found")
        if await self.product_repository.get_by_id(db, product_id) is None:
            raise InventoryError(409, "Inactive products cannot have inventory transactions")

    async def _item_response(
        self,
        db: AsyncSession,
        item: InventoryItem,
    ) -> InventoryItemResponse:
        units = await self.repository.get_item_units(db, item.inventory_item_id)
        balance = await self.repository.get_stock(db, item.inventory_item_id)
        return InventoryItemResponse(
            inventory_item_id=item.inventory_item_id,
            product_id=item.product_id,
            product_variant_id=item.product_variant_id,
            stock_unit_id=item.stock_unit_id,
            created_at=item.created_at,
            is_active=item.is_active,
            units=[InventoryItemUnitResponse.model_validate(unit) for unit in units],
            current_stock=balance.current_stock if balance else Decimal("0"),
        )

    async def create_item(
        self,
        db: AsyncSession,
        data: InventoryItemCreate,
    ) -> InventoryItemResponse:
        await self._validate_owner(db, data.product_id, data.product_variant_id)
        stock_unit = await self._active_unit(db, data.stock_unit_id)
        if stock_unit is None:
            raise InventoryError(404, "Active stock measurement unit not found")
        for unit in data.units:
            measure_unit = await self._active_unit(db, unit.unit_id)
            if measure_unit is None:
                raise InventoryError(404, "An active measurement unit was not found")
            if measure_unit.category_id != stock_unit.category_id:
                raise InventoryError(409, "Inventory units must use the stock unit's measurement category")

        item = InventoryItem(
            product_id=data.product_id,
            product_variant_id=data.product_variant_id,
            stock_unit_id=data.stock_unit_id,
            is_active=True,
        )
        db.add(item)
        await db.flush()

        db.add_all(
            [
                InventoryItemUnit(
                    inventory_item_id=item.inventory_item_id,
                    unit_id=unit.unit_id,
                    conversion_factor=unit.conversion_factor,
                    can_purchase=unit.can_purchase,
                    can_sell=unit.can_sell,
                    purchase_price=unit.purchase_price,
                    selling_price=unit.selling_price,
                    is_active=True,
                )
                for unit in data.units
            ]
        )
        await db.flush()
        await db.refresh(item)
        return await self._item_response(db, item)

    async def list_items(
        self,
        db: AsyncSession,
        *,
        include_inactive: bool = False,
    ) -> list[InventoryItemResponse]:
        items = await self.repository.get_items(
            db,
            active_only=not include_inactive,
        )
        return [await self._item_response(db, item) for item in items]

    async def get_item(
        self,
        db: AsyncSession,
        inventory_item_id: uuid.UUID,
    ) -> InventoryItemResponse | None:
        item = await self.repository.get_item(db, inventory_item_id)
        if item is None:
            return None
        return await self._item_response(db, item)

    async def set_item_active(
        self,
        db: AsyncSession,
        inventory_item_id: uuid.UUID,
        is_active: bool,
    ) -> InventoryItemResponse | None:
        item = await self.repository.get_item(db, inventory_item_id)
        if item is None:
            return None
        item.is_active = is_active
        await db.flush()
        await db.refresh(item)
        return await self._item_response(db, item)

    async def add_item_unit(
        self,
        db: AsyncSession,
        inventory_item_id: uuid.UUID,
        data: InventoryItemUnitInput,
    ) -> InventoryItemUnitResponse:
        item = await self.repository.get_item(
            db, inventory_item_id, active_only=True
        )
        if item is None:
            raise InventoryError(404, "Active inventory item not found")
        if await self._active_unit(db, data.unit_id) is None:
            raise InventoryError(404, "Active measurement unit not found")
        stock_unit = await self._active_unit(db, item.stock_unit_id)
        new_unit = await self._active_unit(db, data.unit_id)
        if stock_unit is None or new_unit is None or stock_unit.category_id != new_unit.category_id:
            raise InventoryError(409, "Inventory units must use the stock unit's measurement category")
        existing = await self.repository.get_item_unit(
            db, inventory_item_id, data.unit_id
        )
        if existing is not None:
            raise InventoryError(409, "This unit is already configured for the item")

        unit = InventoryItemUnit(
            inventory_item_id=inventory_item_id,
            unit_id=data.unit_id,
            conversion_factor=data.conversion_factor,
            can_purchase=data.can_purchase,
            can_sell=data.can_sell,
            purchase_price=data.purchase_price,
            selling_price=data.selling_price,
            is_active=True,
        )
        db.add(unit)
        await db.flush()
        await db.refresh(unit)
        return InventoryItemUnitResponse.model_validate(unit)

    async def update_item_unit(
        self,
        db: AsyncSession,
        inventory_item_id: uuid.UUID,
        inventory_item_unit_id: uuid.UUID,
        data: InventoryItemUnitUpdate,
    ) -> InventoryItemUnitResponse | None:
        unit = await db.get(InventoryItemUnit, inventory_item_unit_id)
        if unit is None or unit.inventory_item_id != inventory_item_id:
            return None

        fields = data.model_fields_set
        item = await self.repository.get_item(db, inventory_item_id)
        if item is not None and unit.unit_id == item.stock_unit_id:
            if "conversion_factor" in fields and data.conversion_factor != Decimal("1"):
                raise InventoryError(409, "The stock unit conversion factor must remain 1")
        for field in (
            "conversion_factor",
            "can_purchase",
            "can_sell",
            "purchase_price",
            "selling_price",
            "is_active",
        ):
            if field in fields:
                setattr(unit, field, getattr(data, field))

        if unit.can_purchase is not True and unit.can_sell is not True:
            raise InventoryError(422, "A unit must be enabled for purchase or sale")
        await db.flush()
        await db.refresh(unit)
        return InventoryItemUnitResponse.model_validate(unit)

    async def _prepare_lines(
        self,
        db: AsyncSession,
        transaction_type: str,
        inputs: list[TransactionLineInput],
    ) -> list[InventoryTransactionItem]:
        prepared: list[InventoryTransactionItem] = []
        expected_source_type = {
            "CUSTOMER_RETURN": "SALE",
            "SUPPLIER_RETURN": "RECEIPT",
        }.get(transaction_type)

        for line in inputs:
            item = await self.repository.get_item(
                db, line.inventory_item_id, active_only=True
            )
            if item is None:
                raise InventoryError(404, "Active inventory item not found")
            await self._validate_item_owner_active(db, item)

            item_unit = await self.repository.get_item_unit(
                db,
                line.inventory_item_id,
                line.unit_id,
                active_only=True,
            )
            if item_unit is None:
                raise InventoryError(409, "The unit is not active for this inventory item")

            if transaction_type in {"RECEIPT", "SUPPLIER_RETURN"}:
                if not item_unit.can_purchase:
                    raise InventoryError(409, "This unit is not enabled for purchasing")
                current_price = item_unit.purchase_price
            elif transaction_type in {"SALE", "CUSTOMER_RETURN"}:
                if not item_unit.can_sell:
                    raise InventoryError(409, "This unit is not enabled for selling")
                current_price = item_unit.selling_price
            else:
                current_price = None

            source = None
            if expected_source_type is not None:
                if line.original_transaction_item_id is None:
                    raise InventoryError(422, "Return lines must reference an original line")
                result = await db.execute(
                    select(InventoryTransactionItem, InventoryTransaction)
                    .join(
                        InventoryTransaction,
                        InventoryTransaction.inventory_transaction_id
                        == InventoryTransactionItem.inventory_transaction_id,
                    )
                    .where(
                        InventoryTransactionItem.transaction_item_id
                        == line.original_transaction_item_id
                    )
                )
                source_row = result.one_or_none()
                if source_row is None:
                    raise InventoryError(404, "Original transaction line not found")
                source, source_transaction = source_row
                if source_transaction.status != "POSTED":
                    raise InventoryError(409, "Returns must reference a posted transaction")
                if source_transaction.transaction_type != expected_source_type:
                    raise InventoryError(
                        409,
                        "The original transaction type does not match this return",
                    )
                if source.inventory_item_id != line.inventory_item_id:
                    raise InventoryError(
                        409,
                        "A return must use the original inventory item",
                    )

            unit_price = line.unit_price
            if unit_price is None:
                unit_price = (
                    source.unit_price
                    if source is not None and source.unit_price is not None
                    else current_price
                )
            if transaction_type == "SALE" and unit_price is None:
                raise InventoryError(
                    422,
                    "Every sale line needs a price or a configured selling price",
                )

            prepared.append(
                InventoryTransactionItem(
                    inventory_item_id=line.inventory_item_id,
                    unit_id=line.unit_id,
                    quantity=line.quantity,
                    conversion_factor=item_unit.conversion_factor,
                    unit_price=unit_price,
                    original_transaction_item_id=line.original_transaction_item_id,
                )
            )
        return prepared

    async def _transaction_response(
        self,
        db: AsyncSession,
        transaction: InventoryTransaction,
    ) -> InventoryTransactionResponse:
        items = await self.repository.get_transaction_items(
            db, transaction.inventory_transaction_id
        )
        payments = await self.repository.get_payments(
            db, transaction.inventory_transaction_id
        )
        total: Decimal | None
        if any(item.line_total is None for item in items):
            total = None
        else:
            total = sum((item.line_total or Decimal("0")) for item in items)
        paid_total = sum((payment.amount for payment in payments), Decimal("0"))
        return InventoryTransactionResponse(
            inventory_transaction_id=transaction.inventory_transaction_id,
            transaction_type=transaction.transaction_type,
            transaction_date=transaction.transaction_date,
            reference_number=transaction.reference_number,
            notes=transaction.notes,
            status=transaction.status,
            created_at=transaction.created_at,
            posted_at=transaction.posted_at,
            items=[
                TransactionLineResponse(
                    transaction_item_id=item.transaction_item_id,
                    inventory_item_id=item.inventory_item_id,
                    unit_id=item.unit_id,
                    quantity=item.quantity,
                    conversion_factor=item.conversion_factor,
                    stock_quantity=item.stock_quantity or Decimal("0"),
                    unit_price=item.unit_price,
                    line_total=item.line_total,
                    original_transaction_item_id=item.original_transaction_item_id,
                )
                for item in items
            ],
            payments=[
                TransactionPaymentResponse.model_validate(payment)
                for payment in payments
            ],
            total=total,
            paid_total=paid_total,
            balance_due=(total - paid_total) if total is not None else None,
        )

    async def create_transaction(
        self,
        db: AsyncSession,
        data: InventoryTransactionCreate,
    ) -> InventoryTransactionResponse:
        transaction = InventoryTransaction(
            transaction_type=data.transaction_type,
            reference_number=data.reference_number,
            notes=data.notes,
            status="DRAFT",
        )
        db.add(transaction)
        await db.flush()

        lines = await self._prepare_lines(db, data.transaction_type, data.items)
        for line in lines:
            line.inventory_transaction_id = transaction.inventory_transaction_id
        db.add_all(lines)
        await db.flush()
        for line in lines:
            await db.refresh(line)
        await db.refresh(transaction)
        return await self._transaction_response(db, transaction)

    async def list_transactions(
        self,
        db: AsyncSession,
        transaction_type: str | None = None,
        status: str | None = None,
    ) -> list[InventoryTransactionResponse]:
        transactions = await self.repository.get_transactions(
            db, transaction_type=transaction_type, status=status
        )
        return [
            await self._transaction_response(db, transaction)
            for transaction in transactions
        ]

    async def get_transaction(
        self,
        db: AsyncSession,
        inventory_transaction_id: uuid.UUID,
    ) -> InventoryTransactionResponse | None:
        transaction = await self.repository.get_transaction(
            db, inventory_transaction_id
        )
        if transaction is None:
            return None
        return await self._transaction_response(db, transaction)

    async def update_draft(
        self,
        db: AsyncSession,
        inventory_transaction_id: uuid.UUID,
        data: InventoryTransactionUpdate,
    ) -> InventoryTransactionResponse:
        transaction = await self.repository.get_transaction(
            db, inventory_transaction_id, for_update=True
        )
        if transaction is None:
            raise InventoryError(404, "Transaction not found")
        if transaction.status != "DRAFT":
            raise InventoryError(409, "Only draft transactions can be edited")

        fields = data.model_fields_set
        if "reference_number" in fields:
            transaction.reference_number = data.reference_number
        if "notes" in fields:
            transaction.notes = data.notes

        if "items" in fields and data.items is not None:
            new_lines = await self._prepare_lines(
                db, transaction.transaction_type, data.items
            )
            old_lines = await self.repository.get_transaction_items(
                db, inventory_transaction_id
            )
            for old_line in old_lines:
                await db.delete(old_line)
            await db.flush()
            for line in new_lines:
                line.inventory_transaction_id = inventory_transaction_id
            db.add_all(new_lines)
            await db.flush()
            for line in new_lines:
                await db.refresh(line)

        await db.flush()
        await db.refresh(transaction)
        return await self._transaction_response(db, transaction)

    async def post_transaction(
        self,
        db: AsyncSession,
        inventory_transaction_id: uuid.UUID,
    ) -> InventoryTransactionResponse:
        transaction = await self.repository.get_transaction(
            db, inventory_transaction_id, for_update=True
        )
        if transaction is None:
            raise InventoryError(404, "Transaction not found")
        if transaction.status != "DRAFT":
            raise InventoryError(409, "Only draft transactions can be posted")

        lines = await self.repository.get_transaction_items(
            db, inventory_transaction_id
        )
        if not lines:
            raise InventoryError(409, "A transaction must contain at least one line")

        item_ids = sorted({line.inventory_item_id for line in lines}, key=str)
        locked_items = await db.execute(
            select(InventoryItem)
            .where(InventoryItem.inventory_item_id.in_(item_ids))
            .order_by(InventoryItem.inventory_item_id)
            .with_for_update()
        )
        item_map = {
            item.inventory_item_id: item
            for item in locked_items.scalars().all()
        }
        if len(item_map) != len(item_ids):
            raise InventoryError(404, "An inventory item was not found")
        if any(not item.is_active for item in item_map.values()):
            raise InventoryError(409, "Inactive inventory items cannot be posted")
        for item in item_map.values():
            await self._validate_item_owner_active(db, item)

        outgoing_by_item: dict[uuid.UUID, Decimal] = {}
        outgoing_types = {"SALE", "SUPPLIER_RETURN", "ADJUSTMENT_OUT"}
        for line in lines:
            item_unit = await self.repository.get_item_unit(
                db,
                line.inventory_item_id,
                line.unit_id,
                active_only=True,
                for_update=True,
            )
            if item_unit is None:
                raise InventoryError(409, "A transaction unit is no longer active")
            if transaction.transaction_type in {"RECEIPT", "SUPPLIER_RETURN"} and not item_unit.can_purchase:
                raise InventoryError(409, "A transaction unit is no longer enabled for purchasing")
            if transaction.transaction_type in {"SALE", "CUSTOMER_RETURN"} and not item_unit.can_sell:
                raise InventoryError(409, "A transaction unit is no longer enabled for selling")
            if transaction.transaction_type in outgoing_types:
                outgoing_by_item[line.inventory_item_id] = (
                    outgoing_by_item.get(line.inventory_item_id, Decimal("0"))
                    + (line.stock_quantity or Decimal("0"))
                )

        for item_id, quantity in outgoing_by_item.items():
            balance = await self.repository.get_stock(db, item_id)
            available = balance.current_stock if balance is not None else Decimal("0")
            if quantity > available:
                raise InventoryError(
                    409,
                    f"Insufficient stock for inventory item {item_id}",
                )

        return_lines = [
            line for line in lines if line.original_transaction_item_id is not None
        ]
        if return_lines:
            source_ids = sorted(
                {line.original_transaction_item_id for line in return_lines},
                key=str,
            )
            locked_sources = await db.execute(
                select(InventoryTransactionItem)
                .where(InventoryTransactionItem.transaction_item_id.in_(source_ids))
                .order_by(InventoryTransactionItem.transaction_item_id)
                .with_for_update()
            )
            source_map = {
                line.transaction_item_id: line
                for line in locked_sources.scalars().all()
            }
            returned_result = await db.execute(
                select(
                    InventoryTransactionItem.original_transaction_item_id,
                    func.coalesce(func.sum(InventoryTransactionItem.stock_quantity), 0),
                )
                .join(
                    InventoryTransaction,
                    InventoryTransaction.inventory_transaction_id
                    == InventoryTransactionItem.inventory_transaction_id,
                )
                .where(
                    InventoryTransactionItem.original_transaction_item_id.in_(source_ids),
                    InventoryTransaction.status == "POSTED",
                )
                .group_by(InventoryTransactionItem.original_transaction_item_id)
            )
            already_returned = {
                source_id: quantity for source_id, quantity in returned_result.all()
            }
            this_return: dict[uuid.UUID, Decimal] = {}
            for line in return_lines:
                source_id = line.original_transaction_item_id
                this_return[source_id] = (
                    this_return.get(source_id, Decimal("0"))
                    + (line.stock_quantity or Decimal("0"))
                )
            for source_id, quantity in this_return.items():
                source = source_map.get(source_id)
                if source is None:
                    raise InventoryError(404, "Original transaction line not found")
                eligible = source.stock_quantity or Decimal("0")
                used = already_returned.get(source_id, Decimal("0"))
                if used + quantity > eligible:
                    raise InventoryError(
                        409,
                        "Return quantity exceeds the remaining quantity on the original line",
                    )

        transaction.status = "POSTED"
        transaction.posted_at = datetime.now(timezone.utc)
        await db.flush()
        await db.refresh(transaction)
        return await self._transaction_response(db, transaction)

    async def add_payment(
        self,
        db: AsyncSession,
        inventory_transaction_id: uuid.UUID,
        data: TransactionPaymentCreate,
    ) -> TransactionPaymentResponse:
        transaction = await self.repository.get_transaction(
            db, inventory_transaction_id, for_update=True
        )
        if transaction is None:
            raise InventoryError(404, "Transaction not found")
        if transaction.status != "POSTED" or transaction.transaction_type != "SALE":
            raise InventoryError(409, "Payments can only be added to posted sales")

        lines = await self.repository.get_transaction_items(
            db, inventory_transaction_id
        )
        if not lines or any(line.line_total is None for line in lines):
            raise InventoryError(409, "A fully priced sale is required before payment")
        sale_total = sum((line.line_total or Decimal("0")) for line in lines)
        payments = await self.repository.get_payments(db, inventory_transaction_id)
        paid_total = sum((payment.amount for payment in payments), Decimal("0"))
        if paid_total + data.amount > sale_total:
            raise InventoryError(409, "Payment exceeds the remaining sale balance")

        payment = InventoryTransactionPayment(
            inventory_transaction_id=inventory_transaction_id,
            amount=data.amount,
            payment_method=data.payment_method,
            reference_number=data.reference_number,
            notes=data.notes,
        )
        db.add(payment)
        await db.flush()
        await db.refresh(payment)
        return TransactionPaymentResponse.model_validate(payment)
