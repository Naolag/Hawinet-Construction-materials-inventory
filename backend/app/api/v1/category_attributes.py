import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.attribute import Attribute
from app.schemas.attribute import AttributeCreate
from app.schemas.category_attribute import (
    CategoryAttributeCreate,
    CategoryAttributeResponse,
)
from app.services.attribute import AttributeService
from app.services.category_attribute import CategoryAttributeService

router = APIRouter(
    prefix="/categories",
    tags=["Category Attributes"],
)

service = CategoryAttributeService()


@router.get(
    "/{category_id}/attributes",
    response_model=list[CategoryAttributeResponse],
)
async def get_category_attributes(
    category_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    attributes = await service.get_attributes(
        db,
        category_id,
    )

    if attributes is None:
        raise HTTPException(
            status_code=404,
            detail="Category not found",
        )

    return attributes


@router.post(
    "/{category_id}/attributes",
    response_model=CategoryAttributeResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_category_attribute(
    category_id: uuid.UUID,
    data: CategoryAttributeCreate,
    db: AsyncSession = Depends(get_db),
):
    try:
        result = await service.add_attribute(
            db,
            category_id,
            data.attribute_id,
        )

        if result == "category_not_found":
            raise HTTPException(
                status_code=404,
                detail="Category not found",
            )

        if result == "attribute_not_found":
            raise HTTPException(
                status_code=404,
                detail="Attribute not found",
            )

        if result == "relationship_exists":
            raise HTTPException(
                status_code=409,
                detail="Attribute is already assigned to this category",
            )

        await db.commit()

        attribute = await service.attribute_repository.get_by_id(
            db,
            data.attribute_id,
        )

        return attribute

    except HTTPException:
        await db.rollback()
        raise

    except IntegrityError as error:
        await db.rollback()
        constraint_name = getattr(error.orig, "constraint_name", None)
        if constraint_name is None:
            constraint_name = getattr(
                getattr(error.orig, "diag", None),
                "constraint_name",
                None,
            )
        if constraint_name in {
            "category_attribute_unique",
            "category_attributes_category_attribute_unique",
        }:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Attribute is already assigned to this category",
            ) from error
        raise

    except Exception:
        await db.rollback()
        raise


@router.delete(
    "/{category_id}/attributes/{attribute_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_category_attribute(
    category_id: uuid.UUID,
    attribute_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    try:
        relationship = await service.remove_attribute(
            db,
            category_id,
            attribute_id,
        )

        if not relationship:
            raise HTTPException(
                status_code=404,
                detail="Category attribute relationship not found",
            )

        await db.commit()

    except HTTPException:
        await db.rollback()
        raise

    except Exception:
        await db.rollback()
        raise


@router.post(
    "/{category_id}/attributes/by-name",
    response_model=CategoryAttributeResponse,
    status_code=201,
)
async def attach_by_name(
    category_id: uuid.UUID, data: AttributeCreate, db: AsyncSession = Depends(get_db)
):
    existing = await db.scalar(
        select(Attribute).where(
            func.lower(func.btrim(Attribute.name)) == func.lower(data.name)
        )
    )
    attr = existing or await AttributeService().create(db, data)
    result = await service.add_attribute(db, category_id, attr.attribute_id)
    if result == "relationship_exists":
        raise HTTPException(409, "This attribute is already assigned")
    if isinstance(result, str):
        raise HTTPException(404, "Active category or attribute not found")
    await db.commit()
    return attr
