begin;
create or replace function public.communications_notify_inbound()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_customer text;
  v_snippet  text;
begin
  if new.direction <> 'inbound' then return null; end if;

  select nullif(btrim(name), '') into v_customer
    from public.customers where id = new.customer_id;

  if v_customer is null and new.enquiry_id is not null then
    select nullif(btrim(name), '') into v_customer
      from public.web_enquiries where id = new.enquiry_id;
  end if;

  v_snippet := regexp_replace(coalesce(nullif(new.subject,''), new.body, ''), '\s+', ' ', 'g');
  if length(v_snippet) > 140 then v_snippet := left(v_snippet, 137) || '…'; end if;

  insert into public.notifications(id, type, title, message, job_id, link, is_read, created_at, dedupe_key)
  values (
    gen_random_uuid()::text,
    'comm_inbound',
    case when new.channel = 'sms' then '💬 New SMS reply' else '📥 New email reply' end,
    coalesce(v_customer, new.from_address, 'Someone') || ': ' || coalesce(nullif(v_snippet,''), '(no content)'),
    new.job_id,
    case when new.job_id is not null then '/jobs/'||new.job_id||'?panel=comms&message='||new.id else '/inbox?message='||new.id end,
    false, now(),
    'comm:'||new.id::text
  )
  on conflict (dedupe_key) do nothing;

  return null;
end;
$$;

-- Existing bell notifications should also open their original message.
update public.notifications n set link = case when c.job_id is not null then '/jobs/'||c.job_id||'?panel=comms&message='||c.id else '/inbox?message='||c.id end from public.communications c where n.type='comm_inbound' and n.dedupe_key='comm:'||c.id::text;

commit;
