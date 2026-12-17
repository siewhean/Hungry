-- Smoke for 20261218090000_speed_round11_rate_counter_no_wait: the check counts with the event log,
-- answers a guest POST and a signed-in POST without error, counts each request once, and still
-- answers 429 over the cap. Everything here is rolled back.
\set ON_ERROR_STOP on
do $$
begin
  if strpos(pg_get_functiondef('app_private.check_request_rate()'::regprocedure), 'request_rate_events') = 0 then
    raise exception 'round 11 change missing from app_private.check_request_rate';
  end if;
end $$;
begin;
do $$ begin
  if exists (select 1 from app_private.request_rate_rules where route = 'rpc/zz_round11_smoke_route') then
    raise exception 'the smoke route unexpectedly has its own rate rule';
  end if;
end $$;
create temp table r11_out(step text, hits bigint, answer text);
do $$
declare v_key text := 'ip:203.0.113.77|*'; v_n bigint; v_err text;
begin
  perform set_config('request.method', 'POST', true);
  -- A route with no rate rule of its own, so the request counts against the caller's shared '*' key.
  perform set_config('request.path', '/rpc/zz_round11_smoke_route', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.headers', '{"cf-connecting-ip":"203.0.113.77"}', true);
  perform app_private.check_request_rate();
  perform app_private.check_request_rate();
  select count(*) into v_n from app_private.request_rate_events where key = v_key;
  insert into r11_out values ('guest, two requests', v_n, 'ok');
  if v_n <> 2 then raise exception 'expected 2 guest rows, found %', v_n; end if;

  -- Over the cap: fill the minute and expect the 429 answer.
  insert into app_private.request_rate_events (key)
  select v_key from generate_series(1, (select anon_per_minute from app_private.request_rate_rules where route = '*'));
  begin
    perform app_private.check_request_rate();
    v_err := 'no error';
  exception when others then
    v_err := sqlerrm;
  end;
  insert into r11_out values ('guest over the cap', null, v_err);
  if strpos(v_err, 'rate_limited') = 0 then raise exception 'expected rate_limited over the cap, got: %', v_err; end if;

  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000aa","role":"authenticated"}', true);
  perform app_private.check_request_rate();
  select count(*) into v_n from app_private.request_rate_events where key = 'u:00000000-0000-4000-8000-0000000000aa|*';
  insert into r11_out values ('signed in, one request', v_n, 'ok');
  if v_n <> 1 then raise exception 'expected 1 signed-in row, found %', v_n; end if;
end $$;
select * from r11_out;
rollback;
\echo 'SPEED ROUND 11 SMOKE OK'
