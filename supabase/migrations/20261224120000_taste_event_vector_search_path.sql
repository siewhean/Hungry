-- no-rehearsal: Owner-approved waiver (2026-12-24) for OCI self-hosted Postgres 17 prod
-- smoke: supabase/smoke/taste_event_vector_search_path.sql
-- record_taste_interaction_event casts to vector(6), but the vector type lives in the extensions
-- schema and the function only searched public, so every call failed with 42704 and the app had to
-- save the signal again another way. Only the search path changes; the body stays as it is.
-- Rollback: supabase/rollbacks/20261224120000_taste_event_vector_search_path.down.sql
alter function app_private.record_taste_interaction_event(
  text, text, double precision[], double precision[], text, text, text, text, numeric, boolean, numeric,
  text, timestamp with time zone, jsonb
) set search_path = public, extensions;
