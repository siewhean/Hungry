-- Timed reads as a visitor at Raffles Place, still inside the trial. Only counts are printed.
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
set local statement_timeout='20s';
set local role anon;
select 'lunch picks' as what, count(*), count(distinct venue_id) as stalls from public.get_home_meal_picks(null, 1.2840, 103.8510, 3000, 'lunch', 60);
select 'dinner picks' as what, count(*), count(distinct venue_id) as stalls from public.get_home_meal_picks(null, 1.2840, 103.8510, 3000, 'dinner', 60);
reset role;
\set ON_ERROR_ROLLBACK off
\set ON_ERROR_STOP 1
