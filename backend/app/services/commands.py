"""Keep the command receipt and its effects in the same database transaction."""

from app.services.inventory import InventoryError
from sqlalchemy import text


async def replay_id(db, data, resource):
    params = {
        "key": data.request_id,
        "actor": db.info["actor"],
        "body": data.model_dump_json(),
        "resource": str(resource),
    }
    await db.execute(
        text(
            "select pg_advisory_xact_lock(hashtextextended(cast(:key as uuid)::text, 0))"
        ),
        params,
    )
    row = (
        await db.execute(
            text("""
        select result_id, actor_id=:actor and command=jsonb_build_object(
          'resource', cast(:resource as text), 'body', cast(:body as jsonb)) as matches
        from inventory_commands where request_id=:key
    """),
            params,
        )
    ).first()
    if row and not row.matches:
        raise InventoryError(
            409,
            "Request already used with different details. Refresh and check history.",
        )
    return row.result_id if row else None


async def remember(db, data, resource, result_id):
    await db.execute(
        text("""
        insert into inventory_commands(request_id,actor_id,command,result_id)
        values(:key,:actor,jsonb_build_object('resource',cast(:resource as text),'body',cast(:body as jsonb)),:result)
    """),
        {
            "key": data.request_id,
            "actor": db.info["actor"],
            "body": data.model_dump_json(),
            "resource": str(resource),
            "result": result_id,
        },
    )
