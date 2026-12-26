import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.schemas.inventory import (
    InventoryItemActiveUpdate,
    InventoryItemCreate,
    InventoryItemResponse,
    InventoryItemUnitInput,
    InventoryItemUnitResponse,
    InventoryItemUnitUpdate,
    InventoryTransactionCreate,
    InventoryTransactionResponse,
    InventoryTransactionUpdate,
    TransactionPaymentCreate,
    TransactionPaymentResponse,
)
from app.services.inventory import InventoryError, InventoryService


router = APIRouter(prefix="/inventory", tags=["Inventory"])
service = InventoryService()


def _raise_inventory_error(error: InventoryError) -> None:
    raise HTTPException(status_code=error.status_code, detail=error.detail)


@router.post("/items", response_model=InventoryItemResponse, status_code=201)
async def create_inventory_item(
    data: InventoryItemCreate,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.create_item(db, data)
        await db.commit()
        return result
    except InventoryError as error:
        await db.rollback()
        _raise_inventory_error(error)
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "An inventory item already exists for this product or variant")
    except Exception:
        await db.rollback()
        raise


@router.get("/items", response_model=list[InventoryItemResponse])
async def list_inventory_items(
    include_inactive: bool = False,
    db: AsyncSession = Depends(get_db),
):
    return await service.list_items(db, include_inactive=include_inactive)


@router.get("/items/{inventory_item_id}", response_model=InventoryItemResponse)
async def get_inventory_item(
    inventory_item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    result = await service.get_item(db, inventory_item_id)
    if result is None:
        raise HTTPException(404, "Inventory item not found")
    return result


@router.patch("/items/{inventory_item_id}/status", response_model=InventoryItemResponse)
async def set_inventory_item_status(
    inventory_item_id: uuid.UUID,
    data: InventoryItemActiveUpdate,
    db: AsyncSession = Depends(get_db),
):
    result = await service.set_item_active(db, inventory_item_id, data.is_active)
    if result is None:
        raise HTTPException(404, "Inventory item not found")
    await db.commit()
    return result


@router.post(
    "/items/{inventory_item_id}/units",
    response_model=InventoryItemUnitResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_inventory_item_unit(
    inventory_item_id: uuid.UUID,
    data: InventoryItemUnitInput,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.add_item_unit(db, inventory_item_id, data)
        await db.commit()
        return result
    except InventoryError as error:
        await db.rollback()
        _raise_inventory_error(error)
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "This unit is already configured for the inventory item")
    except Exception:
        await db.rollback()
        raise


@router.patch(
    "/items/{inventory_item_id}/units/{inventory_item_unit_id}",
    response_model=InventoryItemUnitResponse,
)
async def update_inventory_item_unit(
    inventory_item_id: uuid.UUID,
    inventory_item_unit_id: uuid.UUID,
    data: InventoryItemUnitUpdate,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.update_item_unit(
            db, inventory_item_id, inventory_item_unit_id, data
        )
        if result is None:
            raise HTTPException(404, "Inventory item unit not found")
        await db.commit()
        return result
    except InventoryError as error:
        await db.rollback()
        _raise_inventory_error(error)
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "The inventory item unit violates an inventory rule")
    except Exception:
        await db.rollback()
        raise


@router.post(
    "/transactions",
    response_model=InventoryTransactionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_inventory_transaction(
    data: InventoryTransactionCreate,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.create_transaction(db, data)
        await db.commit()
        return result
    except InventoryError as error:
        await db.rollback()
        _raise_inventory_error(error)
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "The transaction contains an invalid inventory item or unit")
    except Exception:
        await db.rollback()
        raise


@router.get("/transactions", response_model=list[InventoryTransactionResponse])
async def list_inventory_transactions(
    transaction_type: str | None = Query(default=None),
    transaction_status: str | None = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
):
    return await service.list_transactions(db, transaction_type, transaction_status)


@router.get(
    "/transactions/{inventory_transaction_id}",
    response_model=InventoryTransactionResponse,
)
async def get_inventory_transaction(
    inventory_transaction_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    result = await service.get_transaction(db, inventory_transaction_id)
    if result is None:
        raise HTTPException(404, "Transaction not found")
    return result


@router.patch(
    "/transactions/{inventory_transaction_id}",
    response_model=InventoryTransactionResponse,
)
async def update_inventory_transaction(
    inventory_transaction_id: uuid.UUID,
    data: InventoryTransactionUpdate,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.update_draft(db, inventory_transaction_id, data)
        await db.commit()
        return result
    except InventoryError as error:
        await db.rollback()
        _raise_inventory_error(error)
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "The transaction contains an invalid inventory item or unit")
    except Exception:
        await db.rollback()
        raise


@router.post(
    "/transactions/{inventory_transaction_id}/post",
    response_model=InventoryTransactionResponse,
)
async def post_inventory_transaction(
    inventory_transaction_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.post_transaction(db, inventory_transaction_id)
        await db.commit()
        return result
    except InventoryError as error:
        await db.rollback()
        _raise_inventory_error(error)
    except Exception:
        await db.rollback()
        raise


@router.post(
    "/transactions/{inventory_transaction_id}/payments",
    response_model=TransactionPaymentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_inventory_transaction_payment(
    inventory_transaction_id: uuid.UUID,
    data: TransactionPaymentCreate,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.add_payment(db, inventory_transaction_id, data)
        await db.commit()
        return result
    except InventoryError as error:
        await db.rollback()
        _raise_inventory_error(error)
    except Exception:
        await db.rollback()
        raise
