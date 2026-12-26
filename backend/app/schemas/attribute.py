import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, model_validator


class AttributeCreate(BaseModel):
    name: str


class AttributeUpdate(BaseModel):
    name: str | None = None

    @model_validator(mode="after")
    def reject_null_name(self):
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("name cannot be null")
        return self


class AttributeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    attribute_id: uuid.UUID
    created_at: datetime
    name: str