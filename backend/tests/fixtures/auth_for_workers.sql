-- Disposable PostgreSQL only. Supabase already provides these roles and tables.
do $$ begin
  if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
  if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create table auth.users (
  id uuid primary key, email text, raw_app_meta_data jsonb, raw_user_meta_data jsonb
);
