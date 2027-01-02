-- Release operator only. Run the entire file in ONE transaction before migrations.
-- The DDL locks drain existing writes. Abort if the audited empty ledger changed.
set local lock_timeout='5s';
create schema hawinet_release;
revoke all on schema hawinet_release from public;
create function hawinet_release.block_writes() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  raise exception 'Hawinet maintenance. Refresh after the release.' using errcode='55000';
end $$;
do $$
declare tab text;
begin
  foreach tab in array array['attributes','categories','category_attributes','inventory_item_units',
    'inventory_items','inventory_transaction_items','inventory_transaction_payments','inventory_transactions',
    'measurement_unit_categories','measurement_units','product_variants','products','variant_attributes']
  loop
    execute format('create trigger hawinet_release_pause before insert or update or delete or truncate on public.%I for each statement execute function hawinet_release.block_writes()',tab);
  end loop;
  if exists(select from public.inventory_transactions) or exists(select from public.inventory_transaction_items)
     or exists(select from public.inventory_transaction_payments)
     or to_regclass('public.inventory_commands') is not null
     or to_regclass('public.products_name_unique') is null then
    raise exception 'Release preconditions changed. Reconcile data and version before proceeding.';
  end if;
end $$;
