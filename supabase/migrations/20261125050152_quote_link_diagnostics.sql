-- Anonymous clients may submit only bounded diagnostic fields; no table access.
create table if not exists private.quote_link_diagnostics (
  event_id uuid primary key,
  support_id uuid not null,
  quote_id text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  category text not null,
  verified_link boolean not null,
  quote_status text,
  attempt smallint not null,
  http_status integer,
  error_code text,
  build text,
  browser text,
  device text,
  online boolean
);
alter table private.quote_link_diagnostics enable row level security;
revoke all on private.quote_link_diagnostics from public, anon, authenticated;
create index if not exists quote_link_diagnostics_quote_time on private.quote_link_diagnostics(quote_id,received_at desc);
create index if not exists quote_link_diagnostics_support on private.quote_link_diagnostics(support_id);
create index if not exists quote_link_diagnostics_received on private.quote_link_diagnostics(received_at);

create or replace function private.record_quote_link_diagnostic(p_event jsonb,p_token text default '')
returns void language plpgsql security definer set search_path='' as $$
declare
  q public.quotes%rowtype;
  kind text:=p_event->>'kind';
  qid text:=left(coalesce(p_event->>'quoteId',''),100);
  verified boolean:=false;
begin
  if kind is null or pg_column_size(p_event)>2048 or kind not in ('missing_token','invalid_link','offline','timeout','request_failed','unavailable','recovered') then return; end if;
  -- No lookup result is returned, even for invalid links. Only a valid capability
  -- lets the server record actual lifecycle state; unauthenticated reports remain unverified.
  select * into q from public.quotes where id=qid and public_token=p_token and length(p_token)>0;
  verified:=found;
  if verified and q.deleted_at is not null then kind:='removed';
  elsif verified and q.status in ('Draft','Expired') then kind:='unavailable';
  elsif kind='invalid_link' and not verified then
    kind:=case when exists(select 1 from public.quotes where id=qid) then 'token_mismatch' else 'quote_missing' end;
  elsif kind='missing_token' and length(coalesce(p_token,''))>0 then return;
  end if;
  -- Serialise the small ingestion budget. It bounds anonymous logging without
  -- retaining IP addresses or opening the quote itself to unauthenticated reads.
  perform pg_advisory_xact_lock(hashtext('quote-link-diagnostics-ingest'));
  if (select count(*) from private.quote_link_diagnostics where received_at>now()-interval '1 hour')>=5000
     or (select count(*) from private.quote_link_diagnostics where quote_id=qid and received_at>now()-interval '1 hour')>=100 then return; end if;
  insert into private.quote_link_diagnostics(event_id,support_id,quote_id,occurred_at,category,verified_link,quote_status,attempt,http_status,error_code,build,browser,device,online)
  values((p_event->>'eventId')::uuid,(p_event->>'supportId')::uuid,qid,
    greatest(now()-interval '7 days',least(now(),(p_event->>'occurredAt')::timestamptz)),kind,verified,
    case when verified then q.status end,
    greatest(1,least(100,(p_event->>'attempt')::integer)),
    greatest(0,least(599,(p_event->>'status')::integer)),
    case when p_event->>'code' ~ '^[A-Z0-9_]{1,24}$' then p_event->>'code' else '' end,
    case when p_event->>'build' ~ '^[a-zA-Z0-9._-]{1,40}$' then p_event->>'build' else 'unknown' end,
    case when p_event->>'browser' in ('Chrome','Safari','Firefox','Edge') then p_event->>'browser' else 'Other' end,
    case when p_event->>'device' in ('phone','tablet','desktop') then p_event->>'device' else 'unknown' end,
    (p_event->>'online')::boolean)
  on conflict(event_id) do nothing;
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
  return;
end $$;
revoke all on function private.record_quote_link_diagnostic(jsonb,text) from public;
grant usage on schema private to anon,authenticated;
grant execute on function private.record_quote_link_diagnostic(jsonb,text) to anon,authenticated;
create or replace function public.record_quote_link_diagnostic(p_event jsonb,p_token text default '')
returns void language sql security invoker set search_path='' as $$
  select private.record_quote_link_diagnostic(p_event,p_token);
$$;
revoke all on function public.record_quote_link_diagnostic(jsonb,text) from public;
grant execute on function public.record_quote_link_diagnostic(jsonb,text) to anon,authenticated;
-- Retain diagnostic categories for 90 days. No customer content or access token is stored.
select cron.schedule('quote-link-diagnostics-retention','17 15 * * *',
  $job$delete from private.quote_link_diagnostics where received_at < now()-interval '90 days'$job$);
