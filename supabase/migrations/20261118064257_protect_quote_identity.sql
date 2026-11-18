-- Old clients upserted on quote_number. Never let that replace another quote.
create or replace function private.protect_quote_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id then
    raise exception 'This QT number belongs to another quote. Your changes have not replaced it; refresh the app and save again.' using errcode='23505';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_quote_identity on public.quotes;
create trigger protect_quote_identity before update on public.quotes
for each row execute function private.protect_quote_identity();
