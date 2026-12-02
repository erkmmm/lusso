create table if not exists public.inbox_drafts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  thread_key text not null check(length(thread_key) between 1 and 300),
  payload jsonb,
  deleted boolean not null default false,
  edit_id uuid not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key(owner_id,thread_key),
  check(deleted or (payload is not null and jsonb_typeof(payload)='object' and octet_length(payload::text)<=60000))
);
alter table public.inbox_drafts enable row level security;
revoke all on public.inbox_drafts from anon,authenticated;
grant select,insert,update on public.inbox_drafts to authenticated;
drop policy if exists inbox_drafts_read_own on public.inbox_drafts;
create policy inbox_drafts_read_own on public.inbox_drafts for select to authenticated
using(owner_id=(select auth.uid()) and (select public.is_active_user()));
drop policy if exists inbox_drafts_insert_own on public.inbox_drafts;
create policy inbox_drafts_insert_own on public.inbox_drafts for insert to authenticated
with check(owner_id=(select auth.uid()) and (select public.is_active_user()));
drop policy if exists inbox_drafts_update_own on public.inbox_drafts;
create policy inbox_drafts_update_own on public.inbox_drafts for update to authenticated
using(owner_id=(select auth.uid()) and (select public.is_active_user()))
with check(owner_id=(select auth.uid()) and (select public.is_active_user()));
create or replace function public.touch_inbox_draft() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at:=clock_timestamp();if new.deleted then new.payload:=null;end if;return new;end $$;
revoke all on function public.touch_inbox_draft() from public;
drop trigger if exists inbox_drafts_updated on public.inbox_drafts;
create trigger inbox_drafts_updated before insert or update on public.inbox_drafts for each row execute function public.touch_inbox_draft();
