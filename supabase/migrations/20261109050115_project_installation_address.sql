-- Installation address belongs to the project, independently of the customer's
-- billing/contact address. Existing clients already write site_address.
-- Leave existing rows unchanged; retain their UI fallback until explicitly saved.
begin;
alter table public.jobs add column if not exists site_address text;
comment on column public.jobs.site_address is 'Installation address for this project; independent of customer billing/contact address.';
notify pgrst, 'reload schema';
commit;
