# Inventory integrity release

This change coordinates the manager frontend, FastAPI and PostgreSQL 17. The live branch at the start of the review was frontend/framer-replica-v2 at 8178fe5f. The main branch serves a separate demo.

## Decisions to confirm before promotion

- The product key is category, trimmed case-insensitive name and trimmed case-insensitive brand. Blank and absent brands have the same identity. Reactivation uses PATCH by ID. The deleted_at timestamp retains deletion history. A base product that owns inventory cannot acquire variants. Products with variants hold inventory by variant.
- Variants require at least one distinct category-assigned value. Repair of legacy empty variants requires a manager to supply a genuine value. Existing attributes cannot be changed after transaction lines reference the variant. Review the existing Cement / Pipe mapping with the business owner before trading. This release leaves production rows as found.
- Adjustments accept active mappings independently of purchasing and selling permissions. They require an explanation. Archive inventory only with zero stock and no drafts. Resolve active inventory before archiving its product.
- A posted customer return credits its source sale. The response exposes credit_total, balance_due and refund_due. A refund due records an obligation. No cash payout or customer account settlement occurs here. Supplier returns carry proportional cost when available. Supplier accounts payable, actual refund disbursement, posted document reversal, and additional employee permissions remain outside this release.
- The existing six-place monetary scale remains in place. A partial return allocates the change in cumulative original line value, rounded half up. The last fraction clears the original value. Six-place stock precision is enforced before writing. No stock figures across unlike units are added together.

## API changes

All paths below use /api/v1 and require manager authentication.

- POST /inventory/submit accepts the transaction document, a UUID request_id, a boolean post and an optional initial_payment with amount and payment_method. The operation creates a draft or atomically creates and posts a transaction with its initial sale payment. Each distinct action needs a fresh ID. Retry an uncertain result with the same ID and identical request. Conflicting reuse returns 409. A successful replay returns the existing resource, which may have subsequent activity.
- POST /inventory/transactions for drafts and POST /inventory/transactions/{id}/payments now require request_id too. An older client without a request ID fails validation before a new sale can be created. The manager preserves pending keys for identical requests in the same browser tab. After a tab is closed or details change, check history before creating another command.
- PATCH /inventory/transactions/{id} edits a draft. DELETE on the same route marks a draft VOID with an actor and time. Posted records cannot be cancelled. Return input links to an original posted transaction item and omits unit_price. Eligible original lines include returnable_stock in canonical units.
- GET /inventory/transactions supports limit and offset, default 100 and maximum 250 per page. The manager currently loads successive pages for search and original-line selection. GET /inventory/summary computes all-time sales and returns from the posted ledger. GET /inventory/variant-labels supplies descriptions.
- POST /products/{id}/variants requires an attributes array of attribute_id and value objects. POST /categories/{id}/attributes/by-name atomically finds or creates the global attribute and assigns it.
- Prices and quantities accept decimal strings. New measurement units need a category. Master units referenced by an active mapping or a category default are protected.

## Reproduce the integration test

Use an empty, disposable local PostgreSQL 17 database and Python 3.12. The SQL fixture has schema only and omits the unrelated buyers table. It is a test snapshot, unsuitable as an installation migration. The test inserts synthetic records and intentionally leaves them for inspection.

From the repository root with an activated disposable Python environment and a local database named hawinet_test, run the following.

```sh
python -m pip install -r backend/requirements.txt
psql -h 127.0.0.1 -U postgres -d hawinet_test -v ON_ERROR_STOP=1 -1 \
  -f backend/tests/fixtures/pre_integrity.sql \
  -f supabase/migrations/20270101190250_inventory_integrity.sql
export HAWINET_TEST_DATABASE_URL=postgresql+asyncpg://postgres@127.0.0.1/hawinet_test
(cd backend && python -m pytest -q)
(cd frontend && npm ci && npm run typecheck && npm run lint && npm run build)
```

The database integration test skips without HAWINET_TEST_DATABASE_URL. It uses a synthetic manager identity. Use a fresh empty database for each invocation. The frontend build needs the intended public API URL and Supabase browser settings for interactive use. Never supply a privileged key to the browser.

## Rollout and rollback

1. Verify backups and restore in staging. Check invalid names, null active states, duplicate identities or payment references, invalid stock movements, historic returns, blank variants and unmapped items. Resolve any data ambiguity with the owner. Never apply the fixture to a real project.
2. Rehearse the migration in a single transaction in staging. The generated line_total expression requires PostgreSQL 17 and may rewrite transaction lines. Verify the API role can access inventory_commands and the stock view with security invoker enabled. The new command table uses RLS with no direct client access.
3. Deploy the paired API and manager builds to staging. Exercise real Supabase manager, expired session and nonmanager flows, all six transaction types, loss of response and repeat submission, returns against older sales, reports and concurrent operators. Reconcile stock, credits, payment and actor fields against PostgreSQL.
4. During an approved release window pause writes, back up the database, recheck migration preconditions and apply the migration once. Release API then frontend, refresh clients, verify versions and smoke-test reads before reopening writes. Avoid running mismatched writers during promotion.
5. If verification fails before reopening writes, revert both builds together and restore the verified snapshot if required. After new transactions exist, preserve the new ledger, stop writes and reconcile before recovery. A blind database restore could discard valid sales. Keep command receipts while retries remain possible.
