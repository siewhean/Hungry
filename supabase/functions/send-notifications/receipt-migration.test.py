"""Isolated PostgreSQL receipt lifecycle/grant regression. No network or host ports."""
from pathlib import Path
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[3]
NAME = 'hungry-receipts-' + uuid.uuid4().hex[:10]
def sql(source):
    result = subprocess.run(['docker', 'exec', '-i', NAME, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=source, text=True, capture_output=True)
    if result.returncode: raise RuntimeError(result.stderr)
    return result.stdout
try:
    subprocess.run(['docker', 'run', '--rm', '-d', '--name', NAME, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17'], check=True, capture_output=True)
    for _ in range(60):
        if subprocess.run(['docker', 'exec', NAME, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], capture_output=True).returncode == 0: break
        time.sleep(0.25)
    sql("""
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create table public.notification_jobs(id uuid primary key,user_id uuid references auth.users(id),status text default 'pending' constraint notification_jobs_status_check check(status in ('pending','sending','sent','skipped','failed')),skip_reason text,locked_at timestamptz,attempts int default 0,created_at timestamptz default now(),sent_at timestamptz);
      create table public.user_push_tokens(user_id uuid, token text);
      grant usage on schema public to service_role;
      grant all on public.notification_jobs,public.user_push_tokens to service_role;
      insert into auth.users values ('00000000-0000-0000-0000-000000000001');
      insert into notification_jobs(id,user_id,status) select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'00000000-0000-0000-0000-000000000001','pending' from generate_series(1,3)n;
      insert into user_push_tokens values('00000000-0000-0000-0000-000000000001','dead-token');
    """)
    base = (ROOT/'supabase/migrations/20261018003000_retention_follows_push_alerts.sql').read_text()
    start = base.index('create or replace function public.invoke_notification_worker()')
    end = base.index('\ndo $$', start)
    sql(base[start:end])
    def fingerprint():
        dump = subprocess.check_output(['docker','exec',NAME,'pg_dump','-U','postgres','--schema-only','--no-owner','-n','public'],text=True)
        schema = '\n'.join(line for line in dump.splitlines() if not line.startswith(('\\restrict','\\unrestrict')))
        stats = sql((ROOT/'scripts/db/sql/rowstats.sql').read_text() + '\nselect * from pg_temp.hungry_rowstats(true) order by tbl;')
        return schema, stats
    before = fingerprint()
    migration = (ROOT/'supabase/migrations/20261117202000_notification_receipts.sql').read_text()
    rollback = (ROOT/'supabase/rollbacks/20261117202000_notification_receipts.down.sql').read_text()
    sql(migration)
    sql((ROOT/'supabase/smoke/notification_receipt_integrity.sql').read_text())
    sql(rollback)
    assert fingerprint() == before, 'public schema/data did not exactly roundtrip'
    sql(migration)
    sql("update notification_jobs set status='accepted';")
    sql(migration)
    sql(migration)  # Replay-safe additive deployment.
    sql("""
      do $$ begin
        if has_table_privilege('authenticated','notification_receipts','select') or has_table_privilege('anon','notification_receipts','select') then raise exception 'receipt privacy grant'; end if;
        if has_function_privilege('authenticated','record_notification_tickets(uuid,jsonb)','execute') then raise exception 'receipt write exposed'; end if;
      end $$;
      set role service_role;
      select record_notification_tickets('00000000-0000-0000-0000-000000000001','[{"ticket_id":"ok-ticket","token":"alive-token"}]');
      select record_notification_tickets('00000000-0000-0000-0000-000000000002','[{"ticket_id":"bad-ticket","token":"dead-token"}]');
      select record_notification_tickets('00000000-0000-0000-0000-000000000003','[{"ticket_id":"missing-ticket","token":"other-token"}]');
      do $$ begin if (select count(*) from claim_notification_receipts(1000))<>0 then raise exception 'premature polling'; end if; end $$;
      update notification_receipts set next_check_at=now()-interval '1 minute';
      do $$ begin if (select count(*) from claim_notification_receipts(1000))<>3 then raise exception 'claim failed'; end if;
        if (select count(*) from claim_notification_receipts(1000))<>0 then raise exception 'claim lease failed'; end if; end $$;
      update notification_receipts set created_at=now()-interval '24 hours' where ticket_id='missing-ticket';
      select settle_notification_receipts('[{"ticket_id":"ok-ticket","status":"ok"},{"ticket_id":"bad-ticket","status":"error","error_code":"DeviceNotRegistered"},{"ticket_id":"missing-ticket","status":"pending"}]');
      do $$ begin
        if (select status from notification_jobs where id='00000000-0000-0000-0000-000000000001')<>'sent' then raise exception 'provider confirmation missing'; end if;
        if (select status from notification_jobs where id='00000000-0000-0000-0000-000000000002')<>'failed' then raise exception 'failure not recorded'; end if;
        if exists(select 1 from user_push_tokens where token='dead-token') then raise exception 'dead token retained'; end if;
        if (select status from notification_jobs where id='00000000-0000-0000-0000-000000000003')<>'delivery_unknown' then raise exception 'expiry not retained'; end if;
      end $$;
      insert into notification_jobs(id,user_id,status) values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','accepted');
      select record_notification_tickets('00000000-0000-0000-0000-000000000004','[{"ticket_id":"outage-ticket","token":"outage-token"}]');
      update notification_receipts set created_at=now()-interval '24 hours',next_check_at=now()+interval '1 day' where ticket_id='outage-ticket';
      -- Expiry must happen without any Expo call, including rows whose poll lease
      -- extends beyond TTL after an outage. No resend is queued.
      do $$ begin
        if (select count(*) from claim_notification_receipts(1000))<>0 then raise exception 'expired receipt was sent to provider'; end if;
        if (select status from notification_receipts where ticket_id='outage-ticket')<>'expired' then raise exception 'outage receipt not expired locally'; end if;
        if (select status from notification_jobs where id='00000000-0000-0000-0000-000000000004')<>'delivery_unknown' then raise exception 'outage job should be held not resent'; end if;
      end $$;
      reset role;
    """)
    # Concurrent disjoint batches for one job must serialize before modifying receipts.
    # Hold transaction A after settlement; B must wait on the job lock, then see A's
    # committed terminal receipt and finalize the job after settling its own receipt.
    sql("""
      insert into notification_jobs(id,user_id,status) values('00000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000001','accepted');
      select record_notification_tickets('00000000-0000-0000-0000-000000000099','[{"ticket_id":"concurrent-a","token":"token-a"},{"ticket_id":"concurrent-b","token":"token-b"}]');
    """)
    command = ['docker','exec','-i',NAME,'psql','-h','127.0.0.1','-U','postgres','-v','ON_ERROR_STOP=1']
    first = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    first.stdin.write("begin; set application_name='receipt-first'; select settle_notification_receipts('[{\"ticket_id\":\"concurrent-a\",\"status\":\"ok\"}]'); select pg_sleep(4); commit;\n")
    first.stdin.close()
    for _ in range(100):
        if any(line.strip() == '1' for line in sql("select count(*) from pg_stat_activity where application_name='receipt-first' and wait_event='PgSleep';").splitlines()):
            break
        time.sleep(0.02)
    else:
        raise AssertionError('first settlement did not reach held transaction')
    second = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    second.stdin.write("begin; set application_name='receipt-second'; set local lock_timeout='8s'; select settle_notification_receipts('[{\"ticket_id\":\"concurrent-b\",\"status\":\"ok\"}]'); commit;\n")
    second.stdin.close()
    for _ in range(100):
        if any(line.strip() == '1' for line in sql("select count(*) from pg_stat_activity where application_name='receipt-second' and wait_event_type='Lock';").splitlines()):
            break
        time.sleep(0.02)
    else:
        raise AssertionError('disjoint settlement did not wait for job serialization')
    sql("do $$ begin if (select status from notification_receipts where ticket_id='concurrent-b')<>'pending' then raise exception 'receipt mutated before job lock'; end if; end $$;")
    for process in [first, second]:
        assert process.wait(timeout=10) == 0, process.stderr.read()
    sql("""
      do $$ begin
        if (select count(*) from notification_receipts where job_id='00000000-0000-0000-0000-000000000099' and status='ok')<>2 then raise exception 'concurrent receipts not settled'; end if;
        if (select status from notification_jobs where id='00000000-0000-0000-0000-000000000099')<>'sent' then raise exception 'all-terminal concurrent job stuck accepted'; end if;
      end $$;
      delete from notification_jobs where id='00000000-0000-0000-0000-000000000099';
    """)
    # Exercise the actual repository row-loss guard with populated receipts,
    # rather than proving only that raw rollback SQL archives them.
    fixture = "/tmp/hungry-migration-fixture"
    subprocess.run(['docker','exec',NAME,'mkdir','-p',fixture+'/scripts/db',fixture+'/supabase/rollbacks'],check=True,capture_output=True)
    subprocess.run(['docker','cp',str(ROOT/'scripts/db')+'/.',NAME+':'+fixture+'/scripts/db/'],check=True,capture_output=True)
    down_path = fixture+'/supabase/rollbacks/20261117202000_notification_receipts.down.sql'
    subprocess.run(['docker','cp',str(ROOT/'supabase/rollbacks/20261117202000_notification_receipts.down.sql'),NAME+':'+down_path],check=True,capture_output=True)
    sql("create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key,name text);")
    command = (
        'source '+fixture+'/scripts/db/common.sh; '
        'DB_URL=postgresql://postgres@127.0.0.1/postgres; '
        'VERSION=20261117202000; MIG_NAME=20261117202000_notification_receipts; '
        'apply_guarded '+down_path+' delete'
    )
    guarded = subprocess.run(['docker','exec',NAME,'bash','-c',command],text=True,capture_output=True)
    assert guarded.returncode == 0, guarded.stderr + guarded.stdout
    sql("do $$ begin if (select count(*) from rollback_archive.notification_receipts_20261117202000)<>4 then raise exception 'receipt evidence lost on down'; end if; end $$;")
    sql(migration)
    print('PASS: exact public schema/data roundtrip; receipt lifecycle, claim lease, private grants, token cleanup, receipt expiry including persistent provider outage, concurrent disjoint settlement serialization, archived rollback evidence through the real row-loss guard and reapply')
finally:
    subprocess.run(['docker', 'rm', '-f', NAME], capture_output=True)
