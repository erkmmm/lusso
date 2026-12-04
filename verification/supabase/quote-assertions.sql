insert into public.quotes (id, line_items, selected_line_item_ids, motorisation_approval, includes_gst, gst_rate) values
  ('fixture-line',
   '[{"id":"a","type":"Required","manualSellPrice":0.05,"gstRounding":"line"},{"id":"b","type":"Required","manualSellPrice":0.05},{"id":"c","type":"Optional","manualSellPrice":10}]',
   '[]', 'declined', true, 10),
  ('fixture-subtotal',
   '[{"id":"a","type":"Required","manualSellPrice":0.05},{"id":"b","type":"Required","manualSellPrice":0.05}]',
   '[]', 'declined', true, 10);

select public.quote_recompute_totals('fixture-line');
select public.quote_recompute_totals('fixture-line');
select public.quote_recompute_totals('fixture-subtotal');

do $fixture$
declare
  line_quote public.quotes%rowtype;
  subtotal_quote public.quotes%rowtype;
  public_lines jsonb;
begin
  select * into strict line_quote from public.quotes where id = 'fixture-line';
  select * into strict subtotal_quote from public.quotes where id = 'fixture-subtotal';
  if (line_quote.total_sell, line_quote.gst_amount, line_quote.grand_total) is distinct from (0.10, 0.02, 0.12) then
    raise exception 'Expected idempotent line-rounded GST and no unselected optional line';
  end if;
  if (subtotal_quote.total_sell, subtotal_quote.gst_amount, subtotal_quote.grand_total) is distinct from (0.10, 0.01, 0.11) then
    raise exception 'Expected existing subtotal-rounding behavior to remain intact';
  end if;
  public_lines := public.quote_public_line_items(line_quote.line_items);
  if public_lines->0->>'gstRounding' is distinct from 'line' or public_lines->0->>'unitCostPrice' is distinct from '0' then
    raise exception 'Expected the public line to preserve rounding metadata and omit internal cost';
  end if;
end
$fixture$;
