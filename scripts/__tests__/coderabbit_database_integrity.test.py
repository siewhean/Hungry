"""Local PostgreSQL 17 fixtures for the forward/rollback audit migration pairs."""
from pathlib import Path
import difflib
import re
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
SUPABASE = ROOT / "supabase"
NAME = "hungry-coderabbit-db-" + uuid.uuid4().hex[:10]
VERSIONS = (
    "20261118080000_coderabbit_database_integrity",
    "20261118081000_push_token_order",
    "20261118082000_report_digest_leases",
)


def migration(version):
    return next((SUPABASE / "migrations").glob(f"{version}*.sql")).read_text()


def definition(version, function):
    source = migration(version)
    pattern = rf"create (?:or replace )?function {re.escape(function)}\([^;]*?\bas\s+(\$\w*\$).*?\1;"
    match = re.search(pattern, source, re.IGNORECASE | re.DOTALL)
    if not match:
        raise AssertionError(f"Baseline function {function} missing from {version}")
    return match.group()


def sql(source):
    result = subprocess.run(
        ["docker", "exec", "-i", NAME, "psql", "-h", "127.0.0.1", "-U", "postgres", "-v", "ON_ERROR_STOP=1"],
        input=source,
        text=True,
        capture_output=True,
    )
    if result.returncode:
        raise AssertionError(result.stderr)
    return result.stdout


def schema():
    dump = subprocess.check_output(
        ["docker", "exec", NAME, "pg_dump", "-U", "postgres", "--schema-only", "--no-owner",
         "-n", "public", "-n", "app_private"],
        text=True,
    )
    return "\n".join(line for line in dump.splitlines() if not line.startswith(("\\restrict", "\\unrestrict")))


def install_baseline():
    sql("""
        create role anon; create role authenticated; create role service_role bypassrls;
        create schema auth; create schema app_private; create schema extensions;
        create extension pg_trgm schema extensions;
        create table auth.users (id uuid primary key);
        create table auth.sessions (id uuid primary key, user_id uuid not null, created_at timestamptz not null);
        create function auth.jwt() returns jsonb language sql stable as $$
          select nullif(current_setting('request.jwt.claims', true), '')::jsonb
        $$;
        create function auth.uid() returns uuid language sql stable as $$
          select (auth.jwt()->>'sub')::uuid
        $$;
        create function auth.role() returns text language sql stable as $$
          select auth.jwt()->>'role'
        $$;
        create function public.app_is_current_user_ops_admin() returns boolean language sql stable as $$
          select coalesce((auth.jwt()->>'fixture_ops')::boolean, false)
        $$;
        create table public.user_stall_submissions (id uuid primary key);
        create table public.merchant_verifications (
          id text primary key, status text not null, verified_at timestamptz,
          rejected_at timestamptz, rejection_reason text, expires_at timestamptz
        );
        create table public.user_push_tokens (
          token text primary key, user_id uuid not null, platform text not null, updated_at timestamptz not null
        );
        create table app_private.request_rate_rules (
          route text primary key, anon_per_minute int, user_per_minute int, note text
        );
        create table public.content_reports (
          id uuid primary key, target_type text, target_id text, reason text,
          status text default 'open', created_at timestamptz default now(), alerted_at timestamptz
        );

        create domain extensions.geography as text;
        create function extensions.st_dwithin(extensions.geography,extensions.geography,integer)
          returns boolean language sql immutable as $$ select true $$;
        create function extensions.st_distance(extensions.geography,extensions.geography)
          returns double precision language sql immutable as $$ select 1::double precision $$;
        create function extensions.st_makepoint(double precision,double precision)
          returns text language sql immutable as $$ select 'point'::text $$;
        create function extensions.st_setsrid(text,int)
          returns text language sql immutable as $$ select $1 $$;

        create table areas (name text, center_lat double precision, center_lng double precision, name_normalized text);
        create table venues (id text primary key, name text, unit_number text, floor text,
          building_id text, location extensions.geography, is_open bool, cuisine_tags text[],
          dietary_tags text[], image_url text, media_approved_for_display bool,
          media_rights_status text, media_source_url text);
        create table buildings (id text primary key, location extensions.geography, is_closed_today bool);
        create table dishes (id text primary key, venue_id text, building_id text, name text,
          food_type text, course text, taste_tags text[] default '{}', cuisine_tags text[] default '{}',
          availability_flags text[] default '{}', distance_meters int, rating_avg numeric, price numeric,
          price_range text, live_crowd text, review_count int, description text, must_order bool,
          blurhash text, image_url text, media_approved_for_display bool, media_rights_status text, media_source_url text,
          menu_approved_for_display bool default true, menu_rights_status text, menu_source_url text,
          archived_at timestamptz, price_confidence text, price_checked_at timestamptz, created_at timestamptz);
        create table dish_taste_vectors (dish_id text, sweet numeric, spicy numeric, sour numeric,
          salty numeric, rich numeric, aromatic numeric);
        create table dietary_flags (id int, slug text);
        create table dish_dietary_flags (dish_id text, dietary_flag_id int);
        create table dish_images (id uuid, dish_id text, url text, sort_order integer,
          media_approved_for_display bool, media_rights_status text, media_source_url text);
        create function public.catalog_menu_is_displayable(boolean,text,text)
          returns bool language sql immutable as $$ select $1 $$;
        create function public.catalog_display_image_url(text,boolean,text,text)
          returns text language sql immutable as $$ select case when $2 then $1 end $$;

        grant all on public.content_reports to service_role;
        grant select, update on public.merchant_verifications to authenticated;
        grant usage on schema auth to authenticated;
        grant execute on function auth.jwt(),auth.uid() to authenticated;
    """)
    baseline = (
        ("0033", "public.get_home_social_feed_v2"),
        ("0038", "public.enforce_merchant_verification_decision_guard"),
        ("20261019121000", "app_private.get_post_by_id"),
        ("20261022081000", "app_private.search_profiles"),
        ("0040", "public.app_enqueue_merchant_email"),
        ("20261021100000", "public.anonymize_account_deletion_request"),
        ("0040", "public.complete_account_deletion_request"),
        ("20261029090000", "public.purge_account_deletion_residual_data"),
        ("20260713120000", "public.catalog_raw_dish_detail"),
        ("20260527113000", "public.submit_user_stall_submission"),
        ("20260527170000", "public.submit_user_stall_submission"),
        ("20260527183000", "public.submit_user_stall_submission"),
        ("20261029100000", "public.search_dishes"),
        ("20261018003000", "public.register_push_token"),
        ("20261018091000", "public.unregister_push_token"),
        ("20261031090000", "public.claim_content_reports_for_alert"),
    )
    body = migration("20261114130000")
    start = body.index("do $$", body.index("-- 2. Search"))
    end = body.index("-- 3. Home feed", start)
    sql("set check_function_bodies = off;\n" + "\n".join(
        definition(version, function) for version, function in baseline
    ) + body[start:end])
    sql("""
      create trigger trg_enforce_merchant_verification_decision_guard
        before insert or update on public.merchant_verifications
        for each row execute function public.enforce_merchant_verification_decision_guard();
    """)


def apply_all():
    for version, smoke in zip(VERSIONS, ("coderabbit_database_integrity", "push_token_order", "report_digest_leases")):
        sql("set check_function_bodies = off;\n" + migration(version))
        sql((SUPABASE / "smoke" / f"{smoke}.sql").read_text())


def verify_behaviour():
    sql("""
      set request.jwt.claims = '{"role":"service_role"}';
      insert into merchant_verifications (id,status,verified_at,expires_at) values
        ('active','verified',now(),now()+interval '1 month'),
        ('no-expiry','verified',now(),null),
        ('expired','verified',now()-interval '2 months',now()-interval '1 day'),
        ('rejected','rejected',null,null);
      set request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}';
      set role authenticated;
      do $$
      declare
        current_outlet text;
      begin
        for current_outlet in select id from merchant_verifications where id in ('active','no-expiry')
        loop
          begin
            update merchant_verifications set status='submitted' where id=current_outlet;
            raise exception 'a stale submission unexpectedly replaced current approval';
          exception when insufficient_privilege then
            if sqlerrm <> 'current merchant verification decisions are admin-only' then raise; end if;
          end;
        end loop;
        update merchant_verifications set status='submitted' where id in ('expired','rejected');
        if (select count(*) from merchant_verifications
            where id in ('expired','rejected') and status='submitted') <> 2 then
          raise exception 'eligible resubmission did not succeed';
        end if;
      end $$;
      set request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001","fixture_ops":true}';
      update merchant_verifications set status='in_review' where id='active';
      do $$ begin
        if not exists (select 1 from merchant_verifications where id='active' and status='in_review')
        then raise exception 'authorized ops transition did not succeed'; end if;
      end $$;
      reset role;

      insert into venues (id,name,building_id,is_open,cuisine_tags,dietary_tags)
        values ('stall','Noodle stall','building',true,array['chinese'],array['halal']);
      insert into buildings (id,is_closed_today) values ('building',false);
      insert into dishes(id,venue_id,building_id,name,price,rating_avg,distance_meters,availability_flags,archived_at)
        select 'archived-'|| n,'stall','building','Noodles',6,5,100,array['vegetarian'],now()
        from generate_series(1,270) n
        union all
        select 'outside-radius-'|| n,'stall','building','Noodles',6,5,5000,array['vegetarian'],null
        from generate_series(1,270) n
        union all
        select 'eligible','stall','building','Noodles',6,1,10,array['vegetarian'],null;
      do $$ begin
        if (select array_agg(dish_id) from search_dishes(
            p_query => 'Noodles', p_max_price => 7, p_radius_meters => 100,
            p_dietary_flags => array['halal','vegetarian'],
            p_cuisine_keywords => array['noodles'], p_open_only => true
        )) is distinct from array['eligible'] then raise exception 'eligible dish lost before text caps'; end if;
      end $$;

      insert into auth.users values ('00000000-0000-0000-0000-000000000001');
      insert into auth.sessions values
        ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001',now()-interval '1 hour'),
        ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001',now());
      set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","session_id":"00000000-0000-0000-0000-000000000011"}';
      set role authenticated;
      select register_push_token_v2('ExpoPushToken[fixture-token]', 'ios', '00000000-0000-0000-0000-000000000021', 1);
      select unregister_push_token('ExpoPushToken[fixture-token]');
      reset role;
      do $$ begin
        if exists(select 1 from user_push_tokens) then raise exception 'legacy sign-out left the current binding'; end if;
        if not (select legacy_unbound from app_private.push_token_order) then raise exception 'legacy sign-out did not record a tombstone'; end if;
      end $$;
      set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","session_id":"00000000-0000-0000-0000-000000000012"}';
      set role authenticated;
      select register_push_token_v2('ExpoPushToken[fixture-token]', 'ios', '00000000-0000-0000-0000-000000000022', 1);
      select unregister_push_token_v2('ExpoPushToken[fixture-token]', '00000000-0000-0000-0000-000000000022', 2);
      reset role;
      do $$ begin
        if exists(select 1 from user_push_tokens) then raise exception 'ordered sign-out failed'; end if;
        if not exists(select 1 from app_private.push_token_order
            where installation_id = '00000000-0000-0000-0000-000000000022' and generation = 2)
        then raise exception 'installation recovery or ordered update failed'; end if;
      end $$;

      insert into content_reports(id,target_type,target_id,reason)
        values ('00000000-0000-0000-0000-000000000031','review','sample','documentation');
      do $$
      declare
        first_batch uuid;
        second_batch uuid;
        first_lease constant uuid := '00000000-0000-0000-0000-000000000041';
        second_lease constant uuid := '00000000-0000-0000-0000-000000000042';
      begin
        select r.batch_id into first_batch from claim_report_digest_batch(5, first_lease) r;
        if first_batch is null then raise exception 'first claim did not create batch'; end if;
        if exists(select 1 from claim_report_digest_batch(5, second_lease)) then raise exception 'unexpired batch was reclaimed'; end if;
        update content_reports set alert_leased_at = now() - interval '16 minutes';
        select r.batch_id into second_batch from claim_report_digest_batch(5, second_lease) r;
        if first_batch is distinct from second_batch then raise exception 'reclaim changed delivery identity'; end if;
        if finish_report_digest_batch(second_batch, second_lease, true) <> 1
          then raise exception 'durable confirmation missing'; end if;
        if exists(select 1 from claim_report_digest_batch(5, first_lease))
          then raise exception 'confirmed reports were reclaimed'; end if;
      end $$;
    """)


def verify_consent_rollback():
    sql("""
      create table public.privacy_settings (
        user_id uuid primary key, analytics_consent boolean, analytics_consent_at timestamptz,
        ai_search_consent boolean default false, ai_search_consent_at timestamptz
      );
      create table public.notification_preferences (user_id uuid primary key, weekly_picks boolean);
      insert into public.privacy_settings (user_id, ai_search_consent_at) values
        ('00000000-0000-0000-0000-000000000061', now()),
        ('00000000-0000-0000-0000-000000000062', null);
    """)
    sql("set check_function_bodies = off;\n" + (
        SUPABASE / "rollbacks" / "20261030130000_consents_and_weekly_picks_off.down.sql"
    ).read_text())
    sql("""
      do $$ begin
        if (select count(*) from rollback_archive.privacy_consents_20261030130000
          where ai_search_consent is false and ai_search_consent_at is not null) <> 1
        then raise exception 'consent rollback did not preserve an explicit refusal'; end if;
      end $$;
    """)


def main():
    subprocess.run(
        ["docker", "run", "--rm", "-d", "--name", NAME, "--network", "none",
         "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:17"],
        check=True,
        capture_output=True,
    )
    try:
        for _ in range(60):
            if subprocess.run(
                ["docker", "exec", NAME, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
                capture_output=True,
            ).returncode == 0:
                break
            time.sleep(0.25)
        else:
            raise AssertionError("Isolated PostgreSQL did not start")
        install_baseline()
        before = schema()
        apply_all()
        for version in reversed(VERSIONS):
            sql("set check_function_bodies = off;\n" + (
                SUPABASE / "rollbacks" / f"{version}.down.sql"
            ).read_text())
        after = schema()
        if before != after:
            raise AssertionError("\n".join(difflib.unified_diff(before.splitlines(), after.splitlines())))
        apply_all()
        verify_behaviour()
        verify_consent_rollback()
        print("CodeRabbit database checks passed: exact schema rollback, reapply, merchant verification, search, push order, digest reclaim, consent archive.")
    finally:
        subprocess.run(["docker", "rm", "-f", NAME], capture_output=True)


if __name__ == "__main__":
    main()
