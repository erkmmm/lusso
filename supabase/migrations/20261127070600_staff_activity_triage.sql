-- Independent of existing CRM rows: the Activity page reads original events
-- through their current RLS and stores only a pointer and triage metadata here.
begin;

create table if not exists public.staff_activity_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id text not null check (length(event_id) between 1 and 180),
  read_at timestamptz not null default now(),
  primary key (user_id, event_id)
);
create index if not exists staff_activity_reads_recent on public.staff_activity_reads(user_id, read_at desc);

create table if not exists public.staff_activity_actions (
  event_id text primary key check (length(event_id) between 1 and 180),
  assignee uuid references auth.users(id) on delete set null,
  assignee_name text check (length(assignee_name) <= 200),
  handled_at timestamptz,
  handled_name text check (length(handled_name) <= 200),
  updated_at timestamptz not null default now()
);
create index if not exists staff_activity_actions_recent on public.staff_activity_actions(updated_at desc);

alter table public.staff_activity_reads enable row level security;
alter table public.staff_activity_actions enable row level security;
revoke all on public.staff_activity_reads, public.staff_activity_actions from public, anon, authenticated;
grant select, insert, update on public.staff_activity_reads, public.staff_activity_actions to authenticated;

drop policy if exists staff_activity_read_self on public.staff_activity_reads;
create policy staff_activity_read_self on public.staff_activity_reads for all to authenticated
  using (user_id = (select auth.uid()) and ((select public.is_account_manager()) or
    ((select public.is_active_employee()) and (select public.is_active_user()))))
  with check (user_id = (select auth.uid()) and ((select public.is_account_manager()) or
    ((select public.is_active_employee()) and (select public.is_active_user()))));

drop policy if exists staff_activity_action_team on public.staff_activity_actions;
create policy staff_activity_action_team on public.staff_activity_actions for all to authenticated
  using ((select public.is_account_manager()) or
    ((select public.is_active_employee()) and (select public.is_active_user())))
  with check ((select public.is_account_manager()) or
    ((select public.is_active_employee()) and (select public.is_active_user())));

-- Existing feed sources: keep Realtime optional, with a visible-tab fallback.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['staff_activity_reads', 'staff_activity_actions'] loop
      if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
commit;
