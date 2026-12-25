begin;

insert into auth.users(id,email)
values ('00000000-0000-0021-0000-000000000022', 'wave2-feedback-smoke@example.invalid');

select set_config('request.jwt.claim.sub','00000000-0000-0021-0000-000000000022',true);

do $$
declare
  r uuid := '00000000-0000-0021-0000-000000000023';
  accepted text;
  retry text;
  claimed integer;
  schedule jsonb := '{"weekly":{"fri":[{"open":"22:00","close":"02:00"}],"sat":[{"open":"11:00","close":"14:00"}]}}';
begin
  if has_function_privilege('anon','public.submit_user_feedback(uuid,text,text)','execute')
    or has_table_privilege('authenticated','public.user_feedback','select') then
    raise exception 'feedback records must stay private';
  end if;
  accepted := public.submit_user_feedback(r, 'idea', '  Add a dish  ');
  retry := public.submit_user_feedback(r, 'idea', 'Add a dish');
  if accepted <> 'sent' or retry <> 'sent'
    or (select count(*) from public.user_feedback where request_id = r) <> 1 then
    raise exception 'feedback retry must persist exactly once';
  end if;
  for i in 1..4 loop
    if public.submit_user_feedback(gen_random_uuid(), 'idea', 'More feedback') <> 'sent' then
      raise exception 'five distinct messages fit the daily cap';
    end if;
  end loop;
  if public.submit_user_feedback(gen_random_uuid(), 'idea', 'Excess feedback') <> 'too_many' then
    raise exception 'too much feedback for one day';
  end if;
  select count(*) into claimed from public.claim_user_feedback(5);
  if claimed <> 5 or exists(select 1 from public.claim_user_feedback(5)) then
    raise exception 'a configured worker must lease each message only once';
  end if;
  if not app_private.mealtime_open_at(schedule, '2026-11-28 00:30')
     or not app_private.mealtime_open_at(schedule, '2026-11-28 12:00')
     or app_private.mealtime_open_at(schedule, '2026-11-28 14:00')
     or app_private.mealtime_open_at(null, '2026-11-28 12:00')
     or app_private.mealtime_open_at(schedule || '{"special":[{"date":"2026-11-28","ranges":[]}]}', '2026-11-28 00:30') then
    raise exception 'opening schedule must distinguish confirmed, closed and unknown hours';
  end if;
end $$;

rollback;
