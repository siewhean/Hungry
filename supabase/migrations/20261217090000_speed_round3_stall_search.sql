-- smoke: supabase/smoke/speed_round3_stall_search.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, checked first in a rolled-back trial.
-- Speed audit 2026-12-16, round 3 (thread "Speed up data loading across the Hungry app").
-- Stall search for "chicken rice" took 34 s on the live database, so it failed for every user
-- (guests stop at 3 s, accounts at 8 s). Inside catalog_raw_venues_page, the step that finds each
-- stall's dishes matching any query word expects a large share of all cards to match a common word
-- ("rice"), so the planner reads the whole dish card table, every stored release included, instead
-- of using the trigram indexes. On a test copy of 616,000 cards that one step took 2.6 s of 3.0 s.
--
-- The function now runs with enable_seqscan off, so its queries use the indexes. Same results:
-- on the test copy 11 searches gave identical answers, and "chicken rice" went from 3.0 s to 0.85 s
-- (other searches unchanged). The live gain should be larger, since that table scan read gigabytes
-- from disk there.
-- Rollback: supabase/rollbacks/20261217090000_speed_round3_stall_search.down.sql.

alter function public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)
  set enable_seqscan = off;

-- JIT compiling costs about 1.3 s per call on this function's large plans and saves nothing here
-- (test copy: 2.1 s with JIT, 0.8 s without).
alter function public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)
  set jit = off;

notify pgrst, 'reload schema';
