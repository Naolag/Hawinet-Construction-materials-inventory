from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError, IntegrityError

from app.api.v1.router import api_router
from app.core.config import settings
from app.services.inventory import InventoryError

app = FastAPI(
    title="Construction Inventory API",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in settings.cors_allowed_origins.split(",")
        if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(api_router)


@app.get("/health")
async def health_check():
    return {"status": "ok"}


@app.exception_handler(InventoryError)
async def inventory_error(request, error):
    return JSONResponse(status_code=error.status_code, content={"detail": error.detail})


@app.exception_handler(IntegrityError)
async def conflict(request, error):
    cause = getattr(error.orig, "__cause__", None)
    constraint = getattr(cause, "constraint_name", None)
    detail = {
        "products_catalog_identity": "Product already exists with this category, name and brand.",
        "sale_payment_reference": "This payment reference is already recorded for the sale.",
        "categories_root_name_unique": "Category already exists.",
        "categories_parent_name_unique": "Category already exists under this parent.",
        "attributes_name_uniques": "Attribute already exists.",
        "attributes_name_case_insensitive_key": "Attribute already exists.",
    }.get(constraint, "Record already exists or is in use. Check related records.")
    return JSONResponse(status_code=409, content={"detail": detail})


@app.exception_handler(DataError)
async def data_error(request, error):
    return JSONResponse(
        status_code=422,
        content={"detail": "A value exceeds the supported size or precision."},
    )
