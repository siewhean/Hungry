-- Timed reads as a visitor at Raffles Place, still inside the trial. Only counts are printed.
-- Each should answer in well under 3 seconds; an ERROR line here does not stop the others.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
\timing on
set local statement_timeout='20s';
set local role anon;
select 'Home feed' as what, count(*) from public.get_discovery_feed_by_location(null, 1.2840, 103.8510, 3000, 50);
select 'Home feed again' as what, count(*) from public.get_discovery_feed_by_location(null, 1.2840, 103.8510, 3000, 50);
select 'Decide' as what, count(*) from public.decide_for_me_candidates(1.2840, 103.8510, 3000);
select 'search by taste' as what, count(*) from public.search_catalog_dishes_personalized('laksa', array[5,6,3,6,7,6]::numeric[], '{}', null, '{}', 1.2840, 103.8510, 5000, 24);
select 'suggestions' as what, count(*) from public.get_taste_recommendations('home', array[5,6,3,6,7,6]::double precision[], '{}', null, 1.2840, 103.8510, 3000, '{}', 20);
reset role;
\timing off
\set ON_ERROR_ROLLBACK off
\set ON_ERROR_STOP 1
