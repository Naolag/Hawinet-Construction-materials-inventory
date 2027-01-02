# Manager and worker access

## Sign up and review

Workers use the Sign up link on `/login`. The form at `/signup` requests a name, email and password. After successful signup the browser returns to sign-in without retaining the signup session. Supabase email confirmation must be disabled, so workers can sign in immediately and see their approval status. No verification email is needed. Manager approval is the sole business access gate; signing in alone does not grant inventory or sales access.

A tagged Supabase Auth registration creates a pending record even when the user has no session. The manager dashboard shows the pending count. Employee Management at `/employees` lists names, emails, request dates, and current decisions. Verify the person and their stated email before granting access, since email ownership is not automatically verified. Managers can approve, reject, revoke or restore access. Each change stores the latest actor and timestamp. A stale review returns HTTP 409. Changing the account email resets access to pending.

Workers sign in at `/login` and reach `/worker`. Pending, rejected and revoked workers see their status and can sign out. The page checks again on focus, on request and every 30 seconds while visible. The API looks up approval on every request. A worker whose approval was revoked cannot post a new sale using an existing session.

## Permissions

| Capability | Approved worker | Manager |
| --- | --- | --- |
| Browse all inventory, purchase/selling prices, stock and unit status | Yes | Yes |
| View shop-wide sales history, net sales, balances and refund obligations | Yes | Yes |
| Create, edit, cancel and post sales and customer return drafts | Yes | Yes |
| Record payments and fully correct eligible sales with a reason | Yes | Yes |
| Create or modify stock receipts, supplier returns and manual adjustments | No | Yes |
| Manage catalog, mappings, employees, settings and full reports | No | Yes |

Refunds and supplier settlements take place outside Hawinet. A customer return requires the original posted sale line. The existing stock, credit and retry checks apply to both roles.

## Deployment

1. Install the two inventory migrations described in [inventory integrity](operations/inventory-integrity.md) before releasing the sales API. Production needs Supabase Auth and its existing `auth.users` table.
2. Apply `supabase/migrations/20270102110000_worker_access.sql` transactionally as the database owner before making signup available. It installs a trigger on Auth inserts and email changes, plus a protected approval table. No existing accounts are enrolled retroactively. Test Auth registration before exposing signup. The API database role needs access to the table and must be able to operate under its row security configuration. Never grant table access to browser roles.
3. Configure Supabase email/password signup in Authentication > Sign In / Providers. Disable Confirm email (the project-wide Auth setting). Verify that signup returns a session without a confirmation email, and that rate limits remain enabled. Existing workers who signed up before the change may need their account activated through Supabase Auth administration; this must not approve their worker access. Retain the approved login redirect URL for each frontend origin, including `https://hawinet-live.vercel.app/login` for production. The display name is provided by the applicant. The trigger never reads a requested role or approval status.
4. Configure the frontend with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_API_BASE_URL`. Configure FastAPI with `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DATABASE_URL` and `CORS_ALLOWED_ORIGINS`. Keep privileged keys and database credentials out of the browser.
5. Deploy FastAPI before the frontend. Keep manager provisioning in a trusted Supabase administrative environment using `app_metadata.role=manager`. The signup form cannot grant manager permissions.
6. Verify login, the dashboard count, pending status, approval, a sales read and revocation in separate sessions. Use a test database for stock movements. To withdraw this feature, restore the prior apps before removing the signup trigger. Preserve the access decisions for reconciliation.

## API boundary

FastAPI verifies bearer tokens through Supabase Auth. Manager routes require trusted app metadata. The signed-in account endpoint `GET /api/v1/account/access` exposes only the caller’s worker status. The manager endpoints are `GET /api/v1/workers`, `GET /api/v1/workers/pending-count` and `PATCH /api/v1/workers/{user_id}`. The read-only worker inventory endpoint `GET /api/v1/sales/inventory` returns every configured inventory item and unit, including inactive or purchase-only items and both prices. The worker API under `/api/v1/sales` accepts only sales and customer returns and checks the stored document type on reads and mutations. The public process health endpoint remains `/health`.

## Local verification

Use the disposable PostgreSQL setup in the inventory guide. With the same test URL, run `python -m pytest -q tests/test_worker_sales.py` from the backend. The test creates and removes a separate database and uses a local stand-in for Supabase Auth. It requires CREATEDB and permission to create test roles. Never run the fixtures on a hosted database.
