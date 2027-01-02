import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory import (
    InventoryItem,
    InventoryItemUnit,
    InventoryStockBalance,
    InventoryTransaction,
    InventoryTransactionItem,
    InventoryTransactionPayment,
)


class InventoryRepository:
    async def get_item(
        self,
        db: AsyncSession,
        inventory_item_id: uuid.UUID,
        *,
        active_only: bool = False,
        for_update: bool = False,
    ) -> InventoryItem | None:
        query = select(InventoryItem).where(
            InventoryItem.inventory_item_id == inventory_item_id
        )
        if active_only:
            query = query.where(InventoryItem.is_active.is_(True))
        if for_update:
            query = query.with_for_update(key_share=True)
        result = await db.execute(query)
        return result.scalar_one_or_none()

    async def get_items(
        self,
        db: AsyncSession,
        *,
        active_only: bool = True,
    ) -> list[InventoryItem]:
        query = select(InventoryItem).order_by(InventoryItem.created_at.desc())
        if active_only:
            query = query.where(InventoryItem.is_active.is_(True))
        result = await db.execute(query)
        return list(result.scalars().all())

    async def get_item_unit(
        self,
        db: AsyncSession,
        inventory_item_id: uuid.UUID,
        unit_id: uuid.UUID,
        *,
        active_only: bool = False,
        for_update: bool = False,
    ) -> InventoryItemUnit | None:
        query = select(InventoryItemUnit).where(
            InventoryItemUnit.inventory_item_id == inventory_item_id,
            InventoryItemUnit.unit_id == unit_id,
        )
        if active_only:
            query = query.where(InventoryItemUnit.is_active.is_(True))
        if for_update:
            query = query.with_for_update(key_share=True)
        result = await db.execute(query)
        return result.scalar_one_or_none()

    async def get_item_units(
        self,
        db: AsyncSession,
        inventory_item_id: uuid.UUID,
        *,
        active_only: bool = False,
    ) -> list[InventoryItemUnit]:
        query = (
            select(InventoryItemUnit)
            .where(InventoryItemUnit.inventory_item_id == inventory_item_id)
            .order_by(InventoryItemUnit.created_at)
        )
        if active_only:
            query = query.where(InventoryItemUnit.is_active.is_(True))
        result = await db.execute(query)
        return list(result.scalars().all())

    async def get_stock(
        self,
        db: AsyncSession,
        inventory_item_id: uuid.UUID,
    ):
        result = await db.execute(
            select(InventoryStockBalance).where(
                InventoryStockBalance.inventory_item_id == inventory_item_id
            )
        )
        return result.scalar_one_or_none()

    async def get_transaction(
        self,
        db: AsyncSession,
        inventory_transaction_id: uuid.UUID,
        *,
        for_update: bool = False,
    ) -> InventoryTransaction | None:
        query = select(InventoryTransaction).where(
            InventoryTransaction.inventory_transaction_id == inventory_transaction_id
        )
        if for_update:
            query = query.with_for_update(key_share=True)
        result = await db.execute(query)
        return result.scalar_one_or_none()

    async def get_transactions(
        self,
        db: AsyncSession,
        *,
        transaction_type: str | None = None,
        status: str | None = None,
        limit: int = 100,
        offset: int = 0,
        sales_only: bool = False,
    ) -> list[InventoryTransaction]:
        query = select(InventoryTransaction).order_by(
            InventoryTransaction.created_at.desc(),
            InventoryTransaction.inventory_transaction_id.desc(),
        )
        if sales_only:
            query = query.where(
                InventoryTransaction.transaction_type.in_(("SALE", "CUSTOMER_RETURN"))
            )
        if transaction_type:
            query = query.where(
                InventoryTransaction.transaction_type == transaction_type
            )
        if status:
            query = query.where(InventoryTransaction.status == status)
        result = await db.execute(query.offset(offset).limit(limit))
        return list(result.scalars().all())

    async def get_transaction_items(
        self,
        db: AsyncSession,
        inventory_transaction_id: uuid.UUID,
    ) -> list[InventoryTransactionItem]:
        result = await db.execute(
            select(InventoryTransactionItem)
            .where(
                InventoryTransactionItem.inventory_transaction_id
                == inventory_transaction_id
            )
            .order_by(InventoryTransactionItem.created_at)
        )
        return list(result.scalars().all())

    async def get_payments(
        self,
        db: AsyncSession,
        inventory_transaction_id: uuid.UUID,
    ) -> list[InventoryTransactionPayment]:
        result = await db.execute(
            select(InventoryTransactionPayment)
            .where(
                InventoryTransactionPayment.inventory_transaction_id
                == inventory_transaction_id
            )
            .order_by(InventoryTransactionPayment.payment_date)
        )
        return list(result.scalars().all())
