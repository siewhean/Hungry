\set ON_ERROR_STOP 1
drop table if exists app_private.site_menu_items_crawl3;
create table app_private.site_menu_items_crawl3 (host text, name text, price numeric, source_url text, description text);
