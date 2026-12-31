-- Smoke for 20261224131000_taste_recommendations_spatial_knn.sql
\set ON_ERROR_STOP on
do $$
declare
  v_def text := pg_get_functiondef(
    'public.get_taste_recommendations(text,double precision[],text[],text,double precision,double precision,integer,text[],integer)'::regprocedure
  );
begin
  assert strpos(v_def, 'v.location <-> params.point') > 0,
    'get_taste_recommendations must use inline GiST KNN (v.location <-> params.point)';
end $$;

begin;
set local role anon;
select count(*) >= 0 as ok
from public.get_taste_recommendations(
  'home',
  array[5,7,5,6,6,7]::double precision[],
  '{}'::text[],
  null,
  1.3376,
  103.6973,
  3000,
  '{}'::text[],
  20
);
rollback;
