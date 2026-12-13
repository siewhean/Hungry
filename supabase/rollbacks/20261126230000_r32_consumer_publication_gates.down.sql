-- down-loses-data: Drops only newly introduced Round 32 empty/staging publication gate tables and views; core catalog tables preserved intact

drop trigger if exists trg_revoke_on_catalog_hold_r32 on public.catalog_item_publication_holds;
drop trigger if exists trg_revoke_on_qa_r32 on public.image_qa_review_history;
drop trigger if exists trg_revoke_on_remediation_r32 on public.hold_remediation_states;
drop trigger if exists trg_revoke_on_mapping_r32 on public.image_dish_mappings;
drop trigger if exists trg_revoke_on_r2_r32 on public.image_r2_verifications;
drop trigger if exists trg_revoke_on_asset_r32 on public.image_assets;
drop trigger if exists trg_revoke_on_variant_r32 on public.dish_variants;
drop trigger if exists trg_revoke_on_dish_r32 on public.canonical_dishes;
drop trigger if exists trg_revoke_on_outlet_price_r32 on public.outlet_menu_prices;
drop trigger if exists trg_revoke_on_dvo_r32 on public.dish_variant_outlets;
drop trigger if exists trg_revoke_on_venue_r32 on public.venues;
drop trigger if exists trg_revoke_on_outlet_r32 on public.canonical_merchant_outlets;
drop trigger if exists trg_revoke_on_merchant_r32 on public.canonical_merchants;
drop trigger if exists trg_enforce_pub_gate_r32 on public.catalog_publication_states;

drop function if exists public.get_public_dish_venue_labels(text[], text[]);
drop function if exists public.get_stall_stamp_facts(text[]);
drop function if exists public.get_saved_dish_cards(text[]);

drop policy if exists "public_select_venues" on public.venues;
drop policy if exists "venues_select_merchant_owner_or_manager" on public.venues;
create policy "public_select_venues" on public.venues for select using (true);

drop policy if exists "public_select_dishes" on public.dishes;
create policy "public_select_dishes" on public.dishes for select
  using (public.catalog_menu_is_displayable(menu_approved_for_display, menu_rights_status, menu_source_url));

drop policy if exists "public_select_dish_images" on public.dish_images;
create policy "public_select_dish_images" on public.dish_images for select
  using (public.catalog_display_image_url(url, media_approved_for_display, media_rights_status, media_source_url) is not null);

drop view if exists public.catalog_consumer_dishes_v;
drop view if exists public.publishable_catalog_view_r32;
drop function if exists public.dish_is_consumer_publishable_r32(text, text, timestamptz, boolean, boolean, text, text, text, text, text);
drop function if exists public.catalog_entity_has_whole_hold_r32(text, text);
drop function if exists public.revoke_publication_on_upstream_change_r32();
drop function if exists public.enforce_catalog_publication_gate_r32();
drop function if exists public.effective_availability_valid_until_r32(text, date, text, date);
drop trigger if exists trg_validate_omp_same_outlet_r32 on public.outlet_menu_prices;
drop trigger if exists trg_validate_dvo_same_merchant_r32 on public.dish_variant_outlets;
drop trigger if exists trg_validate_mapping_lineage_r32 on public.image_dish_mappings;
drop trigger if exists trg_immutable_asset_sha_r32 on public.image_assets;
drop trigger if exists trg_immutable_qa_history_r32 on public.image_qa_review_history;
drop function if exists public.validate_outlet_merchant_integrity_r32();
drop function if exists public.validate_mapping_asset_lineage_r32();
drop function if exists public.prevent_asset_sha_mutation_r32();
drop function if exists public.prevent_qa_history_mutation_r32();

drop table if exists public.catalog_item_publication_holds;
drop table if exists public.catalog_publication_states;
drop table if exists public.hold_remediation_states;
drop table if exists public.image_dish_mappings;
drop table if exists public.image_qa_review_history;
drop table if exists public.image_r2_verifications;
drop table if exists public.image_assets;
drop table if exists public.outlet_menu_prices;
drop table if exists public.dish_variant_outlets;
drop table if exists public.dish_variants;
drop table if exists public.canonical_dishes;
drop table if exists public.canonical_merchant_outlets;
drop table if exists public.merchant_aliases;
drop table if exists public.canonical_merchants;
drop function if exists public.get_catalog_publication_version();
drop function if exists public.bump_catalog_publication_version_r35();
drop table if exists public.catalog_publication_meta;
drop function if exists public.is_app_ops_admin_r32();
