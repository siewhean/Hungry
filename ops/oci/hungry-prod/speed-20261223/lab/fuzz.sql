-- LAB only. Random word mixes, misspellings and aliases, page 1, old body against new.
do $$
declare w text[] := array['chicken','rice','noodles','noodle','fish','soup','prata','roti prata','roti canai','satay','sate','ckt','char kway teow','boba','bubble tea','tau huay','tau huey','beancurd','congee','porridge','wonton noodles','wanton mee','fishball','fish ball','chilli','chili','tian','golden','bedok','tampines','mall','garden','burgers','set','special','kopi','teh','cendol','cai png','mixed rice','east','treasure','tan','liho','o'];
  q text; a jsonb; b jsonb; bad int := 0; n int := 0; hits int := 0; p int;
begin
  perform setseed(0.77);
  for i in 1..150 loop
    select string_agg(x, ' ') into q from (select case when random() < .3 and length(t) > 4 then overlay(t placing '' from 2 + floor(random()*(length(t)-2))::int for 1) when random() < .15 then left(t, greatest(3, length(t)-2)) else t end as x
      from (select w[1+floor(random()*array_length(w,1))::int] as t from generate_series(1, 1+floor(random()*4)::int) g where i = i) s) z;
    a := public.old_venues(p_query=>q,p_lat=>1.34,p_lng=>103.7,p_sort=>'relevance'); b := public.catalog_raw_venues_page(p_query=>q,p_lat=>1.34,p_lng=>103.7,p_sort=>'relevance');
    if a is distinct from b then bad := bad+1; raise warning 'stall differs: %', q; end if;
    if jsonb_array_length(a->'items') > 0 then hits := hits+1; end if;
    a := public.old_dishes(p_query=>q,p_lat=>1.34,p_lng=>103.7,p_sort=>'relevance'); b := public.catalog_raw_dishes_page(p_query=>q,p_lat=>1.34,p_lng=>103.7,p_sort=>'relevance');
    if a is distinct from b then bad := bad+1; raise warning 'dish differs: %', q; end if;
    n := n+2;
  end loop;
  raise notice 'fuzz: % answers compared, % different, % of 150 texts found stalls', n, bad, hits;
end $$;
