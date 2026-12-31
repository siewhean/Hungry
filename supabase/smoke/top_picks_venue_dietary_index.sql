BEGIN;
SET LOCAL statement_timeout = '15s';
SET LOCAL request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}';
SET LOCAL role authenticated;

DO $$
DECLARE
  v_cnt integer;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM public.get_top_picks_nearby_v1(1.3040, 103.8318, 1000, 'dinner', '{halal}', null, '{}', 3, 36);
  IF v_cnt < 1 THEN
    RAISE EXCEPTION 'Expected >=1 Orchard halal top pick, got %', v_cnt;
  END IF;
END;
$$;
ROLLBACK;
