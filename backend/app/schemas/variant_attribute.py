import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, StringConstraints

NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class VariantAttributeCreate(BaseModel):
    attribute_id: uuid.UUID
    value: NonBlank


class VariantAttributeUpdate(BaseModel):
    value: NonBlank


class VariantAttributeResponse(BaseModel):
    variant_attribute_id: uuid.UUID
    attribute_id: uuid.UUID
    attribute_name: str
    value: str
    is_universal: bool
    created_at: datetime
