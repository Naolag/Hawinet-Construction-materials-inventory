# Hawinet — Construction Material Inventory Management

Hawinet is an inventory-management workspace for a construction-material shop.

## Repository layout
- `backend/` — the existing FastAPI application and tests, relocated without editing their source contents.
- `frontend/` — Next.js App Router visual prototype recreated from the Framer workspace.
- `docs/` — design system, page specifications, business rules, API handoff and architecture notes.

## Frontend
```bash
cd frontend
npm install
npm run dev
```
Workspace data is still a visual prototype with local state; it does not call the backend, connect to inventory tables, or perform real stock movements. Manager sign-in uses Supabase Auth.

See [`docs/manager-authentication.md`](docs/manager-authentication.md) for the Supabase configuration and first manager account setup.

## Backend
The original FastAPI source and tests are under `backend/app` and `backend/tests`. Their contents are preserved. See `backend/README.md` for setup notes.
