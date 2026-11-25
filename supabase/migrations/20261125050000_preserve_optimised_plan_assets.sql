-- Keep the latest clean plan asset when an older open tab saves the same image.
create or replace function public.preserve_quote_plan_page_metadata()
returns trigger language plpgsql set search_path = public as $$
declare
  incoming jsonb;
  previous jsonb;
  merged jsonb := '[]'::jsonb;
  field_name text;
begin
  if jsonb_typeof(new.plan_snapshot->'pages') is distinct from 'array'
    or jsonb_typeof(old.plan_snapshot->'pages') is distinct from 'array' then
    return new;
  end if;
  for incoming in select value from jsonb_array_elements(new.plan_snapshot->'pages') loop
    select value into previous from jsonb_array_elements(old.plan_snapshot->'pages')
      where value->>'path' = incoming->>'path'
        and value->>'pageNumber' = incoming->>'pageNumber' limit 1;
    if previous is not null then
      -- An older open tab may still carry the previous, heavier clean image.
      if coalesce((previous->>'cleanAssetRevision')::int, 0) > coalesce((incoming->>'cleanAssetRevision')::int, 0) then
        incoming := incoming || jsonb_build_object('cleanPath', previous->'cleanPath',
          'cleanUrl', previous->'cleanUrl', 'cleanAssetRevision', previous->'cleanAssetRevision');
      end if;
      foreach field_name in array array['label', 'cleanPath', 'cleanUrl', 'cleanAssetRevision'] loop
        if not (incoming ? field_name) and previous ? field_name then
          incoming := incoming || jsonb_build_object(field_name, previous->field_name);
        end if;
      end loop;
    end if;
    merged := merged || jsonb_build_array(incoming);
  end loop;
  new.plan_snapshot := jsonb_set(new.plan_snapshot, '{pages}', merged);
  return new;
end;
$$;
