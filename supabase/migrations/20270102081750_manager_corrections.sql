-- The original is immutable. One manager correction can point to it.
alter table public.inventory_transactions
  add column reverses_id uuid unique references public.inventory_transactions(inventory_transaction_id) on delete restrict,
  add constraint correction_requires_actor_reason check (
    reverses_id is null or (
      reverses_id <> inventory_transaction_id and created_by is not null
      and nullif(btrim(notes),'') is not null
      and transaction_type in ('CUSTOMER_RETURN','SUPPLIER_RETURN','ADJUSTMENT_IN','ADJUSTMENT_OUT')
    )
  );
