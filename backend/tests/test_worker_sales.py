"""Isolated end-to-end HTTP permissions, Auth trigger and sales lifecycle."""

import asyncio
import os
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import asyncpg
import httpx
import pytest
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

ROOT = Path(__file__).resolve().parents[2]


def test_worker_sales(monkeypatch):
    url = os.getenv("HAWINET_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Requires local disposable PostgreSQL")
    uri = make_url(url)
    assert uri.host in {"127.0.0.1", "localhost"}
    monkeypatch.setenv("DATABASE_URL", url)
    asyncio.run(scenario(uri, monkeypatch))


async def scenario(uri, monkeypatch):
    from app.api.v1 import workers
    from app.core import auth, database
    from app.main import app

    name = "worker_test_" + uuid4().hex
    pg = uri.set(drivername="postgresql")
    admin = await asyncpg.connect(pg.render_as_string(hide_password=False))
    await admin.execute(f'create database "{name}"')
    engine = create_async_engine(uri.set(database=name))
    factory = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(database, "AsyncSessionLocal", factory)
    monkeypatch.setattr(workers, "AsyncSessionLocal", factory)
    manager, worker = str(uuid4()), str(uuid4())
    identities = {
        "manager": {"id": manager, "app_metadata": {"role": "manager"}},
        "worker": {
            "id": worker,
            "email": "sales@example.test",
            "user_metadata": {"role": "manager", "status": "approved"},
        },
    }
    monkeypatch.setattr(auth, "_fetch_supabase_user", lambda token: identities[token])
    try:
        con = await asyncpg.connect(
            pg.set(database=name).render_as_string(hide_password=False)
        )
        try:
            for path in [
                ROOT / "backend/tests/fixtures/pre_integrity.sql",
                ROOT / "backend/tests/fixtures/auth_for_workers.sql",
                *sorted((ROOT / "supabase/migrations").glob("2027*.sql")),
            ]:
                await con.execute(path.read_text())
            await con.execute(
                """insert into auth.users(id,email,raw_user_meta_data) values
              ($1,'sales@example.test','{"hawinet_signup":"worker","full_name":"Ada","role":"manager","status":"approved"}')""",
                worker,
            )
            assert not await con.fetchval(
                "select has_table_privilege('authenticated','worker_access','UPDATE')"
            )
            unit = await con.fetchval("""with ids as (select gen_random_uuid() u,gen_random_uuid() c),
               ins as (insert into measurement_units(unit_id,name,symbol,category_id)
               select u,'Piece','pc',c from ids returning *)
               insert into measurement_unit_categories(category_id,name,default_unit_id)
               select category_id,'Count',unit_id from ins returning default_unit_id""")
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1/"
            ) as client:

                async def call(method, path, status=200, body=None, role="worker"):
                    res = await client.request(
                        method,
                        path,
                        json=body,
                        headers={"Authorization": "Bearer " + role},
                    )
                    assert res.status_code == status, (path, res.status_code, res.text)
                    return res.json() if res.content else None

                async def decide(status, rev, code=200):
                    return await call(
                        "PATCH",
                        "workers/" + worker,
                        code,
                        {"status": status, "revision": rev},
                        "manager",
                    )

                assert (await client.get("sales/catalog")).status_code == 401
                assert (await call("GET", "account/access"))["status"] == "pending"
                await call("GET", "sales/catalog", 403)
                await call("GET", "sales/inventory", 403)
                await call("GET", "workers", 403)
                await call("GET", "workers/pending-count", 403)
                assert await call("GET", "workers/pending-count", role="manager") == {
                    "pending": 1
                }
                await call(
                    "PATCH",
                    "workers/" + worker,
                    403,
                    {"status": "approved", "revision": 0},
                )
                assert (await call("GET", "workers", role="manager"))[0][
                    "full_name"
                ] == "Ada"
                await decide("rejected", 0)
                await call("GET", "sales/catalog", 403)
                await call("GET", "sales/inventory", 403)
                await decide("approved", 0, 409)
                await decide("approved", 1)
                assert await call("GET", "workers/pending-count", role="manager") == {
                    "pending": 0
                }
                assert (await call("GET", "account/access"))["status"] == "approved"
                for path in [
                    "inventory/transactions",
                    "inventory/items",
                    "inventory/summary",
                    "products",
                    "workers",
                    "categories",
                    "inventory/readiness",
                ]:
                    await call("GET", path, 403)
                await call("POST", "categories", 403, {"name": "Hidden"})

                async def create(path, **kw):
                    return await call("POST", path, 201, kw, "manager")

                cat = await create("categories", name="House")
                product = await create(
                    "products", name="Brick", category_id=cat["category_id"]
                )
                item = await create(
                    "inventory/items",
                    product_id=product["product_id"],
                    stock_unit_id=str(unit),
                    units=[
                        {
                            "unit_id": str(unit),
                            "conversion_factor": 1,
                            "can_purchase": True,
                            "can_sell": True,
                            "purchase_price": "3.25",
                            "selling_price": "7",
                        }
                    ],
                )
                line = {
                    "inventory_item_id": item["inventory_item_id"],
                    "unit_id": str(unit),
                    "quantity": "3",
                    "unit_price": "7",
                }

                def doc(kind="SALE", post=True):
                    return {
                        "transaction_type": kind,
                        "items": [line],
                        "request_id": str(uuid4()),
                        "post": post,
                    }

                receipt = await create("inventory/submit", **doc("RECEIPT"))
                path = "sales/transactions/" + receipt["inventory_transaction_id"]
                for method, suffix, body in [
                    ("GET", "", None),
                    ("DELETE", "", None),
                    ("PATCH", "", {"notes": "change"}),
                    ("POST", "/post", None),
                    (
                        "POST",
                        "/reverse",
                        {"reason": "test", "request_id": str(uuid4())},
                    ),
                    ("POST", "/payments", {"amount": "1", "request_id": str(uuid4())}),
                ]:
                    await call(method, path + suffix, 404, body)
                for kind in [
                    "RECEIPT",
                    "ADJUSTMENT_IN",
                    "ADJUSTMENT_OUT",
                    "SUPPLIER_RETURN",
                ]:
                    await call("POST", "sales/submit", 422, doc(kind))
                    await call("POST", "inventory/submit", 403, doc(kind))
                catalog = await call("GET", "sales/catalog")
                assert Decimal(catalog[0]["units"][0]["purchase_price"]) == Decimal(
                    "3.25"
                )
                assert Decimal(catalog[0]["units"][0]["selling_price"]) == 7
                supply_product = await create(
                    "products", name="Supply only", category_id=cat["category_id"]
                )
                supply = await create(
                    "inventory/items",
                    product_id=supply_product["product_id"],
                    stock_unit_id=str(unit),
                    units=[
                        {
                            "unit_id": str(unit),
                            "conversion_factor": 1,
                            "can_purchase": True,
                            "can_sell": False,
                            "purchase_price": "2.50",
                        }
                    ],
                )
                all_stock = await call("GET", "sales/inventory")
                assert len(all_stock) == 2
                supply_view = next(
                    r
                    for r in all_stock
                    if r["inventory_item_id"] == supply["inventory_item_id"]
                )
                assert supply_view["units"][0]["can_sell"] is False
                assert Decimal(supply_view["units"][0]["purchase_price"]) == Decimal(
                    "2.50"
                )
                assert Decimal(supply_view["current_stock"]) == 0
                await call(
                    "PATCH",
                    "inventory/items/" + supply["inventory_item_id"] + "/status",
                    403,
                    {"is_active": False},
                )
                await call(
                    "PATCH",
                    "inventory/items/"
                    + item["inventory_item_id"]
                    + "/units/"
                    + item["units"][0]["inventory_item_unit_id"],
                    403,
                    {"purchase_price": "1"},
                )
                await call("POST", "sales/inventory", 405, {})
                assert all(
                    r["inventory_item_id"] != supply["inventory_item_id"]
                    for r in await call("GET", "sales/catalog")
                )
                draft = await call("POST", "sales/submit", 201, doc(post=False))
                path = "sales/transactions/" + draft["inventory_transaction_id"]
                await call("PATCH", path, 200, {"reference_number": "test"})
                await call("DELETE", path, 204)
                draft = await call("POST", "sales/submit", 201, doc(post=False))
                path = "sales/transactions/" + draft["inventory_transaction_id"]
                sale = await call("POST", path + "/post")
                assert sale["posted_by"] == worker
                await call(
                    "POST",
                    path + "/payments",
                    201,
                    {"request_id": str(uuid4()), "amount": "5"},
                )
                await call(
                    "POST",
                    path + "/reverse",
                    201,
                    {"request_id": str(uuid4()), "reason": "wrong sale"},
                )
                checkout = doc()
                posted = await call("POST", "sales/submit", 201, checkout)
                assert posted == await call("POST", "sales/submit", 201, checkout)
                returned = doc("CUSTOMER_RETURN")
                returned["items"] = [
                    dict(
                        line,
                        quantity=1,
                        unit_price=None,
                        original_transaction_item_id=posted["items"][0][
                            "transaction_item_id"
                        ],
                    )
                ]
                await call("POST", "sales/submit", 201, returned)
                assert {
                    r["transaction_type"]
                    for r in await call("GET", "sales/transactions")
                } == {"SALE", "CUSTOMER_RETURN"}
                totals = await call("GET", "sales/summary")
                assert Decimal(totals["net"]) == 14 and "supplier_returns" not in totals
                await decide("revoked", 2)
                await call("POST", "sales/submit", 403, checkout)
                await call("GET", "sales/transactions", 403)
                await decide("approved", 3)
                await con.execute(
                    "update auth.users set email='changed@example.test' where id=$1",
                    worker,
                )
                await call("GET", "sales/catalog", 403)
                await call("GET", "sales/inventory", 403)
                identities["worker"]["email"] = "changed@example.test"
                assert (await call("GET", "account/access"))["status"] == "pending"
        finally:
            await con.close()
    finally:
        await engine.dispose()
        await admin.execute(f'drop database "{name}"')
        await admin.close()
