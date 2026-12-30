-- READ ONLY calls as a visitor and as a signed in person with a made up id. Prints counts and times.
\timing on
set local role anon;
select 'newest' as sort, jsonb_array_length(public.get_review_feed_sorted()->'entries') as shown;
select 'liked' as sort, jsonb_array_length(public.get_review_feed_sorted(p_sort=>'liked')->'entries') as shown;
select 'nearest' as sort, jsonb_array_length(public.get_review_feed_sorted(p_sort=>'nearest',p_latitude=>1.2841,p_longitude=>103.8515)->'entries') as shown;
select 'highest' as sort, jsonb_array_length(public.get_review_feed_sorted(p_sort=>'highest')->'entries') as shown;
select 'lowest' as sort, jsonb_array_length(public.get_review_feed_sorted(p_sort=>'lowest')->'entries') as shown;
select 'one food' as sort, jsonb_array_length(public.get_review_feed_sorted(p_food=>'Laksa')->'entries') as shown;
select 'following, visitor (0)' as sort, jsonb_array_length(public.get_review_feed_sorted(p_scope=>'following')->'entries') as shown;
reset role;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000000"}',true) is not null as made_up_person, set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true) is not null as made_up_id;
set local role authenticated;
select 'following, follows nobody (0)' as sort, jsonb_array_length(public.get_review_feed_sorted(p_scope=>'following')->'entries') as shown;
select 'liked, signed in' as sort, jsonb_array_length(public.get_review_feed_sorted(p_sort=>'liked')->'entries') as shown;
reset role;
\timing off
