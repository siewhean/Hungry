-- LAB only. Compares the live body (saved as public.old_dishes / public.old_venues) with the changed function:
-- the whole answer (items, order, cursor, counts), first three pages. psql -v fn_old=.. -v fn_new=.. -v label=..
create table if not exists eq_result(label text, q text, variant text, page int, same boolean, n int, old_ms float8, new_ms float8, at timestamptz default now());
delete from eq_result where label = :'label';
select set_config('lab.o', :'fn_old', false), set_config('lab.n', :'fn_new', false), set_config('lab.l', :'label', false) \gset
do $$
declare
  all_q text[] := array['chicken rice','noodle','laksa','nasi lemak','prata','fish soup','rice','chicken','kopi','teh tarik','ckt','bcm','char kway teow','bak chor mee','cai png','economy rice','fishball noodles','fish ball soup','boba','bubble tea','burgers','cheese fries','cheese burger','duck rice jurong','chicken rice bedok','chicken rice tampines mall','laksa food centre','tian tian chicken rice','tian tian','east treasure','east treasure soup','rice garden','rice garden chicken','golden prata','lucky fish soup','noodle village','chiken rice','chicken rce','nasi lemk','lakhsa','burgr','noodels','ramen tonkotsu','rice chicken','the best chicken rice near me','CHICKEN RICE','Chicken-Rice!','spicy fish soup set','special egg fried rice jurong west','iced lemon tea coffee','stall','liquorice','quor','ice','te','zzzz','qwerty rice','chicken zzzz','%%','#01-05','chicken rice #01-05','rice & roll','kaya toast kopi','cake carrot','o','mee','roti canai','satay chicken','no. 7','hub cake','grill fish'];
  few text[] := array['chicken rice','laksa','fish soup jurong','tian tian chicken rice','bubble tea','chiken rice','rice garden chicken','kopi','chicken rice #01-05','east treasure soup'];
  variants jsonb := '{"far":{"p_sort":"relevance"},"nearby":{"p_sort":"nearby","p_lat":1.3404,"p_lng":103.709},"price":{"p_sort":"price","p_lat":1.3,"p_lng":103.85},"quality":{"p_sort":"quality"},"radius":{"p_sort":"relevance","p_lat":1.3404,"p_lng":103.709,"p_radius_meters":3000},"halal":{"p_sort":"relevance","p_dietary_flags":["halal"],"p_lat":1.3404,"p_lng":103.709},"veg":{"p_sort":"relevance","p_dietary_flags":["vegetarian"]},"cuisine":{"p_sort":"relevance","p_cuisine_tags":["Malay"]},"cheap":{"p_sort":"relevance","p_max_price":6},"open":{"p_sort":"nearby","p_open_only":true,"p_lat":1.35,"p_lng":103.9},"btype":{"p_sort":"relevance","p_building_types":["mall","hawker"]},"food":{"p_sort":"relevance","p_food_keywords":["Noodles","Rice"]},"building":{"p_sort":"relevance","p_building_id":"bld-7"},"one":{"p_sort":"relevance","p_limit":1},"fifty":{"p_sort":"relevance","p_limit":50,"p_lat":1.3404,"p_lng":103.709},"old copy":{"p_sort":"relevance","p_release_id":"11111111-1111-4111-8111-111111111111"}}';
  cases jsonb := '[]'; c record; a text; o jsonb; n jsonb; cur text; t timestamptz; o_ms float8; n_ms float8; v_venue text;
  is_dish boolean := current_setting('lab.o') like '%dish%';
begin
  if is_dish then
    select venue_id into v_venue from catalog_raw_dish_cards where name ilike '%chicken rice%' group by 1 order by count(*) desc, 1 limit 1;
    variants := variants || jsonb_build_object('stall menu', jsonb_build_object('p_sort','quality','p_venue_id',v_venue));
  end if;
  for c in
    select u.q, 'app default' as v, '{"p_sort":"relevance","p_lat":1.3404,"p_lng":103.709}'::jsonb as args from unnest(all_q) u(q)
    union all select u.q, k.key, k.value from unnest(few) u(q) cross join jsonb_each(variants) k
    union all select null, k.key, k.value from jsonb_each(variants) k where k.key in ('nearby','quality','halal','food','stall menu')
  loop
    cur := null;
    select string_agg(format('%I => %s', e.key, case when jsonb_typeof(e.value) = 'array' then quote_literal(array(select jsonb_array_elements_text(e.value))::text) || '::text[]' else quote_literal(e.value #>> '{}') end), ', ') into a from jsonb_each(c.args) e;
    for pg in 1..3 loop
      t := clock_timestamp(); execute format('select %s(p_query => %L, p_cursor => %L, %s)', current_setting('lab.o'), c.q, cur, a) into o; o_ms := 1000*extract(epoch from clock_timestamp()-t);
      t := clock_timestamp(); execute format('select %s(p_query => %L, p_cursor => %L, %s)', current_setting('lab.n'), c.q, cur, a) into n; n_ms := 1000*extract(epoch from clock_timestamp()-t);
      insert into eq_result values (current_setting('lab.l'), c.q, c.v, pg, o = n, jsonb_array_length(o->'items'), o_ms, n_ms);
      cur := o->>'next_cursor'; exit when cur is null;
    end loop;
  end loop;
end $$;
select count(*) as answers_compared, count(*) filter (where not same) as different, count(*) filter (where n > 0) as with_results, count(distinct q) as texts,
  round(avg(old_ms)) old_avg_ms, round(avg(new_ms)) new_avg_ms from eq_result where label = :'label';
select variant, count(*), count(*) filter (where not same) as different, round(percentile_cont(0.5) within group (order by old_ms)) as old_p50, round(percentile_cont(0.5) within group (order by new_ms)) as new_p50, round(max(old_ms)) old_max, round(max(new_ms)) new_max
  from eq_result where label = :'label' group by 1 order by 1;
select q, variant, page, round(old_ms) old_ms, round(new_ms) new_ms from eq_result where label = :'label' and page=1 and new_ms > old_ms * 1.15 + 5 order by new_ms - old_ms desc limit 15;
