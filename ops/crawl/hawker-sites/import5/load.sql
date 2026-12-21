\set ON_ERROR_STOP 1
drop table if exists app_private.site_menu_items_crawl5;
create table app_private.site_menu_items_crawl5 (host text, name text, price numeric, source_url text, description text);
drop table if exists app_private.site_found_crawl5;
create table app_private.site_found_crawl5 (host text, venue_id text, brand text);
