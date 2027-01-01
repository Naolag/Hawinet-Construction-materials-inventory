import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.product import Product


class ProductRepository:
    async def create(
        self,
        db: AsyncSession,
        product: Product,
    ) -> Product:
        db.add(product)
        await db.flush()
        await db.refresh(product)
        return product

    async def get_by_id(
        self,
        db: AsyncSession,
        product_id: uuid.UUID,
    ) -> Product | None:
        result = await db.execute(
            select(Product).where(
                Product.product_id == product_id,
                Product.is_active.is_(True),
            )
        )
        return result.scalar_one_or_none()

    async def get_all(
        self,
        db: AsyncSession,
        *,
        include_inactive: bool = False,
    ) -> list[Product]:
        statement = select(Product).order_by(Product.created_at.desc())
        if not include_inactive:
            statement = statement.where(Product.is_active.is_(True))
        result = await db.execute(statement)
        return list(result.scalars().all())

    async def update(
        self,
        db: AsyncSession,
        product: Product,
    ) -> Product:
        await db.flush()
        await db.refresh(product)
        return product
