"""Cross-record rules for catalog mutations, evaluated within the request transaction."""

from fastapi import HTTPException
from sqlalchemy import text


async def reject_if(db, query, detail, **params):
    if await db.scalar(text(query), params):
        raise HTTPException(409, detail)


async def validate_product(db, product):
    if product.is_active:
        await reject_if(
            db,
            "select not exists(select from categories where category_id=:category and is_active)",
            "Restore or change the category before reactivating this product.",
            category=product.category_id,
        )
    else:
        await reject_if(
            db,
            """select exists(select from inventory_items i
          left join product_variants v using(product_variant_id)
          where coalesce(i.product_id,v.product_id)=:id and i.is_active)""",
            "Deactivate this product's inventory first.",
            id=product.product_id,
        )


async def validate_variant(db, variant_id):
    await db.flush()
    await reject_if(
        db,
        """with combinations as (
        select v.product_variant_id, jsonb_object_agg(a.attribute,lower(btrim(a.value))) attrs
        from product_variants v join variant_attributes a on a.variant=v.product_variant_id
        where v.product_id=(select product_id from product_variants where product_variant_id=:id)
        group by v.product_variant_id)
        select not exists(select from combinations where product_variant_id=:id)
            or exists(select from combinations c join combinations target using(attrs)
            where target.product_variant_id=:id and c.product_variant_id<>:id)""",
        "A variant needs at least one attribute and a distinct combination of values.",
        id=variant_id,
    )


async def protect_history(db, variant_id):
    await reject_if(
        db,
        """select exists(select from inventory_items i
        join inventory_transaction_items t using(inventory_item_id)
        where i.product_variant_id=:id)""",
        "This variant has transaction history. Create a separate variant.",
        id=variant_id,
    )
