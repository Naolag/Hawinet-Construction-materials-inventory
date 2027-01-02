"""Cross-record rules for catalog mutations, evaluated within the request transaction."""

from fastapi import HTTPException
from sqlalchemy import text


async def reject_if(db, query, detail, **params):
    if await db.scalar(text(query), params):
        raise HTTPException(409, detail)


async def category_root_id(db, category_id):
    """Find the active top-level category for a category or any descendant.

    UNION (not UNION ALL) also terminates safely if legacy data has a cycle.
    An inactive or incomplete ancestry cannot resolve to an active root.
    """
    return await db.scalar(
        text("""
        with recursive ancestors as (
            select category_id,parent_category_id from categories
            where category_id=:id and is_active
            union
            select c.category_id,c.parent_category_id from categories c
            join ancestors a on c.category_id=a.parent_category_id where c.is_active
        )
        select category_id from ancestors where parent_category_id is null
        """),
        {"id": category_id},
    )


async def validate_category_reparent(db, category_id, parent_id):
    """Moving a subtree must not strand historical variant attributes."""
    target_root = await category_root_id(db, parent_id) if parent_id else category_id
    if parent_id:
        if target_root is None:
            raise HTTPException(409, "Choose a parent with an active category hierarchy.")
        await reject_if(
            db,
            "select exists(select from category_attributes where category_id=:id)",
            "A category with its own attributes cannot become a subcategory.",
            id=category_id,
        )
    await reject_if(
        db,
        """with recursive descendants as (
            select category_id from categories where category_id=:id
            union select c.category_id from categories c
            join descendants d on c.parent_category_id=d.category_id
        )
        select exists(select from products p join descendants d using(category_id)
          join product_variants v using(product_id)
          join variant_attributes a on a.variant=v.product_variant_id
          where not exists(select from category_attributes ca
            where ca.category_id=:root and ca.attribute_id=a.attribute))""",
        "The new category hierarchy does not support existing variant attributes.",
        id=category_id,
        root=target_root,
    )


async def validate_product(db, product):
    if product.is_active:
        if await category_root_id(db, product.category_id) is None:
            raise HTTPException(409, "Restore or change the category before activating this product.")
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
