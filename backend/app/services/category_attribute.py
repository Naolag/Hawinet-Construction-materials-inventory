import uuid

from app.models.category_attribute import CategoryAttribute
from app.repositories.attribute import AttributeRepository
from app.repositories.category_attribute import CategoryAttributeRepository
from app.services.catalog_guard import category_root_id, reject_if
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession


class CategoryAttributeService:
    def __init__(self):
        self.repository = CategoryAttributeRepository()
        self.attribute_repository = AttributeRepository()

    async def get_attributes(
        self,
        db: AsyncSession,
        category_id: uuid.UUID,
    ):
        root_id = await category_root_id(db, category_id)
        if root_id is None:
            return None
        return await self.repository.get_attributes_by_category(db, root_id)

    async def add_attribute(
        self,
        db: AsyncSession,
        category_id: uuid.UUID,
        attribute_id: uuid.UUID,
    ):
        root_id = await category_root_id(db, category_id)
        if root_id is None:
            return "category_not_found"
        if root_id != category_id:
            raise HTTPException(409, "Assign attributes to the main category; subcategories inherit them.")

        attribute = await self.attribute_repository.get_by_id(
            db,
            attribute_id,
        )

        if not attribute:
            return "attribute_not_found"

        existing = await self.repository.get_relationship(
            db,
            category_id,
            attribute_id,
        )

        if existing:
            return "relationship_exists"

        relationship = CategoryAttribute(
            category_id=category_id,
            attribute_id=attribute_id,
        )

        return await self.repository.create(
            db,
            relationship,
        )

    async def remove_attribute(
        self,
        db: AsyncSession,
        category_id: uuid.UUID,
        attribute_id: uuid.UUID,
    ):
        root_id = await category_root_id(db, category_id)
        if root_id is None:
            return None
        if root_id != category_id:
            raise HTTPException(409, "Manage inherited attributes on the main category.")
        relationship = await self.repository.get_relationship(
            db,
            category_id,
            attribute_id,
        )

        if not relationship:
            return None

        await reject_if(
            db,
            """with recursive descendants as (
                select category_id from categories where category_id=:category
                union select c.category_id from categories c
                join descendants d on c.parent_category_id=d.category_id
            )
            select exists(select from variant_attributes a
            join product_variants v on v.product_variant_id=a.variant join products p using(product_id)
            join descendants d using(category_id)
            where a.attribute=:attribute)""",
            "An existing variant still uses this attribute.",
            category=category_id,
            attribute=attribute_id,
        )
        await self.repository.delete(
            db,
            relationship,
        )

        return relationship
