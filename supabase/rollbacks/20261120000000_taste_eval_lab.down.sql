-- Down migration for 20261120000000_taste_eval_lab.sql

drop view if exists public.taste_eval_cohort_summary cascade;
drop function if exists public.submit_taste_eval_session(text, text, text[], text[], jsonb, numeric, numeric, smallint, text[], jsonb) cascade;
drop table if exists public.taste_eval_events cascade;
drop table if exists public.taste_eval_sessions cascade;
