begin;
alter table public.quotes add column if not exists content_order jsonb;
do $migration$
declare definition text; marker constant text := '''salesperson'',         q.salesperson,';
begin
  definition := pg_get_functiondef('public.get_public_quote(text,text)'::regprocedure);
  if position('q.content_order' in definition) = 0 then
    if position(marker in definition) = 0 then raise exception 'Unexpected public quote definition'; end if;
    execute replace(definition,marker,marker || E'\n    ''contentOrder'',        q.content_order,');
  end if;
end $migration$;
notify pgrst, 'reload schema';
commit;
