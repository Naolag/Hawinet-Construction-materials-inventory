-- Only for this paired release, after one or both migrations and BEFORE resume.
-- Apply as a new compensating migration, never edit hosted migration history.
set local lock_timeout='5s';
do $$
begin
  if to_regnamespace('hawinet_release') is null or
     (select count(*) from pg_trigger where tgname='hawinet_release_pause'
        and tgfoid=to_regprocedure('hawinet_release.block_writes()') and tgenabled='O')<>13 then
    raise exception 'Release pause is absent or incomplete. Stop and investigate.';
  end if;
end $$;
lock table public.inventory_commands in access exclusive mode;
do $$
begin
  if exists(select from public.inventory_commands) or exists(select from public.inventory_transactions)
     or exists(select from public.inventory_transaction_payments) or exists(select from public.inventory_transaction_items)
  then raise exception 'New activity detected. Preserve the ledger and reconcile before recovery.'; end if;
end $$;
alter table public.inventory_transactions drop constraint if exists correction_requires_actor_reason, drop column if exists reverses_id;
drop table public.inventory_commands;
drop index public.sale_payment_reference;
drop index public.transactions_history_idx;
drop index public.inventory_item_units_unit_idx;
drop index public.inventory_items_stock_unit_idx;
drop index public.products_category_idx;
alter table public.inventory_transaction_payments drop column recorded_by;
alter table public.inventory_transactions drop constraint adjustment_reason,
 drop column created_by, drop column posted_by, drop column cancelled_by, drop column cancelled_at;
alter table public.inventory_transaction_items alter column line_total set expression as (quantity * unit_price);
alter table public.inventory_transaction_items drop constraint stock_movement_exact, drop column return_value;
alter table public.categories drop constraint category_nonblank;
alter table public.variant_attributes drop constraint variant_nonblank;
create unique index products_name_unique on public.products(lower(name)) where name is not null;
drop index public.products_catalog_identity;
alter table public.products drop constraint product_nonblank, alter column name drop not null,
 alter column is_active drop not null, alter column is_active drop default;
-- The hosted stock view already used security_invoker before this release.
