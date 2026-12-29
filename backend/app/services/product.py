
import uuid
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.product import Product
from app.repositories.category import CategoryRepository
from app.repositories.product import ProductRepository
from app.schemas.product import ProductCreate, ProductUpdate


class ProductService:

    def __init__(self):
        self.repository = ProductRepository()
        self.category_repository = CategoryRepository()

    async def create(
        self,
        db: AsyncSession,
        data: ProductCreate,
    ):
        category = await self.category_repository.get_by_id(
            db,
            data.category_id,
        )

        if not category:
            return "category_not_found"

        name = data.name.strip() if data.name else None

        if name:
            existing = await self.repository.get_inactive_by_identity(
                db,
                data.category_id,
                name,
                data.brand,
            )
            if existing:
                existing.is_active = True
                return await self.repository.update(db, existing)

        product = Product(
            category_id=data.category_id,
            name=name,
            description=data.description,
            is_active=(
                data.is_active
                if data.is_active is not None
                else True
            ),
            quantity=data.quantity,
            price=data.price,
            brand=data.brand,
        )

        return await self.repository.create(db, product)

    async def get_all(
        self,
        db: AsyncSession,
        *,
        include_inactive: bool = False,
    ) -> list[Product]:
        return await self.repository.get_all(db, include_inactive=include_inactive)

    async def get_by_id(
        self,
        db: AsyncSession,
        product_id: uuid.UUID,
    ) -> Product | None:
        return await self.repository.get_by_id(
            db,
            product_id,
        )

    async def update(
        self,
        db: AsyncSession,
        product_id: uuid.UUID,
        data: ProductUpdate,
    ):
        product = await self.repository.get_by_id(
            db,
            product_id,
        )

        if not product:
            return "product_not_found"

        fields_set = data.model_fields_set

        if "category_id" in fields_set and data.category_id is not None:
            category = await self.category_repository.get_by_id(
                db,
                data.category_id,
            )

            if not category:
                return "category_not_found"

            product.category_id = data.category_id

        if "name" in fields_set:
            product.name = data.name.strip() if data.name is not None else None

        if "description" in fields_set:
            product.description = data.description

        if "is_active" in fields_set:
            if data.is_active is not True:
                product.deleted_at = datetime.now(timezone.utc)
            product.is_active = data.is_active

        if "quantity" in fields_set:
            product.quantity = data.quantity

        if "price" in fields_set:
            product.price = data.price

        if "brand" in fields_set:
            product.brand = data.brand

        return await self.repository.update(db, product)

    async def delete(
        self,
        db: AsyncSession,
        product_id: uuid.UUID,
    ):
        product = await self.repository.get_by_id(
            db,
            product_id,
        )

        if not product:
            return None

        product.is_active = False
        product.deleted_at = datetime.now(timezone.utc)

        return await self.repository.update(db, product)

