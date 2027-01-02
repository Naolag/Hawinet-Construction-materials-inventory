# Hawinet — Construction Material Inventory Management

Hawinet is an inventory-management workspace for a construction-material shop.

## Repository layout
- `backend/` — FastAPI application and integration tests.
- `frontend/` — Next.js manager and worker workspaces.
- `docs/` — design system, page specifications, business rules, API handoff and architecture notes.

## Frontend
```bash
cd frontend
npm install
npm run dev
```
The connected workspaces use Supabase Auth and the FastAPI inventory ledger. Workers register at `/signup`, sign in at `/login` and use `/worker` after a manager approves them at `/employees`.

See [`docs/manager-authentication.md`](docs/manager-authentication.md) for the Supabase configuration, manager provisioning, worker permissions and release checks.

## Backend
FastAPI source and tests are under `backend/app` and `backend/tests`. See `backend/README.md` for setup notes.
