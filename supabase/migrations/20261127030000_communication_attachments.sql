-- Inbound media stays private; only existing active app users can read it.
alter table public.communications
  add column if not exists attachments jsonb not null default '[]'::jsonb,
  add column if not exists inbound_provider_id text;
create unique index if not exists communications_inbound_provider_id_uniq
  on public.communications(inbound_provider_id);

insert into storage.buckets(id, name, public, file_size_limit)
values ('communication-attachments', 'communication-attachments', false, 20971520)
on conflict (id) do nothing;

create policy communication_attachments_staff_read on storage.objects
for select to authenticated
using (bucket_id = 'communication-attachments' and (select public.is_active_user()));
