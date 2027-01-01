import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints, model_validator

NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class AttributeCreate(BaseModel):
    name: NonBlank


class AttributeUpdate(BaseModel):
    name: NonBlank | None = None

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
