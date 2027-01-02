import uuid
from collections import defaultdict
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal, localcontext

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
    InventoryItemUnitUpdate,
    InventoryTransactionCreate,
    InventoryTransactionResponse,
    InventoryTransactionUpdate,
    TransactionLineInput,
    TransactionLineResponse,
    TransactionPaymentCreate,
    TransactionPaymentResponse,
)
from app.services.catalog_guard import reject_if
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession


class InventoryError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def validate_reason(kind, notes):
    if kind.startswith("ADJUSTMENT_") and not (notes or "").strip():
        raise InventoryError(422, "Explain the stock adjustment in Notes")


def stock_quantity(quantity, factor):
    with localcontext() as ctx:
        ctx.prec = 60
        movement = quantity * factor
        if (
            movement <= 0
            or movement >= 10**14
            or movement != movement.quantize(Decimal("0.000001"))
        ):
            raise InventoryError(
                422, "Stock movement must fit 14 whole and 6 fractional digits"
            )
        return movement


def prorate(amount, part, whole):
    with localcontext() as ctx:
        ctx.prec = 70
        return (amount * part / whole).quantize(
            Decimal("0.000001"), rounding=ROUND_HALF_UP
        )


class InventoryService:
    def __init__(self):
        self.repository = InventoryRepository()
        self.product_repository = ProductRepository()

    async def _active_unit(self, db: AsyncSession, unit_id: uuid.UUID):
        result = await db.execute(
            select(MeasurementUnit).where(
                MeasurementUnit.unit_id == unit_id,
                MeasurementUnit.is_active.is_(True),
                MeasurementUnit.category_id.is_not(None),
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
            await reject_if(
                db,
                "select not exists(select from variant_attributes where variant=:id)",
                "Complete this variant in Products before recording stock movements.",
                id=item.product_variant_id,
            )
            result = await db.execute(
                select(ProductVariant.product_id).where(
                    ProductVariant.product_variant_id == item.product_variant_id
                )
            )
            product_id = result.scalar_one_or_none()
        if product_id is None:
            raise InventoryError(404, "Inventory item owner not found")
        if await self.product_repository.get_by_id(db, product_id) is None:
            raise InventoryError(
                409, "Inactive products cannot have inventory transactions"
            )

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
        if data.product_id:
            await reject_if(
                db,
                "select exists(select from product_variants where product_id=:id)",
                "Choose a specific variant for this product.",
                id=data.product_id,
            )
        else:
            await reject_if(
                db,
                "select not exists(select from variant_attributes where variant=:id)",
                "Complete the variant attributes before adding inventory.",
                id=data.product_variant_id,
            )
        stock_unit = await self._active_unit(db, data.stock_unit_id)
        if stock_unit is None:
            raise InventoryError(404, "Active stock measurement unit not found")
        for unit in data.units:
            measure_unit = await self._active_unit(db, unit.unit_id)
            if measure_unit is None:
                raise InventoryError(404, "An active measurement unit was not found")
            if measure_unit.category_id != stock_unit.category_id:
                raise InventoryError(
                    409,
                    "Inventory units must use the stock unit's measurement category",
                )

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
        await db.refresh(item, with_for_update=True)
        if is_active:
            await self._validate_item_owner_active(db, item)
            if not await self._active_unit(
                db, item.stock_unit_id
            ) or not await self.repository.get_item_unit(
                db, inventory_item_id, item.stock_unit_id, active_only=True
            ):
                raise InventoryError(409, "Restore the primary stock unit first")
        elif await db.scalar(
            text("""
            select exists(select from inventory_stock_balances where inventory_item_id=:id and current_stock<>0)
              or exists(select from inventory_transaction_items join inventory_transactions using(inventory_transaction_id)
                        where inventory_item_id=:id and status='DRAFT')
        """),
            {"id": inventory_item_id},
        ):
            raise InventoryError(
                409, "Clear stock and resolve drafts before deactivating inventory"
            )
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
        item = await self.repository.get_item(db, inventory_item_id, active_only=True)
        if item is None:
            raise InventoryError(404, "Active inventory item not found")
        if await self._active_unit(db, data.unit_id) is None:
            raise InventoryError(404, "Active measurement unit not found")
        stock_unit = await self._active_unit(db, item.stock_unit_id)
        new_unit = await self._active_unit(db, data.unit_id)
        if (
            stock_unit is None
            or new_unit is None
            or stock_unit.category_id != new_unit.category_id
        ):
            raise InventoryError(
                409, "Inventory units must use the stock unit's measurement category"
            )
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

        if data.is_active and not await self._active_unit(db, unit.unit_id):
            raise InventoryError(409, "The measurement unit is inactive")
        fields = data.model_fields_set
        item = await self.repository.get_item(db, inventory_item_id)
        if item is not None and unit.unit_id == item.stock_unit_id:
            if data.is_active is False:
                raise InventoryError(409, "The primary stock unit must stay active")
            if "conversion_factor" in fields and data.conversion_factor != Decimal("1"):
                raise InventoryError(
                    409, "The stock unit conversion factor must remain 1"
                )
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
            if item_unit is None or not await self._active_unit(db, line.unit_id):
                raise InventoryError(
                    409, "The unit is not active for this inventory item"
                )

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

            if expected_source_type is None and line.original_transaction_item_id:
                raise InventoryError(422, "Only returns can link to an original line")
            movement = stock_quantity(line.quantity, item_unit.conversion_factor)
            source = None
            if expected_source_type is not None:
                if line.original_transaction_item_id is None:
                    raise InventoryError(
                        422, "Return lines must reference an original line"
                    )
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
                    raise InventoryError(
                        409, "Returns must reference a posted transaction"
                    )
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
            return_value = None
            if source is not None:
                if unit_price is not None:
                    raise InventoryError(
                        422, "Return prices come from the original document"
                    )
                if source.unit_price is not None:
                    unit_price = prorate(
                        source.unit_price,
                        item_unit.conversion_factor,
                        source.conversion_factor,
                    )
                    return_value = prorate(
                        source.line_total, movement, source.stock_quantity
                    )
            elif unit_price is None:
                unit_price = current_price
            if unit_price is not None and (
                unit_price >= 10**14 or unit_price * line.quantity >= 10**24
            ):
                raise InventoryError(
                    422, "Price or line total exceeds supported precision"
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
                    return_value=return_value,
                    original_transaction_item_id=line.original_transaction_item_id,
                )
            )
        return prepared

    async def _transaction_response(
        self,
        db: AsyncSession,
        transaction: InventoryTransaction,
    ) -> InventoryTransactionResponse:
        return (await self._responses(db, [transaction]))[0]

    async def _responses(self, db, transactions):
        """Fetch each page with a fixed number of queries, including linked credits."""
        if not transactions:
            return []
        ids = [t.inventory_transaction_id for t in transactions]
        corrections = dict(
            (
                await db.execute(
                    select(
                        InventoryTransaction.reverses_id,
                        InventoryTransaction.inventory_transaction_id,
                    ).where(
                        InventoryTransaction.reverses_id.in_(ids),
                        InventoryTransaction.status == "POSTED",
                    )
                )
            ).all()
        )
        by_transaction = defaultdict(list)
        payments = defaultdict(list)
        lines = await db.scalars(
            select(InventoryTransactionItem)
            .where(InventoryTransactionItem.inventory_transaction_id.in_(ids))
            .order_by(
                InventoryTransactionItem.created_at,
                InventoryTransactionItem.transaction_item_id,
            )
        )
        for line in lines:
            by_transaction[line.inventory_transaction_id].append(line)
        for payment in await db.scalars(
            select(InventoryTransactionPayment)
            .where(InventoryTransactionPayment.inventory_transaction_id.in_(ids))
            .order_by(InventoryTransactionPayment.payment_date)
        ):
            payments[payment.inventory_transaction_id].append(payment)
        returned = await db.execute(
            text("""
            select s.transaction_item_id, sum(r.stock_quantity) qty,
                coalesce(sum(r.line_total) filter(where t.transaction_type='CUSTOMER_RETURN'),0) credit
              from inventory_transaction_items r join inventory_transactions t using(inventory_transaction_id)
              join inventory_transaction_items s on s.transaction_item_id=r.original_transaction_item_id
             where s.inventory_transaction_id=any(cast(:ids as uuid[])) and t.status='POSTED'
               and t.transaction_type in ('CUSTOMER_RETURN','SUPPLIER_RETURN')
             group by s.transaction_item_id
        """),
            {"ids": ids},
        )
        totals = {row.transaction_item_id: (row.qty, row.credit) for row in returned}
        return [
            self._serialize(
                t,
                by_transaction[t.inventory_transaction_id],
                payments[t.inventory_transaction_id],
                totals,
                corrections.get(t.inventory_transaction_id),
            )
            for t in transactions
        ]

    @staticmethod
    def _serialize(transaction, items, payments, totals, reversed_by_id):
        total: Decimal | None
        if any(item.line_total is None for item in items):
            total = None
        else:
            total = sum((item.line_total or Decimal("0")) for item in items)
        paid_total = sum((payment.amount for payment in payments), Decimal("0"))
        credit = sum(
            (totals.get(item.transaction_item_id, (0, 0))[1] for item in items),
            Decimal(0),
        )
        due = (
            total - paid_total - credit
            if total is not None
            and transaction.transaction_type == "SALE"
            and transaction.status == "POSTED"
            else None
        )
        return InventoryTransactionResponse(
            created_by=transaction.created_by,
            posted_by=transaction.posted_by,
            cancelled_at=transaction.cancelled_at,
            cancelled_by=transaction.cancelled_by,
            reverses_id=transaction.reverses_id,
            reversed_by_id=reversed_by_id,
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
                    returnable_stock=(
                        item.stock_quantity
                        - totals.get(item.transaction_item_id, (0, 0))[0]
                        if transaction.transaction_type in {"SALE", "RECEIPT"}
                        and transaction.status == "POSTED"
                        else None
                    ),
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
            balance_due=max(due, Decimal(0)) if due is not None else None,
            credit_total=credit,
            refund_due=max(-(due or Decimal(0)), Decimal(0)),
        )

    async def _credit(self, db, sale_id):
        return await db.scalar(
            text("""
            select coalesce(sum(r.line_total),0)
            from inventory_transaction_items r
            join inventory_transactions t using(inventory_transaction_id)
            join inventory_transaction_items s on s.transaction_item_id=r.original_transaction_item_id
            where s.inventory_transaction_id=:id and t.status='POSTED' and t.transaction_type='CUSTOMER_RETURN'
        """),
            {"id": sale_id},
        )

    async def create_transaction(
        self,
        db: AsyncSession,
        data: InventoryTransactionCreate,
    ) -> InventoryTransactionResponse:
        validate_reason(data.transaction_type, data.notes)
        transaction = InventoryTransaction(
            created_by=db.info.get("actor"),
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
        limit: int = 100,
        offset: int = 0,
        *,
        sales_only: bool = False,
    ) -> list[InventoryTransactionResponse]:
        transactions = await self.repository.get_transactions(
            db,
            transaction_type=transaction_type,
            status=status,
            limit=limit,
            offset=offset,
            sales_only=sales_only,
        )
        return await self._responses(db, transactions)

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

        validate_reason(transaction.transaction_type, transaction.notes)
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

    async def reverse(self, db, source_id, reason):
        # Lock only the correction key here. post_transaction takes stock and
        # original-document locks in the same order as a normal partial return.
        await db.execute(
            text(
                "select pg_advisory_xact_lock(hashtextextended(cast(:source as uuid)::text,1))"
            ),
            {"source": source_id},
        )
        source = await self.repository.get_transaction(db, source_id)
        if source is None:
            raise InventoryError(404, "Original document not found")
        opposites = {
            "SALE": "CUSTOMER_RETURN",
            "RECEIPT": "SUPPLIER_RETURN",
            "ADJUSTMENT_IN": "ADJUSTMENT_OUT",
            "ADJUSTMENT_OUT": "ADJUSTMENT_IN",
        }
        if (
            source.status != "POSTED"
            or source.reverses_id
            or source.transaction_type not in opposites
        ):
            raise InventoryError(
                409,
                "Only original posted sales, receipts and adjustments can be reversed",
            )
        if await db.scalar(
            select(InventoryTransaction.inventory_transaction_id).where(
                InventoryTransaction.reverses_id == source_id
            )
        ):
            raise InventoryError(409, "A correction already exists for this document")
        originals = await self.repository.get_transaction_items(db, source_id)
        link_lines = source.transaction_type in {"SALE", "RECEIPT"}
        reverse = InventoryTransaction(
            transaction_type=opposites[source.transaction_type],
            status="DRAFT",
            created_by=db.info["actor"],
            notes=reason,
            reverses_id=source_id,
            reference_number=f"REV-{source_id}",
        )
        db.add(reverse)
        await db.flush()
        for line in originals:
            db.add(
                InventoryTransactionItem(
                    inventory_transaction_id=reverse.inventory_transaction_id,
                    inventory_item_id=line.inventory_item_id,
                    unit_id=line.unit_id,
                    quantity=line.quantity,
                    conversion_factor=line.conversion_factor,
                    unit_price=line.unit_price,
                    original_transaction_item_id=line.transaction_item_id
                    if link_lines
                    else None,
                )
            )
        await db.flush()
        return await self.post_transaction(db, reverse.inventory_transaction_id)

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

        validate_reason(transaction.transaction_type, transaction.notes)
        is_return = transaction.transaction_type in {
            "CUSTOMER_RETURN",
            "SUPPLIER_RETURN",
        }
        for line in lines:
            if bool(line.original_transaction_item_id) != is_return:
                raise InventoryError(422, "Invalid return reference")
            stock_quantity(line.quantity, line.conversion_factor)
        item_ids = sorted({line.inventory_item_id for line in lines}, key=str)
        # FOR NO KEY UPDATE serializes stock checks and is compatible with
        # foreign-key KEY SHARE locks taken by simultaneous inserts.
        locked_items = await db.execute(
            select(InventoryItem)
            .where(InventoryItem.inventory_item_id.in_(item_ids))
            .order_by(InventoryItem.inventory_item_id)
            .with_for_update(key_share=True)
        )
        item_map = {
            item.inventory_item_id: item for item in locked_items.scalars().all()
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
            if item_unit is None or not await self._active_unit(db, line.unit_id):
                raise InventoryError(409, "A transaction unit is no longer active")
            if (
                transaction.transaction_type in {"RECEIPT", "SUPPLIER_RETURN"}
                and not item_unit.can_purchase
            ):
                raise InventoryError(
                    409, "A transaction unit is no longer enabled for purchasing"
                )
            if (
                transaction.transaction_type in {"SALE", "CUSTOMER_RETURN"}
                and not item_unit.can_sell
            ):
                raise InventoryError(
                    409, "A transaction unit is no longer enabled for selling"
                )
            if transaction.transaction_type in outgoing_types:
                outgoing_by_item[line.inventory_item_id] = outgoing_by_item.get(
                    line.inventory_item_id, Decimal("0")
                ) + (line.stock_quantity or Decimal("0"))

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
                .with_for_update(key_share=True)
            )
            source_map = {
                line.transaction_item_id: line
                for line in locked_sources.scalars().all()
            }
            # Lock original headers in a stable order, sharing the same lock as payments.
            originals = (
                await db.scalars(
                    select(InventoryTransaction)
                    .where(
                        InventoryTransaction.inventory_transaction_id.in_(
                            {s.inventory_transaction_id for s in source_map.values()}
                        )
                    )
                    .order_by(InventoryTransaction.inventory_transaction_id)
                    .with_for_update(key_share=True)
                )
            ).all()
            expected = (
                "SALE"
                if transaction.transaction_type == "CUSTOMER_RETURN"
                else "RECEIPT"
            )
            if any(
                t.transaction_type != expected or t.status != "POSTED"
                for t in originals
            ):
                raise InventoryError(409, "Return source is no longer eligible")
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
                    InventoryTransactionItem.original_transaction_item_id.in_(
                        source_ids
                    ),
                    InventoryTransaction.status == "POSTED",
                    InventoryTransaction.transaction_type
                    == transaction.transaction_type,
                )
                .group_by(InventoryTransactionItem.original_transaction_item_id)
            )
            already_returned = {
                source_id: quantity for source_id, quantity in returned_result.all()
            }
            this_return: dict[uuid.UUID, Decimal] = {}
            for line in return_lines:
                source_id = line.original_transaction_item_id
                this_return[source_id] = this_return.get(source_id, Decimal("0")) + (
                    line.stock_quantity or Decimal("0")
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

            for line in sorted(return_lines, key=lambda row: row.transaction_item_id):
                source = source_map[line.original_transaction_item_id]
                if source.inventory_item_id != line.inventory_item_id:
                    raise InventoryError(409, "Return item does not match its source")
                used = already_returned.get(source.transaction_item_id, Decimal(0))
                if source.line_total is not None:
                    line.unit_price = prorate(
                        source.unit_price,
                        line.conversion_factor,
                        source.conversion_factor,
                    )
                    line.return_value = prorate(
                        source.line_total,
                        used + line.stock_quantity,
                        source.stock_quantity,
                    ) - prorate(source.line_total, used, source.stock_quantity)
                else:
                    line.unit_price = line.return_value = None
                already_returned[source.transaction_item_id] = (
                    used + line.stock_quantity
                )
            await db.flush()
            for line in return_lines:
                await db.refresh(line)

        transaction.posted_by = db.info.get("actor")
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
        if paid_total + data.amount > sale_total - await self._credit(
            db, inventory_transaction_id
        ):
            raise InventoryError(409, "Payment exceeds the remaining sale balance")

        payment = InventoryTransactionPayment(
            recorded_by=db.info.get("actor"),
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
