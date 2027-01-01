import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints, model_validator

NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class ProductCreate(BaseModel):
    category_id: uuid.UUID
    name: NonBlank
    description: str | None = None
    is_active: bool = True
    quantity: int | None = None
    price: Decimal | None = None
    brand: str | None = None


class ProductUpdate(BaseModel):
    category_id: uuid.UUID | None = None
    name: NonBlank | None = None
    description: str | None = None
    is_active: bool | None = None
    quantity: int | None = None
    price: Decimal | None = None
    brand: str | None = None

    @model_validator(mode="after")
    def reject_null_category_id(self):
        for key in ("name", "is_active"):
            if key in self.model_fields_set and getattr(self, key) is None:
                raise ValueError(f"{key} cannot be null")
        if "category_id" in self.model_fields_set and self.category_id is None:
            raise ValueError("category_id cannot be null")
        return self


class ProductResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product_id: uuid.UUID
    category_id: uuid.UUID
    created_at: datetime
    description: str | None
    name: str
    is_active: bool
    quantity: int | None
    price: Decimal | None
    brand: str | None
    deleted_at: datetime | None
