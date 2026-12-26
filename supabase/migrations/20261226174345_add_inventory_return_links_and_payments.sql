ALTER TABLE public.inventory_transactions
    ALTER COLUMN transaction_date SET NOT NULL;

ALTER TABLE public.inventory_transaction_items
    ADD COLUMN original_transaction_item_id uuid;

ALTER TABLE public.inventory_transaction_items
    ADD CONSTRAINT inventory_transaction_items_original_transaction_item_fkey
    FOREIGN KEY (original_transaction_item_id)
    REFERENCES public.inventory_transaction_items(transaction_item_id)
    ON DELETE RESTRICT;

CREATE INDEX inventory_transaction_items_original_idx
    ON public.inventory_transaction_items (original_transaction_item_id);

CREATE TABLE public.inventory_transaction_payments (
    payment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    inventory_transaction_id uuid NOT NULL
        REFERENCES public.inventory_transactions(inventory_transaction_id)
        ON DELETE RESTRICT,
    amount numeric NOT NULL,
    payment_method text,
    reference_number varchar,
    notes text,
    payment_date timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT inventory_transaction_payments_amount_check CHECK (amount > 0)
);

CREATE INDEX inventory_transaction_payments_transaction_idx
    ON public.inventory_transaction_payments (inventory_transaction_id);

ALTER TABLE public.inventory_transaction_payments ENABLE ROW LEVEL SECURITY;
