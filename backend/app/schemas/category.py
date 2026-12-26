import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, model_validator


class CategoryCreate(BaseModel):
    name: str
    description: str | None = None
    parent_category_id: uuid.UUID | None = None


class CategoryUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    parent_category_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def reject_null_name(self):
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("name cannot be null")
        return self


class CategoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    category_id: uuid.UUID
    name: str
    description: str | None
    parent_category_id: uuid.UUID | None
    created_at: datetime
    is_active: bool