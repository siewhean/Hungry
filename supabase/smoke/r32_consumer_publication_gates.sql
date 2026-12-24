-- Smoke check for 20261126230000_r32_consumer_publication_gates.sql
select to_regclass('public.catalog_publication_states') is not null as has_pub_states;
select to_regclass('public.publishable_catalog_view_r32') is not null as has_pub_view;
select to_regclass('public.catalog_consumer_dishes_v') is not null as has_consumer_view;
select to_regprocedure('public.get_saved_dish_cards(text[])') is not null as has_saved_rpc;
select to_regprocedure('public.get_stall_stamp_facts(text[])') is not null as has_stamp_rpc;
select to_regprocedure('public.get_public_dish_venue_labels(text[],text[])') is not null as has_labels_rpc;
