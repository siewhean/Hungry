-- Read only: shows what merge_places.sql would do. Changes nothing.
\i merge_plan.sql
select count(distinct postal_code) addresses, count(*) records_folded, sum(dup_stalls) stalls_moving from merge_plan;
select reason, count(*) records, sum(dup_stalls) stalls from merge_plan group by reason order by 2 desc;
select count(*) addresses_left_with_two_or_more_cards from (
  select r.postal_code from ranked r where r.id not in (select dup_id from merge_plan) and r.n >= 3
  group by r.postal_code having count(*) > 1) x;
select postal_code, kept_name, kept_stalls, dup_name, dup_stalls, reason from merge_plan where postal_code = '640815';
select postal_code, kept_name, dup_name, dup_stalls, reason from merge_plan where dup_stalls >= 3 order by random() limit 12;
