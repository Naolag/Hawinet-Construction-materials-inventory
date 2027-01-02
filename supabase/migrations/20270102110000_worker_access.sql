-- Only FastAPI can read decisions. Supabase Auth creates a request even when
-- email confirmation means the browser does not yet have a session.
create table public.worker_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','approved','rejected','revoked')),
  decided_by uuid,
  decided_at timestamptz,
  revision integer not null default 0,
  constraint worker_decision check (
    (status='pending' and decided_by is null and decided_at is null) or
    (status<>'pending' and decided_by is not null and decided_by<>user_id and decided_at is not null)
  )
);
alter table public.worker_access enable row level security;
revoke all on public.worker_access from public, anon, authenticated;
create index worker_review_queue on public.worker_access(status,requested_at desc);

create function public.hawinet_worker_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.raw_user_meta_data->>'hawinet_signup' = 'worker'
       and coalesce(new.raw_app_meta_data->>'role','') <> 'manager'
       and new.email is not null then
      insert into public.worker_access(user_id,full_name,email)
      values(new.id,coalesce(nullif(left(btrim(new.raw_user_meta_data->>'full_name'),100),''),'Worker'),new.email);
    end if;
  elsif new.email is distinct from old.email then
    -- Approval is tied to the email the manager reviewed.
    update public.worker_access set email=coalesce(new.email,''), status='pending',
      decided_by=null,decided_at=null,requested_at=now(),revision=revision+1
      where user_id=new.id;
  end if;
  return new;
end $$;
revoke all on function public.hawinet_worker_request() from public, anon, authenticated;
create trigger hawinet_worker_request after insert or update of email on auth.users
  for each row execute function public.hawinet_worker_request();
