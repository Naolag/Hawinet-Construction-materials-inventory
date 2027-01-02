"""Rehearse cutover and recovery in the same local PostgreSQL test cluster."""

import asyncio
import os
from pathlib import Path
from uuid import uuid4

import asyncpg
import pytest
from sqlalchemy.engine import make_url

ROOT = Path(__file__).resolve().parents[2]
OPS = ROOT / "backend/operations"


def test_release_rehearsal():
    url = os.getenv("HAWINET_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Needs a disposable PostgreSQL cluster with CREATEDB")
    uri = make_url(url)
    if uri.host not in {"localhost", "127.0.0.1"}:
        pytest.fail("Requires a local disposable PostgreSQL cluster")
    asyncio.run(rehearse(uri.set(drivername="postgresql")))


async def rehearse(uri):
    name = "hawinet_cutover_" + uuid4().hex
    admin = await asyncpg.connect(uri.render_as_string(hide_password=False))
    await admin.execute(f'create database "{name}"')
    try:
        conn = await asyncpg.connect(
            uri.set(database=name).render_as_string(hide_password=False)
        )
        try:

            async def apply(path):
                async with conn.transaction():
                    await conn.execute(path.read_text())

            async def upgrade():
                for filename in [
                    "20270101190250_inventory_integrity.sql",
                    "20270102081750_manager_corrections.sql",
                ]:
                    await apply(ROOT / "supabase/migrations" / filename)

            await apply(ROOT / "backend/tests/fixtures/pre_integrity.sql")
            await conn.execute("insert into categories(name) values('Preserved')")
            await apply(OPS / "pause.sql")
            await apply(
                ROOT / "supabase/migrations/20270101190250_inventory_integrity.sql"
            )
            await apply(OPS / "rollback-before-reopen.sql")
            assert await conn.fetchval(
                "select to_regclass('products_name_unique') is not null"
            )
            await upgrade()
            assert await conn.fetchval("select count(*) from categories") == 1
            with pytest.raises(asyncpg.ObjectNotInPrerequisiteStateError):
                await conn.execute("insert into categories(name) values('Blocked')")
            await apply(OPS / "rollback-before-reopen.sql")
            assert await conn.fetchval(
                "select to_regclass('products_name_unique') is not null"
            )
            assert await conn.fetchval(
                "select to_regclass('inventory_commands') is null"
            )
            await apply(OPS / "resume.sql")
            assert await conn.fetchval("select name from categories") == "Preserved"
            await apply(OPS / "pause.sql")
            await upgrade()
            await apply(OPS / "resume.sql")
            await conn.execute(
                "insert into inventory_transactions(transaction_type) values('RECEIPT')"
            )
            with pytest.raises(asyncpg.RaiseError):
                await apply(OPS / "rollback-before-reopen.sql")
            assert (
                await conn.fetchval("select count(*) from inventory_transactions") == 1
            )
            with pytest.raises(asyncpg.RaiseError):
                await apply(OPS / "pause.sql")
            assert await conn.fetchval(
                "select to_regnamespace('hawinet_release') is null"
            )
        finally:
            await conn.close()
    finally:
        await admin.execute(f'drop database "{name}"')
        await admin.close()
