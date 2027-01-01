import uuid

from app.models.measurement_unit import MeasurementUnit
from app.repositories.measurement_unit import MeasurementUnitRepository
from app.repositories.measurement_unit_category import MeasurementUnitCategoryRepository
from app.schemas.measurement_unit import (
    MeasurementUnitCreate,
    MeasurementUnitUpdate,
)
from app.services.catalog_guard import reject_if
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession


class MeasurementUnitService:
    def __init__(self):
        self.repository = MeasurementUnitRepository()
        self.category_repository = MeasurementUnitCategoryRepository()

    async def create(
        self,
        db: AsyncSession,
        data: MeasurementUnitCreate,
    ) -> MeasurementUnit | str:
        if data.category_id is None:
            raise HTTPException(422, "Choose a measurement category")
        if (
            await self.category_repository.get_active_by_id(db, data.category_id)
            is None
        ):
            return "category_not_found"

        existing = await self.repository.find_conflict(
            db,
            data.name,
            data.symbol,
        )
        if existing:
            return "unit_already_exists"

        unit = MeasurementUnit(
            name=data.name,
            symbol=data.symbol,
            category_id=data.category_id,
            is_active=True,
        )
        return await self.repository.create(db, unit)

    async def get_all(
        self,
        db: AsyncSession,
    ) -> list[MeasurementUnit]:
        return await self.repository.get_all(db)

    async def get_categories(self, db: AsyncSession):
        return await self.category_repository.get_active(db)

    async def get_by_id(
        self,
        db: AsyncSession,
        unit_id: uuid.UUID,
    ) -> MeasurementUnit | None:
        return await self.repository.get_by_id(db, unit_id)

    async def update(
        self,
        db: AsyncSession,
        unit_id: uuid.UUID,
        data: MeasurementUnitUpdate,
    ) -> MeasurementUnit | str | None:
        unit = await self.repository.get_by_id(db, unit_id)
        if not unit:
            return None

        new_name = data.name if data.name is not None else unit.name
        new_symbol = data.symbol if data.symbol is not None else unit.symbol

        existing = await self.repository.find_conflict(
            db,
            new_name,
            new_symbol,
            exclude_unit_id=unit_id,
        )
        if existing:
            return "unit_already_exists"

        unit.name = new_name
        unit.symbol = new_symbol
        return await self.repository.update(db, unit)

    async def deactivate(
        self,
        db: AsyncSession,
        unit_id: uuid.UUID,
    ) -> MeasurementUnit | None:
        unit = await self.repository.get_by_id(db, unit_id)
        if not unit:
            return None
        await reject_if(
            db,
            """select exists(select from measurement_unit_categories where default_unit_id=:id)
            or exists(select from inventory_item_units where unit_id=:id and is_active)""",
            "This unit is a category default or has active inventory mappings.",
            id=unit_id,
        )
        return await self.repository.deactivate(db, unit)
