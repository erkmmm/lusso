-- Scoped to the repaired customer quote; other quotes are unaffected.
-- Old open app tabs can save a snapshot captured before optional display
-- metadata was added. Preserve it only for the exact same attached image.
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
      foreach field_name in array array['label', 'cleanPath', 'cleanUrl'] loop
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
drop trigger if exists preserve_quote_plan_page_metadata on public.quotes;
create trigger preserve_quote_plan_page_metadata before update of plan_snapshot on public.quotes
for each row when (old.id = 'e8790553-5084-47f2-aba8-d7eb5997ccdb')
execute function public.preserve_quote_plan_page_metadata();
