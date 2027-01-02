import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.inventory import InventoryTransactionPayment
from app.schemas.inventory import (
    CreateDraft,
    InventoryItemActiveUpdate,
    InventoryItemCreate,
    InventoryItemResponse,
    InventoryItemUnitInput,
    InventoryItemUnitResponse,
    InventoryItemUnitUpdate,
    InventoryTransactionResponse,
    InventoryTransactionUpdate,
    RecordPayment,
    ReverseTransaction,
    SubmitTransaction,
    TransactionPaymentResponse,
)
from app.services.commands import remember, replay_id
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
        raise HTTPException(
            409, "An inventory item already exists for this product or variant"
        )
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
        raise HTTPException(
            409, "This unit is already configured for the inventory item"
        )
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
    data: CreateDraft,
    db: AsyncSession = Depends(get_db),
):
    # Older checkout clients must fail before any stock is moved if they
    # cannot supply a request key for the new payment contract.
    return await submit(SubmitTransaction(**data.model_dump(), post=False), db)


@router.post("/submit", response_model=InventoryTransactionResponse, status_code=201)
async def submit(data: SubmitTransaction, db: AsyncSession = Depends(get_db)):
    previous = await replay_id(db, data, "submit")
    if previous:
        return await service.get_transaction(db, previous)
    result = await service.create_transaction(db, data)
    key = result.inventory_transaction_id
    if data.post:
        result = await service.post_transaction(db, key)
        if data.initial_payment:
            await service.add_payment(db, key, data.initial_payment)
            result = await service.get_transaction(db, key)
    await remember(db, data, "submit", key)
    await db.commit()
    return result


@router.delete("/transactions/{inventory_transaction_id}", status_code=204)
async def cancel(
    inventory_transaction_id: uuid.UUID, db: AsyncSession = Depends(get_db)
):
    tx = await service.repository.get_transaction(
        db, inventory_transaction_id, for_update=True
    )
    if tx is None:
        raise HTTPException(404, "Transaction not found")
    if tx.status != "DRAFT":
        raise HTTPException(409, "Only drafts can be cancelled")
    tx.status = "VOID"
    tx.cancelled_at = datetime.now(timezone.utc)
    tx.cancelled_by = db.info["actor"]
    await db.commit()


@router.post(
    "/transactions/{inventory_transaction_id}/reverse",
    response_model=InventoryTransactionResponse,
    status_code=201,
)
async def reverse_transaction(
    inventory_transaction_id: uuid.UUID,
    data: ReverseTransaction,
    db: AsyncSession = Depends(get_db),
):
    resource = f"reverse:{inventory_transaction_id}"
    previous = await replay_id(db, data, resource)
    if previous:
        return await service.get_transaction(db, previous)
    result = await service.reverse(db, inventory_transaction_id, data.reason)
    await remember(db, data, resource, result.inventory_transaction_id)
    await db.commit()
    return result


@router.get("/summary")
async def summary(db: AsyncSession = Depends(get_db)):
    row = (
        (
            await db.execute(
                text("""
        with documents as (
          select t.inventory_transaction_id, t.transaction_type, coalesce(sum(i.line_total),0) amount
          from inventory_transactions t join inventory_transaction_items i using(inventory_transaction_id)
          where t.status='POSTED' group by t.inventory_transaction_id
        ), payments as (
          select inventory_transaction_id, sum(amount) paid
          from inventory_transaction_payments group by inventory_transaction_id
        ), credits as (
          select s.inventory_transaction_id, sum(r.line_total) credit
          from inventory_transaction_items r join inventory_transactions t using(inventory_transaction_id)
          join inventory_transaction_items s on s.transaction_item_id=r.original_transaction_item_id
          where t.status='POSTED' and t.transaction_type='CUSTOMER_RETURN'
          group by s.inventory_transaction_id
        ), balances as (
          select amount-coalesce(paid,0)-coalesce(credit,0) due from documents
          left join payments using(inventory_transaction_id)
          left join credits using(inventory_transaction_id)
          where transaction_type='SALE'
        )
        select count(*) posted,
          (select coalesce(sum(greatest(due,0)),0)::text from balances) receivable,
          (select coalesce(sum(greatest(-due,0)),0)::text from balances) refund_due,
          coalesce(sum(amount) filter(where transaction_type='SUPPLIER_RETURN'),0)::text supplier_returns,
          coalesce(sum(amount) filter(where transaction_type='SALE'),0)::text gross,
          coalesce(sum(amount) filter(where transaction_type='CUSTOMER_RETURN'),0)::text credits,
          coalesce(sum(case when transaction_type='SALE' then amount
                            when transaction_type='CUSTOMER_RETURN' then -amount else 0 end),0)::text net
        from documents
    """)
            )
        )
        .mappings()
        .one()
    )
    return dict(row)


@router.get("/transactions", response_model=list[InventoryTransactionResponse])
async def list_inventory_transactions(
    transaction_type: str | None = Query(default=None),
    transaction_status: str | None = Query(default=None, alias="status"),
    limit: int = Query(100, ge=1, le=250),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
):
    return await service.list_transactions(
        db, transaction_type, transaction_status, limit, offset
    )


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
        raise HTTPException(
            409, "The transaction contains an invalid inventory item or unit"
        )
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
    data: RecordPayment,
    db: AsyncSession = Depends(get_db),
):
    try:
        previous = await replay_id(db, data, inventory_transaction_id)
        if previous:
            return await db.get(InventoryTransactionPayment, previous)
        result = await service.add_payment(db, inventory_transaction_id, data)
        await remember(db, data, inventory_transaction_id, result.payment_id)
        await db.commit()
        return result
    except InventoryError as error:
        await db.rollback()
        _raise_inventory_error(error)
    except Exception:
        await db.rollback()
        raise


@router.get("/variant-labels")
async def variant_labels(db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        text("""
        select v.product_id,v.product_variant_id,
               string_agg(a.name||' '||va.value,' · ' order by a.name) as label
          from product_variants v join products p using(product_id)
          left join variant_attributes va on va.variant=v.product_variant_id
          left join attributes a on a.attribute_id=va.attribute
         where p.is_active group by v.product_variant_id
    """)
    )
    return [dict(row) for row in result.mappings()]


@router.get("/readiness")
async def inventory_readiness(db: AsyncSession = Depends(get_db)):
    """Manager-only read probe for the paired release. No test records are inserted."""
    row = (
        (
            await db.execute(
                text("""
        select to_regnamespace('hawinet_release') is not null as paused,
            to_regclass('public.inventory_commands') is not null and
            exists(select from pg_attribute where attrelid='public.inventory_transactions'::regclass
                and attname='reverses_id' and not attisdropped) and
            not exists(
              select from (values ('inventory_commands'),('inventory_transactions'),('inventory_transaction_items'),
                     ('inventory_transaction_payments')) as t(name)
              where to_regclass('public.'||name) is null
                or not has_table_privilege(current_user,to_regclass('public.'||name),'SELECT')
                or not has_table_privilege(current_user,to_regclass('public.'||name),'INSERT')
                or (name in ('inventory_transactions','inventory_transaction_items') and
                    not has_table_privilege(current_user,to_regclass('public.'||name),'UPDATE'))
                or (name='inventory_transaction_items' and
                    not has_table_privilege(current_user,to_regclass('public.'||name),'DELETE'))
                or row_security_active(to_regclass('public.'||name))
            ) and has_table_privilege(current_user,'public.inventory_stock_balances','SELECT') as compatible
    """)
            )
        )
        .mappings()
        .one()
    )
    if not row["compatible"]:
        raise HTTPException(503, "Database release or API permissions are incomplete")
    return {"schema": "20270102081750", "writes_paused": row["paused"]}
