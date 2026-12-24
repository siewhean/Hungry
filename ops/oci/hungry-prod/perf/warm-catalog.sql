-- Keeps the catalog search data in the VM database's memory. Read-only: one short transaction that
-- rolls back. Run by perf/warm-catalog.sh from the VM's crontab: every 10 minutes, and within a
-- minute of a publish (a new release starts cold).
-- Why: after hours without searches the pages are no longer in memory, and the first search reads
-- them from disk for longer than a guest's 3 s limit (HTTP 500 on 2026-12-22 after 6.7 h and
-- 14.5 h quiet).
-- A small set on purpose: every stall search reads the same ~8,000 shared pages whatever the text,
-- so a few common foods are enough. The full list (123 reads, about 25 s) kept the VM too busy.
-- It never gets in the way of a publish or a clean-up: it takes no lock a publish waits for, looks
-- for one before every read, and stops. Runs straight in the database, not through the API, so it
-- never counts against a diner's request caps.
-- Prints one line: "warm-catalog: N reads in M ms", "... stopped early", or "... skipped: <why>".

\set ON_ERROR_STOP on

begin read only;
-- Hard limit, enforced by the server even if the client goes away. The loop stops itself at 40 s.
set local statement_timeout = '60s';
set local lock_timeout = '1s';
-- Same claims the app's anon key carries; the catalog reads allow it.
set local request.jwt.claims = '{"role":"anon"}';

do $$
declare
  v_terms text[] := array['chicken rice', 'noodle', 'laksa', 'nasi lemak', 'prata', 'fish soup'];
  v_term text;
  v_kind text;
  v_started timestamptz := clock_timestamp();
  v_reads integer := 0;
  v_stop text;
  v_publish_key bigint := hashtextextended('catalog_raw_publish_release', 0);
begin
  -- One warm-up at a time, whoever starts it. Atomic; released when this transaction ends.
  if not pg_try_advisory_xact_lock(hashtextextended('catalog_warm', 0)) then
    raise notice 'warm-catalog: skipped: another warm-up is running';
    return;
  end if;

  -- n-plus-one-ok: warming runs each diner read once on purpose; there is no batched form of a search.
  <<reads>>
  foreach v_term in array v_terms loop
    foreach v_kind in array array['suggest', 'dish', 'stall', 'letter'] loop
      -- As postgres: only it can see other sessions' work. A publish holds (or waits for) its
      -- advisory lock from its first statement; its release row is invisible until it commits.
      perform set_config('role', 'none', true);
      perform pg_stat_clear_snapshot();
      if exists (
        select 1 from pg_locks l
        where l.locktype = 'advisory' and l.objsubid = 1
          and ((l.classid::bigint << 32) | l.objid::bigint) = v_publish_key
      ) or exists (
        -- Names are split so that this text does not look like a publish to other scripts' checks.
        select 1 from pg_stat_activity a
        where a.state = 'active' and a.pid <> pg_backend_pid()
          and (a.query ilike '%catalog_raw_publish' || '_release%'
            or a.query ilike '%catalog_prune' || '_old_releases%'
            or a.query ilike '%vacuum' || '%catalog_raw_%')
      ) then
        v_stop := 'a publish or clean-up is running';
      elsif clock_timestamp() - v_started > interval '40 seconds' then
        v_stop := '40 s limit';
      end if;
      exit reads when v_stop is not null;

      perform set_config('role', 'anon', true);
      if v_kind = 'suggest' then
        perform public.catalog_suggest(left(v_term, 2), 8);
      elsif v_kind = 'dish' then
        -- Jurong West (the launch zone), the same place catalog-timing.sql times from.
        perform public.catalog_raw_dishes_page(p_query => v_term, p_lat => 1.3404, p_lng => 103.7090,
                                               p_sort => 'relevance', p_limit => 24);
      elsif v_kind = 'stall' then
        perform public.catalog_raw_venues_page(p_query => v_term, p_lat => 1.3404, p_lng => 103.7090,
                                               p_sort => 'relevance', p_limit => 24);
      else
        perform public.catalog_first_letter_search(left(v_term, 1), p_lat => 1.3404, p_lng => 103.7090);
      end if;
      v_reads := v_reads + 1;
    end loop;
  end loop;

  perform set_config('role', 'none', true);
  if v_stop is null then
    raise notice 'warm-catalog: % reads in % ms', v_reads,
      round(extract(epoch from clock_timestamp() - v_started) * 1000);
  elsif v_reads = 0 then
    raise notice 'warm-catalog: skipped: %', v_stop;
  else
    raise notice 'warm-catalog: stopped early after % reads in % ms: %', v_reads,
      round(extract(epoch from clock_timestamp() - v_started) * 1000), v_stop;
  end if;
end;
$$;

rollback;
