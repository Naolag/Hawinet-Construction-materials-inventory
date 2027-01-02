"""Explicit worker capabilities. Manager routes continue to require a manager."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1 import inventory
from app.api.v1.workers import sales_db
from app.schemas.inventory import (
    InventoryTransactionResponse,
    InventoryTransactionUpdate,
    RecordPayment,
    ReverseTransaction,
    SubmitTransaction,
    TransactionPaymentResponse,
)

router = APIRouter(prefix="/sales", tags=["Worker sales"])
SalesSession = Annotated[AsyncSession, Depends(sales_db)]


class SaleSubmission(SubmitTransaction):
    transaction_type: Literal["SALE", "CUSTOMER_RETURN"]


async def sale_document(inventory_transaction_id: UUID, db: SalesSession):
    # A caller who knows a receipt ID still cannot read, edit, post or reverse it.
    exists = await db.scalar(
        text("""
        select 1 from inventory_transactions where inventory_transaction_id=:id
          and transaction_type in ('SALE','CUSTOMER_RETURN')
    """),
        {"id": inventory_transaction_id},
    )
    if not exists:
        raise HTTPException(404, "Sale or customer return not found.")
    return inventory_transaction_id


Document = Annotated[UUID, Depends(sale_document)]


@router.get("/catalog")
async def catalog(db: SalesSession):
    # Checkout remains restricted to sell-enabled units. The inventory view
    # exposes all configured units, including purchase prices.
    rows = await db.execute(
        text("""
        select i.inventory_item_id, i.stock_unit_id, p.product_id, p.name,
          i.product_variant_id, labels.label, s.current_stock::text as current_stock,
          i.is_active and p.is_active and (i.product_variant_id is null or labels.label is not null)
            and count(m.unit_id)>0 as is_active,
          coalesce(jsonb_agg(jsonb_build_object(
            'unit_id',u.unit_id,'name',m.name,'symbol',m.symbol,
            'purchase_price',u.purchase_price::text,'selling_price',u.selling_price::text,'can_sell',true,'is_active',true)
            order by m.name) filter (where m.unit_id is not null),'[]'::jsonb) as units,
          stock.name as stock_name, stock.symbol as stock_symbol
        from inventory_items i
        join inventory_stock_balances s using(inventory_item_id)
        left join product_variants v on v.product_variant_id=i.product_variant_id
        join products p on p.product_id=coalesce(i.product_id,v.product_id)
        join measurement_units stock on stock.unit_id=i.stock_unit_id
        left join lateral (
          select string_agg(a.name||' '||va.value,' · ' order by a.name) as label
          from variant_attributes va join attributes a on a.attribute_id=va.attribute
          where va.variant=i.product_variant_id
        ) labels on true
        left join inventory_item_units u on u.inventory_item_id=i.inventory_item_id and u.can_sell and u.is_active
        left join measurement_units m on m.unit_id=u.unit_id and m.is_active
        where exists (select from inventory_item_units su where su.inventory_item_id=i.inventory_item_id and su.can_sell)
           or exists (select from inventory_transaction_items l join inventory_transactions t using(inventory_transaction_id)
                      where l.inventory_item_id=i.inventory_item_id and t.transaction_type in ('SALE','CUSTOMER_RETURN'))
        group by i.inventory_item_id,p.product_id,labels.label,s.current_stock,stock.unit_id
        order by p.name,labels.label
    """)
    )
    return [dict(row) for row in rows.mappings()]


@router.get("/inventory")
async def inventory_status(db: SalesSession):
    """Read every configured stock item, including inactive and purchase-only units."""
    rows = await db.execute(
        text("""
        select i.inventory_item_id,p.product_id,p.name,p.brand,c.name as category,
          i.product_variant_id,labels.label,s.current_stock::text as current_stock,
          i.is_active as inventory_active,p.is_active as product_active,
          c.is_active as category_active,stock.is_active as stock_unit_active,
          stock.name as stock_name,stock.symbol as stock_symbol,
          coalesce(jsonb_agg(jsonb_build_object(
            'unit_id',m.unit_id,'name',m.name,'symbol',m.symbol,
            'conversion_factor',u.conversion_factor::text,
            'purchase_price',u.purchase_price::text,'selling_price',u.selling_price::text,
            'can_purchase',u.can_purchase,'can_sell',u.can_sell,
            'is_active',u.is_active,'unit_active',m.is_active)
            order by m.name) filter(where m.unit_id is not null),'[]'::jsonb) as units
        from inventory_items i
        join inventory_stock_balances s using(inventory_item_id)
        left join product_variants v on v.product_variant_id=i.product_variant_id
        join products p on p.product_id=coalesce(i.product_id,v.product_id)
        join categories c on c.category_id=p.category_id
        join measurement_units stock on stock.unit_id=i.stock_unit_id
        left join lateral (
          select string_agg(a.name||' '||va.value,' · ' order by a.name) as label
          from variant_attributes va join attributes a on a.attribute_id=va.attribute
          where va.variant=i.product_variant_id
        ) labels on true
        left join inventory_item_units u on u.inventory_item_id=i.inventory_item_id
        left join measurement_units m on m.unit_id=u.unit_id
        group by i.inventory_item_id,p.product_id,c.category_id,labels.label,s.current_stock,stock.unit_id
        order by p.name,p.brand,labels.label,i.inventory_item_id
    """)
    )
    return [dict(row) for row in rows.mappings()]


@router.get("/summary")
async def sales_summary(db: SalesSession):
    result = await inventory.summary(db)
    return {
        key: result[key]
        for key in ("gross", "credits", "net", "receivable", "refund_due")
    }


@router.get("/transactions", response_model=list[InventoryTransactionResponse])
async def history(
    db: SalesSession,
    limit: int = Query(100, ge=1, le=250),
    offset: int = Query(0, ge=0),
):
    return await inventory.service.list_transactions(
        db, limit=limit, offset=offset, sales_only=True
    )


@router.post("/submit", response_model=InventoryTransactionResponse, status_code=201)
async def submit(data: SaleSubmission, db: SalesSession):
    return await inventory.submit(data, db)


@router.get(
    "/transactions/{inventory_transaction_id}",
    response_model=InventoryTransactionResponse,
)
async def details(document: Document, db: SalesSession):
    return await inventory.get_inventory_transaction(document, db)


@router.patch(
    "/transactions/{inventory_transaction_id}",
    response_model=InventoryTransactionResponse,
)
async def edit(document: Document, data: InventoryTransactionUpdate, db: SalesSession):
    return await inventory.update_inventory_transaction(document, data, db)


@router.delete("/transactions/{inventory_transaction_id}", status_code=204)
async def cancel(document: Document, db: SalesSession):
    await inventory.cancel(document, db)


@router.post(
    "/transactions/{inventory_transaction_id}/post",
    response_model=InventoryTransactionResponse,
)
async def post(document: Document, db: SalesSession):
    return await inventory.post_inventory_transaction(document, db)


@router.post(
    "/transactions/{inventory_transaction_id}/payments",
    response_model=TransactionPaymentResponse,
    status_code=201,
)
async def payment(document: Document, data: RecordPayment, db: SalesSession):
    return await inventory.add_inventory_transaction_payment(document, data, db)


@router.post(
    "/transactions/{inventory_transaction_id}/reverse",
    response_model=InventoryTransactionResponse,
    status_code=201,
)
async def correct_sale(document: Document, data: ReverseTransaction, db: SalesSession):
    return await inventory.reverse_transaction(document, data, db)
