CREATE TABLE public.measurement_unit_categories (
    category_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(100) NOT NULL,
    description text,
    default_unit_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    is_active boolean NOT NULL DEFAULT true,
    CONSTRAINT measurement_unit_categories_name_unique UNIQUE (name)
);

ALTER TABLE public.measurement_units
    ADD COLUMN category_id uuid;

ALTER TABLE public.measurement_units
    ADD CONSTRAINT measurement_units_category_id_fkey
    FOREIGN KEY (category_id)
    REFERENCES public.measurement_unit_categories(category_id)
    ON DELETE RESTRICT;

ALTER TABLE public.measurement_units
    ADD CONSTRAINT measurement_units_category_unit_unique
    UNIQUE (category_id, unit_id);

INSERT INTO public.measurement_unit_categories (name, description)
VALUES
    ('Length', 'Units used to measure linear dimensions.'),
    ('Area', 'Units used to measure surface area.'),
    ('Volume', 'Units used to measure capacity and three-dimensional volume.'),
    ('Mass', 'Units used to measure mass or weight.'),
    ('Count', 'Units used to count individual items or grouped quantities.'),
    ('Packaging', 'Common commercial packaging and handling units.'),
    ('Material Form', 'Common physical forms used to identify construction materials.'),
    ('Container', 'Reusable or fixed-capacity container units.'),
    ('Transport', 'Units used to record transport loads and trips.')
ON CONFLICT (name) DO NOTHING;

UPDATE public.measurement_units u
SET category_id = c.category_id
FROM public.measurement_unit_categories c
WHERE
    (c.name = 'Length' AND u.name IN ('Millimeter','Centimeter','Meter','Kilometer','Inch','Foot'))
 OR (c.name = 'Area' AND u.name IN ('Square centimeter','Square meter','Square foot','Hectare'))
 OR (c.name = 'Volume' AND u.name IN ('Cubic centimeter','Liter','Milliliter','Cubic meter','Cubic foot'))
 OR (c.name = 'Mass' AND u.name IN ('Milligram','Gram','Kilogram','Quintal (100 kg)','Metric tonne'))
 OR (c.name = 'Count' AND u.name IN ('Piece','Pair','Set','Dozen (12 pieces)'))
 OR (c.name = 'Packaging' AND u.name IN ('Pack','Packet','Bag','Sack','Box','Carton','Bundle','Bale','Crate','Pallet'))
 OR (c.name = 'Material Form' AND u.name IN ('Roll','Coil','Sheet','Board','Plank','Bar','Rod','Tube','Pipe'))
 OR (c.name = 'Container' AND u.name IN ('Bucket','Can','Bottle','Drum'))
 OR (c.name = 'Transport' AND u.name IN ('Load','Trip'));

UPDATE public.measurement_unit_categories c
SET default_unit_id = u.unit_id
FROM public.measurement_units u
WHERE
    (c.name = 'Length' AND u.name = 'Meter')
 OR (c.name = 'Area' AND u.name = 'Square meter')
 OR (c.name = 'Volume' AND u.name = 'Liter')
 OR (c.name = 'Mass' AND u.name = 'Kilogram')
 OR (c.name = 'Count' AND u.name = 'Piece')
 OR (c.name = 'Packaging' AND u.name = 'Pack')
 OR (c.name = 'Material Form' AND u.name = 'Sheet')
 OR (c.name = 'Container' AND u.name = 'Bucket')
 OR (c.name = 'Transport' AND u.name = 'Load');

ALTER TABLE public.measurement_unit_categories
    ALTER COLUMN default_unit_id SET NOT NULL;

ALTER TABLE public.measurement_unit_categories
    ADD CONSTRAINT measurement_unit_categories_default_unit_same_category_fkey
    FOREIGN KEY (category_id, default_unit_id)
    REFERENCES public.measurement_units(category_id, unit_id)
    ON DELETE RESTRICT;

CREATE INDEX measurement_units_category_id_idx
    ON public.measurement_units(category_id);

ALTER TABLE public.measurement_unit_categories ENABLE ROW LEVEL SECURITY;
