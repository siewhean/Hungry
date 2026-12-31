-- Smoke test for 20261227040000_home_rpcs_tail_latency_optimization.sql
DO $$
DECLARE
  v_top_sig integer;
  v_feat_sig integer;
  v_cnt integer;
  v_bad integer;
  v_supper_late integer;
  v_o_bf integer;
  v_o_lh integer;
  v_o_dv integer;
  v_o_sp integer;
  v_p_lunch integer;
  v_p_sup integer;
  v_pf_none integer;
  v_pf_halal integer;
  v_pf_veg integer;
  v_pf_pf integer;
  v_of_none integer;
BEGIN
  SELECT count(*) INTO v_top_sig
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'get_top_picks_nearby_v1' AND p.pronargs = 9;
  IF v_top_sig <> 1 THEN
    RAISE EXCEPTION 'Expected 1 nine-arg get_top_picks_nearby_v1, found %', v_top_sig;
  END IF;

  SELECT count(*) INTO v_feat_sig
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'get_featured_stalls_nearby_v1' AND p.pronargs = 7;
  IF v_feat_sig <> 1 THEN
    RAISE EXCEPTION 'Expected 1 seven-arg get_featured_stalls_nearby_v1, found %', v_feat_sig;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE distance_meters > 1000) INTO v_o_bf, v_bad
  FROM public.get_top_picks_nearby_v1(1.3005, 103.839, 1000, 'breakfast', '{}'::text[], NULL, '{}'::text[], 3, 36);
  IF v_o_bf < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Orchard breakfast failed: count=%, over_1000m=%', v_o_bf, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE distance_meters > 1000) INTO v_o_lh, v_bad
  FROM public.get_top_picks_nearby_v1(1.3005, 103.839, 1000, 'lunch', ARRAY['halal'], NULL, '{}'::text[], 3, 36);
  IF v_o_lh < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Orchard lunch halal failed: count=%, over_1000m=%', v_o_lh, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE distance_meters > 1000) INTO v_o_dv, v_bad
  FROM public.get_top_picks_nearby_v1(1.3005, 103.839, 1000, 'dinner', ARRAY['vegetarian'], NULL, '{}'::text[], 3, 36);
  IF v_o_dv < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Orchard dinner vegetarian failed: count=%, over_1000m=%', v_o_dv, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE distance_meters > 1000) INTO v_o_sp, v_bad
  FROM public.get_top_picks_nearby_v1(1.3005, 103.839, 1000, 'supper', ARRAY['pork_free'], NULL, '{}'::text[], 3, 36);
  IF v_o_sp < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Orchard supper pork_free failed: count=%, over_1000m=%', v_o_sp, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE distance_meters > 1000) INTO v_p_lunch, v_bad
  FROM public.get_top_picks_nearby_v1(1.3376, 103.6973, 1000, 'lunch', '{}'::text[], NULL, '{}'::text[], 3, 36);
  IF v_p_lunch < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Pioneer lunch failed: count=%, over_1000m=%', v_p_lunch, v_bad;
  END IF;

  SELECT
    count(*),
    count(*) FILTER (WHERE distance_meters > 1000),
    count(*) FILTER (
      WHERE operating_hours ~* '(24\s*h|24\s*hour|24/7|open\s*24|00:00|23:30|23:45|23:59|11:(?:30|45|59)[^0-9a-zA-Z]{0,2}pm|\m12(?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|\m[1-5](?::\d\d)?[^0-9a-zA-Z]{0,2}am\M|0[1-5]:\d\d)'
    )
  INTO v_p_sup, v_bad, v_supper_late
  FROM public.get_top_picks_nearby_v1(1.3376, 103.6973, 1000, 'supper', '{}'::text[], NULL, '{}'::text[], 3, 36);
  IF v_p_sup < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Pioneer supper failed: count=%, over_1000m=%', v_p_sup, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE stall_photo_count < 5 OR media_rights_status = 'ai_illustrative') INTO v_pf_none, v_bad
  FROM public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 3000, '{}'::text[], 12, 12, '{}'::text[]);
  IF v_pf_none < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Pioneer featured none failed: count=%, bad=%', v_pf_none, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE stall_photo_count < 5 OR media_rights_status = 'ai_illustrative') INTO v_pf_halal, v_bad
  FROM public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 3000, ARRAY['halal'], 12, 12, '{}'::text[]);
  IF v_pf_halal < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Pioneer featured halal failed: count=%, bad=%', v_pf_halal, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE stall_photo_count < 5 OR media_rights_status = 'ai_illustrative') INTO v_pf_veg, v_bad
  FROM public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 3000, ARRAY['vegetarian'], 12, 12, '{}'::text[]);
  IF v_pf_veg < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Pioneer featured vegetarian failed: count=%, bad=%', v_pf_veg, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE stall_photo_count < 5 OR media_rights_status = 'ai_illustrative') INTO v_pf_pf, v_bad
  FROM public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 3000, ARRAY['pork_free'], 12, 12, '{}'::text[]);
  IF v_pf_pf < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Pioneer featured pork_free failed: count=%, bad=%', v_pf_pf, v_bad;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE stall_photo_count < 5 OR media_rights_status = 'ai_illustrative') INTO v_of_none, v_bad
  FROM public.get_featured_stalls_nearby_v1(1.3005, 103.839, 3000, '{}'::text[], 12, 12, '{}'::text[]);
  IF v_of_none < 1 OR v_bad > 0 THEN
    RAISE EXCEPTION 'Orchard featured none failed: count=%, bad=%', v_of_none, v_bad;
  END IF;

  RAISE NOTICE 'SMOKE TAIL LATENCY OK: top3[o_bf=%,o_lh=%,o_dv=%,o_sp=%,p_lu=%,p_sp=%(late=%)] feat[pf_none=%,pf_halal=%,pf_veg=%,pf_pf=%,of_none=%]',
    v_o_bf, v_o_lh, v_o_dv, v_o_sp, v_p_lunch, v_p_sup, v_supper_late,
    v_pf_none, v_pf_halal, v_pf_veg, v_pf_pf, v_of_none;
END;
$$;
