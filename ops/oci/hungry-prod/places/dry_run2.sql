-- Read only: shows what merge_places2.sql would do. Changes nothing.
\i merge_plan2.sql
select reason, count(*) records_folded, sum(dup_stalls) stalls_moving from merge_plan group by reason order by 1;
select dup_name, dup_postal, dup_stalls, kept_name, kept_postal, kept_stalls from merge_plan
where dup_name ~* 'northpoint' or kept_name ~* 'northpoint' order by dup_stalls desc;
select reason, dup_name, dup_postal, dup_stalls, kept_name, kept_postal from merge_plan
where dup_stalls >= 3 order by random() limit 15;
