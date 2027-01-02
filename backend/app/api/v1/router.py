from fastapi import APIRouter, Depends

from app.api.v1 import sales, workers
from app.api.v1.attributes import router as attributes_router
from app.api.v1.categories import router as categories_router
from app.api.v1.category_attributes import router as category_attributes_router
from app.api.v1.inventory import router as inventory_router
from app.api.v1.measurement_units import router as measurement_units_router
from app.api.v1.products import router as products_router
from app.api.v1.variant_attributes import (
    router as variant_attributes_router,
)
from app.api.v1.variants import router as variants_router
from app.core.auth import require_manager

manager_router = APIRouter(
    dependencies=[Depends(require_manager)],
)

manager_router.include_router(categories_router)
manager_router.include_router(attributes_router)
manager_router.include_router(category_attributes_router)
manager_router.include_router(products_router)
manager_router.include_router(variants_router)
manager_router.include_router(variant_attributes_router)
manager_router.include_router(measurement_units_router)
manager_router.include_router(inventory_router)

manager_router.include_router(workers.management)
api_router = APIRouter(prefix="/api/v1")
api_router.include_router(manager_router)
api_router.include_router(workers.account)
api_router.include_router(sales.router)
