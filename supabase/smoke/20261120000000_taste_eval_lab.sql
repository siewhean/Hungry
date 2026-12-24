-- Smoke test for 20261120000000_taste_eval_lab.sql
do 26989
begin
  assert exists (
    select 1 from information_schema.tables 
    where table_schema = 'public' and table_name = 'taste_eval_sessions'
  ), 'taste_eval_sessions table missing';

  assert exists (
    select 1 from information_schema.tables 
    where table_schema = 'public' and table_name = 'taste_eval_events'
  ), 'taste_eval_events table missing';

  assert exists (
    select 1 from pg_proc 
    where proname = 'submit_taste_eval_session'
  ), 'submit_taste_eval_session rpc missing';
end 26989;
