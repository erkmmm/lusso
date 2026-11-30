-- Existing sheets stay unclassified; the editor can infer known takeoff origins
-- from the line metadata without guessing who measured older manual sheets.
alter table public.measure_sheets
  add column if not exists measurement_source text
    check (measurement_source in ('lusso','customer','plan'));

comment on column public.measure_sheets.measurement_source is
  'Origin of the recorded dimensions: lusso, customer, plan; null if not explicitly set.';
notify pgrst, 'reload schema';
