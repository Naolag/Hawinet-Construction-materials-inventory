-- Run as ONE transaction after either successful verification or rollback.
set local lock_timeout='5s';
do $$
declare tab text;
begin
  foreach tab in array array['attributes','categories','category_attributes','inventory_item_units',
    'inventory_items','inventory_transaction_items','inventory_transaction_payments','inventory_transactions',
    'measurement_unit_categories','measurement_units','product_variants','products','variant_attributes']
  loop
    execute format('drop trigger hawinet_release_pause on public.%I', tab);
  end loop;
end $$;
drop function hawinet_release.block_writes();
drop schema hawinet_release;
