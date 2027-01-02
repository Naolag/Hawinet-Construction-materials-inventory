import uuid
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.core.auth import require_manager
from app.core.config import settings


class Base(DeclarativeBase):
    pass


engine = create_async_engine(
    settings.database_url,
    echo=False,
    pool_pre_ping=True,
)

AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_db(request: Request, manager: Annotated[dict, Depends(require_manager)]):
    async with actor_session(request, manager) as session:
        yield session


@asynccontextmanager
async def actor_session(request: Request, user: dict):
    async with AsyncSessionLocal() as session:
        session.info["actor"] = uuid.UUID(user["id"])
        # Serialize infrequent catalog edits, including inverse relationships
        # such as assigning attributes while another manager changes category.
        path = request.url.path
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            if await session.scalar(
                text("select to_regnamespace('hawinet_release') is not null")
            ):
                raise HTTPException(
                    503,
                    "Maintenance in progress. No changes were saved. Refresh later.",
                )
            if (
                "/inventory/transactions" in path
                or path.endswith("/inventory/submit")
                or path.startswith("/api/v1/sales/")
            ):
                await session.execute(
                    text("select pg_advisory_xact_lock_shared(86991320)")
                )
            else:
                await session.execute(text("select pg_advisory_xact_lock(86991320)"))
        yield session
