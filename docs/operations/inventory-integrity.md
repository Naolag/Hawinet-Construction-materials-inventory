# Inventory integrity release

This change coordinates the manager frontend, FastAPI and PostgreSQL 17. The live branch at the start of the review was frontend/framer-replica-v2 at 8178fe5f. The main branch serves a separate demo.

## Business rules and limits

- The product key is category, trimmed case-insensitive name and trimmed case-insensitive brand. Blank and absent brands have the same identity. Reactivation uses PATCH by ID. The deleted_at timestamp retains deletion history. A base product that owns inventory cannot acquire variants. Products with variants hold inventory by variant.
- Variants require at least one distinct category-assigned value. Repair of legacy empty variants requires a manager to supply a genuine value. Existing attributes cannot be changed after transaction lines reference the variant. Review the existing Cement / Pipe mapping with the business owner before trading. This release leaves production rows as found.
- Adjustments accept active mappings independently of purchasing and selling permissions. They require an explanation. Archive inventory only with zero stock and no drafts. Resolve active inventory before archiving its product.
- A posted customer return credits its source sale. The response exposes credit_total, balance_due and refund_due. A refund due records an obligation. No cash payout or customer account settlement occurs here. Supplier returns carry proportional cost when available. The manager tracks the calculated amounts only. Refunds and supplier settlements occur externally. External payments do not change these figures. Priced supplier returns show merchandise value, which can differ from money owed. Additional employee roles remain outside this release.
- The existing six-place monetary scale remains in place. A partial return allocates the change in cumulative original line value, rounded half up. The last fraction clears the original value. Six-place stock precision is enforced before writing. No stock figures across unlike units are added together.

## API changes

All paths below use /api/v1 and require manager authentication.

- POST /inventory/submit accepts the transaction document, a UUID request_id, a boolean post and an optional initial_payment with amount and payment_method. The operation creates a draft or atomically creates and posts a transaction with its initial sale payment. Each distinct action needs a fresh ID. Retry an uncertain result with the same ID and identical request. Conflicting reuse returns 409. A successful replay returns the existing resource, which may have subsequent activity.
- POST /inventory/transactions for drafts and POST /inventory/transactions/{id}/payments now require request_id too. An older client without a request ID fails validation before a new sale can be created. The manager preserves pending keys for identical requests in the same browser tab. After a tab is closed or details change, check history before creating another command.
- PATCH /inventory/transactions/{id} edits a draft. DELETE on the same route marks a draft VOID with an actor and time. Posted records cannot be cancelled. Return input links to an original posted transaction item and omits unit_price. Eligible original lines include returnable_stock in canonical units.
- GET /inventory/transactions supports limit and offset, default 100 and maximum 250 per page. The manager currently loads successive pages for search and original-line selection. GET /inventory/summary computes all-time sales and returns from the posted ledger. GET /inventory/variant-labels supplies descriptions.
- POST /products/{id}/variants requires an attributes array of attribute_id and value objects. POST /categories/{id}/attributes/by-name atomically finds or creates the global attribute and assigns it.
- Prices and quantities accept decimal strings. New measurement units need a category. Master units referenced by an active mapping or a category default are protected.

- POST /inventory/transactions/{id}/reverse requires a UUID request_id and a nonempty reason. A manager may fully correct an original posted sale, receipt or adjustment once. The linked opposite document uses the original quantities and factors and goes through ordinary stock and return checks. Prior returns, insufficient stock, inactive mappings and reverse-of-reverse attempts block the action. The original payment remains in history. A fully corrected paid sale increases the refund obligation. Corrected sales and receipts appear as linked returns, so gross sales retain the original amount and net sales reflect the correction.
- GET /inventory/readiness is a manager-only probe for schema compatibility, inventory table privileges and release pause status. The general /health route remains a process check.
- The manager can inspect creation, posting, cancellation and payment actor IDs, reason and linked correction in Transactions → Details. This history is limited to recorded fields and does not cover every catalog edit.

## Reproduce the integration test

Use an empty, disposable local PostgreSQL 17 database and Python 3.12. The SQL fixture has schema only and omits the unrelated buyers table. It is a test snapshot, unsuitable as an installation migration. The test inserts synthetic records and intentionally leaves them for inspection.

From the repository root with an activated disposable Python environment and a local database named hawinet_test, run the following.

```sh
python -m pip install -r backend/requirements.txt
psql -h 127.0.0.1 -U postgres -d hawinet_test -v ON_ERROR_STOP=1 -1 \
  -f backend/tests/fixtures/pre_integrity.sql \
  -f supabase/migrations/20270101190250_inventory_integrity.sql \
  -f supabase/migrations/20270102081750_manager_corrections.sql
export HAWINET_TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1/hawinet_test
(cd backend && python -m pytest -q)
(cd frontend && npm ci && npm run typecheck && npm run lint && npm run build)
```

The two database tests skip without HAWINET_TEST_DATABASE_URL. The release rehearsal creates and drops its own randomly named disposable database and requires local CREATEDB permission. It uses a synthetic manager identity. Use a fresh empty database for each invocation. The frontend build needs the intended public API URL and Supabase browser settings for interactive use. Never supply a privileged key to the browser.

## Production approval and rollout

This deployment is pending owner approval. Recheck every identifier before executing. No separately hosted staging service or Supabase branch was available for this rehearsal.

| Check | Baseline on 2 January 2027 |
| --- | --- |
| GitHub | PR 6 into frontend/framer-replica-v2, original commit 8178fe5f0f2917dc2153007652653df9a253b89a |
| Render | hawinet-api, deployment dep-dcq1qk8ae00c73f9kopg, auto-deploys commits to the live branch |
| Vercel | hawinet-live.vercel.app, deployment dpl_3qy1ZdvKa9e4dNQsutdLy2WMkiHx, same commit |
| Supabase | misrak Shop, PostgreSQL 17.12, four migrations through 20261226174345 |
| Business data | 3 products, 3 categories, 49 units, 2 variants missing attributes, 1 inventory item, zero stock, zero transaction headers, lines and payments |

### Before merging

1. Confirm owner approval of the exact PR head and maintenance window. Keep main and the demo release unchanged. Verify no new commits, duplicate identities, active-state issues, pending migrations, or ledger activity. Check that the existing two incomplete variants cannot be selected. The manager must supply genuine attributes and confirm the existing Cement / Pipe mapping before using that item.
2. Confirm a restorable backup and capture the existing release references. The local schema rehearsal does not verify hosted backups. If the backup, deployment permissions or access to a manager session cannot be established, stop before pausing writes.
3. Run backend/operations/pause.sql once in a single database transaction. It blocks writes to 13 catalog and inventory tables while allowing reads. It aborts if transactions already exist. Verify the 13 enabled triggers and unchanged ledger. Do not apply the test fixture or any SQL in the tests directory to production.
4. Apply 20270101190250_inventory_integrity.sql and then 20270102081750_manager_corrections.sql through the Supabase migration process, each transactionally, using the reviewed files. Verify both versions, the old/new index swap, generated line total, RLS on inventory_commands, view permissions and count reconciliation. The first migration changes a PostgreSQL 17 generated expression and may rewrite the line table.

### Coordinated promotion

5. Merge only the approved head into frontend/framer-replica-v2 with writes paused. The merge can launch both hosting builds. Wait for the production Render service and Vercel manager alias to match the same merge commit. Check the production API URL and CORS origin, and confirm the demo remains on its original branch. A green Vercel preview does not verify Render.
6. Verify public health, anonymous rejection and a real manager session. GET /api/v1/inventory/readiness must report schema 20270102081750 and writes_paused true. Check the manager dashboard, transactions, inventory, variant labels and reports against read-only Supabase counts. No production synthetic transactions are needed.
7. Run backend/operations/resume.sql in a single transaction only after all prior checks succeed. Verify readiness now reports writes_paused false. Refresh manager clients. Monitor failed submission, posting and payment requests, then reconcile the first real transaction with the operator.

### Recovery

- If the pause fails, its transaction must roll back. If the first migration fails, verify no schema changes committed, then resume with the original builds. If only the first migration was applied, keep writes paused and retry the second after resolving the cause, or run the partial-release recovery supported by the rollback script.
- Before resuming, roll back both hosting deployments to the recorded good versions and prevent an unreviewed automatic redeploy. Apply backend/operations/rollback-before-reopen.sql as a compensating migration. Verify the original schema, app reads and catalog counts, then run resume.sql. Keep hosted migration history intact. A later retry requires a new forward migration plan.
- After reopening, the rollback script will refuse to run. Preserve any new business records. Pause further operations through the hosting controls, take a fresh snapshot and reconcile before a forward fix or a reviewed recovery. Do not restore an older snapshot over newer sales.
