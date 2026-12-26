from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.measurement_unit_category import MeasurementUnitCategory


class MeasurementUnitCategoryRepository:
    async def get_active(self, db: AsyncSession) -> list[MeasurementUnitCategory]:
        result = await db.execute(
            select(MeasurementUnitCategory)
            .where(MeasurementUnitCategory.is_active.is_(True))
            .order_by(MeasurementUnitCategory.name)
        )
        return list(result.scalars().all())

    async def get_active_by_id(self, db: AsyncSession, category_id):
        result = await db.execute(
            select(MeasurementUnitCategory).where(
                MeasurementUnitCategory.category_id == category_id,
                MeasurementUnitCategory.is_active.is_(True),
            )
        )
        return result.scalar_one_or_none()
