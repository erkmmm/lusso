begin;
alter table public.quotes add column if not exists revision_info jsonb;
-- Keep every existing record, number, public token and price unchanged.
with info as (
 select q.id, coalesce((select li->'quoteWorkflow' from jsonb_array_elements(case when jsonb_typeof(q.line_items)='array' then q.line_items else '[]'::jsonb end) li where li->'quoteWorkflow'->>'familyId' is not null limit 1),jsonb_build_object('familyId',q.id,'revision',1)) as meta
 from public.quotes q where q.revision_info is null
)
update public.quotes q set revision_info = i.meta || jsonb_build_object('reference',coalesce(root.quote_number,q.quote_number))
from info i left join public.quotes root on root.id=i.meta->>'familyId'
where q.id=i.id;

-- Staff-only, atomic create-or-resume. Advisory locking also covers two computers.
create or replace function public.prepare_quote_revision(p_source_id text,p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare source public.quotes; existing public.quotes; nextrow public.quotes;
 family text; reference text; version_no integer; new_id text:=gen_random_uuid()::text; payload jsonb;
begin
 if not coalesce(public.is_active_user(),false) or not coalesce(public.is_active_employee(),false) then raise exception 'Active staff access required'; end if;
 select * into source from public.quotes where id=p_source_id and deleted_at is null;
 if not found then raise exception 'Quote not found'; end if;
 family:=coalesce(source.revision_info->>'familyId',source.id);
 perform pg_advisory_xact_lock(hashtextextended(family,0));
 select * into existing from public.quotes where deleted_at is null and status='Draft'
 and coalesce(revision_info->>'familyId',id)=family and job_id is not distinct from source.job_id
 order by coalesce((revision_info->>'revision')::integer,1) desc,created_at desc limit 1;
 if found then return to_jsonb(existing); end if;
 if source.status='Draft' then return to_jsonb(source); end if;
 if exists(select 1 from public.quotes q where q.deleted_at is null and q.sent_at is not null and coalesce(q.revision_info->>'familyId',q.id)=family and coalesce((q.revision_info->>'revision')::integer,1)>coalesce((source.revision_info->>'revision')::integer,1)) then raise exception 'A newer sent version exists. Open the current version to edit.'; end if;
 select coalesce(max(coalesce((revision_info->>'revision')::integer,1)),1)+1 into version_no from public.quotes where coalesce(revision_info->>'familyId',id)=family;
 reference:=coalesce(source.revision_info->>'reference',source.quote_number);
 payload:=to_jsonb(source)||jsonb_build_object(
 'id',new_id,'quote_number',reference||'-R'||version_no,'status','Draft','public_token',gen_random_uuid()::text,
 'revision_info',jsonb_build_object('familyId',family,'parentQuoteId',source.id,'revision',version_no,'reference',reference),
 'title',regexp_replace(source.title,'\s*\[Revision [^]]+\]$',''),
 'line_items',coalesce(p_changes->'lineItems',source.line_items),
 'selected_line_item_ids',p_changes->'selectedLineItemIds',
 'content_order',p_changes->'contentOrder','documents',coalesce(p_changes->'documents',source.documents),
 'plan_snapshot',null,'comments','[]'::jsonb,'sent_at',null,'accepted_at',null,'decline_reason','',
 'first_opened_at',null,'last_viewed_at',null,'view_count',0,'customer_last_seen_at',null,
 'last_follow_up_at',null,'follow_up_count',0,
 'xero_invoice_id',null,'xero_invoice_number',null,'xero_invoice_status',null,'xero_invoice_url',null,
 'xero_invoice_created_at',null,'xero_invoice_created_by',null,'xero_last_synced_at',null,
 'created_at',now(),'updated_at',now());
 select * into nextrow from jsonb_populate_record(null::public.quotes,payload);
 insert into public.quotes select (nextrow).*;
 return to_jsonb(nextrow);
end $$;
revoke all on function public.prepare_quote_revision(text,jsonb) from public,anon;
grant execute on function public.prepare_quote_revision(text,jsonb) to authenticated;

-- Public snapshots identify their version; old links stay readable, but are history.
do $migration$
declare definition text; marker constant text := '''salesperson'',         q.salesperson,';
begin
 definition:=pg_get_functiondef('public.get_public_quote(text,text)'::regprocedure);
 if position('''revisionInfo''' in definition)=0 then
  if position(marker in definition)=0 then raise exception 'Unexpected public quote definition'; end if;
  execute replace(definition,marker,marker || E'\n    ''revisionInfo'', q.revision_info,\n    ''superseded'', exists(select 1 from public.quotes newer where newer.deleted_at is null and newer.sent_at is not null and coalesce(newer.revision_info->>''familyId'',newer.id)=coalesce(q.revision_info->>''familyId'',q.id) and coalesce((newer.revision_info->>''revision'')::integer,1)>coalesce((q.revision_info->>''revision'')::integer,1)),');
 end if;
end $migration$;

-- Check the capability first, then prevent decisions on an outdated sent version.
create or replace function public.track_quote_event(p_quote_id text,p_event_type text,p_metadata jsonb,p_token text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare source public.quotes;
begin
 select * into source from public.quotes where id=p_quote_id and deleted_at is null and public_token=p_token;
 if not found then return '{"ok":false,"error":"unauthorized"}'::jsonb; end if;
 if p_event_type in ('quote_accepted','quote_declined') and exists(select 1 from public.quotes newer where newer.deleted_at is null and newer.sent_at is not null and coalesce(newer.revision_info->>'familyId',newer.id)=coalesce(source.revision_info->>'familyId',source.id) and coalesce((newer.revision_info->>'revision')::integer,1)>coalesce((source.revision_info->>'revision')::integer,1)) then
  return '{"ok":false,"error":"A newer quote version has been sent. Please open the latest quote email."}'::jsonb;
 end if;
 return public.track_quote_event(p_quote_id,p_event_type,p_metadata);
end $$;
-- Analytics see one commercial record per quote family, under existing quote RLS.
create schema if not exists private;
create or replace view private.reporting_quotes with (security_invoker=true) as
with ranked as (
 select q.id,
 row_number() over (partition by coalesce(q.job_id,q.customer_id,''),coalesce(q.revision_info->>'familyId',q.id)
 order by case when q.status='Accepted' or q.accepted_at is not null then 0
 when q.status<>'Draft' and (q.sent_at is not null or q.status in ('Sent','Viewed','Waiting','Expired','Declined')) then 1
 when q.status='Draft' then 2 else 3 end,
 coalesce((q.revision_info->>'revision')::integer,1) desc,q.created_at desc,q.id) as n,
 min(q.created_at) over (partition by coalesce(q.job_id,q.customer_id,''),coalesce(q.revision_info->>'familyId',q.id)) as first_created
 from public.quotes q where q.deleted_at is null and coalesce(q.title,'') !~* '^test\y'
)
select (jsonb_populate_record(null::public.quotes,to_jsonb(q)||jsonb_build_object('created_at',r.first_created))).*
from public.quotes q join ranked r on r.id=q.id where r.n=1;
revoke all on private.reporting_quotes from public,anon;
grant usage on schema private to authenticated;
grant select on private.reporting_quotes to authenticated;
do $reports$
declare f record;
begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('growth_ad_performance','growth_hire_trigger_check','growth_measure_batches','growth_scoreboard','growth_trade_targets','growth_weekly_digest')
 loop execute replace(pg_get_functiondef(f.oid),'public.quotes','private.reporting_quotes'); end loop;
end $reports$;
notify pgrst,'reload schema';
commit;
