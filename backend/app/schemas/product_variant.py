import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.variant_attribute import VariantAttributeCreate


class ProductVariantCreate(BaseModel):
    attributes: list[VariantAttributeCreate] = Field(min_length=1)


class ProductVariantResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product_variant_id: uuid.UUID
    product_id: uuid.UUID
    created_at: datetime
