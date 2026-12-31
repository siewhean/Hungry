-- Smoke test for 20261227030000_top_picks_supper_hours_priority.sql
DO $$
DECLARE
  v_sig_count integer;
  v_lunch_count integer;
  v_supper_count integer;
  v_supper_late_count integer;
  v_supper_beef_free integer;
BEGIN
  SELECT count(*) INTO v_sig_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_top_picks_nearby_v1'
    AND p.pronargs = 9;

  IF v_sig_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly 1 nine-arg get_top_picks_nearby_v1, found %', v_sig_count;
  END IF;

  SELECT count(*) INTO v_lunch_count
  FROM public.get_top_picks_nearby_v1(1.3376, 103.6973, 1000, 'lunch', '{}'::text[], NULL, '{}'::text[], 3, 36);

  IF v_lunch_count < 1 THEN
    RAISE EXCEPTION 'Pioneer lunch returned 0 rows';
  END IF;

  SELECT
    count(*),
    count(*) FILTER (
      WHERE operating_hours ~* '(24\s*h|24\s*hour|24/7|open\s*24|00:00|23:30|23:45|23:59|11:(?:30|45|59)[^0-9a-zA-Z]{0,2}pm|\m12(?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|\m[1-5](?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|0[1-5]:\d\d)'
    )
  INTO v_supper_count, v_supper_late_count
  FROM public.get_top_picks_nearby_v1(1.3376, 103.6973, 1000, 'supper', '{}'::text[], NULL, '{}'::text[], 3, 36);

  IF v_supper_count < 1 THEN
    RAISE EXCEPTION 'Pioneer supper returned 0 rows';
  END IF;

  SELECT count(*) INTO v_supper_beef_free
  FROM public.get_top_picks_nearby_v1(1.3376, 103.6973, 1000, 'supper', ARRAY['beef_free'], NULL, '{}'::text[], 3, 36);

  RAISE NOTICE 'SMOKE SUPPER PRIORITY OK: lunch=%, supper=% (late_or_24h=%), supper_beef_free=%',
    v_lunch_count, v_supper_count, v_supper_late_count, v_supper_beef_free;
END;
$$;
