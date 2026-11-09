begin;
alter table public.quotes add column if not exists contact_email text;
-- Extend the existing token-protected projection; preserve every other field,
-- public-line redaction, and the original token/deletion predicates.
do $migration$
declare definition text; marker constant text := '''salesperson'',         q.salesperson,';
begin
  definition := pg_get_functiondef('public.get_public_quote(text,text)'::regprocedure);
  if position('q.contact_email' in definition) = 0 then
    if position(marker in definition) = 0 then raise exception 'Unexpected public quote definition; no changes applied'; end if;
    execute replace(definition, marker, marker || E'\n    ''contactEmail'',        q.contact_email,');
  end if;
end $migration$;
notify pgrst, 'reload schema';
commit;
