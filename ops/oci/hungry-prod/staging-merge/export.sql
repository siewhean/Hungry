\set ON_ERROR_STOP 1
create temp table ids (id text primary key);
\copy ids from '/tmp/stg_ids.txt'
\copy (select d.id, d.venue_id, d.name, d.description, d.image_url, d.price, d.course, d.source_type, d.source_confidence, d.menu_rights_status, d.menu_source_url, d.price_confidence from dishes d join ids using (id)) to stdout
