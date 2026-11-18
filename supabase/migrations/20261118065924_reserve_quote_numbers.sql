create table if not exists private.quote_number_reservations (
  quote_id text primary key,
  quote_number text not null unique,
  reserved_at timestamptz not null default now()
);
alter table private.quote_number_reservations enable row level security;
revoke all on private.quote_number_reservations from public, anon, authenticated;

-- Stable reservation by quote identity. Different devices cannot claim the same number.
create or replace function private.reserve_quote_number(p_quote_id text, p_prefix text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare existing public.quotes; reserved text; next_number bigint;
begin
  if not public.is_active_user() or not public.is_active_employee() then
    raise exception 'Employee access required' using errcode='42501';
  end if;
  if p_quote_id is null or length(p_quote_id) not between 1 and 200 or p_prefix !~ '^[A-Z]{1,10}-$' or p_prefix is null then
    raise exception 'Invalid quote identity or prefix';
  end if;
  -- Serialize all prefixes too: the same ID may be retried after settings change.
  perform pg_advisory_xact_lock(784231098124::bigint);
  select * into existing from public.quotes where id=p_quote_id;
  if found then
    return jsonb_build_object('quoteNumber',existing.quote_number,'revisionInfo',existing.revision_info);
  end if;
  if exists(select 1 from public.activity_logs where table_name='quotes' and old_values->>'id'=p_quote_id and new_values->>'id' is distinct from p_quote_id) then
    raise exception 'This quote was affected by an earlier number collision and needs recovery. Your device copy is preserved; do not replace it with a new quote.';
  end if;
  select quote_number into reserved from private.quote_number_reservations where quote_id=p_quote_id;
  if reserved is null then
    -- Include historic audit references so a deleted/overwritten number is never recycled.
    select coalesce(max(substring(ref from length(p_prefix)+1)::bigint),0)+1 into next_number
    from (
      select quote_number ref from public.quotes
      union all select quote_number from private.quote_number_reservations
      union all select new_values->>'quote_number' from public.activity_logs where table_name='quotes'
      union all select old_values->>'quote_number' from public.activity_logs where table_name='quotes'
    ) refs
    where left(ref,length(p_prefix))=p_prefix and substring(ref from length(p_prefix)+1) ~ '^[0-9]{1,12}$';
    reserved:=p_prefix||lpad(next_number::text,greatest(4,length(next_number::text)),'0');
    insert into private.quote_number_reservations(quote_id,quote_number) values(p_quote_id,reserved);
  end if;
  return jsonb_build_object('quoteNumber',reserved,'revisionInfo',jsonb_build_object('familyId',p_quote_id,'reference',reserved,'revision',1));
end;
$$;
revoke all on function private.reserve_quote_number(text,text) from public, anon;
grant execute on function private.reserve_quote_number(text,text) to authenticated;
create or replace function public.reserve_quote_number(p_quote_id text,p_prefix text default 'QT-')
returns jsonb language sql security invoker set search_path = '' as $$
  select private.reserve_quote_number(p_quote_id,p_prefix);
$$;
revoke all on function public.reserve_quote_number(text,text) from public, anon;
grant execute on function public.reserve_quote_number(text,text) to authenticated;

create or replace function private.protect_reserved_quote_number()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from private.quote_number_reservations where quote_number=new.quote_number and quote_id<>new.id) then
    raise exception 'This QT number has been reserved for another quote. Refresh the app and save again.' using errcode='23505';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_reserved_quote_number() from public, anon, authenticated;
drop trigger if exists protect_reserved_quote_number on public.quotes;
create trigger protect_reserved_quote_number before insert or update of quote_number on public.quotes
for each row execute function private.protect_reserved_quote_number();
notify pgrst, 'reload schema';
