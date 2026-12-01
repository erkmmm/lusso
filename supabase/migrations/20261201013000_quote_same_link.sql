begin;

-- Old customer URLs prove access with their original token. A superseded
-- quote may point only to a published version of the same customer's job.
create or replace function public.resolve_public_quote_link(p_id text,p_token text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id', latest.id, 'token', latest.public_token)
  from public.quotes original
  cross join lateral (
    select q.id,q.public_token,q.status,q.sent_at,q.revision_info,q.title
    from public.quotes q
    where q.deleted_at is null
      and q.customer_id=original.customer_id
      and q.job_id is not distinct from original.job_id
      and coalesce(q.revision_info->>'familyId',q.id)=coalesce(original.revision_info->>'familyId',original.id)
      and q.sent_at is not null and q.status<>'Draft'
    order by (coalesce(q.revision_info->>'revision','1'))::integer desc,q.sent_at desc,q.id
    limit 1
  ) latest
  where original.id=p_id and original.public_token=p_token and original.deleted_at is null
    and original.sent_at is not null and original.status not in ('Draft','Accepted')
    and original.accepted_at is null and coalesce(original.title,'') !~* '^\s*test\y'
    and latest.public_token is not null and coalesce(latest.title,'') !~* '^\s*test\y'
    and (coalesce(latest.revision_info->>'revision','1'))::integer >
        (coalesce(original.revision_info->>'revision','1'))::integer
$$;
revoke all on function public.resolve_public_quote_link(text,text) from public;
grant execute on function public.resolve_public_quote_link(text,text) to anon,authenticated;

-- A separate staff action: deliberately publish a saved revision without
-- sending anything or restarting the validity period.
create or replace function public.publish_quote_revision_to_link(p_id text,p_expected_updated_at timestamptz)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare draft public.quotes; prior public.quotes; published public.quotes; family text;
begin
  if not coalesce(public.is_active_user(),false) or not coalesce(public.is_active_employee(),false) then
    raise exception 'Active staff access is required.';
  end if;
  select * into draft from public.quotes where id=p_id and deleted_at is null;
  if not found or draft.customer_id is null then raise exception 'Quote not found.'; end if;
  family:=coalesce(draft.revision_info->>'familyId',draft.id);
  perform pg_advisory_xact_lock(hashtextextended(family,0));
  select * into draft from public.quotes where id=p_id and deleted_at is null for update;
  if not found or draft.status<>'Draft' or draft.sent_at is not null or draft.accepted_at is not null
       or draft.updated_at is distinct from p_expected_updated_at or draft.public_token is null
       or coalesce(draft.title,'') ~* '^\s*test\y' then
    raise exception 'The draft changed or is not eligible. Refresh and review it again.';
  end if;
  if exists (
    select 1 from public.quotes q where q.deleted_at is null
      and q.customer_id=draft.customer_id and q.job_id is not distinct from draft.job_id
      and coalesce(q.revision_info->>'familyId',q.id)=family
      and (q.status='Accepted' or q.accepted_at is not null)
  ) then raise exception 'An accepted quote cannot be replaced through its existing link.'; end if;
  select * into prior from public.quotes q
    where q.deleted_at is null and q.sent_at is not null and q.status<>'Draft'
      and q.customer_id=draft.customer_id and q.job_id is not distinct from draft.job_id
      and coalesce(q.revision_info->>'familyId',q.id)=family
    order by (coalesce(q.revision_info->>'revision','1'))::integer desc,q.sent_at desc,q.id limit 1;
  if not found or prior.public_token is null or prior.status not in ('Sent','Viewed','Waiting')
     or coalesce(prior.title,'') ~* '^\s*test\y'
     or prior.expiry_date::date < (now() at time zone 'Australia/Brisbane')::date
     or (coalesce(prior.revision_info->>'revision','1'))::integer >=
        (coalesce(draft.revision_info->>'revision','1'))::integer then
    raise exception 'There is no current live link to update. Check the customer version before continuing.';
  end if;
  update public.quotes set status='Sent',sent_at=now(),updated_at=now(),expiry_date=prior.expiry_date,
    revision_info=draft.revision_info||jsonb_build_object('publication','same_link')
    where id=draft.id returning * into published;
  if not found then raise exception 'You do not have permission to publish this quote.'; end if;
  return to_jsonb(published);
end;
$$;
revoke all on function public.publish_quote_revision_to_link(text,timestamptz) from public,anon;
grant execute on function public.publish_quote_revision_to_link(text,timestamptz) to authenticated;

-- Serialize customer decisions with same-link publication so a customer
-- cannot accept an old browser tab while staff replace it.
create or replace function public.track_quote_event(p_quote_id text,p_event_type text,p_metadata jsonb,p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare source public.quotes;
begin
  select * into source from public.quotes where id=p_quote_id and deleted_at is null and public_token=p_token;
  if not found then return '{"ok":false,"error":"unauthorized"}'::jsonb; end if;
  if p_event_type in ('quote_accepted','quote_declined') then
    perform pg_advisory_xact_lock(hashtextextended(coalesce(source.revision_info->>'familyId',source.id),0));
    select * into source from public.quotes where id=p_quote_id and deleted_at is null and public_token=p_token;
    if not found then return '{"ok":false,"error":"unauthorized"}'::jsonb; end if;
    if exists(select 1 from public.quotes q where q.deleted_at is null and q.sent_at is not null
      and q.customer_id=source.customer_id and q.job_id is not distinct from source.job_id
      and coalesce(q.revision_info->>'familyId',q.id)=coalesce(source.revision_info->>'familyId',source.id)
      and (coalesce(q.revision_info->>'revision','1'))::integer >
          (coalesce(source.revision_info->>'revision','1'))::integer) then
      return '{"ok":false,"error":"This quote has been updated. Reload your quote link to see the latest version."}'::jsonb;
    end if;
    if source.sent_at is null or source.status not in ('Sent','Viewed','Waiting')
      or coalesce(source.title,'') ~* '^\s*test\y'
      or source.expiry_date::date < (now() at time zone 'Australia/Brisbane')::date
      or exists(select 1 from public.quotes q where q.deleted_at is null
        and q.customer_id=source.customer_id and q.job_id is not distinct from source.job_id
        and coalesce(q.revision_info->>'familyId',q.id)=coalesce(source.revision_info->>'familyId',source.id)
        and (q.status='Accepted' or q.accepted_at is not null)) then
      return '{"ok":false,"error":"This quote is not open for a decision. Reload it or contact Lusso."}'::jsonb;
    end if;
  end if;
  return public.track_quote_event(p_quote_id,p_event_type,p_metadata);
end;
$$;
notify pgrst,'reload schema';
commit;
