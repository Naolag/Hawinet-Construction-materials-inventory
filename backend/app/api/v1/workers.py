from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import require_user
from app.core.database import AsyncSessionLocal, actor_session, get_db

account = APIRouter(tags=["Account"])
management = APIRouter(prefix="/workers", tags=["Worker approvals"])


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["approved", "rejected", "revoked"]
    revision: int = Field(ge=0)


async def access_status(db: AsyncSession, user: dict, *, lock: bool = False):
    # Lock while posting so revocation and a sale have a defined ordering.
    stmt = "select status from worker_access where user_id=:uid and email=:email"
    return (
        await db.scalar(
            text(stmt + (" for share" if lock else "")),
            {"uid": UUID(user["id"]), "email": user.get("email")},
        )
        or "unregistered"
    )


@account.get("/account/access")
async def my_access(user: Annotated[dict, Depends(require_user)]):
    async with AsyncSessionLocal() as db:
        return {"status": await access_status(db, user)}


async def sales_db(request: Request, user: Annotated[dict, Depends(require_user)]):
    async with actor_session(request, user) as db:
        if await access_status(db, user, lock=True) != "approved":
            raise HTTPException(403, "Sales access requires manager approval.")
        yield db


@management.get("")
async def list_workers(db: Annotated[AsyncSession, Depends(get_db)]):
    rows = await db.execute(
        text("""
        select user_id, full_name, email, requested_at, status, decided_at, decided_by, revision
        from worker_access order by (status='pending') desc, requested_at desc, user_id
    """)
    )
    return [dict(row) for row in rows.mappings()]


@management.patch("/{user_id}")
async def review_worker(
    user_id: UUID, data: Decision, db: Annotated[AsyncSession, Depends(get_db)]
):
    if user_id == db.info["actor"]:
        raise HTTPException(403, "You cannot review your own account.")
    result = await db.execute(
        text("""
        update worker_access set status=:decision, decided_by=:actor, decided_at=now(),
          revision=revision+1
        where user_id=:uid and revision=:revision and (
            (:decision='approved' and status in ('pending','rejected','revoked') and email<>'')
            or (:decision='rejected' and status='pending')
            or (:decision='revoked' and status='approved'))
        returning user_id, status, revision
    """),
        {
            "uid": user_id,
            "actor": db.info["actor"],
            "decision": data.status,
            "revision": data.revision,
        },
    )
    row = result.mappings().first()
    if not row:
        raise HTTPException(
            409, "The request has changed. Refresh the list and review it again."
        )
    await db.commit()
    return dict(row)


@management.get("/pending-count")
async def pending_count(db: Annotated[AsyncSession, Depends(get_db)]):
    return {
        "pending": await db.scalar(
            text("select count(*) from worker_access where status='pending'")
        )
    }
