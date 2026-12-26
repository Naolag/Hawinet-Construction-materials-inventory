CREATE UNIQUE INDEX IF NOT EXISTS attributes_name_case_insensitive_key ON public.attributes (lower(btrim(name)));
