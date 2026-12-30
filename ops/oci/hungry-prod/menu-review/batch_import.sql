-- Load one folder's reader output (batch_lines.tsv, batch_files.tsv in /tmp/menubatch) as menu
-- photo uploads waiting for approval. psql -v batch=<name>. Safe to run again: files already
-- loaded for this batch are skipped.
\set ON_ERROR_STOP 1
set search_path = public, extensions, pg_catalog;
begin;
create temp table bl (file text, line int, name text, price_cents int);
create temp table bf (file text, size_bytes int, content_type text);
\copy bl from '/tmp/menubatch/batch_lines.tsv' with (format text, null '')
\copy bf from '/tmp/menubatch/batch_files.tsv' with (format text)

-- File names: "<stall name> <6-digit postal code>.jpg", or the stall's id ("ven-....jpg").
create temp table fm as
select f.file, f.size_bytes, f.content_type,
       nullif(substring(f.file from '(?:^|[^0-9])([0-9]{6})(?:[^0-9]|$)'), '') as postal,
       lower(btrim(regexp_replace(regexp_replace(regexp_replace(f.file, '\.[A-Za-z]+$', ''), '[0-9]{6}', ''), '[ _@,-]+', ' ', 'g'))) as want,
       substring(f.file from '^(ven-[A-Za-z0-9-]+)') as given_id
from bf f;

create temp table matches as
select fm.file,
       coalesce(
         (select v.id from venues v where v.id = fm.given_id),
         (select min(v.id) from venues v where fm.postal is not null
            and coalesce(v.postal_code, substring(v.address from '[0-9]{6}')) = fm.postal
            and lower(v.name) = fm.want
          having count(*) = 1),
         (select min(c.id) from (
            select v.id, similarity(lower(v.name), fm.want) s,
                   max(similarity(lower(v.name), fm.want)) over () top
            from venues v where fm.postal is not null
              and coalesce(v.postal_code, substring(v.address from '[0-9]{6}')) = fm.postal
              and similarity(lower(v.name), fm.want) >= 0.45) c
          where c.s = c.top having count(*) = 1)
       ) as venue_id
from fm;

create temp table new_subs as
select gen_random_uuid() as id, m.venue_id, v.building_id, fm.file, fm.size_bytes, fm.content_type
from matches m join fm using (file) join venues v on v.id = m.venue_id
where m.venue_id is not null
  and fm.content_type in ('image/jpeg', 'image/png', 'image/heic', 'image/webp')
  and fm.size_bytes between 1 and 10485760
  and not exists (select 1 from menu_photo_submissions s
                  where s.storage_bucket = 'menu-batch' and s.storage_path = :'batch' || '/' || fm.file)
  and exists (select 1 from bl where bl.file = fm.file);

insert into menu_photo_submissions (id, venue_id, building_id, storage_bucket, storage_path, content_type,
                                    size_bytes, ocr_status, ocr_attempts, processed_at)
select id, venue_id, building_id, 'menu-batch', :'batch' || '/' || file, content_type, size_bytes, 'succeeded', 1, now()
from new_subs;

insert into dishes_draft (venue_id, building_id, source_photo_id, name, name_normalized, price_cents,
                          extraction_confidence, ocr_raw_text)
select s.venue_id, s.building_id, s.id, bl.name, lower(regexp_replace(btrim(bl.name), '\s+', ' ', 'g')),
       bl.price_cents, case when bl.price_cents is null then 0.6 else 0.85 end, bl.name
from new_subs s join bl on bl.file = s.file
where length(btrim(bl.name)) >= 2;

select v.name as stall, coalesce(v.postal_code, substring(v.address from '[0-9]{6}')) as postal,
       count(bl.*) as lines, s.id as upload
from new_subs s join venues v on v.id = s.venue_id join bl on bl.file = s.file
group by v.name, 2, s.id order by v.name;

select fm.file as "not matched to a stall (check the name and postal code)"
from fm join matches m using (file) where m.venue_id is null order by 1;

select f.file as "no menu lines read (photo may be blurry or not a menu)"
from bf f join matches m using (file)
where m.venue_id is not null and not exists (select 1 from bl where bl.file = f.file) order by 1;
commit;
