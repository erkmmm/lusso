-- Match the browser: 240V-operated coverings also need their room remote.
CREATE OR REPLACE FUNCTION public.quote_motorisation_lines(p_line_items jsonb, p_selected jsonb, p_presets jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
  v_base        jsonb := public.quote_without_auto_accessories(p_line_items);
  v_sel         jsonb := COALESCE(p_selected, '[]'::jsonb);
  v_out         jsonb := '[]'::jsonb;
  v_battery     numeric := 0;
  v_sort        integer := 0;
  v_has_remote  boolean := false;
  v_has_charger boolean := false;
  r             record;
  c_motor_tracks text[] := ARRAY['oslo 84 (240v)','e6 arc 240 rts','m6 - 240 wt','cherubini 240v',
                                 'oslo 83 (battery)','li-ion motor 1.1','li-ion motor 2.0','li-ion motor 3.0'];
  c_batt_tracks  text[] := ARRAY['oslo 83 (battery)','li-ion motor 1.1','li-ion motor 2.0','li-ion motor 3.0'];
BEGIN
  IF jsonb_typeof(v_base) <> 'array' OR jsonb_array_length(v_base) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;

  -- Stand aside where the quote already names the accessory itself; deriving
  -- another on top bills the same handset twice.
  SELECT
    bool_or(h ~ '\yremotes?\y|\yhandsets?\y'),
    bool_or(h ~ '\ychargers?\y|\ycharging\y')
  INTO v_has_remote, v_has_charger
  FROM (
    SELECT lower(concat_ws(' ', li->>'productNameSnapshot', li->>'displayName', li->>'description')) AS h
      FROM jsonb_array_elements(v_base) li
  ) e;

  FOR r IN
    WITH items AS (
      SELECT e.li, (e.ord - 1) AS i,
             btrim(regexp_replace(COALESCE(e.li->>'location',''), '\s+', ' ', 'g')) AS loc_full,
             lower(concat_ws(' ', e.li->>'productNameSnapshot', e.li->>'displayName', e.li->>'description')) AS hay,
             lower(btrim(regexp_replace(COALESCE(e.li->>'trackType',''), '\s+', ' ', 'g'))) AS track
        FROM jsonb_array_elements(v_base) WITH ORDINALITY e(li, ord)
    ),
    split AS (
      SELECT *,
             CASE WHEN loc_full ~ '^.+\s+[A-Za-z]{1,2}$'
                  THEN btrim(regexp_replace(loc_full, '\s+[A-Za-z]{1,2}$', ''))
                  ELSE NULL END AS base
        FROM items
    ),
    keyed AS (
      SELECT *, lower(COALESCE(NULLIF(base, ''), NULLIF(loc_full, ''), 'general')) AS k1 FROM split
    ),
    tally AS (SELECT k1, count(*) AS n FROM keyed GROUP BY k1),
    roomed AS (
      SELECT k.*,
             CASE WHEN COALESCE(k.base, '') <> '' AND t.n >= 2 THEN k.base
                  ELSE k.loc_full END AS room_raw
        FROM keyed k JOIN tally t USING (k1)
    ),
    motors AS (
      SELECT upper(left(room_raw, 1)) || substr(room_raw, 2) AS room,
             GREATEST(1, COALESCE(NULLIF(NULLIF(li->>'quantity','')::numeric, 0), 1)) AS qty,
             (hay ~ 'battery|wire[-\s]?free|wirefree|li-?ion' OR track = ANY(c_batt_tracks)) AS is_battery,
             i
        FROM roomed
       WHERE loc_full <> ''
         AND li->>'type' <> 'Part'
         AND (li->>'type' = 'Required' OR v_sel ? (li->>'id'))
         AND NOT (hay ~ '\yremote\y|\yhandset\y|\ycharger\y|\yhub\y|battery pack|\ybracket|\yclips?\y|\ymotor\y|\yservice\y|warranty|call[-\s]?out|repair|freight|delivery|labou?r')
         AND (hay ~ 'motoris|motorized|battery[-\s]?operat|wire[-\s]?free|wirefree|hard[-\s]?wired|\y240\s*v(ac)?\y'
              OR track = ANY(c_motor_tracks))
         AND hay ~ 'blind|curtain|sheer|drape|shade|awning|screen|shutter|roman|venetian|vertical|roller|track|pelmet|ziptrak|zip\s?screen|glidescreen'
    )
    SELECT room,
           SUM(qty)                           AS blinds,
           SUM(qty) FILTER (WHERE is_battery) AS battery_blinds
      FROM motors
     GROUP BY room
     ORDER BY MIN(i)
  LOOP
    IF NOT v_has_remote THEN
      v_out := v_out || jsonb_build_array(
        public.quote_accessory_line(
          'remote',
          public.quote_accessory_preset(p_presets, CASE WHEN r.blinds = 1 THEN 'remote1' ELSE 'remote15' END),
          r.room, 1, v_sort));
      v_sort := v_sort + 1;
    END IF;
    v_battery := v_battery + COALESCE(r.battery_blinds, 0);
  END LOOP;

  IF v_battery > 0 AND NOT v_has_charger THEN
    v_out := v_out || jsonb_build_array(
      public.quote_accessory_line(
        'charger', public.quote_accessory_preset(p_presets, 'charger'),
        'Whole job', CEIL(v_battery / 4.0)::integer, v_sort));
  END IF;

  RETURN v_out;
END;
$function$;

-- Keep the existing pricing, discount, tax and accessory rules. Only stop
-- restoring default choices after the customer has accepted their selection.
CREATE OR REPLACE FUNCTION public.quote_recompute_totals(p_quote_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_q            quotes%ROWTYPE;
  v_selected     jsonb;
  v_items        jsonb;
  v_gross        numeric := 0;
  v_taxable      numeric := 0;
  v_qdisc        numeric := 0;
  v_factor       numeric := 1;
  v_subtotal     numeric;
  v_gst          numeric;
BEGIN
  SELECT * INTO v_q FROM quotes WHERE id = p_quote_id;
  IF NOT FOUND OR jsonb_typeof(v_q.line_items) <> 'array' THEN RETURN; END IF;

  -- Acceptance makes the customer's saved choices authoritative. An omitted
  -- group (including an entirely empty selection) must stay excluded.
  IF v_q.status = 'Accepted' OR v_q.accepted_at IS NOT NULL THEN
    v_selected := COALESCE(v_q.selected_line_item_ids, '[]'::jsonb);
  ELSE
    v_selected := quote_effective_selected_ids(v_q.line_items,
                    COALESCE(v_q.selected_line_item_ids, '[]'::jsonb));
  END IF;

  -- Remotes and chargers follow the motors that are live, and are written back
  -- to line_items rather than just counted, because the purchase order, the
  -- Xero invoice and the installer's paperwork all read line_items and know
  -- nothing about the rule. Idempotent, so a quote can pass through here any
  -- number of times.
  --
  -- Unless a person has answered the ask. 'added' already put them on as real
  -- lines; 'pending' and 'declined' mean they are off this quote, and stay off
  -- through acceptance. Mirrors autoAccessoriesLive() in the JS.
  IF v_q.motorisation_approval IS NULL THEN
    v_items := quote_with_motorisation(v_q.line_items, v_selected, v_q.motorisation_presets);
    IF v_items IS DISTINCT FROM v_q.line_items THEN
      UPDATE quotes SET line_items = v_items WHERE id = p_quote_id;
    END IF;
  ELSE
    v_items := v_q.line_items;
  END IF;

  SELECT
    COALESCE(SUM(net * qty), 0),
    COALESCE(SUM(net * qty) FILTER (WHERE taxable), 0)
  INTO v_gross, v_taxable
  FROM (
    SELECT
      quote_line_net_unit(li) AS net,
      COALESCE(NULLIF(NULLIF(li->>'quantity','')::numeric, 0), 1) AS qty,
      (li->>'taxable') IS DISTINCT FROM 'false' AS taxable
    FROM jsonb_array_elements(v_items) li
    WHERE li->>'type' IN ('Required','Part')
       OR (li->>'type' IN ('Optional','Multiple Choice') AND v_selected ? (li->>'id'))
  ) s;

  v_qdisc := CASE
    WHEN v_q.discount_type = 'Percentage'   THEN v_gross * (COALESCE(v_q.discount_value,0) / 100)
    WHEN v_q.discount_type = 'Fixed Amount' THEN LEAST(COALESCE(v_q.discount_value,0), v_gross)
    ELSE 0 END;

  IF v_gross > 0 THEN v_factor := 1 - v_qdisc / v_gross; END IF;

  v_subtotal := v_gross - v_qdisc;
  v_gst := CASE WHEN COALESCE(v_q.includes_gst, true)
                THEN v_taxable * v_factor * (COALESCE(v_q.gst_rate, 10) / 100)
                ELSE 0 END;

  -- Only explicitly opted-in imported quotes use per-line GST rounding.
  IF COALESCE(v_q.includes_gst, true) AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_q.line_items) li WHERE li->>'gstRounding' = 'line'
  ) THEN
    SELECT COALESCE(SUM(ROUND(quote_line_net_unit(li)
      * COALESCE(NULLIF(NULLIF(li->>'quantity','')::numeric, 0), 1)
      * v_factor * COALESCE(v_q.gst_rate,10) / 100, 2)), 0)
    INTO v_gst
    FROM jsonb_array_elements(v_items) li
    WHERE (li->>'taxable') IS DISTINCT FROM 'false'
      AND (li->>'type' IN ('Required','Part')
        OR (li->>'type' IN ('Optional','Multiple Choice') AND v_selected ? (li->>'id')));
  END IF;

  UPDATE quotes SET
    total_sell  = ROUND(v_subtotal, 2),
    gst_amount  = ROUND(v_gst, 2),
    grand_total = ROUND(v_subtotal + v_gst, 2),
    updated_at  = now()
  WHERE id = p_quote_id;
END;
$function$;
