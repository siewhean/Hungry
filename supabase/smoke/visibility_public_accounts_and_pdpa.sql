-- Smoke test for 20261218090000_visibility_public_accounts_and_pdpa.sql
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select count(*) from public.get_portfolio_picks('00000000-0000-0000-0000-000000000001'::uuid);
select count(*) from public.get_portfolio_diary('00000000-0000-0000-0000-000000000001'::uuid, 5, null, null);
select count(*) from public.get_food_portfolio_stalls('00000000-0000-0000-0000-000000000001'::uuid, 5);
rollback;
\echo 'VISIBILITY PUBLIC ACCOUNTS AND PDPA SMOKE OK'
