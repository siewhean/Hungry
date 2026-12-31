-- Puts back the search path from before (the function then fails again on the vector type).
alter function app_private.record_taste_interaction_event(
  text, text, double precision[], double precision[], text, text, text, text, numeric, boolean, numeric,
  text, timestamp with time zone, jsonb
) set search_path = public;
