-- smoke: supabase/smoke/20261120000000_taste_eval_lab.sql
-- no-rehearsal: dev prototype schema validated by static migration check and local simulation suite
-- Real-Life 50-Question Adaptive Taste Evaluation Lab
-- Follows Hungry's Supabase security conventions:
--   - Strict RLS enabled on all tables (no permissive `using (true)` / `with check (true)` writes)
--   - Atomic `security definer` RPC with `set search_path = ''` for validated session ingestion
--   - `security_invoker = true` summary view revoked from anon/authenticated (service_role / SQL editor only)

create table if not exists public.taste_eval_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  participant_label text not null default 'anonymous',
  engine_version text not null default 'v2-bayesian-ucb-mmr',
  dietary_flags text[] not null default '{}',
  stated_cravings text[] not null default '{}',
  total_questions integer not null default 50 check (total_questions between 1 and 100),
  completed_at timestamptz not null default now(),
  learned_taste_vector jsonb not null,
  personalized_late_hit_rate numeric(5,4) not null check (personalized_late_hit_rate between 0 and 1),
  blind_control_hit_rate numeric(5,4) not null check (blind_control_hit_rate between 0 and 1),
  perceived_tailoring_score smallint check (perceived_tailoring_score between 1 and 5),
  off_target_dish_ids text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.taste_eval_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.taste_eval_sessions(id) on delete cascade,
  question_index smallint not null check (question_index between 1 and 100),
  phase text not null check (phase in ('explore', 'refine', 'exploit', 'blind_control')),
  dish_id text not null,
  dish_name text not null,
  predicted_like_prob numeric(5,4) not null check (predicted_like_prob between 0 and 1),
  uncertainty_score numeric(6,4) not null check (uncertainty_score >= 0),
  action text not null check (action in ('dislike', 'like', 'love', 'skip')),
  latency_ms integer not null check (latency_ms >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_taste_eval_events_session
  on public.taste_eval_events(session_id, question_index);

create index if not exists idx_taste_eval_sessions_engine
  on public.taste_eval_sessions(engine_version, created_at desc);

alter table public.taste_eval_sessions enable row level security;
alter table public.taste_eval_events enable row level security;

-- Lock down direct table access; writes go through validated RPC below
revoke all on public.taste_eval_sessions from anon, authenticated;
revoke all on public.taste_eval_events from anon, authenticated;

-- Authenticated users may read only their own completed sessions if desired
grant select on public.taste_eval_sessions to authenticated;
create policy "read_own_taste_eval_sessions"
  on public.taste_eval_sessions for select
  to authenticated
  using (auth.uid() = user_id);

-- Atomic RPC for submitting a completed 50-question evaluation session + events
create or replace function public.submit_taste_eval_session(
  p_participant_label text,
  p_engine_version text,
  p_dietary_flags text[],
  p_stated_cravings text[],
  p_learned_taste_vector jsonb,
  p_personalized_late_hit_rate numeric,
  p_blind_control_hit_rate numeric,
  p_perceived_tailoring_score smallint,
  p_off_target_dish_ids text[],
  p_events jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session_id uuid;
  v_event_count integer;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'p_events must be a JSON array' using errcode = '22023';
  end if;

  v_event_count := jsonb_array_length(p_events);
  if v_event_count < 1 or v_event_count > 100 then
    raise exception 'p_events length must be between 1 and 100' using errcode = '22023';
  end if;

  insert into public.taste_eval_sessions (
    user_id,
    participant_label,
    engine_version,
    dietary_flags,
    stated_cravings,
    total_questions,
    learned_taste_vector,
    personalized_late_hit_rate,
    blind_control_hit_rate,
    perceived_tailoring_score,
    off_target_dish_ids
  ) values (
    auth.uid(),
    coalesce(nullif(left(trim(p_participant_label), 80), ''), 'anonymous'),
    coalesce(nullif(left(trim(p_engine_version), 64), ''), 'v2-bayesian-ucb-mmr'),
    coalesce(p_dietary_flags, '{}'),
    coalesce(p_stated_cravings, '{}'),
    v_event_count,
    coalesce(p_learned_taste_vector, '{}'::jsonb),
    greatest(0, least(1, coalesce(p_personalized_late_hit_rate, 0))),
    greatest(0, least(1, coalesce(p_blind_control_hit_rate, 0))),
    p_perceived_tailoring_score,
    coalesce(p_off_target_dish_ids, '{}')
  )
  returning id into v_session_id;

  insert into public.taste_eval_events (
    session_id,
    question_index,
    phase,
    dish_id,
    dish_name,
    predicted_like_prob,
    uncertainty_score,
    action,
    latency_ms
  )
  select
    v_session_id,
    (elem->>'question_index')::smallint,
    elem->>'phase',
    left(coalesce(elem->>'dish_id', ''), 120),
    left(coalesce(elem->>'dish_name', ''), 160),
    greatest(0, least(1, (elem->>'predicted_like_prob')::numeric)),
    greatest(0, (elem->>'uncertainty_score')::numeric),
    elem->>'action',
    greatest(0, (elem->>'latency_ms')::integer)
  from jsonb_array_elements(p_events) as elem;

  return v_session_id;
end;
$$;

revoke all on function public.submit_taste_eval_session(
  text, text, text[], text[], jsonb, numeric, numeric, smallint, text[], jsonb
) from public;

grant execute on function public.submit_taste_eval_session(
  text, text, text[], text[], jsonb, numeric, numeric, smallint, text[], jsonb
) to anon, authenticated, service_role;

-- Cohort summary view (query from Supabase SQL Editor / service_role)
create or replace view public.taste_eval_cohort_summary
with (security_invoker = true) as
select
  s.engine_version,
  count(distinct s.id) as completed_sessions,
  round(avg(s.personalized_late_hit_rate) * 100, 1) as avg_late_hit_rate_pct,
  round(avg(s.blind_control_hit_rate) * 100, 1) as avg_blind_control_hit_rate_pct,
  round((avg(s.personalized_late_hit_rate) - avg(s.blind_control_hit_rate)) * 100, 1) as avg_lift_pp,
  round(avg(s.perceived_tailoring_score), 2) as avg_user_rating_out_of_5
from public.taste_eval_sessions s
group by s.engine_version;

revoke all on public.taste_eval_cohort_summary from anon, authenticated;
grant select on public.taste_eval_cohort_summary to service_role;
