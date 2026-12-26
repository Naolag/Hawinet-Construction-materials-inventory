# Manager authentication

The frontend uses Supabase Auth email and password sign-in. Workspace pages require a verified Supabase session whose trusted `app_metadata.role` is `manager`. The FastAPI `/api/v1` router applies the same manager rule to every API route. Missing or invalid credentials return `401`; an account without the manager role returns `403` from the API and is sent to `/unauthorized` in the frontend.

The role is read from `app_metadata`, which users cannot change through the normal account update flow. The app does not provide public sign-up, role assignment, or worker access. Worker permissions remain a separate design task.

## Configure the applications

Copy each `.env.example` to the corresponding local environment file and fill in the same Supabase project URL and publishable key:

- Frontend: `frontend/.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Backend: `backend/.env` with `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, in addition to the existing `DATABASE_URL`.
- Backend: set `CORS_ALLOWED_ORIGINS` to the comma-separated origins that host the frontend. Keep the localhost origins for local development; add the deployed frontend origin for production.

The publishable key (or the older `anon` key) is intended for client applications. Do not put a Supabase `service_role` key in either application environment. The browser never receives the backend database URL.

## Provision the first manager

The connected Supabase Auth project had no users when this implementation was started. Create the manager account through a trusted administrator process, then set its `app_metadata.role` to `manager` using the Supabase Auth Admin API from a trusted server or administrative environment. Do not set this role in `user_metadata`, from the browser, or through a public endpoint. Keep any service-role credential in that trusted environment only.

After provisioning the manager and configuring both apps, restart the backend and frontend. Visit `/login`, sign in with the manager credentials, then call the API with the session access token as `Authorization: Bearer <access-token>`.

## Checks and limits

- `/health` remains public for availability checks. Every route under `/api/v1` requires manager authentication.
- The frontend refreshes and verifies sessions with Supabase before serving protected workspace pages.
- The backend asks Supabase Auth to verify each bearer token and reads the returned `app_metadata`; it does not trust a role supplied in a request body or header.
- Auth configuration is fail-closed. If the backend has no Supabase URL or publishable key, protected API requests return `503`.
- No database schema or existing database record is changed by this feature.
- The current backend database connection still uses its configured database role. This application-level manager gate does not change PostgreSQL grants or RLS policies.
