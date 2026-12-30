-- Smoke check for 20261230150000_onboarding_diverse_zone_dishes.sql
do $$
declare
  v_result jsonb := public.get_onboarding_zone_dishes();
  v_max_per_venue integer;
begin
  if jsonb_typeof(v_result) <> 'array' then
    raise exception 'get_onboarding_zone_dishes must return a jsonb array, got %', jsonb_typeof(v_result);
  end if;

  select max(cnt) into v_max_per_venue
  from (
    select value ->> 'venue_id' as venue_id, count(*) as cnt
    from jsonb_array_elements(v_result)
    group by 1
  ) counts;

  if coalesce(v_max_per_venue, 0) > 2 then
    raise exception 'Expected at most 2 dishes per venue, got %', v_max_per_venue;
  end if;
end $$;
