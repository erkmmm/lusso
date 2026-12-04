-- Disposable Supabase Postgres only. These are the narrow prerequisites that
-- the accepted-quote GST migration already expects from the pre-existing schema.
create table public.quotes (
  id text primary key, line_items jsonb not null, selected_line_item_ids jsonb,
  motorisation_approval text, motorisation_presets jsonb,
  discount_type text, discount_value numeric, includes_gst boolean, gst_rate numeric,
  total_sell numeric, gst_amount numeric, grand_total numeric, updated_at timestamptz
);

create function public.quote_line_gross_unit(line jsonb)
returns numeric language sql immutable
as $$ select (line->>'manualSellPrice')::numeric $$;

create function public.quote_line_net_unit(line jsonb)
returns numeric language sql immutable
as $$ select public.quote_line_gross_unit(line) $$;

create function public.quote_effective_selected_ids(lines jsonb, selected jsonb)
returns jsonb language sql immutable
as $$ select selected $$;

create function public.quote_with_motorisation(lines jsonb, selected jsonb, presets jsonb)
returns jsonb language sql immutable
as $$ select lines $$;
