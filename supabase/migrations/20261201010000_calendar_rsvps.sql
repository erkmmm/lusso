-- Personal in-app invitations. Deliberately not inserted into the existing
-- notifications table, whose push trigger broadcasts to every subscriber.
create table if not exists public.calendar_invitations (
  event_id text not null references public.calendar_events(id) on delete cascade,
  attendee_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  response text not null default 'pending' check (response in ('pending', 'accepted', 'tentative', 'declined')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  responded_at timestamptz,
  primary key (event_id, attendee_id)
);
create index if not exists calendar_invitations_attendee_idx on public.calendar_invitations(attendee_id, created_at desc);
alter table public.calendar_invitations enable row level security;
revoke all on public.calendar_invitations from anon, authenticated;
grant select on public.calendar_invitations to authenticated;

create policy calendar_invitation_reader on public.calendar_invitations for select to authenticated
using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
  and (attendee_id = auth.uid() or exists (
    select 1 from public.calendar_events e where e.id = event_id and
      (e.created_by = auth.uid()::text or exists (
        select 1 from public.profiles p where p.id = auth.uid() and coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'account_type') = 'account_manager'
      ))
  ))
);

-- Return only display names + IDs to active Lusso staff, not email or private profile fields.
create or replace function public.calendar_staff_directory()
returns table(id uuid, display_name text, employee_role text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.display_name::text, p.employee_role::text from public.profiles p
  where p.status = 'active' and (p.is_employee or coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'account_type') = 'account_manager')
    and exists (select 1 from public.profiles self where self.id = auth.uid() and self.status = 'active'
        and (self.is_employee or coalesce(to_jsonb(self)->>'role', to_jsonb(self)->>'account_type') = 'account_manager'))
  order by p.display_name
$$;
revoke all on function public.calendar_staff_directory() from public, anon;
grant execute on function public.calendar_staff_directory() to authenticated;

create or replace function public.calendar_sync_invitations()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  eligible uuid[];
  moved boolean := false;
  old_ids text[] := '{}'::text[];
begin
  -- Refuse notification fan-out from accounts without a staff role, or from
  -- direct writes claiming another organizer. Legacy rows still save normally.
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active'
      and (p.is_employee or coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'account_type') = 'account_manager')) then return new; end if;
  if tg_op = 'INSERT' and new.created_by is distinct from auth.uid()::text then return new; end if;
  if tg_op = 'UPDATE' then
    old_ids := array_remove(array_prepend(old.assigned_to, coalesce(old.assignees,'{}'::text[])), null);
    moved := (old.start_at, old.end_at, old.all_day, old.location) is distinct from
             (new.start_at, new.end_at, new.all_day, new.location);
  end if;
  select coalesce(array_agg(p.id), '{}'::uuid[]) into eligible
  from public.profiles p where p.status = 'active'
    and (p.is_employee or coalesce(to_jsonb(p)->>'role', to_jsonb(p)->>'account_type') = 'account_manager')
    and p.id::text = any(array_prepend(new.assigned_to, coalesce(new.assignees,'{}'::text[])));
  if new.is_deleted or new.status in ('cancelled', 'completed') then
    delete from public.calendar_invitations where event_id = new.id;
    return new;
  end if;
  delete from public.calendar_invitations where event_id = new.id and not (attendee_id = any(eligible));
  update public.calendar_invitations set title = new.title where event_id = new.id and title is distinct from new.title;
  insert into public.calendar_invitations(event_id, attendee_id, title, starts_at)
  select new.id, attendee, new.title, new.start_at from unnest(eligible) attendee
  where attendee::text <> all(old_ids)
    or (moved and exists (select 1 from public.calendar_invitations i where i.event_id = new.id and i.attendee_id = attendee))
  on conflict (event_id, attendee_id) do update
    set title = excluded.title, starts_at = excluded.starts_at, response = 'pending',
      created_at = now(), read_at = null, responded_at = null
    where moved;
  return new;
end
$$;
revoke all on function public.calendar_sync_invitations() from public, anon, authenticated;
drop trigger if exists calendar_invitation_sync on public.calendar_events;
create trigger calendar_invitation_sync after insert or update on public.calendar_events
for each row execute function public.calendar_sync_invitations();

create or replace function public.calendar_invitation_action(p_event text default null, p_response text default null)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active') then return false; end if;
  if p_response is not null and (p_event is null or p_response not in ('accepted','tentative','declined')) then return false; end if;
  update public.calendar_invitations i set
    read_at = coalesce(i.read_at, now()),
    response = coalesce(p_response, i.response),
    responded_at = case when p_response is null then i.responded_at else now() end
  where i.attendee_id = auth.uid() and (p_event is null or i.event_id = p_event);
  return found;
end
$$;
revoke all on function public.calendar_invitation_action(text,text) from public, anon;
grant execute on function public.calendar_invitation_action(text,text) to authenticated;
do $$ begin
  alter publication supabase_realtime add table public.calendar_invitations;
exception when duplicate_object or undefined_object then null;
end $$;

-- Only a trusted DB caller can request an invite push. The edge function
-- independently loads the exact invitation and restricts the subscriber query.
create or replace function public.calendar_invitation_push()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare delivery_token text;
begin
  if tg_op = 'UPDATE' and old.created_at is not distinct from new.created_at then return new; end if;
  select token into delivery_token from public.internal_notify_config where id = 1;
  if delivery_token is null then return new; end if;
  perform net.http_post(
    url := 'https://wwompnqglvdxcmjquuzr.supabase.co/functions/v1/push-send',
    headers := jsonb_build_object('Content-Type','application/json'),
    body := jsonb_build_object('token',delivery_token,'calendarInvite',jsonb_build_object(
      'eventId',new.event_id,'attendeeId',new.attendee_id,'createdAt',new.created_at))
  );
  return new;
exception when others then
  -- In-app delivery is authoritative if push is disconnected.
  return new;
end
$$;
revoke all on function public.calendar_invitation_push() from public, anon, authenticated;
drop trigger if exists calendar_invitation_push on public.calendar_invitations;
create trigger calendar_invitation_push after insert or update on public.calendar_invitations
for each row execute function public.calendar_invitation_push();
