import uuid

from fastapi import Depends, Request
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


async def get_db(request: Request, manager: dict = Depends(require_manager)):
    async with AsyncSessionLocal() as session:
        session.info["actor"] = uuid.UUID(manager["id"])
        # Serialize infrequent catalog edits, including inverse relationships
        # such as assigning attributes while another manager changes category.
        path = request.url.path
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            if "/inventory/transactions" in path or path.endswith("/inventory/submit"):
                await session.execute(
                    text("select pg_advisory_xact_lock_shared(86991320)")
                )
            else:
                await session.execute(text("select pg_advisory_xact_lock(86991320)"))
        yield session
