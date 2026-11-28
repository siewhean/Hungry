-- A genuine matching diner is returned; matching seed/staff accounts are excluded.
begin;

insert into auth.users (id, email, raw_app_meta_data)
values
  ('00000000-0000-1128-f000-000000000001', 'suggestion-viewer@example.test', '{}'),
  ('00000000-0000-1128-f000-000000000002', 'suggestion-real@example.test', '{}'),
  ('00000000-0000-1128-f000-000000000003', 'suggestion-seed@internal.hungry.test', '{}'),
  ('00000000-0000-1128-f000-000000000004', 'suggestion-staff@example.test', '{"is_internal":true}');

insert into public.user_profiles (id, display_name)
select id, 'Taste suggestion smoke'
from auth.users
where id::text like '00000000-0000-1128-f000-00000000000%'
on conflict (id) do nothing;

insert into public.user_taste_vectors (user_id, sweet, spicy, sour, salty, rich, aromatic)
select id, 3, 9, 4, 6, 8, 7
from auth.users
where id::text like '00000000-0000-1128-f000-00000000000%'
on conflict (user_id) do update set
  sweet = excluded.sweet, spicy = excluded.spicy, sour = excluded.sour,
  salty = excluded.salty, rich = excluded.rich, aromatic = excluded.aromatic;

select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-1128-f000-000000000001', true);
set local role authenticated;

do $$
declare
  v_ids uuid[];
begin
  select array_agg(user_id) into v_ids from public.get_people_suggestions(50);
  if not coalesce('00000000-0000-1128-f000-000000000002'::uuid = any(v_ids), false) then
    raise exception 'matching public diner must stay eligible';
  end if;
  if '00000000-0000-1128-f000-000000000003'::uuid = any(v_ids)
     or '00000000-0000-1128-f000-000000000004'::uuid = any(v_ids) then
    raise exception 'matching internal diners must be excluded';
  end if;
end;
$$;

rollback;
