-- Preserve optional plan display metadata when older open tabs save any quote.
-- Unchanged plans skip the trigger; replacements and removals remain allowed.
drop trigger if exists preserve_quote_plan_page_metadata on public.quotes;
create trigger preserve_quote_plan_page_metadata
before update of plan_snapshot on public.quotes
for each row when (old.plan_snapshot is distinct from new.plan_snapshot)
execute function public.preserve_quote_plan_page_metadata();
