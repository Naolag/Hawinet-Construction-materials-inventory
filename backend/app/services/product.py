import uuid
from datetime import datetime, timezone

from app.models.product import Product
from app.repositories.category import CategoryRepository
from app.repositories.product import ProductRepository
from app.schemas.product import ProductCreate, ProductUpdate
from app.services.catalog_guard import category_root_id, reject_if, validate_product
from sqlalchemy.ext.asyncio import AsyncSession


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

        if not category or await category_root_id(db, data.category_id) is None:
            return "category_not_found"

        name = data.name

        product = Product(
            category_id=data.category_id,
            name=name,
            description=data.description,
            is_active=data.is_active,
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
        product = await db.get(Product, product_id, with_for_update=True)
        if not product:
            return "product_not_found"

        fields_set = data.model_fields_set

        if "category_id" in fields_set and data.category_id is not None:
            category = await self.category_repository.get_by_id(
                db,
                data.category_id,
            )

            root_id = await category_root_id(db, data.category_id) if category else None
            if root_id is None:
                return "category_not_found"

            if product.category_id != data.category_id:
                await reject_if(
                    db,
                    """select exists(select from product_variants v
                join variant_attributes a on a.variant=v.product_variant_id
                where v.product_id=:id and not exists(select from category_attributes c
                    where c.category_id=:category and c.attribute_id=a.attribute))""",
                    "The new category does not support existing variant attributes.",
                    id=product_id,
                    category=root_id,
                )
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

        await validate_product(db, product)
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

        await validate_product(db, product)
        return await self.repository.update(db, product)
