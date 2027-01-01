-- Test-only schema from the pre-change catalog. Never run against a hosted project.
create table attributes (attribute_id uuid default gen_random_uuid() not null, created_at timestamp with time zone default now() not null, name character varying not null);
create table categories (name character varying not null, description character varying, category_id uuid default gen_random_uuid() not null, parent_category_id uuid, created_at timestamp without time zone default now() not null, is_active boolean default true not null, deleted_at timestamp with time zone);
create table category_attributes (category_attribute_id uuid default gen_random_uuid() not null, created_at timestamp with time zone default now() not null, category_id uuid not null, attribute_id uuid not null);
create table inventory_item_units (inventory_item_unit_id uuid default gen_random_uuid() not null, inventory_item_id uuid not null, unit_id uuid not null, conversion_factor numeric(20,6) default 1 not null, can_purchase boolean default false not null, can_sell boolean default false not null, purchase_price numeric(20,6), selling_price numeric(20,6), created_at timestamp with time zone default now() not null, is_active boolean default true not null);
create table inventory_items (inventory_item_id uuid default gen_random_uuid() not null, product_id uuid, product_variant_id uuid, stock_unit_id uuid not null, created_at timestamp with time zone default now() not null, is_active boolean default true not null);
create table inventory_transaction_items (transaction_item_id uuid default gen_random_uuid() not null, inventory_transaction_id uuid not null, inventory_item_id uuid not null, unit_id uuid not null, quantity numeric(20,6) not null, conversion_factor numeric(20,6) not null, stock_quantity numeric(20,6) generated always as ((quantity * conversion_factor)) stored, unit_price numeric(20,6), line_total numeric(30,6) generated always as ((quantity * unit_price)) stored, created_at timestamp with time zone default now() not null, original_transaction_item_id uuid);
create table inventory_transaction_payments (payment_id uuid default gen_random_uuid() not null, inventory_transaction_id uuid not null, amount numeric not null, payment_method text, reference_number character varying, notes text, payment_date timestamp with time zone default now() not null, created_at timestamp with time zone default now() not null);
create table inventory_transactions (inventory_transaction_id uuid default gen_random_uuid() not null, transaction_type character varying(30) not null, transaction_date timestamp with time zone default now() not null, reference_number character varying(100), notes text, status character varying(20) default 'DRAFT'::character varying not null, created_at timestamp with time zone default now() not null, posted_at timestamp with time zone);
create table measurement_unit_categories (category_id uuid default gen_random_uuid() not null, name character varying(100) not null, description text, default_unit_id uuid not null, created_at timestamp with time zone default now() not null, is_active boolean default true not null);
create table measurement_units (unit_id uuid default gen_random_uuid() not null, name character varying(100) not null, symbol character varying(20) not null, created_at timestamp with time zone default now() not null, is_active boolean default true not null, category_id uuid);
create table product_variants (product_variant_id uuid default gen_random_uuid() not null, created_at timestamp with time zone default now() not null, product_id uuid not null);
create table products (product_id uuid default gen_random_uuid() not null, created_at timestamp with time zone default now() not null, description character varying, name character varying, is_active boolean, quantity integer, price numeric, brand character varying, category_id uuid not null, deleted_at timestamp with time zone);
create table variant_attributes (variant_attribute_id uuid default gen_random_uuid() not null, created_at timestamp with time zone default now() not null, attribute uuid not null, variant uuid not null, value character varying not null, is_universal boolean default false not null);
alter table attributes add constraint attribute_pkey PRIMARY KEY (attribute_id);
alter table attributes add constraint attributes_name_unique UNIQUE (name);
alter table categories add constraint categories_pkey PRIMARY KEY (category_id);
alter table category_attributes add constraint category_attribute_pkey PRIMARY KEY (category_attribute_id);
alter table category_attributes add constraint category_attribute_unique UNIQUE (category_id, attribute_id);
alter table category_attributes add constraint category_attributes_category_attribute_unique UNIQUE (category_id, attribute_id);
alter table inventory_items add constraint inventory_item_owner_check CHECK ((((product_id IS NOT NULL) AND (product_variant_id IS NULL)) OR ((product_id IS NULL) AND (product_variant_id IS NOT NULL))));
alter table inventory_item_units add constraint inventory_item_units_conversion_check CHECK ((conversion_factor > (0)::numeric));
alter table inventory_item_units add constraint inventory_item_units_pkey PRIMARY KEY (inventory_item_unit_id);
alter table inventory_item_units add constraint inventory_item_units_price_check CHECK ((((purchase_price IS NULL) OR (purchase_price >= (0)::numeric)) AND ((selling_price IS NULL) OR (selling_price >= (0)::numeric))));
alter table inventory_item_units add constraint inventory_item_units_unique UNIQUE (inventory_item_id, unit_id);
alter table inventory_item_units add constraint inventory_item_units_usage_check CHECK ((can_purchase OR can_sell));
alter table inventory_items add constraint inventory_items_pkey PRIMARY KEY (inventory_item_id);
alter table inventory_transaction_items add constraint inventory_transaction_items_conversion_check CHECK ((conversion_factor > (0)::numeric));
alter table inventory_transaction_items add constraint inventory_transaction_items_pkey PRIMARY KEY (transaction_item_id);
alter table inventory_transaction_items add constraint inventory_transaction_items_price_check CHECK (((unit_price IS NULL) OR (unit_price >= (0)::numeric)));
alter table inventory_transaction_items add constraint inventory_transaction_items_quantity_check CHECK ((quantity > (0)::numeric));
alter table inventory_transaction_payments add constraint inventory_transaction_payments_amount_check CHECK ((amount > (0)::numeric));
alter table inventory_transaction_payments add constraint inventory_transaction_payments_pkey PRIMARY KEY (payment_id);
alter table inventory_transactions add constraint inventory_transaction_posted_check CHECK (((((status)::text = 'POSTED'::text) AND (posted_at IS NOT NULL)) OR ((status)::text <> 'POSTED'::text)));
alter table inventory_transactions add constraint inventory_transaction_status_check CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'POSTED'::character varying, 'VOID'::character varying])::text[])));
alter table inventory_transactions add constraint inventory_transaction_type_check CHECK (((transaction_type)::text = ANY ((ARRAY['RECEIPT'::character varying, 'SALE'::character varying, 'CUSTOMER_RETURN'::character varying, 'SUPPLIER_RETURN'::character varying, 'ADJUSTMENT_IN'::character varying, 'ADJUSTMENT_OUT'::character varying])::text[])));
alter table inventory_transactions add constraint inventory_transactions_pkey PRIMARY KEY (inventory_transaction_id);
alter table measurement_unit_categories add constraint measurement_unit_categories_name_unique UNIQUE (name);
alter table measurement_unit_categories add constraint measurement_unit_categories_pkey PRIMARY KEY (category_id);
alter table measurement_units add constraint measurement_units_category_unit_unique UNIQUE (category_id, unit_id);
alter table measurement_units add constraint measurement_units_pkey PRIMARY KEY (unit_id);
alter table product_variants add constraint product_variant_pkey PRIMARY KEY (product_variant_id);
alter table products add constraint products_pkey PRIMARY KEY (product_id);
alter table variant_attributes add constraint variant_attribute_pkey PRIMARY KEY (variant_attribute_id);
alter table variant_attributes add constraint variant_attribute_unique UNIQUE (variant, attribute);
alter table variant_attributes add constraint variant_attributes_variant_attribute_unique UNIQUE (variant, attribute);
alter table inventory_transaction_items add constraint inventory_transaction_item_allowed_unit_fkey FOREIGN KEY (inventory_item_id, unit_id) REFERENCES inventory_item_units(inventory_item_id, unit_id) ON DELETE RESTRICT;
alter table measurement_unit_categories add constraint measurement_unit_categories_default_unit_same_category_fkey FOREIGN KEY (category_id, default_unit_id) REFERENCES measurement_units(category_id, unit_id) ON DELETE RESTRICT;
alter table measurement_units add constraint measurement_units_category_id_fkey FOREIGN KEY (category_id) REFERENCES measurement_unit_categories(category_id) ON DELETE RESTRICT;
alter table product_variants add constraint product_variant_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(product_id) ON UPDATE CASCADE ON DELETE RESTRICT;
alter table categories add constraint categories_parent_category_id_fkey FOREIGN KEY (parent_category_id) REFERENCES categories(category_id);
alter table products add constraint products_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories(category_id) ON UPDATE RESTRICT ON DELETE RESTRICT;
alter table category_attributes add constraint category_attribute_attribute_id_fkey FOREIGN KEY (attribute_id) REFERENCES attributes(attribute_id) ON UPDATE RESTRICT ON DELETE RESTRICT;
alter table category_attributes add constraint category_attribute_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories(category_id) ON UPDATE CASCADE ON DELETE RESTRICT;
alter table variant_attributes add constraint variant_attribute_attribute_fkey FOREIGN KEY (attribute) REFERENCES attributes(attribute_id) ON UPDATE CASCADE ON DELETE RESTRICT;
alter table inventory_items add constraint inventory_item_product_fkey FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE RESTRICT;
alter table inventory_items add constraint inventory_item_stock_unit_fkey FOREIGN KEY (stock_unit_id) REFERENCES measurement_units(unit_id) ON DELETE RESTRICT;
alter table variant_attributes add constraint variant_attribute_variant_fkey FOREIGN KEY (variant) REFERENCES product_variants(product_variant_id) ON UPDATE CASCADE ON DELETE RESTRICT;
alter table inventory_item_units add constraint inventory_item_units_item_fkey FOREIGN KEY (inventory_item_id) REFERENCES inventory_items(inventory_item_id) ON DELETE RESTRICT;
alter table inventory_item_units add constraint inventory_item_units_unit_fkey FOREIGN KEY (unit_id) REFERENCES measurement_units(unit_id) ON DELETE RESTRICT;
alter table inventory_items add constraint inventory_item_variant_fkey FOREIGN KEY (product_variant_id) REFERENCES product_variants(product_variant_id) ON DELETE RESTRICT;
alter table inventory_transaction_items add constraint inventory_transaction_items_inventory_fkey FOREIGN KEY (inventory_item_id) REFERENCES inventory_items(inventory_item_id) ON DELETE RESTRICT;
alter table inventory_transaction_items add constraint inventory_transaction_items_original_transaction_item_fkey FOREIGN KEY (original_transaction_item_id) REFERENCES inventory_transaction_items(transaction_item_id) ON DELETE RESTRICT;
alter table inventory_transaction_items add constraint inventory_transaction_items_transaction_fkey FOREIGN KEY (inventory_transaction_id) REFERENCES inventory_transactions(inventory_transaction_id) ON DELETE RESTRICT;
alter table inventory_transaction_items add constraint inventory_transaction_items_unit_fkey FOREIGN KEY (unit_id) REFERENCES measurement_units(unit_id) ON DELETE RESTRICT;
alter table inventory_transaction_payments add constraint inventory_transaction_payments_inventory_transaction_id_fkey FOREIGN KEY (inventory_transaction_id) REFERENCES inventory_transactions(inventory_transaction_id) ON DELETE RESTRICT;
CREATE INDEX inventory_transaction_payments_transaction_idx ON public.inventory_transaction_payments USING btree (inventory_transaction_id);
CREATE UNIQUE INDEX categories_parent_name_unique ON public.categories USING btree (parent_category_id, lower((name)::text)) WHERE ((parent_category_id IS NOT NULL) AND (deleted_at IS NULL));
CREATE INDEX idx_variant_attributes_attribute ON public.variant_attributes USING btree (attribute);
CREATE UNIQUE INDEX products_name_unique ON public.products USING btree (lower((name)::text)) WHERE (name IS NOT NULL);
CREATE UNIQUE INDEX inventory_item_variant_unique ON public.inventory_items USING btree (product_variant_id) WHERE (product_variant_id IS NOT NULL);
CREATE UNIQUE INDEX inventory_item_product_unique ON public.inventory_items USING btree (product_id) WHERE (product_id IS NOT NULL);
CREATE INDEX inventory_transactions_date_idx ON public.inventory_transactions USING btree (transaction_date);
CREATE INDEX inventory_transactions_type_idx ON public.inventory_transactions USING btree (transaction_type);
CREATE UNIQUE INDEX categories_root_name_unique ON public.categories USING btree (lower((name)::text)) WHERE ((parent_category_id IS NULL) AND (deleted_at IS NULL));
CREATE INDEX inventory_transactions_status_idx ON public.inventory_transactions USING btree (status);
CREATE UNIQUE INDEX measurement_units_name_unique ON public.measurement_units USING btree (lower((name)::text));
CREATE INDEX inventory_transaction_items_original_idx ON public.inventory_transaction_items USING btree (original_transaction_item_id);
CREATE UNIQUE INDEX measurement_units_symbol_unique ON public.measurement_units USING btree (lower((symbol)::text));
CREATE INDEX measurement_units_category_id_idx ON public.measurement_units USING btree (category_id);
CREATE INDEX inventory_transaction_items_transaction_idx ON public.inventory_transaction_items USING btree (inventory_transaction_id);
CREATE INDEX idx_category_attributes_category_id ON public.category_attributes USING btree (category_id);
CREATE INDEX idx_category_attributes_attribute_id ON public.category_attributes USING btree (attribute_id);
CREATE UNIQUE INDEX attributes_name_uniques ON public.attributes USING btree (lower((name)::text));
CREATE INDEX idx_product_variants_product_id ON public.product_variants USING btree (product_id);
CREATE UNIQUE INDEX attributes_name_case_insensitive_key ON public.attributes USING btree (lower(btrim((name)::text)));
CREATE INDEX inventory_transaction_items_inventory_idx ON public.inventory_transaction_items USING btree (inventory_item_id);
CREATE INDEX idx_variant_attributes_variant ON public.variant_attributes USING btree (variant);
create view inventory_stock_balances as  SELECT ii.inventory_item_id,
    ii.product_id,
    ii.product_variant_id,
    ii.stock_unit_id,
    COALESCE(sum(
        CASE
            WHEN ((t.transaction_type)::text = ANY ((ARRAY['RECEIPT'::character varying, 'CUSTOMER_RETURN'::character varying, 'ADJUSTMENT_IN'::character varying])::text[])) THEN ti.stock_quantity
            WHEN ((t.transaction_type)::text = ANY ((ARRAY['SALE'::character varying, 'SUPPLIER_RETURN'::character varying, 'ADJUSTMENT_OUT'::character varying])::text[])) THEN (- ti.stock_quantity)
            ELSE (0)::numeric
        END) FILTER (WHERE ((t.status)::text = 'POSTED'::text)), (0)::numeric) AS current_stock
   FROM ((inventory_items ii
     LEFT JOIN inventory_transaction_items ti ON ((ti.inventory_item_id = ii.inventory_item_id)))
     LEFT JOIN inventory_transactions t ON ((t.inventory_transaction_id = ti.inventory_transaction_id)))
  GROUP BY ii.inventory_item_id, ii.product_id, ii.product_variant_id, ii.stock_unit_id;;
