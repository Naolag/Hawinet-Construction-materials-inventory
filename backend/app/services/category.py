import uuid
from datetime import datetime, timezone

from app.models.category import Category
from app.repositories.category import CategoryRepository
from app.schemas.category import CategoryCreate, CategoryUpdate
from app.services.catalog_guard import category_root_id, reject_if, validate_category_reparent
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession


async def validate_parent(db, parent, child=None):
    if parent is not None:
        await reject_if(
            db,
            """with recursive ancestors as (
            select category_id,parent_category_id from categories where category_id=:parent and is_active
            union select c.category_id,c.parent_category_id from categories c
            join ancestors a on a.parent_category_id=c.category_id)
            select not exists(select from ancestors) or exists(select from ancestors where category_id=:child)""",
            "Choose an active parent outside this category's descendants.",
            parent=parent,
            child=child,
        )


class CategoryService:
    def __init__(self):
        self.repository = CategoryRepository()

    async def create(
        self,
        db: AsyncSession,
        data: CategoryCreate,
    ) -> Category:

        await validate_parent(db, data.parent_category_id)
        if data.parent_category_id is not None and await category_root_id(db, data.parent_category_id) is None:
            raise HTTPException(409, "Choose a parent with an active category hierarchy.")
        category = Category(
            name=data.name.strip(),
            description=data.description,
            parent_category_id=data.parent_category_id,
        )

        return await self.repository.create(db, category)

    async def get_all(
        self,
        db: AsyncSession,
    ):
        return await self.repository.get_all(db)

    async def get_by_id(
        self,
        db: AsyncSession,
        category_id: uuid.UUID,
    ):
        return await self.repository.get_by_id(db, category_id)

    async def update(
        self,
        db: AsyncSession,
        category_id: uuid.UUID,
        data: CategoryUpdate,
    ):
        category = await self.repository.get_by_id(db, category_id)

        if not category:
            return None

        fields_set = data.model_fields_set

        if "name" in fields_set and data.name is not None:
            category.name = data.name.strip()

        if "description" in fields_set:
            category.description = data.description

        if "parent_category_id" in fields_set and data.parent_category_id != category.parent_category_id:
            await validate_parent(db, data.parent_category_id, category_id)
            await validate_category_reparent(db, category_id, data.parent_category_id)
            category.parent_category_id = data.parent_category_id

        return await self.repository.update(db, category)

    async def delete(
        self,
        db: AsyncSession,
        category_id: uuid.UUID,
    ):
        category = await self.repository.get_by_id(db, category_id)

        if not category:
            return None

        await reject_if(
            db,
            """select exists(select from products where category_id=:id and is_active)
            or exists(select from categories where parent_category_id=:id and is_active)""",
            "Move or deactivate active products and child categories first.",
            id=category_id,
        )
        category.is_active = False
        category.deleted_at = datetime.now(timezone.utc)

        await db.flush()

        return category
