"""Exercise the real HTTP routes against a dedicated, migrated local database."""

import asyncio
import os
from decimal import Decimal
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url


def test_inventory_integration(monkeypatch):
    url = os.getenv("HAWINET_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set HAWINET_TEST_DATABASE_URL to an empty local test database")
    assert make_url(url).host in {"127.0.0.1", "localhost"}
    monkeypatch.setenv("DATABASE_URL", url)
    asyncio.run(scenario(url))


async def scenario(url):
    from app.core.auth import require_manager
    from app.core.database import engine
    from app.main import app

    assert engine.url == make_url(url)
    actor = str(uuid4())
    app.dependency_overrides[require_manager] = lambda: {"id": actor}
    try:
        async with engine.begin() as db:
            assert not await db.scalar(text("select exists(select from products)"))
            # Create the circular default/category pair in one SQL statement.
            await db.execute(
                text("""
                with ids as (select gen_random_uuid() u,gen_random_uuid() c),
                ins as (insert into measurement_units(unit_id,name,symbol,category_id)
                        select u,'Piece','pc',c from ids returning *)
                insert into measurement_unit_categories(category_id,name,default_unit_id)
                select category_id,'Count',unit_id from ins
            """)
            )
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1/"
        ) as client:
            async with engine.begin() as db:
                await db.execute(text("create schema hawinet_release"))
            assert (await client.get("inventory/readiness")).json()["writes_paused"]
            paused = await client.post("categories", json={"name": "Paused"})
            assert paused.status_code == 503
            async with engine.begin() as db:
                await db.execute(text("drop schema hawinet_release"))
            await run_flows(client)
    finally:
        app.dependency_overrides.pop(require_manager, None)
        await engine.dispose()


async def run_flows(client):
    async def call(method, path, status=200, **body):
        r = await client.request(method, path, json=body or None)
        assert r.status_code == status, (path, r.status_code, r.text)
        return r.json() if r.content else None

    async def post(path, status=201, **body):
        return await call("POST", path, status, **body)

    await post("categories", 422, name="  ")
    cat = (await post("categories", name="Materials"))["category_id"]
    await post("categories", 409, name="materials")
    sub = (await post("categories", name="Sub", parent_category_id=cat))["category_id"]
    await call("PATCH", f"categories/{cat}", 409, parent_category_id=sub)
    product = dict(name="Tiles", category_id=cat, brand="A")
    pid = (await post("products", **product))["product_id"]
    await post("products", 409, **product)
    await post("products", 422, name=" ", category_id=cat)
    other = (await post("products", name="Tiles", category_id=cat, brand="B"))[
        "product_id"
    ]
    await call("PATCH", f"products/{other}", 422, is_active=None)
    await call("DELETE", f"products/{other}", 204)
    assert (await call("PATCH", f"products/{other}", is_active=True))["is_active"]
    await call("DELETE", f"categories/{cat}", 409)
    attr = (await post("attributes", name="Grade"))["attribute_id"]
    await post("attributes", 409, name="GRADE")
    await post(f"categories/{cat}/attributes", attribute_id=attr)
    path = f"products/{other}/variants"
    values = [dict(attribute_id=attr, value="42.5")]
    await post(path, 422, attributes=[])
    await post(path, 409, attributes=values * 2)
    assert await call("GET", path) == []
    await post(path, attributes=values)
    await post(path, 409, attributes=values)
    # Selecting a subcategory stores that category ID, but still uses the root's attributes.
    assert (await call("PATCH", f"products/{other}", category_id=sub))["category_id"] == sub
    assert (await call("GET", f"categories/{sub}/attributes")) == await call("GET", f"categories/{cat}/attributes")
    nested = (await post("categories", name="Nested", parent_category_id=sub))["category_id"]
    assert (await call("GET", f"categories/{nested}/attributes"))[0]["attribute_id"] == attr
    subproduct = await post("products", name="Sub product", category_id=nested)
    assert subproduct["category_id"] == nested
    subvariant = await post(f"products/{subproduct['product_id']}/variants", attributes=values)
    assert subvariant["product_id"] == subproduct["product_id"]
    assert (await call("GET", f"variants/{subvariant['product_variant_id']}/attributes"))[0]["value"] == "42.5"
    # Unassigned attributes and subcategory-owned assignments must be rejected.
    unrelated = (await post("categories", name="Unrelated"))["category_id"]
    extra = (await post("attributes", name="Unrelated dimension"))["attribute_id"]
    await post(f"categories/{unrelated}/attributes", attribute_id=extra)
    await post(f"categories/{sub}/attributes", 409, attribute_id=extra)
    await post(f"categories/{sub}/attributes/by-name", 409, name="Child-only")
    await call("DELETE", f"categories/{sub}/attributes/{attr}", 409)
    await post(f"products/{subproduct['product_id']}/variants", 409, attributes=[dict(attribute_id=extra,value="10")])
    # Changing product category or moving a subtree cannot strand existing variant values.
    await call("PATCH", f"products/{subproduct['product_id']}", 409, category_id=unrelated)
    await call("PATCH", f"categories/{sub}", 409, parent_category_id=unrelated)
    await call("PATCH", f"categories/{sub}", 409, parent_category_id=None)
    await call("PATCH", f"categories/{cat}", 409, parent_category_id=unrelated)
    await call("DELETE", f"categories/{cat}/attributes/{attr}", 409)
    # Even without active products directly assigned to a root, descendants protect the assignment.
    assert (await call("GET", f"products/{other}"))["category_id"] == sub
    assert (await call("GET", f"categories/{sub}/attributes"))[0]["attribute_id"] == attr
    unit = (await call("GET", "measurement-units"))[0]
    pc = unit["unit_id"]
    dz = (
        await post(
            "measurement-units",
            name="Dozen",
            symbol="dz",
            category_id=unit["category_id"],
        )
    )["unit_id"]
    await post(
        "measurement-units",
        409,
        name="Dozen",
        symbol="pc",
        category_id=unit["category_id"],
    )
    item = await post(
        "inventory/items",
        product_id=pid,
        stock_unit_id=pc,
        units=[
            dict(unit_id=u, conversion_factor=f, can_purchase=True, can_sell=True)
            for u, f in [(pc, 1), (dz, 12)]
        ],
    )
    iid = item["inventory_item_id"]
    mapping = next(u for u in item["units"] if u["unit_id"] == pc)
    await call(
        "PATCH",
        f"inventory/items/{iid}/units/{mapping['inventory_item_unit_id']}",
        409,
        is_active=False,
    )
    await call("DELETE", f"measurement-units/{dz}", 409)
    await call("DELETE", f"products/{pid}", 409)

    def command(kind, quantity, unit=pc, price=None, source=None, **kw):
        return dict(
            request_id=str(uuid4()),
            post=True,
            transaction_type=kind,
            items=[
                dict(
                    inventory_item_id=iid,
                    quantity=quantity,
                    unit_id=unit,
                    unit_price=price,
                    original_transaction_item_id=source,
                )
            ],
            **kw,
        )

    async def stock():
        return Decimal((await call("GET", f"inventory/items/{iid}"))["current_stock"])

    submit = "inventory/submit"
    tx = "inventory/transactions"
    await post(submit, 422, **command("ADJUSTMENT_IN", 1))
    await post(submit, 422, **command("RECEIPT", "0.0000006"))
    receipt = await post(submit, **command("RECEIPT", 10, dz, 96))
    assert await stock() == 120
    await post(
        submit, 409, **command("SALE", 3, dz, 120, initial_payment={"amount": 361})
    )
    assert len(await call("GET", tx)) == 1 and await stock() == 120
    sale = command("SALE", 3, dz, 120, initial_payment={"amount": 100})
    a, b = await asyncio.gather(post(submit, **sale), post(submit, **sale))
    sid = a["inventory_transaction_id"]
    assert sid == b["inventory_transaction_id"] and await stock() == 84
    assert Decimal(a["balance_due"]) == 260 and len(a["payments"]) == 1
    await post(submit, 409, **dict(sale, notes="changed"))
    source = a["items"][0]["transaction_item_id"]
    ret = await post(submit, **command("CUSTOMER_RETURN", 6, source=source))
    assert Decimal(ret["total"]) == 60 and await stock() == 90
    assert Decimal((await call("GET", f"{tx}/{sid}"))["balance_due"]) == 200
    payment = dict(request_id=str(uuid4()), amount=200, reference_number="bank-1")
    payurl = f"{tx}/{sid}/payments"
    await post(payurl, 409, request_id=str(uuid4()), amount=201)
    first, second = await asyncio.gather(
        post(payurl, **payment), post(payurl, **payment)
    )
    assert first["payment_id"] == second["payment_id"]
    await post(submit, **command("CUSTOMER_RETURN", 1, source=source))
    assert Decimal((await call("GET", f"{tx}/{sid}"))["refund_due"]) == 10
    await post(submit, 409, **command("CUSTOMER_RETURN", 30, source=source))
    supplier = await post(
        submit,
        **command(
            "SUPPLIER_RETURN", 6, source=receipt["items"][0]["transaction_item_id"]
        ),
    )
    assert Decimal(supplier["total"]) == 48 and await stock() == 85
    await post(submit, **command("ADJUSTMENT_IN", 2, notes="Found"))
    await post(submit, **command("ADJUSTMENT_OUT", 2, notes="Damaged"))
    assert await stock() == 85
    draft = await post(submit, **dict(command("SALE", 1, price=10), post=False))
    url = f"{tx}/{draft['inventory_transaction_id']}"
    await call(
        "PATCH", url, 422, items=command("CUSTOMER_RETURN", 1, source=source)["items"]
    )
    await call("PATCH", url, notes="revised")
    await call("DELETE", url, 204)
    await post(url + "/post", 409)
    assert await stock() == 85
    assert Decimal((await call("GET", "inventory/summary"))["net"]) == 290
    assert len(await call("GET", tx + "?limit=2&offset=2")) == 2
    outcomes = await asyncio.gather(
        *(client.post(submit, json=command("SALE", 60, price=1)) for _ in range(2))
    )
    assert sorted(r.status_code for r in outcomes) == [201, 409] and await stock() == 25
    assert (
        Decimal((await call("GET", f"{tx}/{sid}"))["items"][0]["returnable_stock"])
        == 29
    )
    extra = await post(f"categories/{cat}/attributes/by-name", name="Shade")
    assert extra["name"] == "Shade"
    await post(f"categories/{cat}/attributes/by-name", 409, name="shade")
    await post(f"categories/{sub}/attributes/by-name", 409, name="Shade")
    assert any(a["attribute_id"] == extra["attribute_id"] for a in await call("GET", f"categories/{sub}/attributes"))
    assert (await post(f"categories/{unrelated}/attributes/by-name", name="Shade"))["attribute_id"] == extra["attribute_id"]
    await call("PATCH", f"inventory/items/{iid}/status", 409, is_active=False)
    # Split 1 ETB evenly across three units and clear the rounding residual.
    box = await post(
        "measurement-units", name="Pack", symbol="pk", category_id=unit["category_id"]
    )
    await post(
        f"inventory/items/{iid}/units",
        unit_id=box["unit_id"],
        conversion_factor=3,
        can_sell=True,
        can_purchase=True,
    )
    pack = await post(submit, **command("SALE", 1, box["unit_id"], 1))
    credits = []
    for _ in range(3):
        result = await post(
            submit,
            **command(
                "CUSTOMER_RETURN", 1, source=pack["items"][0]["transaction_item_id"]
            ),
        )
        credits.append(Decimal(result["total"]))
    assert sum(credits) == 1 and await stock() == 25
    pack_id = pack["inventory_transaction_id"]
    await post(f"{tx}/{pack_id}/payments", 409, request_id=str(uuid4()), amount=1)
    tiny = await post(
        "measurement-units", name="Small", symbol="sm", category_id=unit["category_id"]
    )
    await post(
        f"inventory/items/{iid}/units",
        unit_id=tiny["unit_id"],
        conversion_factor="0.000001",
        can_sell=True,
        can_purchase=True,
    )
    await post(submit, 422, **command("RECEIPT", "0.000001", tiny["unit_id"], 1))
    legacy = command("RECEIPT", 1, price=10)
    del legacy["post"]
    replay = await post(tx, **legacy)
    assert (await post(tx, **legacy))["inventory_transaction_id"] == replay[
        "inventory_transaction_id"
    ]
    del legacy["request_id"]
    await post(tx, 422, **legacy)
    await call("DELETE", f"{tx}/{replay['inventory_transaction_id']}", 204)
    # A duplicate external reference is a conflict even with a new command key.
    small = await post(submit, **command("SALE", 1, price=10))
    small_pay = f"{tx}/{small['inventory_transaction_id']}/payments"
    await post(
        small_pay, request_id=str(uuid4()), amount=1, reference_number="Receipt1"
    )
    await post(
        small_pay, 409, request_id=str(uuid4()), amount=1, reference_number=" receipt1 "
    )
    partial = await post(
        submit,
        **command(
            "CUSTOMER_RETURN", 1, source=small["items"][0]["transaction_item_id"]
        ),
    )
    assert Decimal(partial["total"]) == 10
    # Concurrent customers cannot claim the same remaining units twice.
    original = (await post(submit, **command("SALE", 2, price=0)))["items"][0][
        "transaction_item_id"
    ]
    responses = await asyncio.gather(
        *(
            client.post(submit, json=command("CUSTOMER_RETURN", 2, source=original))
            for _ in range(2)
        )
    )
    assert (
        sorted(r.status_code for r in responses) == [201, 409] and await stock() == 25
    )
    # Large history must not lose return sources or cap the report.
    from app.core.database import engine

    async with engine.begin() as db:
        await db.execute(
            text(
                "insert into inventory_transactions(transaction_type) select 'RECEIPT' from generate_series(1,117)"
            )
        )
    page = await call("GET", tx + "?offset=100")
    assert any(t["inventory_transaction_id"] == sid for t in page)
    assert Decimal((await call("GET", "inventory/summary"))["net"]) == 350

    # Full reversals retain the original quantity snapshot, require a reason
    # and preserve the original payment as an externally settled obligation.
    full = await post(
        submit, **command("SALE", 1, dz, 120, initial_payment={"amount": 50})
    )
    before = await stock()
    full_id = full["inventory_transaction_id"]
    reverse = f"{tx}/{full_id}/reverse"
    await post(reverse, 422, request_id=str(uuid4()), reason="  ")
    key = str(uuid4())
    corr = await post(reverse, request_id=key, reason="Incorrect order")
    assert corr["reverses_id"] == full_id and corr["posted_by"] == full["created_by"]
    assert Decimal(corr["total"]) == 120 and await stock() == before + 12
    assert (await post(reverse, request_id=key, reason="Incorrect order"))[
        "inventory_transaction_id"
    ] == corr["inventory_transaction_id"]
    await post(reverse, 409, request_id=str(uuid4()), reason="Again")
    await post(
        f"{tx}/{corr['inventory_transaction_id']}/reverse",
        409,
        request_id=str(uuid4()),
        reason="Again",
    )
    orig = await call("GET", f"{tx}/{full_id}")
    assert (
        Decimal(orig["refund_due"]) == 50
        and orig["reversed_by_id"] == corr["inventory_transaction_id"]
    )
    assert orig["payments"][0]["recorded_by"] == orig["posted_by"]
    await post(
        f"{tx}/{sid}/reverse",
        409,
        request_id=str(uuid4()),
        reason="Already partially returned",
    )
    adjust = await post(submit, **command("ADJUSTMENT_IN", 2, notes="Count correction"))
    outcomes = await asyncio.gather(
        *(
            client.post(
                f"{tx}/{adjust['inventory_transaction_id']}/reverse",
                json={"request_id": str(uuid4()), "reason": "Duplicate count"},
            )
            for _ in range(2)
        )
    )
    assert sorted(r.status_code for r in outcomes) == [201, 409] and await stock() == 25
    assert Decimal((await call("GET", "inventory/summary"))["net"]) == 350
    assert await call("GET", "inventory/readiness") == {
        "schema": "20270102081750",
        "writes_paused": False,
    }
    summary = await call("GET", "inventory/summary")
    assert Decimal(summary["refund_due"]) == 61
    assert Decimal(summary["receivable"]) == 60
    assert Decimal(summary["supplier_returns"]) == 48

    # A legacy inventory owner without attributes must be repaired before first use.
    async with engine.begin() as db:
        variant = await db.scalar(
            text(
                "insert into product_variants(product_id) values(:pid) returning product_variant_id"
            ),
            {"pid": other},
        )
        legacy_id = await db.scalar(
            text(
                "insert into inventory_items(product_variant_id,stock_unit_id) values(:v,:u) returning inventory_item_id"
            ),
            {"v": variant, "u": pc},
        )
        await db.execute(
            text(
                "insert into inventory_item_units(inventory_item_id,unit_id,can_purchase,can_sell) values(:id,:u,true,true)"
            ),
            {"id": legacy_id, "u": pc},
        )
    request = command("RECEIPT", 1)
    request["items"][0]["inventory_item_id"] = str(legacy_id)
    await post(submit, 409, **request)
    await post(f"variants/{variant}/attributes", attribute_id=attr, value="52.5")
    assert (await post(submit, **request))["status"] == "POSTED"
    await post(
        f"variants/{variant}/attributes",
        409,
        attribute_id=extra["attribute_id"],
        value="grey",
    )
