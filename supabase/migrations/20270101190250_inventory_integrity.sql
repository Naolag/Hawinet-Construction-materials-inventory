-- PostgreSQL 17. Run in one transaction before deploying the API.
-- Fail on invalid existing data instead of silently rewriting catalog identities.
alter table public.products
  alter column is_active set default true, alter column is_active set not null,
  alter column name set not null, add constraint product_nonblank check (btrim(name) <> '');
create unique index products_catalog_identity on public.products
  (category_id, lower(btrim(name)), lower(btrim(coalesce(brand,''))));
drop index public.products_name_unique;
alter table public.categories add constraint category_nonblank check (btrim(name) <> '');
alter table public.variant_attributes add constraint variant_nonblank check (btrim(value) <> '');
alter table public.inventory_transaction_items
  add column return_value numeric(30,6) check (return_value is null or (return_value >= 0 and original_transaction_item_id is not null)),
  add constraint stock_movement_exact check (stock_quantity > 0 and stock_quantity = quantity * conversion_factor);
-- Allocate cumulative return value at posting so the final fraction clears the original exactly.
alter table public.inventory_transaction_items alter column line_total
  set expression as (coalesce(return_value, quantity * unit_price));
alter table public.inventory_transactions
  add column created_by uuid, add column posted_by uuid, add column cancelled_by uuid,
  add column cancelled_at timestamptz,
  add constraint adjustment_reason check (transaction_type not in ('ADJUSTMENT_IN','ADJUSTMENT_OUT')
    or nullif(btrim(notes),'') is not null) not valid;
alter table public.inventory_transaction_payments add column recorded_by uuid;
create unique index sale_payment_reference on public.inventory_transaction_payments
  (inventory_transaction_id,lower(btrim(reference_number))) where nullif(btrim(reference_number),'') is not null;
create table public.inventory_commands (
  request_id uuid primary key,
  actor_id uuid not null,
  command jsonb not null,
  result_id uuid not null,
  created_at timestamptz not null default now()
);
alter table public.inventory_commands enable row level security;
create index inventory_commands_result on public.inventory_commands(result_id);
create index products_category_idx on public.products(category_id);
create index inventory_items_stock_unit_idx on public.inventory_items(stock_unit_id);
create index inventory_item_units_unit_idx on public.inventory_item_units(unit_id);
create index transactions_history_idx on public.inventory_transactions(created_at desc, inventory_transaction_id desc);
alter view public.inventory_stock_balances set (security_invoker=true);
