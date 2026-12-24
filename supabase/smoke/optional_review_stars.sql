begin;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-log-building', 'Quick Log Smoke', 'hawker_centre', 1.3404, 103.7066);
insert into public.venues (id, building_id, name, floor)
values ('smoke-log-venue', 'smoke-log-building', 'Quick Log Smoke', '1');
insert into public.dishes (
  id, venue_id, building_id, name, price, menu_approved_for_display, menu_rights_status
)
values (
  'smoke-log-dish', 'smoke-log-venue', 'smoke-log-building', 'Quick Log Smoke', 4.50, true, 'operator_owned'
);
insert into auth.users (id, email)
values ('00000000-0000-2812-b000-000000000001', 'quick-log-smoke@example.test');
insert into public.user_profiles (id, display_name)
values ('00000000-0000-2812-b000-000000000001', 'Quick Log Smoke')
on conflict (id) do nothing;

select set_config('request.jwt.claim.sub', '00000000-0000-2812-b000-000000000001', true);
set local role authenticated;

do $$
declare
  v_id uuid := '00000000-0000-2812-b000-000000000002';
  v_payload jsonb := jsonb_build_object(
    'id', v_id, 'dish_id', 'smoke-log-dish', 'venue_id', 'smoke-log-venue',
    'rating', null, 'would_recommend', false
  );
begin
  perform public.submit_review(v_payload, '[]'::jsonb, null);
  perform public.submit_review(v_payload, '[]'::jsonb, null);
  if (select count(*) from public.reviews where id = v_id and rating is null) <> 1 then
    raise exception 'review retry should leave one unrated log';
  end if;

  perform public.submit_review(v_payload || '{"rating":4}'::jsonb, '[]'::jsonb, null);
  if (select count(*) from public.reviews where id = v_id and rating = 4) <> 1 then
    raise exception 'rating should update the same log';
  end if;
end;
$$;

rollback;
