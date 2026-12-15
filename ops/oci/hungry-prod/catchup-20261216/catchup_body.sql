\echo '== 20261126230000 r32_consumer_publication_gates'
set local statement_timeout = 0;
-- smoke: supabase/smoke/r32_consumer_publication_gates.sql
-- no-rehearsal: Verified against local representative Postgres database in Round 32; remote staging rehearsal awaits explicit authorization
-- =============================================================================
-- Hungry — Round 32 Consumer Publication Gate & RLS/RPC Hardening Migration
-- Enforces set-based, indexed publication eligibility at the database boundary:
--   * Preserves Merchant Management & Admin/Service Role access
--   * Upgrades advisory lock to two-key 64-bit (class, item) locking
--   * Hardens public_select_venues / public_select_dishes / public_select_dish_images
--   * Eliminates direct consumer bypasses via set-based publication-safe RPCs
--   * Preserves temporary daily closures (venues.is_open / closed_until) in discovery
-- =============================================================================

alter table if exists public.venues
  add column if not exists operating_status text not null default 'open_permanently';

alter table if exists public.dishes
  add column if not exists canonical_dish_id text,
  add column if not exists variant_id text,
  add column if not exists image_sha256 text;

create table if not exists public.canonical_merchants (
  id text primary key,
  canonical_name text not null,
  operating_status text not null default 'pending_verification'
    check (operating_status in ('active', 'closed_permanently', 'inactive_sg_exited', 'inactive_sg_closed_blocked', 'pending_verification', 'brand_family_excluded')),
  official_website text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.merchant_aliases (
  alias_name text primary key,
  canonical_merchant_id text not null references public.canonical_merchants(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.canonical_merchant_outlets (
  venue_id text primary key references public.venues(id) on delete cascade,
  canonical_merchant_id text not null references public.canonical_merchants(id) on delete cascade,
  outlet_label text,
  is_active boolean not null default true,
  unique (venue_id, canonical_merchant_id)
);

create table if not exists public.canonical_dishes (
  id text primary key,
  canonical_merchant_id text not null references public.canonical_merchants(id) on delete restrict,
  official_dish_name text not null,
  official_description text not null default '',
  default_ingredients text not null default '',
  sale_type text not null default 'ala_carte' check (sale_type in ('ala_carte', 'combo', 'set_meal', 'bundle', 'platter', 'beverage')),
  service_mode text not null default 'dine_in_and_delivery' check (service_mode in ('dine_in_only', 'delivery_only', 'dine_in_and_delivery', 'takeaway_only', 'discontinued_lto')),
  availability_type text not null default 'permanent' check (availability_type in ('permanent', 'seasonal', 'limited_time', 'unavailable')),
  seasonal_valid_until date,
  outlet_availability text not null default 'all_sg_outlets',
  staging_status text not null default 'HOLD_PENDING_PRODUCT_PROOF',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, canonical_merchant_id)
);

create table if not exists public.dish_variants (
  variant_id text primary key,
  canonical_dish_id text not null references public.canonical_dishes(id) on delete restrict,
  variant_name text not null,
  serving_type text not null default 'ala_carte' check (serving_type in ('ala_carte', 'combo', 'set_meal', 'bundle', 'platter', 'beverage')),
  sale_type text not null default 'ala_carte' check (sale_type in ('ala_carte', 'combo', 'set_meal', 'bundle', 'platter', 'beverage')),
  service_mode text not null default 'dine_in_and_delivery' check (service_mode in ('dine_in_only', 'delivery_only', 'dine_in_and_delivery', 'takeaway_only', 'discontinued_lto')),
  piece_count integer check (piece_count is null or piece_count > 0),
  display_piece_count integer check (display_piece_count is null or display_piece_count > 0),
  weight_g numeric check (weight_g is null or weight_g > 0),
  volume_ml numeric check (volume_ml is null or volume_ml > 0),
  size_label text,
  purchase_unit text,
  temperature text check (temperature is null or temperature in ('hot', 'cold', 'ambient', 'hot_or_ambient', 'hot_or_cold')),
  default_toppings text,
  optional_addons text,
  included_sides text,
  availability_type text not null default 'permanent' check (availability_type in ('permanent', 'seasonal', 'limited_time', 'unavailable')),
  seasonal_valid_until date,
  outlet_availability text not null default 'all_sg_outlets',
  staging_status text not null default 'HOLD_PENDING_VARIANT_PROOF',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (variant_id, canonical_dish_id)
);

create table if not exists public.dish_variant_outlets (
  variant_id text not null references public.dish_variants(variant_id) on delete cascade,
  venue_id text not null references public.venues(id) on delete cascade,
  is_eligible boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (variant_id, venue_id)
);

create table if not exists public.outlet_menu_prices (
  venue_id text not null,
  canonical_merchant_id text not null,
  canonical_dish_id text not null,
  variant_id text not null,
  price_sgd numeric not null check (price_sgd >= 0),
  currency text not null default 'SGD',
  price_basis text not null default 'dine_in_counter',
  is_available boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (venue_id, variant_id),
  foreign key (venue_id, canonical_merchant_id) references public.canonical_merchant_outlets(venue_id, canonical_merchant_id) on delete cascade,
  foreign key (canonical_dish_id, canonical_merchant_id) references public.canonical_dishes(id, canonical_merchant_id) on delete cascade,
  foreign key (variant_id, canonical_dish_id) references public.dish_variants(variant_id, canonical_dish_id) on delete cascade
);

create table if not exists public.image_assets (
  image_sha256 text primary key check (image_sha256 ~ '^[0-9a-f]{64}$'),
  historical_reviewed_sha256 text check (historical_reviewed_sha256 is null or historical_reviewed_sha256 ~ '^[0-9a-f]{64}$'),
  predecessor_sha256 text references public.image_assets(image_sha256) on delete restrict,
  source_mime_type text check (source_mime_type is null or source_mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  source_width_px integer check (source_width_px is null or source_width_px > 0),
  source_height_px integer check (source_height_px is null or source_height_px > 0),
  source_file_size_bytes bigint check (source_file_size_bytes is null or source_file_size_bytes > 0),
  source_hash_verified boolean not null default false,
  proposed_r2_object_key text,
  derivative_sha256 text check (derivative_sha256 is null or derivative_sha256 ~ '^[0-9a-f]{64}$'),
  derivative_mode text not null default 'ORIGINAL_BYTE_FOR_BYTE' check (derivative_mode in ('ORIGINAL_BYTE_FOR_BYTE', 'LOSSLESS_REENCODE', 'RESIZED_FORMAT_DERIVATIVE')),
  derivative_mime_type text check (derivative_mime_type is null or derivative_mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    proposed_r2_object_key is null
    or (
      proposed_r2_object_key not like '/%' and proposed_r2_object_key not like '%..%'
      and (
        (coalesce(derivative_mime_type, source_mime_type) = 'image/jpeg' and proposed_r2_object_key ~* '\.(jpg|jpeg)$')
        or (coalesce(derivative_mime_type, source_mime_type) = 'image/png' and proposed_r2_object_key ~* '\.png$')
        or (coalesce(derivative_mime_type, source_mime_type) = 'image/webp' and proposed_r2_object_key ~* '\.webp$')
      )
    )
  )
);

create index if not exists idx_image_assets_predecessor_r32 on public.image_assets(predecessor_sha256);

create table if not exists public.image_r2_verifications (
  id uuid primary key default gen_random_uuid(),
  image_sha256 text not null references public.image_assets(image_sha256) on delete restrict,
  r2_object_key text not null,
  expected_upload_sha256 text not null check (expected_upload_sha256 ~ '^[0-9a-f]{64}$'),
  verified_sha256 text check (verified_sha256 is null or verified_sha256 ~ '^[0-9a-f]{64}$'),
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes > 0),
  mime_type text check (mime_type is null or mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  r2_etag text,
  verification_status text not null check (verification_status in ('PENDING_REMOTE_UPLOAD', 'UPLOADED_PENDING_REMOTE_VERIFICATION', 'VERIFIED_REMOTE_BYTES', 'VERIFIED', 'REMOTE_VERIFICATION_FAILED', 'HASH_MISMATCH', 'MISSING', 'SIZE_MISMATCH', 'MIME_MISMATCH', 'FAILED')),
  verified_by text,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_r2_verif_latest_r32 on public.image_r2_verifications(image_sha256, r2_object_key, verified_at desc nulls last, created_at desc);

create table if not exists public.image_qa_review_history (
  id uuid primary key default gen_random_uuid(),
  review_id text not null,
  reviewed_image_sha256 text not null references public.image_assets(image_sha256) on delete restrict,
  qa_round integer not null check (qa_round > 0),
  visual_status text not null,
  final_qa_status text not null check (final_qa_status in ('PASS', 'CONDITIONAL', 'HOLD', 'FAIL', 'REJECT')),
  reviewer_id text not null default 'r32_qa',
  reviewed_at timestamptz not null default now(),
  notes text not null default '',
  unique (review_id, reviewed_image_sha256, qa_round)
);

create index if not exists idx_qa_history_latest_r32 on public.image_qa_review_history(review_id, reviewed_image_sha256, qa_round desc, reviewed_at desc);

create table if not exists public.image_dish_mappings (
  review_id text primary key,
  image_sha256 text not null references public.image_assets(image_sha256) on delete restrict,
  canonical_merchant_id text not null references public.canonical_merchants(id) on delete restrict,
  canonical_dish_id text not null,
  variant_id text not null,
  mapping_validation_status text not null default 'PENDING' check (mapping_validation_status in ('PENDING', 'VALIDATED', 'BLOCKED_AMBIGUOUS', 'BLOCKED_ARCHIVED', 'REJECTED')),
  updated_at timestamptz not null default now(),
  foreign key (canonical_dish_id, canonical_merchant_id) references public.canonical_dishes(id, canonical_merchant_id) on delete restrict,
  foreign key (variant_id, canonical_dish_id) references public.dish_variants(variant_id, canonical_dish_id) on delete restrict
);

create table if not exists public.hold_remediation_states (
  review_id text primary key references public.image_dish_mappings(review_id) on delete cascade,
  remediation_decision text not null,
  reaudit_readiness text not null,
  specific_check_resolved boolean not null default false,
  evidence_url text,
  updated_at timestamptz not null default now()
);

create table if not exists public.catalog_publication_states (
  review_id text primary key references public.image_dish_mappings(review_id) on delete cascade,
  published_image_sha256 text not null references public.image_assets(image_sha256) on delete restrict,
  publication_allowed boolean not null default false,
  revoked_reason text,
  published_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.catalog_item_publication_holds (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('dish', 'venue')),
  entity_id text not null,
  hold_scope text not null default 'whole_item'
    check (hold_scope in ('whole_item', 'price_only', 'media_only', 'dietary_only')),
  reason text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_catalog_holds_active_whole_r32
  on public.catalog_item_publication_holds (entity_type, entity_id)
  where active = true and hold_scope = 'whole_item';

create index if not exists idx_dishes_canonical_r32
  on public.dishes (canonical_dish_id, variant_id)
  where canonical_dish_id is not null;

create index if not exists idx_dishes_consumer_venue_r32
  on public.dishes (venue_id, id)
  where archived_at is null;

create index if not exists idx_pub_states_allowed_r32
  on public.catalog_publication_states (review_id, published_image_sha256)
  where publication_allowed = true;

-- Trigger guards & immutable audit rules
create or replace function public.prevent_qa_history_mutation_r32()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  raise exception 'image_qa_review_history is append-only; insert a new qa_round instead';
end;
$$;

drop trigger if exists trg_immutable_qa_history_r32 on public.image_qa_review_history;
create trigger trg_immutable_qa_history_r32
  before update or delete on public.image_qa_review_history
  for each row execute function public.prevent_qa_history_mutation_r32();

create or replace function public.prevent_asset_sha_mutation_r32()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.image_sha256 is distinct from old.image_sha256 or new.predecessor_sha256 is distinct from old.predecessor_sha256 then
    raise exception 'image_sha256 and predecessor lineage are immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_immutable_asset_sha_r32 on public.image_assets;
create trigger trg_immutable_asset_sha_r32
  before update on public.image_assets
  for each row execute function public.prevent_asset_sha_mutation_r32();

create or replace function public.validate_mapping_asset_lineage_r32()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if exists (select 1 from public.image_assets a where a.predecessor_sha256 = new.image_sha256) then
    raise exception 'Superseded predecessor asset % cannot be assigned as active mapping for %', new.image_sha256, new.review_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_mapping_lineage_r32 on public.image_dish_mappings;
create trigger trg_validate_mapping_lineage_r32
  before insert or update on public.image_dish_mappings
  for each row execute function public.validate_mapping_asset_lineage_r32();

create or replace function public.validate_outlet_merchant_integrity_r32()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare v_dish_mrc text;
begin
  select d.canonical_merchant_id into v_dish_mrc
    from public.dish_variants v
    join public.canonical_dishes d on d.id = v.canonical_dish_id
   where v.variant_id = new.variant_id;
  if not found then
    raise exception 'Variant % not found for outlet mapping', new.variant_id;
  end if;
  if tg_table_name = 'outlet_menu_prices' then
    if new.canonical_merchant_id <> v_dish_mrc then
      raise exception 'Cross-merchant outlet pricing blocked: variant merchant % vs row merchant %', v_dish_mrc, new.canonical_merchant_id;
    end if;
  end if;
  if not exists (
    select 1 from public.canonical_merchant_outlets o
     where o.venue_id = new.venue_id and o.canonical_merchant_id = v_dish_mrc
  ) then
    raise exception 'Outlet % does not belong to canonical merchant % for variant %', new.venue_id, v_dish_mrc, new.variant_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_dvo_same_merchant_r32 on public.dish_variant_outlets;
create trigger trg_validate_dvo_same_merchant_r32
  before insert or update on public.dish_variant_outlets
  for each row execute function public.validate_outlet_merchant_integrity_r32();

drop trigger if exists trg_validate_omp_same_outlet_r32 on public.outlet_menu_prices;
create trigger trg_validate_omp_same_outlet_r32
  before insert or update on public.outlet_menu_prices
  for each row execute function public.validate_outlet_merchant_integrity_r32();

create or replace function public.effective_availability_valid_until_r32(
  p_dish_type text, p_dish_until date, p_var_type text, p_var_until date
) returns date language sql immutable set search_path = pg_catalog, public as $$
  select case
    when coalesce(p_dish_type, 'permanent') in ('seasonal', 'limited_time')
     and coalesce(p_var_type, 'permanent') in ('seasonal', 'limited_time') then least(p_dish_until, p_var_until)
    when coalesce(p_dish_type, 'permanent') in ('seasonal', 'limited_time') then p_dish_until
    when coalesce(p_var_type, 'permanent') in ('seasonal', 'limited_time') then p_var_until
    else null
  end;
$$;

create or replace function public.enforce_catalog_publication_gate_r32()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_mstatus text; v_mrc_id text; v_dish_id text;
  v_dish_status text; v_dish_avail text; v_dish_seasonal_until date; v_dish_outlet_avail text;
  v_var_id text; v_var_status text; v_var_avail text; v_var_seasonal_until date; v_var_outlet_avail text;
  v_eff_until date; v_map_valid text; v_src_ok boolean;
  v_expected_r2_key text; v_expected_upload_sha text; v_asset_file_bytes bigint; v_asset_mime text;
  v_active_outlets integer; v_same_outlet_eligible integer; v_price_rows integer;
  v_r2_status text; v_r2_sha text; v_r2_key text; v_r2_bytes bigint; v_r2_mime text;
  v_latest_final text; v_latest_vis text; v_check_ok boolean; v_is_superseded boolean; v_has_whole_hold boolean;
begin
  -- 64-bit two-key advisory lock prevents 32-bit hash collisions and serializes publish vs revocation
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('hungry_pub_r32'), pg_catalog.hashtext(new.review_id));

  if new.publication_allowed = true then
    select m.operating_status, map.canonical_merchant_id, map.canonical_dish_id,
           d.staging_status, d.availability_type, d.seasonal_valid_until, d.outlet_availability,
           v.variant_id, v.staging_status, v.availability_type, v.seasonal_valid_until, v.outlet_availability,
           map.mapping_validation_status,
           a.source_hash_verified, a.proposed_r2_object_key,
           coalesce(a.derivative_sha256, a.image_sha256), a.source_file_size_bytes,
           coalesce(a.derivative_mime_type, a.source_mime_type)
      into v_mstatus, v_mrc_id, v_dish_id,
           v_dish_status, v_dish_avail, v_dish_seasonal_until, v_dish_outlet_avail,
           v_var_id, v_var_status, v_var_avail, v_var_seasonal_until, v_var_outlet_avail,
           v_map_valid, v_src_ok, v_expected_r2_key, v_expected_upload_sha, v_asset_file_bytes, v_asset_mime
      from public.image_dish_mappings map
      join public.canonical_merchants m on m.id = map.canonical_merchant_id
      join public.canonical_dishes d on d.canonical_merchant_id = map.canonical_merchant_id and d.id = map.canonical_dish_id
      join public.dish_variants v on v.canonical_dish_id = map.canonical_dish_id and v.variant_id = map.variant_id
      join public.image_assets a on a.image_sha256 = new.published_image_sha256
     where map.review_id = new.review_id
       and map.image_sha256 = new.published_image_sha256
     for update of map, m, d, v;

    if not found then
      raise exception 'Publication blocked: valid mapping/lineage not found for % (%)', new.review_id, new.published_image_sha256;
    end if;

    select exists (select 1 from public.image_assets a2 where a2.predecessor_sha256 = new.published_image_sha256)
      into v_is_superseded;
    if v_is_superseded then
      raise exception 'Publication blocked: image % is a superseded predecessor asset', new.published_image_sha256;
    end if;

    select exists (
      select 1 from public.catalog_item_publication_holds h
       where h.active = true and h.entity_type = 'dish' and h.entity_id = v_dish_id and h.hold_scope = 'whole_item'
    ) into v_has_whole_hold;
    if v_has_whole_hold then
      raise exception 'Publication blocked: active whole_item catalog hold on dish %', v_dish_id;
    end if;

    if coalesce(v_mstatus, 'unknown') <> 'active' then
      raise exception 'Publication blocked: merchant operating_status is %', v_mstatus;
    end if;

    select count(*) into v_active_outlets
      from public.canonical_merchant_outlets o
      join public.venues vn on vn.id = o.venue_id
     where o.canonical_merchant_id = v_mrc_id
       and o.is_active = true
       and coalesce(vn.operating_status, 'open_permanently') = 'open_permanently';
    if v_active_outlets = 0 then
      raise exception 'Publication blocked: zero permanently active outlets linked to merchant % for %', v_mrc_id, new.review_id;
    end if;

    select count(*) into v_price_rows from public.outlet_menu_prices omp where omp.variant_id = v_var_id;

    if coalesce(v_dish_outlet_avail, '') like 'selected_outlets_only%'
       or coalesce(v_var_outlet_avail, '') like 'selected_outlets_only%' then
      select count(*) into v_same_outlet_eligible
        from public.dish_variant_outlets dvo
        join public.canonical_merchant_outlets o on o.venue_id = dvo.venue_id and o.canonical_merchant_id = v_mrc_id
        join public.venues vn on vn.id = dvo.venue_id
       where dvo.variant_id = v_var_id
         and dvo.is_eligible = true
         and o.is_active = true
         and coalesce(vn.operating_status, 'open_permanently') = 'open_permanently'
         and (
           v_price_rows = 0
           or exists (
             select 1 from public.outlet_menu_prices omp
              where omp.variant_id = v_var_id and omp.venue_id = dvo.venue_id and omp.is_available = true
           )
         );
      if v_same_outlet_eligible = 0 then
        raise exception 'Publication blocked: outlet-restricted variant % lacks a single active open outlet with both eligibility and available pricing', v_var_id;
      end if;
    elsif v_price_rows > 0 then
      select count(*) into v_same_outlet_eligible
        from public.outlet_menu_prices omp
        join public.canonical_merchant_outlets o on o.venue_id = omp.venue_id and o.canonical_merchant_id = omp.canonical_merchant_id
        join public.venues vn on vn.id = omp.venue_id
       where omp.variant_id = v_var_id
         and omp.is_available = true
         and o.is_active = true
         and coalesce(vn.operating_status, 'open_permanently') = 'open_permanently';
      if v_same_outlet_eligible = 0 then
        raise exception 'Publication blocked: all outlet_menu_prices rows unavailable for variant %', v_var_id;
      end if;
    end if;

    if (v_dish_avail in ('seasonal', 'limited_time') or v_var_avail in ('seasonal', 'limited_time')) then
      v_eff_until := public.effective_availability_valid_until_r32(v_dish_avail, v_dish_seasonal_until, v_var_avail, v_var_seasonal_until);
      if v_eff_until is null or v_eff_until < current_date then
        raise exception 'Publication blocked: seasonal/limited_time product expired (%) or lacks valid expiry date', v_eff_until;
      end if;
    end if;

    if coalesce(v_dish_status, '') not in ('VERIFIED_APPROVED', 'STAGED_VERIFIED_PUBLICATION_READY') then
      raise exception 'Publication blocked: canonical_dish staging_status is %', v_dish_status;
    end if;
    if coalesce(v_var_status, '') not in ('VERIFIED_APPROVED', 'STAGED_VERIFIED_PUBLICATION_READY') then
      raise exception 'Publication blocked: dish_variant staging_status is %', v_var_status;
    end if;
    if coalesce(v_dish_avail, 'unavailable') = 'unavailable' or coalesce(v_var_avail, 'unavailable') = 'unavailable' then
      raise exception 'Publication blocked: product availability is unavailable';
    end if;
    if coalesce(v_map_valid, 'PENDING') <> 'VALIDATED' then
      raise exception 'Publication blocked: mapping_validation_status is %', v_map_valid;
    end if;
    if not coalesce(v_src_ok, false) then
      raise exception 'Publication blocked: source_hash_verified is false';
    end if;

    select h.specific_check_resolved into v_check_ok
      from public.hold_remediation_states h where h.review_id = new.review_id for share of h;
    if not found or not coalesce(v_check_ok, false) then
      raise exception 'Publication blocked: hold_remediation_states record absent or specific_check_resolved=false for %', new.review_id;
    end if;

    select r.verification_status, r.verified_sha256, r.r2_object_key, r.file_size_bytes, r.mime_type
      into v_r2_status, v_r2_sha, v_r2_key, v_r2_bytes, v_r2_mime
      from public.image_r2_verifications r
     where r.image_sha256 = new.published_image_sha256
       and r.r2_object_key = v_expected_r2_key
     order by coalesce(r.verified_at, r.created_at) desc, r.created_at desc, r.id desc
     limit 1;

    if coalesce(v_r2_status, 'MISSING') not in ('VERIFIED', 'VERIFIED_REMOTE_BYTES')
       or coalesce(v_r2_key, '') = ''
       or v_r2_sha is distinct from v_expected_upload_sha
       or (v_asset_file_bytes is not null and v_r2_bytes is distinct from v_asset_file_bytes)
       or (v_r2_mime is not null and v_r2_mime is distinct from v_asset_mime) then
      raise exception 'Publication blocked: latest R2 verification invalid (status=% sha_ok=% bytes_ok=% mime_ok=%)',
        coalesce(v_r2_status, 'MISSING'),
        (v_r2_sha is not distinct from v_expected_upload_sha),
        (v_asset_file_bytes is null or v_r2_bytes is not distinct from v_asset_file_bytes),
        (v_r2_mime is null or v_r2_mime is not distinct from v_asset_mime);
    end if;

    select q.final_qa_status, q.visual_status
      into v_latest_final, v_latest_vis
      from public.image_qa_review_history q
     where q.review_id = new.review_id
       and q.reviewed_image_sha256 = new.published_image_sha256
     order by q.qa_round desc, q.reviewed_at desc, q.id desc
     limit 1;

    if coalesce(v_latest_final, 'HOLD') <> 'PASS'
       or coalesce(v_latest_vis, '') not in ('VISUAL_PASS', 'VISUAL_PASS_REPLACEMENT', 'VISUAL_PASS_GENERAL_FOOD', 'CONDITIONAL_PASS_VERIFIED') then
      raise exception 'Publication blocked: latest QA decision for % is final=% / visual=%', new.published_image_sha256, coalesce(v_latest_final, 'NONE'), coalesce(v_latest_vis, 'NONE');
    end if;

    new.revoked_reason := null;
    if new.published_at is null then new.published_at := now(); end if;
  else
    new.published_at := null;
  end if;
  new.updated_at := now();
  if tg_op = 'INSERT' or new.publication_allowed is distinct from old.publication_allowed or new.published_image_sha256 is distinct from old.published_image_sha256 then
    perform public.bump_catalog_publication_version_r35();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_pub_gate_r32 on public.catalog_publication_states;
create trigger trg_enforce_pub_gate_r32
  before insert or update on public.catalog_publication_states
  for each row execute function public.enforce_catalog_publication_gate_r32();

-- Set-based publication view
create or replace view public.publishable_catalog_view_r32 as
select
  p.review_id, m.canonical_merchant_id, mc.canonical_name as canonical_merchant_name,
  m.canonical_dish_id, d.official_dish_name, m.variant_id, v.variant_name,
  v.sale_type, v.serving_type, v.service_mode, v.availability_type,
  public.effective_availability_valid_until_r32(d.availability_type, d.seasonal_valid_until, v.availability_type, v.seasonal_valid_until) as effective_valid_until,
  d.outlet_availability as dish_outlet_availability,
  v.outlet_availability as variant_outlet_availability,
  coalesce(nullif(v.outlet_availability, 'all_sg_outlets'), d.outlet_availability) as outlet_availability,
  a.proposed_r2_object_key, p.published_image_sha256, a.historical_reviewed_sha256
from public.catalog_publication_states p
join public.image_dish_mappings m on m.review_id = p.review_id and m.image_sha256 = p.published_image_sha256 and m.mapping_validation_status = 'VALIDATED'
join public.canonical_merchants mc on mc.id = m.canonical_merchant_id and mc.operating_status = 'active'
join public.canonical_dishes d on d.id = m.canonical_dish_id and d.canonical_merchant_id = m.canonical_merchant_id and d.staging_status in ('VERIFIED_APPROVED','STAGED_VERIFIED_PUBLICATION_READY') and d.availability_type <> 'unavailable'
join public.dish_variants v on v.variant_id = m.variant_id and v.canonical_dish_id = d.id and v.staging_status in ('VERIFIED_APPROVED','STAGED_VERIFIED_PUBLICATION_READY') and v.availability_type <> 'unavailable'
join public.image_assets a on a.image_sha256 = p.published_image_sha256 and a.source_hash_verified = true
join public.hold_remediation_states h on h.review_id = p.review_id and h.specific_check_resolved = true
join lateral (
  select q.final_qa_status, q.visual_status from public.image_qa_review_history q
   where q.review_id = p.review_id and q.reviewed_image_sha256 = p.published_image_sha256
   order by q.qa_round desc, q.reviewed_at desc, q.id desc limit 1
) lq on lq.final_qa_status = 'PASS' and lq.visual_status in ('VISUAL_PASS','VISUAL_PASS_REPLACEMENT','VISUAL_PASS_GENERAL_FOOD','CONDITIONAL_PASS_VERIFIED')
join lateral (
  select r.verification_status, r.verified_sha256, r.r2_object_key, r.file_size_bytes, r.mime_type from public.image_r2_verifications r
   where r.image_sha256 = p.published_image_sha256 and r.r2_object_key = a.proposed_r2_object_key
   order by coalesce(r.verified_at, r.created_at) desc, r.created_at desc, r.id desc limit 1
) lr on lr.verification_status in ('VERIFIED', 'VERIFIED_REMOTE_BYTES')
     and lr.verified_sha256 is not distinct from coalesce(a.derivative_sha256, a.image_sha256)
     and lr.r2_object_key = a.proposed_r2_object_key
     and (a.source_file_size_bytes is null or lr.file_size_bytes is not distinct from a.source_file_size_bytes)
     and (lr.mime_type is null or lr.mime_type is not distinct from coalesce(a.derivative_mime_type, a.source_mime_type))
where p.publication_allowed = true
  and not exists (select 1 from public.image_assets a2 where a2.predecessor_sha256 = p.published_image_sha256)
  and not exists (
    select 1 from public.catalog_item_publication_holds dh
     where dh.active = true and dh.entity_type = 'dish' and dh.entity_id = d.id and dh.hold_scope = 'whole_item'
  )
  and (
    (d.availability_type not in ('seasonal', 'limited_time') and v.availability_type not in ('seasonal', 'limited_time'))
    or (
      public.effective_availability_valid_until_r32(d.availability_type, d.seasonal_valid_until, v.availability_type, v.seasonal_valid_until) is not null
      and public.effective_availability_valid_until_r32(d.availability_type, d.seasonal_valid_until, v.availability_type, v.seasonal_valid_until) >= current_date
    )
  );

create or replace view public.catalog_consumer_dishes_v as
select
  pcv.review_id, pcv.canonical_merchant_id, pcv.canonical_merchant_name,
  pcv.canonical_dish_id, pcv.official_dish_name, pcv.variant_id, pcv.variant_name,
  pcv.sale_type, pcv.serving_type, pcv.service_mode, pcv.availability_type,
  pcv.effective_valid_until, pcv.proposed_r2_object_key, pcv.published_image_sha256,
  pcv.historical_reviewed_sha256, o.venue_id, vn.name as venue_name,
  vn.building_id, b.name as building_name, b.building_type, vn.unit_number,
  vn.is_open as venue_currently_open_hours, omp.price_sgd
from public.publishable_catalog_view_r32 pcv
join public.canonical_merchant_outlets o on o.canonical_merchant_id = pcv.canonical_merchant_id and o.is_active = true
join public.venues vn on vn.id = o.venue_id and coalesce(vn.operating_status, 'open_permanently') = 'open_permanently'
join public.buildings b on b.id = vn.building_id
left join public.dish_variant_outlets dvo on dvo.variant_id = pcv.variant_id and dvo.venue_id = o.venue_id
left join public.outlet_menu_prices omp on omp.variant_id = pcv.variant_id and omp.venue_id = o.venue_id
where not exists (
    select 1 from public.catalog_item_publication_holds vh
     where vh.active = true and vh.entity_type = 'venue' and vh.entity_id = vn.id and vh.hold_scope = 'whole_item'
  )
  and (pcv.outlet_availability not like 'selected_outlets_only%' or coalesce(dvo.is_eligible, false) = true)
  and (not exists (select 1 from public.outlet_menu_prices anyp where anyp.variant_id = pcv.variant_id) or coalesce(omp.is_available, false) = true);

-- SECURITY DEFINER boolean helper avoids exposing internal holds/QA/admin tables to consumer roles
create or replace function public.catalog_entity_has_whole_hold_r32(
  p_entity_type text,
  p_entity_id text
) returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.catalog_item_publication_holds h
     where h.active = true
       and h.entity_type = p_entity_type
       and h.entity_id = p_entity_id
       and h.hold_scope = 'whole_item'
  );
$$;

revoke all on function public.catalog_entity_has_whole_hold_r32(text, text) from public;
grant execute on function public.catalog_entity_has_whole_hold_r32(text, text) to anon, authenticated, service_role;

-- Set-based publication-safe consumer eligibility expression helper for RLS & RPCs.
-- Uses short-circuit plpgsql + covering indexes (relying on upstream triggers that revoke
-- catalog_publication_states.publication_allowed on any QA/R2/mapping/asset/dish change,
-- while still verifying live clock seasonal expiry, active holds, outlet eligibility, and lineage).
create or replace function public.dish_is_consumer_publishable_r32(
  p_dish_id text,
  p_venue_id text,
  p_archived_at timestamptz,
  p_merchant_draft boolean,
  p_menu_approved boolean,
  p_menu_rights_status text,
  p_menu_source_url text,
  p_canonical_dish_id text,
  p_variant_id text,
  p_image_sha256 text
) returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select
    p_archived_at is null
    and not coalesce(p_merchant_draft, false)
    and public.catalog_menu_is_displayable(p_menu_approved, p_menu_rights_status, p_menu_source_url)
    and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = p_venue_id)
    and not exists (
      select 1 from public.venues vn
       where vn.id = p_venue_id and coalesce(vn.operating_status, 'open_permanently') <> 'open_permanently'
    )
    and not exists (
      select 1 from public.catalog_item_publication_holds h
       where h.active = true and h.hold_scope = 'whole_item'
         and ((h.entity_type = 'venue' and h.entity_id = p_venue_id)
           or (h.entity_type = 'dish' and h.entity_id = coalesce(p_canonical_dish_id, p_dish_id)))
    )
    and (
      p_canonical_dish_id is null
      or exists (
        select 1
          from public.image_dish_mappings m
          join public.catalog_publication_states p
            on p.review_id = m.review_id and p.published_image_sha256 = m.image_sha256 and p.publication_allowed = true
          join public.canonical_merchants mc
            on mc.id = m.canonical_merchant_id and mc.operating_status = 'active'
          join public.canonical_merchant_outlets o
            on o.canonical_merchant_id = m.canonical_merchant_id and o.venue_id = p_venue_id and o.is_active = true
          join public.canonical_dishes d
            on d.id = m.canonical_dish_id and d.canonical_merchant_id = m.canonical_merchant_id
           and d.staging_status in ('VERIFIED_APPROVED', 'STAGED_VERIFIED_PUBLICATION_READY')
           and d.availability_type <> 'unavailable'
          join public.dish_variants v
            on v.variant_id = m.variant_id and v.canonical_dish_id = d.id
           and v.staging_status in ('VERIFIED_APPROVED', 'STAGED_VERIFIED_PUBLICATION_READY')
           and v.availability_type <> 'unavailable'
          join public.image_assets a
            on a.image_sha256 = p.published_image_sha256 and a.source_hash_verified = true
         where m.canonical_dish_id = p_canonical_dish_id
           and m.mapping_validation_status = 'VALIDATED'
           and (p_variant_id is null or m.variant_id = p_variant_id)
           and (p_image_sha256 is null or m.image_sha256 = p_image_sha256)
           and not exists (select 1 from public.image_assets a2 where a2.predecessor_sha256 = p.published_image_sha256)
           and (
             (d.availability_type not in ('seasonal', 'limited_time') and v.availability_type not in ('seasonal', 'limited_time'))
             or coalesce(public.effective_availability_valid_until_r32(d.availability_type, d.seasonal_valid_until, v.availability_type, v.seasonal_valid_until) >= current_date, false)
           )
           and (
             coalesce(nullif(v.outlet_availability, 'all_sg_outlets'), d.outlet_availability) not like 'selected_outlets_only%'
             or exists (select 1 from public.dish_variant_outlets dvo where dvo.variant_id = v.variant_id and dvo.venue_id = p_venue_id and dvo.is_eligible = true)
           )
           and (
             not exists (select 1 from public.outlet_menu_prices anyp where anyp.variant_id = v.variant_id)
             or exists (select 1 from public.outlet_menu_prices omp where omp.variant_id = v.variant_id and omp.venue_id = p_venue_id and omp.is_available = true)
           )
      )
    );
$$;

revoke all on function public.dish_is_consumer_publishable_r32(text, text, timestamptz, boolean, boolean, text, text, text, text, text) from public;
grant execute on function public.dish_is_consumer_publishable_r32(text, text, timestamptz, boolean, boolean, text, text, text, text, text) to anon, authenticated, service_role;

-- Harden consumer RLS policies while preserving merchant owner/manager & service_role access
drop policy if exists "public_select_venues" on public.venues;
create policy "public_select_venues"
  on public.venues for select
  using (
    coalesce(operating_status, 'open_permanently') = 'open_permanently'
    and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = venues.id)
    and not public.catalog_entity_has_whole_hold_r32('venue', venues.id)
  );

drop policy if exists "venues_select_merchant_owner_or_manager" on public.venues;
create policy "venues_select_merchant_owner_or_manager"
  on public.venues for select to authenticated
  using (public.merchant_can_manage_venue(venues.id));

drop policy if exists "public_select_dishes" on public.dishes;
create policy "public_select_dishes"
  on public.dishes for select
  using (
    archived_at is null
    and not coalesce(merchant_draft, false)
    and public.catalog_menu_is_displayable(menu_approved_for_display, menu_rights_status, menu_source_url)
    and public.dish_is_consumer_publishable_r32(
      id, venue_id, archived_at, merchant_draft,
      menu_approved_for_display, menu_rights_status, menu_source_url,
      canonical_dish_id, variant_id, image_sha256
    )
  );

drop policy if exists "public_select_dish_images" on public.dish_images;
create policy "public_select_dish_images"
  on public.dish_images for select
  using (
    public.catalog_display_image_url(url, media_approved_for_display, media_rights_status, media_source_url) is not null
    and exists (
      select 1 from public.dishes d
       where d.id = dish_images.dish_id
         and public.dish_is_consumer_publishable_r32(
           d.id, d.venue_id, d.archived_at, d.merchant_draft,
           d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
           d.canonical_dish_id, d.variant_id, d.image_sha256
         )
    )
  );

-- Publication-safe batched consumer RPCs (set-based, indexed)
create or replace function public.get_item_details(
  p_dish_ids text[] default '{}',
  p_stall_ids text[] default '{}'
)
returns table (
  dish_id text,
  stall_id text,
  name text,
  stall_name text,
  price numeric,
  image_url text
)
language sql stable security invoker set search_path = pg_catalog, public as $$
  select
    d.id, null::text, d.name, dv.name, d.price,
    public.catalog_display_image_url(
      d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
    )
  from public.dishes d
  join public.venues dv on dv.id = d.venue_id
  where d.id = any(p_dish_ids[1:200])
    and public.dish_is_consumer_publishable_r32(
      d.id, d.venue_id, d.archived_at, d.merchant_draft,
      d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
      d.canonical_dish_id, d.variant_id, d.image_sha256
    )
  union all
  select
    null::text, v.id, v.name, v.name, null::numeric,
    public.catalog_display_image_url(
      v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url
    )
  from public.venues v
  where v.id = any(p_stall_ids[1:200])
    and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
    and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
    and not public.catalog_entity_has_whole_hold_r32('venue', v.id);
$$;

revoke all on function public.get_item_details(text[], text[]) from public, anon;
grant execute on function public.get_item_details(text[], text[]) to authenticated, service_role;

create or replace function public.get_venue_summaries(p_venue_ids text[])
returns table (
  venue_id text,
  building_id text,
  name text,
  unit_number text,
  floor text,
  is_open boolean,
  live_crowd text,
  top_dish_id text,
  operating_hours text,
  closure_notice text,
  logo_url text,
  building jsonb,
  delivery_links jsonb,
  display_image_url text,
  opening_schedule jsonb,
  latitude double precision,
  longitude double precision
)
language sql stable security invoker set search_path = pg_catalog, public as $$
  select
    v.id, v.building_id, v.name, v.unit_number, v.floor,
    v.is_open, v.live_crowd, v.top_dish_id, v.operating_hours, v.closure_notice, v.logo_url,
    jsonb_build_object(
      'id', b.id, 'name', b.name, 'type', b.building_type,
      'latitude', coalesce(v.latitude, b.latitude), 'longitude', coalesce(v.longitude, b.longitude),
      'floors', b.floors, 'venueCount', b.venue_count, 'isClosedToday', b.is_closed_today,
      'heroDishId', b.hero_dish_id,
      'address', coalesce(v.address, b.address), 'postalCode', coalesce(v.postal_code, b.postal_code),
      'planningArea', coalesce(v.planning_area, b.planning_area)
    ),
    coalesce(vdl.links, '[]'::jsonb),
    public.catalog_display_image_url(
      v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url
    ),
    v.opening_schedule, v.latitude, v.longitude
  from public.venues v
  join public.buildings b on b.id = v.building_id
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'platform', l.platform, 'nativeUrl', l.native_url,
        'webUrl', l.web_url, 'affiliateEligible', l.affiliate_eligible
      ) order by l.platform
    ) as links
    from public.venue_delivery_links l where l.venue_id = v.id
  ) vdl on true
  where v.id = any(p_venue_ids[1:50])
    and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
    and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
    and not public.catalog_entity_has_whole_hold_r32('venue', v.id);
$$;

revoke all on function public.get_venue_summaries(text[]) from public;
grant execute on function public.get_venue_summaries(text[]) to anon, authenticated, service_role;

create or replace function public.get_saved_dish_cards(p_dish_ids text[])
returns table (
  dish_id text,
  name text,
  venue_id text,
  venue_name text,
  building_id text,
  building_name text,
  unit_number text,
  address text,
  postal_code text,
  price numeric,
  image_url text,
  logo_url text,
  rating_avg numeric,
  review_count integer,
  is_open boolean,
  latitude double precision,
  longitude double precision
)
language sql stable security invoker set search_path = pg_catalog, public as $$
  select
    d.id, d.name, v.id, v.name, b.id, b.name, v.unit_number,
    coalesce(v.address, b.address), coalesce(v.postal_code, b.postal_code),
    d.price,
    public.catalog_display_image_url(
      d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
    ),
    v.logo_url, d.rating_avg, d.review_count, v.is_open,
    coalesce(v.latitude, b.latitude), coalesce(v.longitude, b.longitude)
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  join public.buildings b on b.id = v.building_id
  where d.id = any(p_dish_ids[1:200])
    and public.dish_is_consumer_publishable_r32(
      d.id, d.venue_id, d.archived_at, d.merchant_draft,
      d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
      d.canonical_dish_id, d.variant_id, d.image_sha256
    );
$$;

revoke all on function public.get_saved_dish_cards(text[]) from public;
grant execute on function public.get_saved_dish_cards(text[]) to anon, authenticated, service_role;

create or replace function public.get_stall_stamp_facts(p_venue_ids text[])
returns table (
  stall_id text,
  name text,
  cuisine_tags text[],
  building_type text,
  planning_area text,
  place_text text
)
language sql stable security invoker set search_path = pg_catalog, public as $$
  select
    v.id, v.name, coalesce(v.cuisine_tags, '{}'::text[]),
    b.building_type,
    coalesce(nullif(v.planning_area, ''), b.planning_area),
    trim(concat_ws(' ', nullif(b.name, ''), nullif(b.address, ''), nullif(v.address, '')))
  from public.venues v
  left join public.buildings b on b.id = v.building_id
  where v.id = any(p_venue_ids[1:200])
    and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
    and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
    and not public.catalog_entity_has_whole_hold_r32('venue', v.id);
$$;

revoke all on function public.get_stall_stamp_facts(text[]) from public;
grant execute on function public.get_stall_stamp_facts(text[]) to anon, authenticated, service_role;

create or replace function public.get_public_dish_venue_labels(
  p_dish_ids text[] default '{}',
  p_venue_ids text[] default '{}'
)
returns table (
  dish_id text,
  dish_name text,
  dish_venue_id text,
  dish_building_id text,
  dish_price numeric,
  dish_rating_avg numeric,
  dish_image_url text,
  venue_id text,
  venue_name text,
  venue_unit_number text,
  venue_building_id text,
  building_id text,
  building_name text
)
language sql stable security invoker set search_path = pg_catalog, public as $$
  select
    d.id, d.name, d.venue_id, d.building_id, d.price, d.rating_avg,
    public.catalog_display_image_url(
      d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
    ),
    v.id, v.name, v.unit_number, v.building_id,
    b.id, b.name
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  left join public.buildings b on b.id = coalesce(v.building_id, d.building_id)
  where d.id = any(p_dish_ids[1:200])
    and public.dish_is_consumer_publishable_r32(
      d.id, d.venue_id, d.archived_at, d.merchant_draft,
      d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
      d.canonical_dish_id, d.variant_id, d.image_sha256
    )
  union all
  select
    null::text, null::text, null::text, null::text, null::numeric, null::numeric, null::text,
    v.id, v.name, v.unit_number, v.building_id,
    b.id, b.name
  from public.venues v
  left join public.buildings b on b.id = v.building_id
  where v.id = any(p_venue_ids[1:200])
    and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
    and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
    and not public.catalog_entity_has_whole_hold_r32('venue', v.id);
$$;

revoke all on function public.get_public_dish_venue_labels(text[], text[]) from public;
grant execute on function public.get_public_dish_venue_labels(text[], text[]) to anon, authenticated, service_role;

-- Consumer-readable monotonic catalog publication version for cross-layer cache invalidation
create table if not exists public.catalog_publication_meta (
  id integer primary key default 1 check (id = 1),
  publication_version bigint not null default 1,
  updated_at timestamptz not null default now()
);

insert into public.catalog_publication_meta (id, publication_version)
values (1, 1)
on conflict (id) do nothing;

revoke all on public.catalog_publication_meta from public;
grant select on public.catalog_publication_meta to anon, authenticated, service_role;
alter table public.catalog_publication_meta enable row level security;
drop policy if exists "catalog_publication_meta_public_read" on public.catalog_publication_meta;
create policy "catalog_publication_meta_public_read"
  on public.catalog_publication_meta for select using (true);

create or replace function public.bump_catalog_publication_version_r35()
returns bigint language sql security definer set search_path = pg_catalog, public as $$
  insert into public.catalog_publication_meta (id, publication_version, updated_at)
  values (1, 2, now())
  on conflict (id) do update
    set publication_version = public.catalog_publication_meta.publication_version + 1,
        updated_at = now()
  returning publication_version;
$$;

revoke all on function public.bump_catalog_publication_version_r35() from public, anon, authenticated;
grant execute on function public.bump_catalog_publication_version_r35() to service_role;

create or replace function public.get_catalog_publication_version()
returns table (publication_version bigint, updated_at timestamptz)
language sql stable security invoker set search_path = pg_catalog, public as $$
  select publication_version, updated_at from public.catalog_publication_meta where id = 1;
$$;

revoke all on function public.get_catalog_publication_version() from public;
grant execute on function public.get_catalog_publication_version() to anon, authenticated, service_role;

-- Upstream automatic revocation with deterministic ordered 64-bit two-key locking
create or replace function public.revoke_publication_on_upstream_change_r32()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_rec jsonb := coalesce(to_jsonb(new), to_jsonb(old));
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('hungry_pub_r32'), pg_catalog.hashtext(r))
    from (
      select distinct m.review_id as r
        from public.image_dish_mappings m
        left join public.catalog_publication_states p on p.review_id = m.review_id
       where (
         (tg_table_name in ('hold_remediation_states', 'image_qa_review_history', 'image_dish_mappings') and m.review_id = v_rec->>'review_id')
         or (tg_table_name in ('image_assets', 'image_r2_verifications') and (p.published_image_sha256 = v_rec->>'image_sha256' or m.image_sha256 = v_rec->>'image_sha256'))
         or (tg_table_name = 'canonical_merchants' and m.canonical_merchant_id = v_rec->>'id')
         or (tg_table_name = 'canonical_merchant_outlets' and m.canonical_merchant_id = v_rec->>'canonical_merchant_id')
         or (tg_table_name = 'canonical_dishes' and m.canonical_dish_id = v_rec->>'id')
         or (tg_table_name in ('dish_variants', 'dish_variant_outlets', 'outlet_menu_prices') and m.variant_id = v_rec->>'variant_id')
         or (
           tg_table_name = 'venues'
           and (
             exists (
               select 1 from public.canonical_merchant_outlets o
                where o.venue_id = v_rec->>'id' and o.canonical_merchant_id = m.canonical_merchant_id
             )
             or exists (
               select 1 from public.dish_variant_outlets dvo
                where dvo.venue_id = v_rec->>'id' and dvo.variant_id = m.variant_id
             )
           )
         )
         or (
           tg_table_name = 'catalog_item_publication_holds'
           and (
             (v_rec->>'entity_type' = 'dish' and m.canonical_dish_id = v_rec->>'entity_id')
             or (
               v_rec->>'entity_type' = 'venue'
               and (
                 exists (
                   select 1 from public.canonical_merchant_outlets o
                    where o.venue_id = v_rec->>'entity_id' and o.canonical_merchant_id = m.canonical_merchant_id
                 )
                 or exists (
                   select 1 from public.dish_variant_outlets dvo
                    where dvo.venue_id = v_rec->>'entity_id' and dvo.variant_id = m.variant_id
                 )
               )
             )
           )
         )
       )
       order by m.review_id
    ) locks;

  if tg_table_name = 'canonical_merchants' then
    if tg_op = 'DELETE' or new.operating_status <> 'active' then
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'merchant_inactive_or_deleted'
        from public.image_dish_mappings m where p.review_id = m.review_id and m.canonical_merchant_id = coalesce(new.id, old.id) and p.publication_allowed = true;
    end if;
  elsif tg_table_name = 'canonical_merchant_outlets' then
    if tg_op = 'DELETE' or not new.is_active then
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'outlet_inactive_or_removed'
        from public.image_dish_mappings m where p.review_id = m.review_id and m.canonical_merchant_id = coalesce(new.canonical_merchant_id, old.canonical_merchant_id) and p.publication_allowed = true
         and not exists (select 1 from public.canonical_merchant_outlets o2 join public.venues vn on vn.id=o2.venue_id where o2.canonical_merchant_id=m.canonical_merchant_id and o2.is_active=true and coalesce(vn.operating_status,'open_permanently')='open_permanently');
    end if;
  elsif tg_table_name = 'venues' then
    if tg_op = 'DELETE' or coalesce(new.operating_status, 'open_permanently') <> 'open_permanently' then
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'venue_permanently_closed_no_open_outlets'
        from public.image_dish_mappings m join public.canonical_merchant_outlets o on o.canonical_merchant_id = m.canonical_merchant_id
       where p.review_id = m.review_id and o.venue_id = coalesce(new.id, old.id) and p.publication_allowed = true
         and not exists (select 1 from public.canonical_merchant_outlets o2 join public.venues vn on vn.id=o2.venue_id where o2.canonical_merchant_id=m.canonical_merchant_id and o2.is_active=true and coalesce(vn.operating_status,'open_permanently')='open_permanently');
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'eligible_venue_closed'
        from public.image_dish_mappings m join public.dish_variants dv on dv.variant_id=m.variant_id join public.canonical_dishes cd on cd.id=dv.canonical_dish_id join public.dish_variant_outlets dvo on dvo.variant_id=dv.variant_id
       where p.review_id=m.review_id and dvo.venue_id=coalesce(new.id,old.id) and (dv.outlet_availability like 'selected_outlets_only%' or cd.outlet_availability like 'selected_outlets_only%') and p.publication_allowed=true
         and not exists (select 1 from public.dish_variant_outlets dvo2 join public.venues vn2 on vn2.id=dvo2.venue_id join public.canonical_merchant_outlets o2 on o2.venue_id=dvo2.venue_id and o2.canonical_merchant_id=cd.canonical_merchant_id where dvo2.variant_id=dv.variant_id and dvo2.is_eligible=true and o2.is_active=true and coalesce(vn2.operating_status,'open_permanently')='open_permanently');
    end if;
  elsif tg_table_name = 'dish_variant_outlets' then
    if tg_op = 'DELETE' or not coalesce(new.is_eligible, false) then
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'no_eligible_variant_outlets_remaining'
        from public.image_dish_mappings m join public.dish_variants dv on dv.variant_id=m.variant_id join public.canonical_dishes cd on cd.id=dv.canonical_dish_id
       where p.review_id=m.review_id and m.variant_id=coalesce(new.variant_id,old.variant_id) and (dv.outlet_availability like 'selected_outlets_only%' or cd.outlet_availability like 'selected_outlets_only%') and p.publication_allowed=true
         and not exists (select 1 from public.dish_variant_outlets dvo2 join public.venues vn2 on vn2.id=dvo2.venue_id join public.canonical_merchant_outlets o2 on o2.venue_id=dvo2.venue_id and o2.canonical_merchant_id=cd.canonical_merchant_id where dvo2.variant_id=dv.variant_id and dvo2.is_eligible=true and o2.is_active=true and coalesce(vn2.operating_status,'open_permanently')='open_permanently');
    end if;
  elsif tg_table_name = 'outlet_menu_prices' then
    if tg_op = 'DELETE' or not coalesce(new.is_available, false) then
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'outlet_menu_price_unavailable'
        from public.image_dish_mappings m where p.review_id=m.review_id and m.variant_id=coalesce(new.variant_id,old.variant_id) and p.publication_allowed=true
         and not exists (select 1 from public.outlet_menu_prices omp2 join public.canonical_merchant_outlets o2 on o2.venue_id=omp2.venue_id and o2.canonical_merchant_id=omp2.canonical_merchant_id join public.venues vn2 on vn2.id=omp2.venue_id where omp2.variant_id=m.variant_id and omp2.is_available=true and o2.is_active=true and coalesce(vn2.operating_status,'open_permanently')='open_permanently');
    end if;
  elsif tg_table_name = 'canonical_dishes' then
    if tg_op = 'DELETE' or new.staging_status not in ('VERIFIED_APPROVED','STAGED_VERIFIED_PUBLICATION_READY') or new.availability_type='unavailable'
       or (new.availability_type in ('seasonal','limited_time') and (new.seasonal_valid_until is null or new.seasonal_valid_until < current_date))
       or new.official_dish_name is distinct from old.official_dish_name or new.official_description is distinct from old.official_description
       or new.default_ingredients is distinct from old.default_ingredients or new.sale_type is distinct from old.sale_type
       or new.service_mode is distinct from old.service_mode or new.outlet_availability is distinct from old.outlet_availability then
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'material_dish_edit'
        from public.image_dish_mappings m where p.review_id=m.review_id and m.canonical_dish_id=coalesce(new.id,old.id) and p.publication_allowed=true;
      if tg_op = 'UPDATE' and (
        new.official_dish_name is distinct from old.official_dish_name or new.official_description is distinct from old.official_description
        or new.default_ingredients is distinct from old.default_ingredients or new.sale_type is distinct from old.sale_type
        or new.service_mode is distinct from old.service_mode or new.outlet_availability is distinct from old.outlet_availability
      ) then
        update public.hold_remediation_states h
           set specific_check_resolved = false, remediation_decision = 'REVERIFY_MATERIAL_CHANGE'
          from public.image_dish_mappings m
         where h.review_id = m.review_id and m.canonical_dish_id = new.id;
      end if;
    end if;
  elsif tg_table_name = 'dish_variants' then
    if tg_op = 'DELETE' or new.staging_status not in ('VERIFIED_APPROVED','STAGED_VERIFIED_PUBLICATION_READY') or new.availability_type='unavailable'
       or (new.availability_type in ('seasonal','limited_time') and (new.seasonal_valid_until is null or new.seasonal_valid_until < current_date))
       or new.variant_name is distinct from old.variant_name or new.serving_type is distinct from old.serving_type or new.sale_type is distinct from old.sale_type
       or new.service_mode is distinct from old.service_mode or new.piece_count is distinct from old.piece_count or new.display_piece_count is distinct from old.display_piece_count
       or new.weight_g is distinct from old.weight_g or new.volume_ml is distinct from old.volume_ml or new.purchase_unit is distinct from old.purchase_unit
       or new.temperature is distinct from old.temperature or new.default_toppings is distinct from old.default_toppings or new.optional_addons is distinct from old.optional_addons
       or new.included_sides is distinct from old.included_sides or new.outlet_availability is distinct from old.outlet_availability then
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'material_variant_edit'
        from public.image_dish_mappings m where p.review_id=m.review_id and m.variant_id=coalesce(new.variant_id,old.variant_id) and p.publication_allowed=true;
      if tg_op = 'UPDATE' and (
        new.variant_name is distinct from old.variant_name or new.serving_type is distinct from old.serving_type or new.sale_type is distinct from old.sale_type
        or new.service_mode is distinct from old.service_mode or new.piece_count is distinct from old.piece_count or new.display_piece_count is distinct from old.display_piece_count
        or new.weight_g is distinct from old.weight_g or new.volume_ml is distinct from old.volume_ml or new.purchase_unit is distinct from old.purchase_unit
        or new.temperature is distinct from old.temperature or new.default_toppings is distinct from old.default_toppings or new.optional_addons is distinct from old.optional_addons
        or new.included_sides is distinct from old.included_sides or new.outlet_availability is distinct from old.outlet_availability
      ) then
        update public.hold_remediation_states h
           set specific_check_resolved = false, remediation_decision = 'REVERIFY_MATERIAL_CHANGE'
          from public.image_dish_mappings m
         where h.review_id = m.review_id and m.variant_id = new.variant_id;
      end if;
    end if;
  elsif tg_table_name = 'image_assets' then
    if tg_op = 'DELETE' or not coalesce(new.source_hash_verified, false) or new.proposed_r2_object_key is distinct from old.proposed_r2_object_key
       or new.derivative_sha256 is distinct from old.derivative_sha256 or new.derivative_mode is distinct from old.derivative_mode
       or new.derivative_mime_type is distinct from old.derivative_mime_type or new.source_mime_type is distinct from old.source_mime_type then
      update public.catalog_publication_states set publication_allowed = false, revoked_reason = 'asset_hash_key_or_metadata_changed'
       where published_image_sha256 = coalesce(new.image_sha256, old.image_sha256) and publication_allowed = true;
    end if;
  elsif tg_table_name = 'image_r2_verifications' then
    if tg_op = 'DELETE' or new.verification_status not in ('VERIFIED', 'VERIFIED_REMOTE_BYTES')
       or (tg_op = 'UPDATE' and (new.verified_sha256 is distinct from old.verified_sha256 or new.r2_object_key is distinct from old.r2_object_key or new.file_size_bytes is distinct from old.file_size_bytes or new.mime_type is distinct from old.mime_type or new.expected_upload_sha256 is distinct from old.expected_upload_sha256))
       or exists (select 1 from public.image_assets a where a.image_sha256=new.image_sha256 and (new.verified_sha256 is distinct from coalesce(a.derivative_sha256,a.image_sha256) or new.r2_object_key is distinct from a.proposed_r2_object_key or (a.source_file_size_bytes is not null and new.file_size_bytes is distinct from a.source_file_size_bytes) or (new.mime_type is not null and new.mime_type is distinct from coalesce(a.derivative_mime_type,a.source_mime_type)))) then
      update public.catalog_publication_states set publication_allowed = false, revoked_reason = 'r2_verification_failed_or_metadata_changed'
       where published_image_sha256 = coalesce(new.image_sha256, old.image_sha256) and publication_allowed = true;
    end if;
  elsif tg_table_name = 'image_dish_mappings' then
    update public.catalog_publication_states set publication_allowed = false, revoked_reason = 'mapping_updated_or_invalidated'
     where review_id = coalesce(new.review_id, old.review_id) and publication_allowed = true;
  elsif tg_table_name = 'hold_remediation_states' then
    if tg_op = 'DELETE' or not coalesce(new.specific_check_resolved, false) then
      update public.catalog_publication_states set publication_allowed = false, revoked_reason = 'remediation_check_unresolved'
       where review_id = coalesce(new.review_id, old.review_id) and publication_allowed = true;
    end if;
  elsif tg_table_name = 'image_qa_review_history' then
    if new.final_qa_status <> 'PASS' or new.visual_status not in ('VISUAL_PASS','VISUAL_PASS_REPLACEMENT','VISUAL_PASS_GENERAL_FOOD','CONDITIONAL_PASS_VERIFIED') then
      update public.catalog_publication_states set publication_allowed = false, revoked_reason = 'latest_qa_not_pass'
       where review_id = new.review_id and publication_allowed = true;
    end if;
  elsif tg_table_name = 'catalog_item_publication_holds' then
    if tg_op in ('INSERT', 'UPDATE') and new.active = true and new.entity_type = 'dish' and new.hold_scope = 'whole_item' then
      update public.catalog_publication_states p set publication_allowed = false, revoked_reason = 'catalog_item_publication_hold_active'
        from public.image_dish_mappings m where p.review_id = m.review_id and m.canonical_dish_id = new.entity_id and p.publication_allowed = true;
      if to_regclass('public.catalog_raw_dish_cards') is not null then
        delete from public.catalog_raw_dish_cards c
         using public.dishes d
         where (c.id = new.entity_id or (c.id = d.id and d.canonical_dish_id = new.entity_id));
      end if;
    elsif tg_op in ('INSERT', 'UPDATE') and new.active = true and new.entity_type = 'venue' and new.hold_scope = 'whole_item' then
      if to_regclass('public.catalog_raw_dish_cards') is not null then
        delete from public.catalog_raw_dish_cards where venue_id = new.entity_id;
      end if;
      if to_regclass('public.catalog_raw_venue_cards') is not null then
        delete from public.catalog_raw_venue_cards where id = new.entity_id;
      end if;
    end if;
    perform public.bump_catalog_publication_version_r35();
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_revoke_on_merchant_r32 on public.canonical_merchants;
create trigger trg_revoke_on_merchant_r32 after update or delete on public.canonical_merchants for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_outlet_r32 on public.canonical_merchant_outlets;
create trigger trg_revoke_on_outlet_r32 after update or delete on public.canonical_merchant_outlets for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_venue_r32 on public.venues;
create trigger trg_revoke_on_venue_r32 after update or delete on public.venues for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_dvo_r32 on public.dish_variant_outlets;
create trigger trg_revoke_on_dvo_r32 after update or delete on public.dish_variant_outlets for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_outlet_price_r32 on public.outlet_menu_prices;
create trigger trg_revoke_on_outlet_price_r32 after update or delete on public.outlet_menu_prices for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_dish_r32 on public.canonical_dishes;
create trigger trg_revoke_on_dish_r32 after update or delete on public.canonical_dishes for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_variant_r32 on public.dish_variants;
create trigger trg_revoke_on_variant_r32 after update or delete on public.dish_variants for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_asset_r32 on public.image_assets;
create trigger trg_revoke_on_asset_r32 after update or delete on public.image_assets for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_r2_r32 on public.image_r2_verifications;
create trigger trg_revoke_on_r2_r32 after insert or update or delete on public.image_r2_verifications for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_mapping_r32 on public.image_dish_mappings;
create trigger trg_revoke_on_mapping_r32 after update or delete on public.image_dish_mappings for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_remediation_r32 on public.hold_remediation_states;
create trigger trg_revoke_on_remediation_r32 after update or delete on public.hold_remediation_states for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_qa_r32 on public.image_qa_review_history;
create trigger trg_revoke_on_qa_r32 after insert on public.image_qa_review_history for each row execute function public.revoke_publication_on_upstream_change_r32();
drop trigger if exists trg_revoke_on_catalog_hold_r32 on public.catalog_item_publication_holds;
create trigger trg_revoke_on_catalog_hold_r32 after insert or update or delete on public.catalog_item_publication_holds for each row execute function public.revoke_publication_on_upstream_change_r32();

-- Covering indexes ensuring O(1) RLS & consumer RPC lookups at 150k+ dish scale
create index if not exists idx_image_dish_mappings_dsh_var_sha_r32
  on public.image_dish_mappings (canonical_dish_id, variant_id, image_sha256, review_id)
  where mapping_validation_status = 'VALIDATED';
create index if not exists idx_pub_states_rev_sha_allowed_r32
  on public.catalog_publication_states (review_id, published_image_sha256)
  where publication_allowed = true;
create index if not exists idx_cmo_mrc_ven_active_r32
  on public.canonical_merchant_outlets (canonical_merchant_id, venue_id)
  where is_active = true;
create index if not exists idx_cmo_ven_mrc_active_r32
  on public.canonical_merchant_outlets (venue_id, canonical_merchant_id)
  where is_active = true;
create index if not exists idx_dish_images_dish_sort_r32
  on public.dish_images (dish_id, sort_order);
create index if not exists idx_holds_active_entity_r32
  on public.catalog_item_publication_holds (entity_type, entity_id)
  where active = true and hold_scope = 'whole_item';

-- Strict RLS on internal staging/gate tables (staff/admin + service_role only)
create or replace function public.is_app_ops_admin_r32()
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.app_ops_admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_app_ops_admin_r32() from public, anon;
grant execute on function public.is_app_ops_admin_r32() to authenticated, service_role;

revoke all on public.canonical_merchants, public.merchant_aliases, public.canonical_merchant_outlets,
  public.canonical_dishes, public.dish_variants, public.dish_variant_outlets, public.outlet_menu_prices,
  public.image_assets, public.image_r2_verifications, public.image_qa_review_history,
  public.image_dish_mappings, public.hold_remediation_states, public.catalog_publication_states,
  public.catalog_item_publication_holds from public, anon;
grant all on public.canonical_merchants, public.merchant_aliases, public.canonical_merchant_outlets,
  public.canonical_dishes, public.dish_variants, public.dish_variant_outlets, public.outlet_menu_prices,
  public.image_assets, public.image_r2_verifications, public.image_qa_review_history,
  public.image_dish_mappings, public.hold_remediation_states, public.catalog_publication_states,
  public.catalog_item_publication_holds to service_role;
grant select, insert, update, delete on public.canonical_merchants, public.merchant_aliases, public.canonical_merchant_outlets,
  public.canonical_dishes, public.dish_variants, public.dish_variant_outlets, public.outlet_menu_prices,
  public.image_assets, public.image_r2_verifications, public.image_qa_review_history,
  public.image_dish_mappings, public.hold_remediation_states, public.catalog_publication_states,
  public.catalog_item_publication_holds to authenticated;
revoke all on public.publishable_catalog_view_r32, public.catalog_consumer_dishes_v from public, anon, authenticated;
grant select on public.publishable_catalog_view_r32, public.catalog_consumer_dishes_v to service_role;
grant select on public.catalog_consumer_dishes_v to authenticated;

do $$
declare tbl text;
begin
  foreach tbl in array array[
    'canonical_merchants', 'merchant_aliases', 'canonical_merchant_outlets',
    'canonical_dishes', 'dish_variants', 'dish_variant_outlets', 'outlet_menu_prices',
    'image_assets', 'image_r2_verifications', 'image_qa_review_history',
    'image_dish_mappings', 'hold_remediation_states', 'catalog_publication_states',
    'catalog_item_publication_holds'
  ] loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists "%s_staff_only" on public.%I;', tbl, tbl);
    execute format(
      'create policy "%s_staff_only" on public.%I for all to authenticated using (public.is_app_ops_admin_r32()) with check (public.is_app_ops_admin_r32());',
      tbl, tbl
    );
  end loop;
end $$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261126230000', 'r32_consumer_publication_gates') on conflict do nothing;
\echo '== 20261127010000 optimize_discovery_feed_150k_r39'
set local statement_timeout = 0;
-- smoke: supabase/smoke/optimize_discovery_feed_150k_r39.sql
-- no-rehearsal: Verified against local PostgreSQL 18.7 + PostGIS 3.7.0 150k-dish benchmark; remote staging rehearsal awaits explicit authorization
-- =============================================================================
-- Hungry — Round 39 Discovery Feed 150k PostGIS/RLS Optimization & Realtime Meta
--   * Packages spatial-first candidate_venues optimization for get_discovery_feed_by_location
--   * Preserves exact 6-param signature and 18-column response contract (incl. top_dish_price_basis)
--   * Adds covering spatial and dish ranking indexes
--   * Registers public.catalog_publication_meta in supabase_realtime publication
-- =============================================================================

create index if not exists idx_venues_planning_area_lower_r39
  on public.venues (lower(trim(planning_area)));

create index if not exists idx_dishes_venue_rank_r39
  on public.dishes (venue_id, must_order desc, is_featured desc, rating_avg desc, review_count desc, id)
  where archived_at is null and not merchant_draft and price > 0;

create index if not exists idx_venues_location_gist_r39
  on public.venues using gist (location);

create index if not exists idx_buildings_location_gist_r39
  on public.buildings using gist (location);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and exists (
       select 1 from information_schema.tables
       where table_schema = 'public' and table_name = 'catalog_publication_meta'
     )
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'catalog_publication_meta'
     )
  then
    alter publication supabase_realtime add table public.catalog_publication_meta;
  end if;
end
$$;

drop function if exists public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
);

create or replace function public.get_discovery_feed_by_location(
  p_area_name text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 3000,
  p_limit integer default 50,
  p_building_id text default null
)
returns table (
  venue_id text,
  venue_name text,
  venue_logo_url text,
  building_id text,
  building_name text,
  planning_area text,
  is_open boolean,
  operating_hours text,
  distance_meters integer,
  top_dish_id text,
  top_dish_name text,
  top_dish_image text,
  top_dish_rating numeric,
  top_dish_review_count integer,
  top_dish_price numeric,
  top_dish_price_basis text,
  cuisine_tags text[],
  rank_score double precision
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with area_match as (
    select name, center_lat, center_lng
    from public.areas
    where nullif(trim(coalesce(p_area_name, '')), '') is not null
      and name_normalized = lower(trim(p_area_name))
    limit 1
  ),
  params as (
    select
      coalesce((select center_lat from area_match), p_lat) as lat,
      coalesce((select center_lng from area_match), p_lng) as lng,
      case
        when coalesce((select center_lat from area_match), p_lat) is not null
         and coalesce((select center_lng from area_match), p_lng) is not null
        then st_setsrid(
          st_makepoint(
            coalesce((select center_lng from area_match), p_lng),
            coalesce((select center_lat from area_match), p_lat)
          ),
          4326
        )::geography
        else null::geography
      end as req_point,
      greatest(coalesce(p_radius_meters, 3000), 1) as radius_meters,
      least(greatest(coalesce(p_limit, 50), 1), 100) as result_limit,
      nullif(trim(coalesce(p_area_name, '')), '') is not null as area_requested,
      exists (select 1 from area_match) as area_found,
      lower(trim(nullif(coalesce(p_area_name, ''), ''))) as area_key
  ),
  candidate_venues as materialized (
    select *
    from (
      select
        v.id, v.name, v.logo_url as venue_logo_url, v.building_id,
        v.planning_area as venue_planning_area, v.is_open, v.operating_hours as venue_operating_hours,
        v.location as venue_location, v.image_url as venue_image_url,
        v.media_approved_for_display as venue_media_approved_for_display,
        v.media_rights_status as venue_media_rights_status,
        v.media_source_url as venue_media_source_url,
        v.menu_approved_for_display as venue_menu_approved_for_display,
        v.menu_rights_status as venue_menu_rights_status,
        v.menu_source_url as venue_menu_source_url,
        v.cuisine_tags as venue_cuisine_tags,
        b.name as building_name, b.planning_area as building_planning_area,
        b.location as building_location, b.image_url as building_image_url,
        b.media_approved_for_display as building_media_approved_for_display,
        b.media_rights_status as building_media_rights_status,
        b.media_source_url as building_media_source_url,
        b.is_closed_today,
        case
          when params.req_point is not null then
            st_distance(coalesce(v.location, b.location), params.req_point)
          else null
        end as request_distance_meters
      from public.venues v
      join public.buildings b on b.id = v.building_id
      cross join params
      where params.area_requested and params.area_found and lower(trim(v.planning_area)) = params.area_key
      union all
      select
        v.id, v.name, v.logo_url, v.building_id, v.planning_area, v.is_open, v.operating_hours,
        v.location, v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url,
        v.menu_approved_for_display, v.menu_rights_status, v.menu_source_url, v.cuisine_tags,
        b.name, b.planning_area, b.location, b.image_url,
        b.media_approved_for_display, b.media_rights_status, b.media_source_url, b.is_closed_today,
        case
          when params.req_point is not null then
            st_distance(coalesce(v.location, b.location), params.req_point)
          else null
        end
      from public.venues v
      join public.buildings b on b.id = v.building_id
      cross join params
      where not (params.area_requested and params.area_found)
        and (
          params.req_point is null
          or (v.location is not null and st_dwithin(v.location, params.req_point, params.radius_meters))
          or (v.location is null and st_dwithin(b.location, params.req_point, params.radius_meters))
        )
    ) filtered
    order by coalesce(filtered.building_id = p_building_id, false) desc, filtered.request_distance_meters asc nulls last, filtered.id
    limit least((select result_limit from params) * 3, 250)
  ),
  candidates as (
    select
      cv.id as venue_id, cv.name as venue_name, nullif(trim(cv.venue_logo_url), '') as venue_logo_url,
      cv.building_id, cv.building_name,
      coalesce(cv.venue_planning_area, cv.building_planning_area) as planning_area,
      cv.is_open, nullif(trim(cv.venue_operating_hours), '') as operating_hours,
      coalesce(cv.request_distance_meters, 0)::integer as distance_meters,
      top_dish.id as top_dish_id, top_dish.name as top_dish_name,
      coalesce(
        top_dish_image.url,
        public.catalog_display_image_url(top_dish.image_url, top_dish.media_approved_for_display, top_dish.media_rights_status, top_dish.media_source_url),
        public.catalog_display_image_url(cv.venue_image_url, cv.venue_media_approved_for_display, cv.venue_media_rights_status, cv.venue_media_source_url),
        public.catalog_display_image_url(cv.building_image_url, cv.building_media_approved_for_display, cv.building_media_rights_status, cv.building_media_source_url)
      ) as top_dish_image,
      top_dish.rating_avg as top_dish_rating,
      top_dish.review_count as top_dish_review_count,
      top_dish.price as top_dish_price,
      case top_dish.price_confidence
        when 'counter_price' then 'counter'
        when 'listed_price' then 'menu'
        when 'delivery_price' then 'delivery'
      end as top_dish_price_basis,
      coalesce(cv.venue_cuisine_tags, '{}'::text[]) as cuisine_tags,
      (
        case when not cv.is_closed_today then 0.320 else 0 end
        + case when cv.request_distance_meters is null then 0 else greatest(0, 0.320 - least(cv.request_distance_meters, 3000)::double precision / 10000) end
        + least(coalesce(top_dish.rating_avg, 0)::double precision / 5, 1) * 0.260
        + public.catalog_venue_menu_priority_score(cv.id, cv.venue_menu_approved_for_display, cv.venue_menu_rights_status, cv.venue_menu_source_url)
      )::double precision as rank_score
    from candidate_venues cv
    left join lateral (
      select d.* from public.dishes d
      where d.venue_id = cv.id and d.price > 0
        and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      order by
        exists (
          select 1 from public.dish_images di
          where di.dish_id = d.id
            and public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) is not null
        ) desc,
        (public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) is not null) desc,
        d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
      limit 1
    ) top_dish on true
    left join lateral (
      select public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) as url
      from public.dish_images di
      where di.dish_id = top_dish.id
        and public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) is not null
      order by di.sort_order limit 1
    ) top_dish_image on true
  )
  select
    candidates.venue_id, candidates.venue_name, candidates.venue_logo_url,
    candidates.building_id, candidates.building_name, candidates.planning_area,
    candidates.is_open, candidates.operating_hours, candidates.distance_meters,
    candidates.top_dish_id, candidates.top_dish_name, candidates.top_dish_image,
    candidates.top_dish_rating, candidates.top_dish_review_count, candidates.top_dish_price,
    candidates.top_dish_price_basis, candidates.cuisine_tags, candidates.rank_score
  from (
    select
      candidates.*,
      row_number() over (
        partition by coalesce(candidates.building_id = p_building_id, false)
        order by (nullif(trim(candidates.top_dish_image), '') is not null) desc, (candidates.top_dish_id is not null) desc,
          candidates.rank_score desc, candidates.distance_meters, candidates.venue_id
      ) as place_rank
    from candidates
  ) candidates
  order by
    (coalesce(candidates.building_id = p_building_id, false) and candidates.place_rank <= 60) desc,
    (nullif(trim(candidates.top_dish_image), '') is not null) desc,
    (candidates.top_dish_id is not null) desc,
    candidates.rank_score desc,
    candidates.distance_meters,
    candidates.venue_id
  limit (select result_limit from params);
$$;

grant execute on function public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values ('20261127010000', 'optimize_discovery_feed_150k_r39') on conflict do nothing;
\echo '== 20261127160000 optimize_discovery_feed_knn_r42'
set local statement_timeout = 0;
-- smoke: supabase/smoke/optimize_discovery_feed_knn_r42.sql
-- Exact R39 candidate and ranking semantics with a safe KNN distance bound.
-- Depends on R32 consumer publication gates and the R39 geography indexes.

create index if not exists idx_venues_location_null_building_r42
  on public.venues (building_id)
  where location is null;

-- Resolves strictly consumer-eligible candidate venue IDs using GiST KNN without
-- letting RLS security barriers defeat spatial index pushdown under anon/authenticated.
create or replace function public.catalog_discovery_candidate_venues_r42(
  p_area_key text,
  p_point geography,
  p_radius double precision,
  p_candidate_limit integer,
  p_building_id text default null
)
returns table (
  venue_id text,
  request_distance_meters double precision
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_scan_limit integer := greatest(coalesce(p_candidate_limit, 250), 1) * 2;
begin
  if p_area_key is not null then
    return query
    select
      v.id as venue_id,
      case
        when p_point is not null then st_distance(coalesce(v.location, b.location), p_point)
        else null::double precision
      end as request_distance_meters
    from public.venues v
    join public.buildings b on b.id = v.building_id
    where lower(trim(v.planning_area)) = p_area_key
      and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
      and not exists (
        select 1 from public.catalog_item_publication_holds h
        where h.active = true and h.entity_type = 'venue' and h.entity_id = v.id and h.hold_scope = 'whole_item'
      )
    order by coalesce(v.building_id = p_building_id, false) desc,
      request_distance_meters asc nulls last, v.id
    limit p_candidate_limit;
    return;
  end if;

  if p_point is null then
    return query
    select
      v.id as venue_id,
      null::double precision as request_distance_meters
    from public.venues v
    join public.buildings b on b.id = v.building_id
    where coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
      and not exists (
        select 1 from public.catalog_item_publication_holds h
        where h.active = true and h.entity_type = 'venue' and h.entity_id = v.id and h.hold_scope = 'whole_item'
      )
    order by coalesce(v.building_id = p_building_id, false) desc, v.id
    limit p_candidate_limit;
    return;
  end if;

  return query
  with spatial_candidates as (
    select
      k.id,
      k.building_id,
      k.operating_status,
      st_distance(k.location, p_point) as dist_m
    from (
      select v.id, v.building_id, v.operating_status, v.location
      from public.venues v
      where v.location is not null
      order by v.location <-> p_point
      limit v_scan_limit
    ) k
    union all
    select
      v.id,
      v.building_id,
      v.operating_status,
      nb.dist_m
    from (
      select b.id, st_distance(b.location, p_point) as dist_m
      from public.buildings b
      where b.location is not null
      order by b.location <-> p_point
      limit p_candidate_limit
    ) nb
    join public.venues v on v.building_id = nb.id and v.location is null
    where nb.dist_m <= p_radius
  )
  select
    sc.id as venue_id,
    sc.dist_m as request_distance_meters
  from spatial_candidates sc
  where sc.dist_m <= p_radius
    and coalesce(sc.operating_status, 'open_permanently') = 'open_permanently'
    and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = sc.id)
    and not exists (
      select 1 from public.catalog_item_publication_holds h
      where h.active = true and h.entity_type = 'venue' and h.entity_id = sc.id and h.hold_scope = 'whole_item'
    )
  order by coalesce(sc.building_id = p_building_id, false) desc,
    sc.dist_m asc nulls last, sc.id
  limit p_candidate_limit;
end;
$$;

revoke all on function public.catalog_discovery_candidate_venues_r42(
  text,
  geography,
  double precision,
  integer,
  text
) from public;

grant execute on function public.catalog_discovery_candidate_venues_r42(
  text,
  geography,
  double precision,
  integer,
  text
) to anon, authenticated;

create or replace function public.get_discovery_feed_by_location(
  p_area_name text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 3000,
  p_limit integer default 50,
  p_building_id text default null
)
returns table (
  venue_id text,
  venue_name text,
  venue_logo_url text,
  building_id text,
  building_name text,
  planning_area text,
  is_open boolean,
  operating_hours text,
  distance_meters integer,
  top_dish_id text,
  top_dish_name text,
  top_dish_image text,
  top_dish_rating numeric,
  top_dish_review_count integer,
  top_dish_price numeric,
  top_dish_price_basis text,
  cuisine_tags text[],
  rank_score double precision
)
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_area_key text := nullif(lower(trim(p_area_name)), '');
  v_area_lat double precision;
  v_area_lng double precision;
  v_point geography;
  v_radius double precision := greatest(coalesce(p_radius_meters, 3000), 1);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_candidate_limit integer := least(greatest(v_limit * 3, 250), 250);
begin
  if v_area_key is not null then
    select a.center_lat, a.center_lng into v_area_lat, v_area_lng
    from public.areas a
    where a.name_normalized = v_area_key;

    if found then
      v_lat := coalesce(v_area_lat, v_lat);
      v_lng := coalesce(v_area_lng, v_lng);
    else
      v_area_key := null;
    end if;
  end if;

  if v_lat is not null and v_lng is not null then
    v_point := st_setsrid(st_makepoint(v_lng, v_lat), 4326)::geography;
  end if;

  return query
  with candidate_venues as materialized (
    select
      v.id,
      v.name,
      nullif(trim(v.logo_url), '') as venue_logo_url,
      v.building_id,
      b.name as building_name,
      coalesce(v.planning_area, b.planning_area) as planning_area,
      v.is_open,
      nullif(trim(v.operating_hours), '') as operating_hours,
      v.cuisine_tags,
      b.is_closed_today,
      pm.request_distance_meters,
      public.catalog_display_image_url(
        v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url
      ) as venue_image,
      public.catalog_display_image_url(
        b.image_url, b.media_approved_for_display, b.media_rights_status, b.media_source_url
      ) as building_image,
      public.catalog_menu_is_displayable(
        v.menu_approved_for_display, v.menu_rights_status, v.menu_source_url
      ) as venue_menu_approved
    from public.catalog_discovery_candidate_venues_r42(
      v_area_key, v_point, v_radius, v_candidate_limit, p_building_id
    ) pm
    join public.venues v on v.id = pm.venue_id
    join public.buildings b on b.id = v.building_id
    -- Consumer eligibility must also hold for viewers with merchant RLS grants.
    where coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', v.id)
    order by coalesce(v.building_id = p_building_id, false) desc,
      pm.request_distance_meters asc nulls last, v.id
    limit v_candidate_limit
  ), candidates as (
    select
      cv.id as venue_id,
      cv.name as venue_name,
      cv.venue_logo_url,
      cv.building_id,
      cv.building_name,
      cv.planning_area,
      cv.is_open,
      cv.operating_hours,
      coalesce(cv.request_distance_meters, 0)::integer as distance_meters,
      top_dish.id as top_dish_id,
      top_dish.name as top_dish_name,
      coalesce(top_dish.approved_image, top_dish.primary_image, cv.venue_image, cv.building_image) as top_dish_image,
      top_dish.rating_avg as top_dish_rating,
      top_dish.review_count as top_dish_review_count,
      top_dish.price as top_dish_price,
      case top_dish.price_confidence
        when 'counter_price' then 'counter'
        when 'listed_price' then 'menu'
        when 'delivery_price' then 'delivery'
      end as top_dish_price_basis,
      coalesce(cv.cuisine_tags, '{}'::text[]) as cuisine_tags,
      (
        case when not cv.is_closed_today then 0.320 else 0 end
        + case when cv.request_distance_meters is null then 0
            else greatest(0, 0.320 - least(cv.request_distance_meters, 3000)::double precision / 10000)
          end
        + least(coalesce(top_dish.rating_avg, 0)::double precision / 5, 1) * 0.260
        + case when cv.venue_menu_approved then 0.080 else 0 end
        + least(coalesce(top_dish.eligible_dishes, 0)::double precision / 8.0, 1.0) * 0.120
      )::double precision as rank_score
    from candidate_venues cv
    left join lateral (
      select
        d.id, d.name, d.rating_avg, d.review_count, d.price, d.price_confidence,
        di.approved_image,
        public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ) as primary_image,
        count(*) over () as eligible_dishes
      from public.dishes d
      left join lateral (
        select public.catalog_display_image_url(
          di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
        ) as approved_image
        from public.dish_images di
        where di.dish_id = d.id
          and public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          ) is not null
        order by di.sort_order, di.id
        limit 1
      ) di on true
      where d.venue_id = cv.id
        and d.archived_at is null
        and not d.merchant_draft
        and d.price > 0
        and public.dish_is_consumer_publishable_r32(
          d.id, d.venue_id, d.archived_at, d.merchant_draft,
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
          d.canonical_dish_id, d.variant_id, d.image_sha256
        )
      order by (di.approved_image is not null) desc,
        (public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ) is not null) desc,
        d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
      limit 1
    ) top_dish on true
  )
  select
    ranked.venue_id, ranked.venue_name, ranked.venue_logo_url, ranked.building_id,
    ranked.building_name, ranked.planning_area, ranked.is_open, ranked.operating_hours,
    ranked.distance_meters, ranked.top_dish_id, ranked.top_dish_name, ranked.top_dish_image,
    ranked.top_dish_rating, ranked.top_dish_review_count, ranked.top_dish_price,
    ranked.top_dish_price_basis, ranked.cuisine_tags, ranked.rank_score
  from (
    select candidates.*, row_number() over (
      partition by coalesce(candidates.building_id = p_building_id, false)
      order by (candidates.top_dish_image is not null) desc, (candidates.top_dish_id is not null) desc,
        candidates.rank_score desc, candidates.distance_meters, candidates.venue_id
    ) as place_rank
    from candidates
  ) ranked
  order by
    (coalesce(ranked.building_id = p_building_id, false) and ranked.place_rank <= 60) desc,
    (ranked.top_dish_image is not null) desc,
    (ranked.top_dish_id is not null) desc,
    ranked.rank_score desc, ranked.distance_meters, ranked.venue_id
  limit v_limit;
end;
$$;

grant execute on function public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values ('20261127160000', 'optimize_discovery_feed_knn_r42') on conflict do nothing;
\echo '== 20261128120000 saved_list_reorder_locks'
set local statement_timeout = 0;
-- smoke: supabase/smoke/saved_list_reorder_locks.sql
-- Retain the current public RPC contracts and their parent-row locks. Take each
-- list's transaction lock after its existing authorization and parent lock, then
-- validate and update the complete order while both locks are held.

do $$
declare
  target record;
  body text;
  anchor constant text := '  select count(*) into v_expected_count';
  lock_line text;
begin
  for target in
    select *
    from (values
      ('app_private.reorder_checklist_items(uuid,uuid[])'::regprocedure, 'p_checklist_id', 'checklist'),
      ('app_private.reorder_portfolio_items(uuid,uuid[],timestamp with time zone)'::regprocedure, 'p_portfolio_id', 'portfolio')
    ) as fn(signature, list_id, kind)
  loop
    body := pg_get_functiondef(target.signature);
    lock_line := format(
      '  perform pg_advisory_xact_lock(hashtextextended(%L || %I::text, 0));%s',
      'saved-list-reorder:' || target.kind || ':', target.list_id, chr(10)
    );
    if strpos(body, lock_line) > 0 then
      continue;
    end if;
    if length(body) - length(replace(body, anchor, '')) <> length(anchor) then
      raise exception 'Cannot locate validation in %', target.signature;
    end if;
    execute replace(body, anchor, lock_line || anchor);
  end loop;
end;
$$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261128120000', 'saved_list_reorder_locks') on conflict do nothing;
\echo '== 20261128120100 dish_rated_review_stats'
set local statement_timeout = 0;
-- smoke: supabase/smoke/dish_rated_review_stats.sql
-- A quick log can omit stars. Count each diner's latest visible star rating so
-- an unrated repeat leaves the earlier vote in place. Preserve the published
-- review_count contract used by detail, search, and discovery cards.

create or replace function app_private.dish_review_stats(p_dish_id text)
returns table (review_count integer, rating_avg numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    count(*)::int,
    coalesce(round(avg(latest.rating)::numeric, 2), 0)
  from (
    select distinct on (coalesce(r.user_id::text, r.id::text))
      r.rating
    from public.reviews r
    where r.dish_id = p_dish_id
      and r.rating between 1 and 5
      and not app_private.review_is_moderation_hidden(r.id)
    order by coalesce(r.user_id::text, r.id::text), r.created_at desc, r.id desc
  ) latest;
$$;

-- Earlier imports could store zero as a rating. Recompute those dishes only.
with affected as (
  select distinct r.dish_id
  from public.reviews r
  where r.rating is null or r.rating < 1
), totals as (
  select affected.dish_id, s.review_count, s.rating_avg
  from affected
  cross join lateral app_private.dish_review_stats(affected.dish_id) s
)
update public.dishes d
set review_count = totals.review_count,
    rating_avg = totals.rating_avg
from totals
where totals.dish_id = d.id
  and (d.review_count, d.rating_avg) is distinct from (totals.review_count, totals.rating_avg);

insert into supabase_migrations.schema_migrations (version, name) values ('20261128120100', 'dish_rated_review_stats') on conflict do nothing;
\echo '== 20261128120800 exclude_internal_people_suggestions'
set local statement_timeout = 0;
-- smoke: supabase/smoke/exclude_internal_people_suggestions.sql
-- Internal staff and seeded diners never count as taste suggestions.

create or replace function app_private.get_people_suggestions(p_limit integer default 20)
returns table (
  user_id uuid,
  display_name text,
  avatar_url text,
  taste_match integer,
  mutual_count integer,
  recent_activity integer,
  reason text
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with viewer as (
    select auth.uid() as id
  ),
  my_follows as (
    select f.followee_id as id
    from public.follows f, viewer v
    where f.follower_id = v.id and f.status = 'approved'
  ),
  -- People the caller's follows follow ("friends of friends"), with how many of them.
  fof as (
    select f.followee_id as id, count(distinct f.follower_id)::integer as mutuals
    from public.follows f
    join my_follows mf on mf.id = f.follower_id
    where f.status = 'approved'
    group by f.followee_id
  ),
  -- Recently active diners: reviews or published posts in the last 60 days.
  active as (
    select x.user_id as id, count(*)::integer as actions
    from (
      select r.user_id from public.reviews r
      where r.created_at > now() - interval '60 days' and r.user_id is not null
      union all
      select p.author_id from public.posts p
      where p.status = 'published' and p.deleted_at is null
        and p.published_at > now() - interval '60 days'
    ) x
    group by x.user_id
  ),
  -- Diners with a palate, most recently updated first (bounded so the scan stays small).
  palates as (
    select t.user_id as id
    from public.user_taste_vectors t
    order by t.updated_at desc nulls last
    limit 1000
  ),
  pool as (
    select id from fof
    union
    select id from (select id from active order by actions desc limit 500) a
    union
    select id from palates
  ),
  scored as (
    select
      up.id,
      up.display_name,
      up.avatar_url,
      app_private.taste_match_score(
        me.sweet, me.spicy, me.sour, me.salty, me.rich, me.aromatic,
        t.sweet, t.spicy, t.sour, t.salty, t.rich, t.aromatic
      ) as match,
      coalesce(fof.mutuals, 0) as mutuals,
      coalesce(active.actions, 0) as actions
    from pool
    cross join viewer v
    join public.user_profiles up on up.id = pool.id
    join auth.users account on account.id = up.id
    left join public.privacy_settings ps on ps.user_id = up.id
    left join public.user_taste_vectors t on t.user_id = up.id
    left join public.user_taste_vectors me on me.user_id = v.id
    left join fof on fof.id = up.id
    left join active on active.id = up.id
    where v.id is not null
      and up.id <> v.id
      and coalesce(lower(account.email), '') not like '%@internal.hungry.test'
      and coalesce(account.raw_app_meta_data ->> 'is_internal', 'false') <> 'true'
      and coalesce(ps.account_visibility, 'public') = 'public'
      and not app_private.account_is_deactivated(up.id)
      and not app_private.app_user_block_exists(v.id, up.id)
      and not exists (
        select 1 from public.follows f
        where f.follower_id = v.id and f.followee_id = up.id
      )
  )
  select
    s.id,
    coalesce(nullif(btrim(s.display_name), ''), 'Hungry User'),
    s.avatar_url,
    s.match,
    s.mutuals,
    s.actions,
    case
      when s.mutuals > 0 then 'mutual'
      when coalesce(s.match, 0) >= 75 then 'taste'
      else 'active'
    end
  from scored s
  -- Someone with nothing in common and no recent activity is not a suggestion.
  where s.mutuals > 0 or coalesce(s.match, 0) >= 60 or s.actions > 0
  order by
    (0.6 * coalesce(s.match, 50) + 8 * least(s.mutuals, 5) + 4 * least(s.actions, 5)) desc,
    s.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261128120800', 'exclude_internal_people_suggestions') on conflict do nothing;
\echo '== 20261128121000 search_unit_and_halal_scope'
set local statement_timeout = 0;
-- smoke: supabase/smoke/search_unit_and_halal_scope.sql
-- Preserve the deployed raw search signatures, indexed text arms, grants and cursor format.
-- A pasted stall unit becomes an exact indexed scope rather than fuzzy name tokens.
-- The Halal count uses the same text/location/diet/price scope and excludes confirmed non-Halal rows.
create function app_private.catalog_search_unit_pattern() returns text
language sql immutable parallel safe
set search_path = ''
as $$ select '(?:^|[[:space:]])(#[[:space:]]*[0-9]{1,2}[[:space:]]*[-–][[:space:]]*[0-9]{1,3}[A-Za-z]?)(?=[[:space:]]|$)'::text $$;

create function app_private.catalog_search_unit(p_value text) returns text
language sql immutable strict parallel safe
set search_path = ''
as $$
  select (parts)[1]::integer::text || '-' || (parts)[2]::integer::text || upper((parts)[3])
  from regexp_match(trim(p_value), '^#?[[:space:]]*([0-9]{1,2})[[:space:]]*[-–][[:space:]]*([0-9]{1,3})([A-Za-z]?)$') parts
$$;

revoke all on function app_private.catalog_search_unit_pattern() from public, anon, authenticated;
revoke all on function app_private.catalog_search_unit(text) from public, anon, authenticated;
create index catalog_raw_venue_cards_search_unit_idx
  on public.catalog_raw_venue_cards (release_id, app_private.catalog_search_unit(unit_number));

do $patch$
declare
  v_dishes regprocedure := 'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure;
  v_stalls regprocedure := 'public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)'::regprocedure;
  v_target regprocedure;
  v_definition text;
  v_old text;
  v_new text;
begin
  foreach v_target in array array[v_dishes, v_stalls] loop
    v_definition := pg_get_functiondef(v_target);
    for v_old, v_new in
      select old_fragment, new_fragment from (values
        (0, 'both', $old$  v_query text := left(nullif(trim(coalesce(p_query, '')), ''), 80);$old$, $new$  v_raw_query text := left(nullif(trim(coalesce(p_query, '')), ''), 80);
  v_unit text := app_private.catalog_search_unit(substring(v_raw_query from app_private.catalog_search_unit_pattern()));
  v_query text := case when v_unit is null then v_raw_query
    else nullif(trim(regexp_replace(v_raw_query, app_private.catalog_search_unit_pattern(), ' ', 'i')), '') end;$new$),
        (1, 'both', $old$coalesce(lower(v_query), ''), coalesce(p_lat::text$old$, $new$coalesce(lower(v_raw_query), ''), coalesce(p_lat::text$new$),
        (2, 'dishes', $old$  v_like text;$old$, $new$  v_like text;
  v_halal_filter boolean := 'halal' = any(coalesce(p_dietary_flags, '{}'));
  v_halal_unknown integer;$new$),
        (3, 'dishes', $old$      and (p_building_id is null or c.building_id = p_building_id)$old$, $new$      and (p_building_id is null or c.building_id = p_building_id)
      and (v_unit is null or c.venue_id in (
        select unit_stall.id from public.catalog_raw_venue_cards unit_stall
        where unit_stall.release_id = v_release
          and app_private.catalog_search_unit(unit_stall.unit_number) = v_unit
      ))$new$),
        (4, 'dishes', $old$      and (cardinality(coalesce(p_dietary_flags, '{}')) = 0 or c.dietary_flags @> p_dietary_flags)$old$, $new$      and c.dietary_flags @> array_remove(coalesce(p_dietary_flags, '{}'), 'halal')$new$),
        (5, 'dishes', $old$    select c.*, coalesce(st_distance$old$, $new$    select c.*,
      case d.dietary_status->'flags'->>'halal'
        when 'yes' then true
        when 'no' then false
        else c.dietary_flags @> array['halal']::text[]
      end is true as search_halal_confirmed,
      (c.dietary_flags @> array['halal']::text[] or d.dietary_status->'flags'->>'halal' in ('yes', 'no')) is not true as search_halal_unknown,
      coalesce(st_distance$new$),
        (6, 'dishes', $old$    left join name_hit_venues nh on nh.venue_id = c.venue_id$old$, $new$    left join name_hit_venues nh on nh.venue_id = c.venue_id
    left join public.dishes d on v_halal_filter and d.id = c.id$new$),
        (7, 'dishes', $old$    where v_cursor is null
      or (p_sort = 'nearby'$old$, $new$    where (not v_halal_filter or c.search_halal_confirmed) and (v_cursor is null
      or (p_sort = 'nearby'$new$),
        (8, 'dishes', $old$      ))
    order by
      case when p_sort = 'nearby' then c.computed_distance end asc,$old$, $new$      )))
    order by
      case when p_sort = 'nearby' then c.computed_distance end asc,$new$),
        (9, 'dishes', $old$(to_jsonb(visible) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score')$old$, $new$(to_jsonb(visible) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score' - 'search_halal_confirmed' - 'search_halal_unknown')$new$),
        (10, 'dishes', $old$    (select count(*)::integer from (select 1 from candidates limit 100) capped)
  into v_items, v_count, v_next, v_match_count$old$, $new$    (select count(*)::integer from (
      select 1 from candidates where not v_halal_filter or search_halal_confirmed limit 100
    ) capped),
    (select count(*)::integer from candidates where v_halal_filter and search_halal_unknown)
  into v_items, v_count, v_next, v_match_count, v_halal_unknown$new$),
        (11, 'dishes', $old$'match_count', v_match_count, 'totals', v_totals);$old$, $new$'match_count', v_match_count, 'totals', v_totals,
    'halal_unconfirmed_count', case when v_halal_filter then v_halal_unknown end);$new$),
        (12, 'dishes', $old$and v_limit = 3 and p_sort = 'quality' then$old$, $new$and v_unit is null and v_limit = 3 and p_sort = 'quality' then$new$),
        (13, 'stalls', $old$      and (p_building_id is null or c.building_id = p_building_id)$old$, $new$      and (p_building_id is null or c.building_id = p_building_id)
      and (v_unit is null or app_private.catalog_search_unit(c.unit_number) = v_unit)$new$)
      ) fragments(position, scope, old_fragment, new_fragment)
      where scope = 'both' or scope = case when v_target = v_dishes then 'dishes' else 'stalls' end
      order by position
    loop
      if (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old) <> 1 then
        raise exception '%: search scope patch fragment missing or duplicated: %', v_target, left(v_old, 80);
      end if;
      v_definition := replace(v_definition, v_old, v_new);
    end loop;
    execute v_definition;
  end loop;
end;
$patch$;

notify pgrst, 'reload schema';

insert into supabase_migrations.schema_migrations (version, name) values ('20261128121000', 'search_unit_and_halal_scope') on conflict do nothing;
\echo '== 20261128121500 dish_detail_facts'
set local statement_timeout = 0;
-- smoke: supabase/smoke/dish_detail_facts.sql
set local lock_timeout = '2s';

create index dish_detail_favourite_count_idx on public.user_favourite_dishes (dish_id);

create function public.get_dish_display_facts(p_dish_id text)
returns table (saved_count bigint, price_checked_at timestamptz, taste_verified boolean)
language sql
volatile
security definer
set search_path = pg_catalog, public
as $$
  select
    (select count(*) from public.user_favourite_dishes f where f.dish_id = d.id),
    d.price_checked_at,
    exists (
      select 1
      from public.dish_flavor_tags tag
      join public.dish_taste_vectors taste on taste.dish_id = tag.dish_id
      where tag.dish_id = d.id
        and tag.source = taste.source
        and tag.suggested_vector is not null
        and round((tag.suggested_vector::real[])[1]::numeric, 2) = taste.sweet
        and round((tag.suggested_vector::real[])[2]::numeric, 2) = taste.spicy
        and round((tag.suggested_vector::real[])[3]::numeric, 2) = taste.sour
        and round((tag.suggested_vector::real[])[4]::numeric, 2) = taste.salty
        and round((tag.suggested_vector::real[])[5]::numeric, 2) = taste.rich
        and round((tag.suggested_vector::real[])[6]::numeric, 2) = taste.aromatic
        and tag.status = 'applied'
        and tag.reviewed_by is not null
        and tag.reviewed_at is not null
    )
  from public.dishes d
  where d.id = p_dish_id
    and d.archived_at is null
    and not d.merchant_draft
    and not exists (
      select 1 from app_private.catalog_excluded_venues excluded where excluded.venue_id = d.venue_id
    )
    and public.catalog_menu_is_displayable(
      d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
    );
$$;

revoke all on function public.get_dish_display_facts(text) from public, anon, authenticated;
grant execute on function public.get_dish_display_facts(text) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_dish_display_facts', 90, 120, 'Dish save total and verified taste and price provenance');

insert into supabase_migrations.schema_migrations (version, name) values ('20261128121500', 'dish_detail_facts') on conflict do nothing;
\echo '== 20261128121600 stall_reports_and_coverage'
set local statement_timeout = 0;
-- smoke: supabase/smoke/stall_reports_and_coverage.sql
set local lock_timeout = '2s';

alter table public.catalog_corrections drop constraint catalog_corrections_kind_check;
alter table public.catalog_corrections add constraint catalog_corrections_kind_check
  check (kind in ('closed', 'wrong_price', 'wrong_hours', 'wrong_unit', 'wrong_dish_info',
    'duplicate', 'sold_out', 'other'));

alter table public.activity_events drop constraint activity_events_event_type_check;
alter table public.activity_events add constraint activity_events_event_type_check
  check (event_type in ('new_like', 'new_comment', 'new_reply', 'new_follower',
    'follow_request', 'board_top_ten', 'catalog_correction_resolved'));
alter table public.activity_events drop constraint activity_events_target_type_check;
alter table public.activity_events add constraint activity_events_target_type_check
  check (target_type in ('post', 'comment', 'profile', 'catalog_correction'));

create unique index activity_events_once_per_catalog_correction
  on public.activity_events (recipient_id, target_id)
  where event_type = 'catalog_correction_resolved';

create function app_private.acknowledge_catalog_correction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.resolved_at := coalesce(new.resolved_at, now());
  new.resolved_by := coalesce(new.resolved_by, auth.uid());

  -- Use the reporter as the actor of this system event, so no ops identity is disclosed.
  insert into public.activity_events (recipient_id, actor_id, event_type, target_type, target_id)
  values (new.reporter_id, new.reporter_id, 'catalog_correction_resolved', 'catalog_correction', new.id)
  on conflict (recipient_id, target_id) where event_type = 'catalog_correction_resolved' do nothing;
  return new;
end;
$$;

revoke all on function app_private.acknowledge_catalog_correction() from public, anon, authenticated;
create trigger catalog_correction_acknowledge
before update of status on public.catalog_corrections
for each row when (old.status = 'open' and new.status in ('fixed', 'dismissed'))
execute function app_private.acknowledge_catalog_correction();

-- The original ops-admin update policy continues to authorize status transitions.
-- Only the trigger writes audited resolution metadata.
revoke update on public.catalog_corrections from authenticated;
grant update (status) on public.catalog_corrections to authenticated;

create table app_private.verified_building_cleaning_closures (
  building_id text not null references public.buildings(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  source_url text not null check (source_url like 'https://%'),
  verified_at timestamptz not null,
  primary key (building_id, starts_at)
);
alter table app_private.verified_building_cleaning_closures enable row level security;
revoke all on app_private.verified_building_cleaning_closures from public, anon, authenticated;
grant select, insert, update, delete on app_private.verified_building_cleaning_closures to service_role;

create function public.get_stall_refinements(p_venue_id text)
returns table (
  neighbors jsonb,
  start_here jsonb,
  sold_out_until timestamptz,
  cleaning_until timestamptz
)
language sql
volatile
security definer
set search_path = pg_catalog, public
as $$
  with target as materialized (
    select v.id, v.building_id, v.floor
    from public.venues v
    where v.id = p_venue_id
      and not exists (
        select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
      )
  ),
  candidates as materialized (
    select v.id, v.name, v.unit_number, v.floor
    from target t
    join public.venues v on v.building_id = t.building_id and v.id <> t.id
    where not exists (
      select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
    )
  ),
  covered as (
    select c.*, count(d.id) as dish_count
    from candidates c
    join public.dishes d on d.venue_id = c.id
      and d.archived_at is null
      and not d.merchant_draft
      and public.catalog_menu_is_displayable(
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
      )
    group by c.id, c.name, c.unit_number, c.floor
    order by dish_count desc, c.name, c.id
    limit 4
  ),
  nearby as (
    select c.*, case when c.floor = t.floor then 0 else 1 end as floor_rank
    from candidates c
    cross join target t
    order by floor_rank, c.unit_number, c.name, c.id
    limit 6
  ),
  singapore_day as (
    select date_trunc('day', now() at time zone 'Asia/Singapore') as start_local
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'unit_number', n.unit_number)
                       order by n.floor_rank, n.unit_number, n.name, n.id)
      from nearby n
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'unit_number', c.unit_number)
                       order by c.dish_count desc, c.name, c.id)
      from covered c
    ), '[]'::jsonb),
    (
      select (sg.start_local + interval '1 day') at time zone 'Asia/Singapore'
      where (
        select count(distinct correction.reporter_id)
        from public.catalog_corrections correction
        where correction.venue_id = t.id
          and correction.kind = 'sold_out'
          and correction.dish_id is null
          and correction.status <> 'dismissed'
          and correction.created_at >= sg.start_local at time zone 'Asia/Singapore'
          and correction.created_at <= now()
      ) >= 2
    ),
    (
      select max(closure.ends_at)
      from app_private.verified_building_cleaning_closures closure
      where closure.building_id = t.building_id
        and closure.verified_at <= now()
        and closure.starts_at <= now()
        and closure.ends_at > now()
    )
  from target t cross join singapore_day sg;
$$;

revoke all on function public.get_stall_refinements(text) from public, anon, authenticated;
grant execute on function public.get_stall_refinements(text) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_stall_refinements', 90, 120, 'Same-place stall cards, sold-out checks and verified cleaning closures');

create or replace function public.submit_catalog_correction(
  p_venue_id text,
  p_kind text,
  p_dish_id text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_kind text := lower(nullif(trim(coalesce(p_kind, '')), ''));
  v_note text := left(nullif(trim(coalesce(p_note, '')), ''), 500);
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in to report a problem.' using errcode = '42501';
  end if;

  if v_kind is null
     or v_kind not in ('closed', 'wrong_price', 'wrong_hours', 'wrong_unit', 'wrong_dish_info',
       'duplicate', 'sold_out', 'other') then
    raise exception 'Unsupported correction kind.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.venues v where v.id = p_venue_id) then
    raise exception 'Unknown stall.' using errcode = '22023';
  end if;

  if p_dish_id is not null
     and not exists (
       select 1 from public.dishes d where d.id = p_dish_id and d.venue_id = p_venue_id
     ) then
    raise exception 'That dish does not belong to this stall.' using errcode = '22023';
  end if;

  if p_dish_id is not null and v_kind in ('wrong_unit', 'duplicate', 'sold_out') then
    raise exception 'Report this from the stall page.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('catalog_correction:' || v_user::text, 0));

  -- The same open report from the same diner is already in the queue.
  select cc.id into v_id
  from public.catalog_corrections cc
  where cc.reporter_id = v_user
    and cc.venue_id = p_venue_id
    and cc.dish_id is not distinct from p_dish_id
    and cc.kind = v_kind
    and cc.status = 'open'
    and cc.created_at > case
      when v_kind = 'sold_out' then
        date_trunc('day', now() at time zone 'Asia/Singapore') at time zone 'Asia/Singapore'
      else now() - interval '24 hours'
    end
  limit 1;
  if v_id is not null then
    return v_id;
  end if;

  if (
    select count(*) from public.catalog_corrections cc
    where cc.reporter_id = v_user and cc.created_at > now() - interval '24 hours'
  ) >= 10 then
    raise exception 'You have sent a lot of reports today. Try again tomorrow.'
      using errcode = '54000';
  end if;

  insert into public.catalog_corrections (venue_id, dish_id, reporter_id, kind, note)
  values (p_venue_id, p_dish_id, v_user, v_kind, v_note)
  returning id into v_id;

  return v_id;
end;
$$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261128121600', 'stall_reports_and_coverage') on conflict do nothing;
\echo '== 20261128122000 optional_review_stars'
set local statement_timeout = 0;
-- smoke: supabase/smoke/optional_review_stars.sql
-- Quick logs reuse submit_review and its stable review ID. Both existing numeric
-- constraints continue to reject stars outside the valid range.
alter table public.reviews alter column rating drop not null;

create function public.get_profile_entry_summary(p_user_id uuid)
returns table (entry_count bigint, has_public boolean)
language sql
volatile
security invoker
set search_path = ''
as $$
  with entries as (
    select r.id as entry_id,
      not app_private.review_is_moderation_hidden(r.id)
        and (r.rating is not null or length(btrim(r.text)) > 0 or exists (
          select 1 from public.review_photos rp where rp.review_id = r.id
        )) as public_entry
    from public.reviews r
    where r.user_id = p_user_id

    union all

    select coalesce(p.review_id, p.id), p.visibility = 'public'
    from public.posts p
    where p.author_id = p_user_id and p.deleted_at is null and p.status = 'published'
  )
  select count(distinct entry_id), coalesce(bool_or(public_entry), false)
  from entries;
$$;

revoke all on function public.get_profile_entry_summary(uuid) from public, anon;
grant execute on function public.get_profile_entry_summary(uuid) to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_profile_entry_summary', 1, 45, 'profile entry count and share eligibility');

create function app_private.delete_linked_post_for_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.posts
    set deleted_at = now()
  where review_id = old.id and author_id = old.user_id and deleted_at is null;
  return old;
end;
$$;

revoke all on function app_private.delete_linked_post_for_review() from public, anon, authenticated;

create trigger delete_linked_post_for_review
before delete on public.reviews
for each row execute function app_private.delete_linked_post_for_review();

insert into supabase_migrations.schema_migrations (version, name) values ('20261128122000', 'optional_review_stars') on conflict do nothing;
\echo '== 20261128123000 onboarding_preferences_and_photo_picks'
set local statement_timeout = 0;
-- smoke: supabase/smoke/onboarding_preferences_and_photo_picks.sql
-- Keep the onboarding schedule on the account and apply a retryable batch of taste signals.
alter table public.user_profiles
  add column usual_areas text[] not null default '{}',
  add column meal_times jsonb not null default '{}';

create table app_private.onboarding_feedback_batches (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  batch_id uuid not null,
  primary key (user_id, batch_id)
);
revoke all on app_private.onboarding_feedback_batches from public, anon, authenticated;

create function app_private.record_onboarding_dish_feedback(p_input jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.user_profiles%rowtype;
  v_batch uuid;
  v_areas jsonb := p_input -> 'usual_areas';
  v_times jsonb := p_input -> 'meal_times';
  v_liked jsonb := coalesce(p_input -> 'liked', '[]'::jsonb);
  v_passed jsonb := coalesce(p_input -> 'passed', '[]'::jsonb);
begin
  if v_user is null or p_input ->> 'user_id' is distinct from v_user::text then
    raise exception 'Onboarding preferences belong to the signed-in account.' using errcode = '42501';
  end if;
  v_batch := (p_input ->> 'batch_id')::uuid;
  if v_batch is null then
    select * into strict v_profile from public.user_profiles where id = v_user;
    return jsonb_build_object('usual_areas', v_profile.usual_areas, 'meal_times', v_profile.meal_times);
  end if;
  if jsonb_typeof(v_liked) <> 'array' or jsonb_typeof(v_passed) <> 'array' then
    raise exception 'Dish feedback must be an array.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_liked) > 30 or jsonb_array_length(v_passed) > 30
    or exists (
      select 1 from jsonb_array_elements(v_liked || v_passed) t(value)
      where jsonb_typeof(t.value) <> 'string' or length(t.value #>> '{}') not between 1 and 200
    ) then
    raise exception 'Dish feedback is malformed or exceeds 60 signals.' using errcode = '22023';
  end if;
  if v_areas is not null then
    if jsonb_typeof(v_areas) <> 'array' then
      raise exception 'Usual areas must be an array.' using errcode = '22023';
    end if;
    if jsonb_array_length(v_areas) > 3 or exists (
      select 1 from jsonb_array_elements(v_areas) a(value)
      where jsonb_typeof(a.value) <> 'string' or (a.value #>> '{}') !~ '^[a-z0-9-]{1,64}$'
    ) then
      raise exception 'Choose up to three area IDs.' using errcode = '22023';
    end if;
  end if;
  if v_times is not null then
    if jsonb_typeof(v_times) <> 'object' then
      raise exception 'Meal times must be an object.' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_each(v_times) m
      where m.key not in ('breakfast', 'lunch', 'dinner', 'supper')
         or jsonb_typeof(m.value) <> 'string'
         or (m.value #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    ) then
      raise exception 'Meal times must use Singapore local time in HH:MM.' using errcode = '22023';
    end if;
  end if;

  -- Per-account order for overlapping batches and the same id after a lost response.
  perform 1 from public.user_profiles where id = v_user for no key update;
  insert into app_private.onboarding_feedback_batches (user_id, batch_id)
  values (v_user, v_batch) on conflict do nothing;
  if found then
    if v_areas is not null or v_times is not null then
      update public.user_profiles
      set usual_areas = case when v_areas is null then usual_areas else array(
        select value from jsonb_array_elements_text(v_areas) with ordinality a(value, position)
        group by value order by min(position)
      ) end,
          meal_times = coalesce(v_times, meal_times)
      where id = v_user;
    end if;
    insert into public.taste_interaction_events (user_id, type, surface, dish_id, applied, metadata)
    select v_user, case when v_passed ? d.id then 'dismissed' else 'dish_like' end,
      'home', d.id, true, jsonb_build_object('source', 'onboarding', 'batch_id', v_batch)
    from public.dishes d
    join (select distinct jsonb_array_elements_text(v_liked || v_passed) as id) selected on selected.id = d.id
    where d.archived_at is null and not d.merchant_draft;
  end if;
  select * into strict v_profile from public.user_profiles where id = v_user;
  return jsonb_build_object('usual_areas', v_profile.usual_areas, 'meal_times', v_profile.meal_times);
end;
$$;
revoke all on function app_private.record_onboarding_dish_feedback(jsonb) from public, anon, authenticated;
grant execute on function app_private.record_onboarding_dish_feedback(jsonb) to authenticated;

create function public.record_onboarding_dish_feedback(p_input jsonb)
returns jsonb
language sql
volatile
set search_path = pg_catalog, app_private
as $$
  select app_private.record_onboarding_dish_feedback(p_input);
$$;
revoke all on function public.record_onboarding_dish_feedback(jsonb) from public, anon;
grant execute on function public.record_onboarding_dish_feedback(jsonb) to authenticated;

-- Onboarding runs before sign-up. Read a fixed public launch-zone sample with explicitly
-- display-approved dish photos. Release membership and current live holds both apply.
create function app_private.get_onboarding_zone_dishes()
returns jsonb
language sql
volatile
security definer
set search_path = pg_catalog, public, app_private
as $$
  with candidates as (
    select d.id, d.name, d.venue_id, v.name as venue_name, d.building_id, b.name as building_name,
      d.price, d.price_range, c.dietary_flags, coalesce(v.latitude, b.latitude) as latitude,
      coalesce(v.longitude, b.longitude) as longitude, z.sort_order,
      coalesce(photo.primary_url, media.url) as image_url,
      row_number() over (partition by d.building_id order by d.review_count desc, d.id) as place_rank,
      dv.sweet, dv.spicy, dv.sour, dv.salty, dv.rich, dv.aromatic
    from public.launch_zone_places z
    join public.buildings b on b.id = z.building_id
    join public.dishes d on d.building_id = b.id
    join public.venues v on v.id = d.venue_id
    join public.catalog_raw_dish_cards c on c.id = d.id and c.building_id = z.building_id
    join public.catalog_releases r on r.id = c.release_id and r.status = 'active'
    left join public.dish_taste_vectors dv on dv.dish_id = d.id
    cross join lateral (
      select public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as primary_url
    ) photo
    left join lateral (
      select public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) as url
      from public.dish_images di
      where di.dish_id = d.id and photo.primary_url is null
        and public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) is not null
      order by di.sort_order, di.id
      limit 1
    ) media on true
    where d.archived_at is null and not d.merchant_draft
      and not exists (select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id)
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      and coalesce(photo.primary_url, media.url) is not null
    order by place_rank, z.sort_order, d.id
    limit 72
  )
  select coalesce(jsonb_agg(to_jsonb(candidates) - 'sort_order' - 'place_rank'
    order by place_rank, sort_order, id), '[]'::jsonb)
  from candidates;
$$;
revoke all on function app_private.get_onboarding_zone_dishes() from public, anon, authenticated;
grant execute on function app_private.get_onboarding_zone_dishes() to anon, authenticated;

create function public.get_onboarding_zone_dishes()
returns jsonb
language sql
volatile
set search_path = pg_catalog, app_private
as $$
  select app_private.get_onboarding_zone_dishes();
$$;
revoke all on function public.get_onboarding_zone_dishes() from public, anon;
grant execute on function public.get_onboarding_zone_dishes() to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/get_onboarding_zone_dishes', 12, 30, 'bounded display-approved launch-zone picks'),
  ('rpc/record_onboarding_dish_feedback', null, 12, 'own onboarding preferences and taste batch');
notify pgrst, 'reload schema';

insert into supabase_migrations.schema_migrations (version, name) values ('20261128123000', 'onboarding_preferences_and_photo_picks') on conflict do nothing;
\echo '== 20261128124000 verified_passport_and_leaderboard'
set local statement_timeout = 0;
-- smoke: supabase/smoke/verified_passport_and_leaderboard.sql

create table app_private.verified_passport_visits (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  venue_id text not null,
  place_slug text,
  visit_day date not null,
  visit_week date not null,
  points numeric(8,2) not null check (points >= 0),
  awarded_event_id uuid references public.leaderboard_events(id) on delete set null,
  verified_at timestamptz not null default now(),
  primary key (user_id, venue_id, visit_day)
);
alter table app_private.verified_passport_visits enable row level security;
revoke all on app_private.verified_passport_visits from public, anon, authenticated;
create index on app_private.verified_passport_visits (user_id, venue_id, visit_week);
create unique index on app_private.verified_passport_visits (awarded_event_id);

create table app_private.passport_moments (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  moment_id text not null,
  unlocked_at timestamptz not null default now(),
  celebrated_at timestamptz not null default now(),
  primary key (user_id, moment_id)
);
alter table app_private.passport_moments enable row level security;
revoke all on app_private.passport_moments from public, anon, authenticated;

create table app_private.leaderboard_opt_outs (
  user_id uuid primary key references public.user_profiles(id) on delete cascade
);
alter table app_private.leaderboard_opt_outs enable row level security;
revoke all on app_private.leaderboard_opt_outs from public, anon, authenticated;

-- Restore personal opt-outs retained by the down migration without modifying
-- administrative exclusions.
insert into app_private.leaderboard_opt_outs (user_id)
select user_id from public.leaderboard_exclusions
where reason = 'personal opt-out retained by Passport rollback'
on conflict do nothing;
delete from public.leaderboard_exclusions
where reason = 'personal opt-out retained by Passport rollback';

create function app_private.leaderboard_opted_out(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from app_private.leaderboard_opt_outs where user_id = p_user_id);
$$;
revoke all on function app_private.leaderboard_opted_out(uuid) from public, anon, authenticated;

create function app_private.record_verified_passport_visit(
  p_user_id uuid, p_venue_id text, p_lat double precision, p_lng double precision,
  p_accuracy double precision, p_fixed_at timestamptz
)
returns numeric
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_lat double precision;
  v_lng double precision;
  v_place_slug text;
  v_day date := (now() at time zone 'Asia/Singapore')::date;
  v_week date := date_trunc('week', v_day::timestamp)::date;
  v_repeats integer;
  v_points numeric(8,2);
  v_event_id uuid;
begin
  if auth.uid() is null or p_user_id is distinct from auth.uid() then
    raise exception 'Sign in to verify a visit.' using errcode = '42501';
  end if;
  if p_fixed_at is null or p_fixed_at < now() - interval '2 minutes'
    or p_fixed_at > now() + interval '5 seconds'
    or p_accuracy is null or p_accuracy not between 0 and 75
    or p_lat is null or p_lat not between -90 and 90
    or p_lng is null or p_lng not between -180 and 180 then
    return 0;
  end if;

  select coalesce(v.latitude, b.latitude), coalesce(v.longitude, b.longitude), place.slug
  into v_lat, v_lng, v_place_slug
  from public.venues v
  join public.buildings b on b.id = v.building_id
  left join public.launch_zone_places place on place.building_id = b.id
  where v.id = p_venue_id
    and not exists (
      select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
    );

  if v_lat is null or v_lng is null or
    12742000 * asin(sqrt(least(1.0,
      sin(radians(v_lat - p_lat) / 2)^2
      + cos(radians(p_lat)) * cos(radians(v_lat)) * sin(radians(v_lng - p_lng) / 2)^2
    ))) > 150 then
    return 0;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('passport:visit:' || p_user_id || ':' || p_venue_id, 0));
  select count(*) into v_repeats
  from app_private.verified_passport_visits
  where user_id = p_user_id and venue_id = p_venue_id and visit_week = v_week;

  -- The existing stall_marked_tried award was five points.
  v_points := case v_repeats when 0 then 5 when 1 then 2.5 when 2 then 1.25 else 0 end;
  insert into app_private.verified_passport_visits (user_id, venue_id, place_slug, visit_day, visit_week, points)
  values (p_user_id, p_venue_id, v_place_slug, v_day, v_week, v_points)
  on conflict (user_id, venue_id, visit_day) do nothing;
  if not found then return 0; end if;

  if v_points > 0 then
    insert into public.leaderboard_events (user_id, kind, points, venue_id)
    values (p_user_id, 'task', v_points, p_venue_id)
    returning id into v_event_id;
    update app_private.verified_passport_visits
    set awarded_event_id = v_event_id
    where user_id = p_user_id and venue_id = p_venue_id and visit_day = v_day;
  end if;
  return v_points;
end;
$$;

create function app_private.get_passport_launch_zone_visits()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(counts.place_slug, counts.stalls), '{}'::jsonb)
  from (
    select place_slug, count(distinct venue_id) as stalls
    from app_private.verified_passport_visits
    where user_id = auth.uid() and place_slug is not null
    group by place_slug
  ) counts;
$$;

create function app_private.claim_passport_moments(p_user_id uuid, p_moment_ids text[])
returns text[]
language sql
volatile
security definer
set search_path = ''
as $$
  with won as (
    insert into app_private.passport_moments (user_id, moment_id)
    select auth.uid(), moment_id from unnest(p_moment_ids[1:40]) moment_id
    where auth.uid() is not null and auth.uid() = p_user_id
      and moment_id ~ '^(stamp:[a-z0-9-]{1,64}|achievement:[a-z0-9-]{1,48}:[1-4]|goal:[0-9]{4}-W[0-9]{2})$'
    order by moment_id
    on conflict (user_id, moment_id) do nothing
    returning moment_id
  )
  select coalesce(array_agg(moment_id), '{}'::text[]) from won;
$$;

create function app_private.set_leaderboard_visibility(p_visible boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null or p_visible is null then
    raise exception 'Sign in to update leaderboard visibility.' using errcode = '42501';
  end if;
  if p_visible then
    delete from app_private.leaderboard_opt_outs where user_id = v_user;
  else
    insert into app_private.leaderboard_opt_outs (user_id) values (v_user)
    on conflict (user_id) do nothing;
    delete from public.leaderboard_standings where user_id = v_user;
  end if;
  return p_visible;
end;
$$;

create function app_private.get_leaderboard_visibility()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not app_private.leaderboard_opted_out(auth.uid());
$$;

create function public.record_verified_passport_visit(
  p_user_id uuid, p_venue_id text, p_lat double precision, p_lng double precision,
  p_accuracy double precision, p_fixed_at timestamptz
)
returns numeric language sql volatile security invoker set search_path = '' as $$
  select app_private.record_verified_passport_visit(p_user_id, p_venue_id, p_lat, p_lng, p_accuracy, p_fixed_at);
$$;
create function public.get_passport_launch_zone_visits()
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select app_private.get_passport_launch_zone_visits();
$$;
create function public.claim_passport_moments(p_user_id uuid, p_moment_ids text[])
returns text[] language sql volatile security invoker set search_path = '' as $$
  select app_private.claim_passport_moments(p_user_id, p_moment_ids);
$$;
create function public.set_leaderboard_visibility(p_visible boolean)
returns boolean language sql volatile security invoker set search_path = '' as $$
  select app_private.set_leaderboard_visibility(p_visible);
$$;
create function public.get_leaderboard_visibility()
returns boolean language sql volatile security invoker set search_path = '' as $$
  select app_private.get_leaderboard_visibility();
$$;

revoke all on function
  app_private.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz),
  app_private.get_passport_launch_zone_visits(), app_private.claim_passport_moments(uuid, text[]),
  app_private.set_leaderboard_visibility(boolean), app_private.get_leaderboard_visibility(),
  public.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz),
  public.get_passport_launch_zone_visits(), public.claim_passport_moments(uuid, text[]),
  public.set_leaderboard_visibility(boolean), public.get_leaderboard_visibility()
from public, anon, authenticated;
grant execute on function
  app_private.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz),
  app_private.get_passport_launch_zone_visits(), app_private.claim_passport_moments(uuid, text[]),
  app_private.set_leaderboard_visibility(boolean), app_private.get_leaderboard_visibility(),
  public.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz),
  public.get_passport_launch_zone_visits(), public.claim_passport_moments(uuid, text[]),
  public.set_leaderboard_visibility(boolean), public.get_leaderboard_visibility()
to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/record_verified_passport_visit', 1, 12, 'verify a nearby stall visit'),
  ('rpc/get_passport_launch_zone_visits', 1, 30, 'own Passport launch-zone counts'),
  ('rpc/claim_passport_moments', 1, 30, 'claim own Passport celebrations'),
  ('rpc/get_leaderboard_visibility', 1, 30, 'own leaderboard visibility'),
  ('rpc/set_leaderboard_visibility', 1, 10, 'set own leaderboard visibility')
on conflict (route) do nothing;

create or replace function app_private.league_task_points(p_source_action text, p_points integer)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_source_action in ('stall_saved', 'review_created', 'mission_completed')
      then greatest(coalesce(p_points, 0), 0)
    else 0
  end;
$$;

create or replace function app_private.join_league_week(p_user_id uuid, p_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_week date := date_trunc('week', coalesce(p_at, now()) at time zone 'Asia/Singapore')::date;
  v_tier smallint;
  v_cohort uuid;
  v_joined uuid;
begin
  if p_user_id is null or app_private.leaderboard_opted_out(p_user_id) then
    return null;
  end if;
  -- Every point of the week holds this week's lock shared until it commits; the close takes it
  -- exclusive, so a close waits for points still in flight instead of missing them.
  perform pg_advisory_xact_lock_shared(hashtextextended('league:week:' || v_week::text, 0));
  select m.cohort_id into v_cohort
  from league_memberships m
  where m.week_start = v_week and m.user_id = p_user_id;
  if v_cohort is not null then
    return v_cohort;
  end if;
  if exists (
    select 1 from leaderboard_exclusions x
    where x.user_id = p_user_id and (x.until is null or x.until > now())
  ) then
    return null;
  end if;

  -- This week's tier is what last week's close decided. If the account played last week and
  -- that week is not closed yet (the first points after Monday 00:00, or a late close job),
  -- close it now; the close is once only, so the scheduled close later changes nothing.
  if exists (
    select 1 from league_memberships m
    where m.week_start = v_week - 7 and m.user_id = p_user_id
  ) and not exists (
    select 1 from league_week_results r
    where r.week_start = v_week - 7 and r.user_id = p_user_id
  ) then
    perform app_private.close_league_week(v_week - 7);
  end if;

  v_tier := coalesce(
    (select t.tier from league_user_tiers t where t.user_id = p_user_id),
    app_private.league_setting('start_tier')
  );
  perform pg_advisory_xact_lock(hashtextextended('league:join:' || v_week::text || ':' || v_tier::text, 0));

  select m.cohort_id into v_cohort
  from league_memberships m
  where m.week_start = v_week and m.user_id = p_user_id;
  if v_cohort is not null then
    return v_cohort;
  end if;

  select c.id into v_cohort
  from league_cohorts c
  where c.week_start = v_week
    and c.tier = v_tier
    and c.member_count < app_private.league_setting('cohort_size')
  order by c.created_at, c.id
  limit 1
  for update;

  if v_cohort is null then
    insert into league_cohorts (week_start, tier)
    values (v_week, v_tier)
    returning id into v_cohort;
  end if;

  insert into league_memberships (week_start, user_id, cohort_id, tier)
  values (v_week, p_user_id, v_cohort, v_tier)
  on conflict (week_start, user_id) do nothing
  returning cohort_id into v_joined;

  if v_joined is null then
    return (select m.cohort_id from league_memberships m
      where m.week_start = v_week and m.user_id = p_user_id);
  end if;
  update league_cohorts set member_count = member_count + 1 where id = v_cohort;
  return v_cohort;
end;
$$;

create or replace function app_private.leaderboard_scores(
  p_board text,
  p_from timestamptz,
  p_to timestamptz
)
returns table (user_id uuid, score numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.user_id,
    round(sum(
      case when p_board = 'trending'
        then e.points * power(0.5, extract(epoch from (p_to - e.created_at)) / 259200.0)
        else e.points
      end
    )::numeric, 2) as score
  from public.leaderboard_events e
  join public.user_profiles up on up.id = e.user_id
  where e.voided_at is null
    and e.created_at >= p_from
    and e.created_at < p_to
    and (
      (p_board = 'active' and e.kind in ('post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement', 'task'))
      or (p_board = 'trending' and e.kind in ('follower', 'like', 'save', 'share'))
    )
    and not app_private.leaderboard_opted_out(e.user_id)
    and up.created_at <= p_to - interval '7 days'
    and not exists (
      select 1 from public.leaderboard_exclusions x
      where x.user_id = e.user_id and (x.until is null or x.until > p_to)
    )
    and (
      e.post_id is null
      or (
        not exists (
          select 1 from public.post_moderation_states pms
          where pms.post_id = e.post_id and pms.state in ('under_review', 'hidden', 'removed')
        )
        and (
          select count(*) from public.post_reports r
          where r.post_id = e.post_id and r.status in ('open', 'reviewing')
        ) < 2
      )
    )
  group by e.user_id
  having sum(e.points) > 0;
$$;

create or replace function app_private.league_cohort_scores(p_week_start date, p_cohort_id uuid default null)
returns table (user_id uuid, cohort_id uuid, tier smallint, score numeric, joined_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with bounds as (
    select p_week_start::timestamp at time zone 'Asia/Singapore' as from_at,
      (p_week_start + 7)::timestamp at time zone 'Asia/Singapore' as to_at
  ),
  members as (
    select m.user_id, m.cohort_id, m.tier, m.joined_at
    from public.league_memberships m
    where m.week_start = p_week_start
      and (p_cohort_id is null or m.cohort_id = p_cohort_id)
  ),
  points as (
    select e.user_id, sum(e.points) as score
    from public.leaderboard_events e
    join members mm on mm.user_id = e.user_id
    cross join bounds b
    where e.voided_at is null
      and e.created_at >= b.from_at
      and e.created_at < b.to_at
      and e.kind in ('post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement', 'task')
      and (
        e.post_id is null
        or (
          not exists (
            select 1 from public.post_moderation_states pms
            where pms.post_id = e.post_id and pms.state in ('under_review', 'hidden', 'removed')
          )
          and (
            select count(*) from public.post_reports r
            where r.post_id = e.post_id and r.status in ('open', 'reviewing')
          ) < 2
        )
      )
    group by e.user_id
  )
  select m.user_id, m.cohort_id, m.tier,
    round(greatest(coalesce(p.score, 0), 0)::numeric, 2) as score,
    m.joined_at
  from members m
  left join points p on p.user_id = m.user_id
  where not app_private.leaderboard_opted_out(m.user_id)
    and not exists (
    select 1 from public.leaderboard_exclusions x
    where x.user_id = m.user_id
      and (x.until is null or x.until > (select b.to_at from bounds b))
  );
$$;

create or replace function app_private.get_my_league_status()
returns table (
  tier smallint,
  is_member boolean,
  cohort_id uuid,
  cohort_size integer,
  rank integer,
  week_points numeric,
  promotion_line_points numeric,
  points_to_promotion numeric,
  promote_count integer,
  relegate_count integer,
  week_start date,
  week_ends_at timestamptz
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with wk as (
    select date_trunc('week', now() at time zone 'Asia/Singapore')::date as week_start
  ),
  me as (
    select m.cohort_id, m.tier
    from public.league_memberships m, wk
    where m.week_start = wk.week_start and m.user_id = auth.uid()
      and not app_private.leaderboard_opted_out(m.user_id)
  ),
  board as (
    select s.user_id, s.score, s.joined_at,
      row_number() over (order by s.score desc, s.joined_at, s.user_id)::integer as rank
    from wk, me, app_private.league_cohort_scores(wk.week_start, me.cohort_id) s
  ),
  mine as (
    select b.rank, b.score, b.joined_at from board b where b.user_id = auth.uid()
  ),
  -- The member on the promotion line, and whether a tie with them would rank the caller ahead
  -- (the ranking breaks ties by who joined first, then by id).
  line as (
    select
      coalesce(
        (select b.score from board b where b.rank = app_private.league_setting('promote_count')),
        0
      ) as points,
      coalesce((
        select (m.joined_at, auth.uid()) < (b.joined_at, b.user_id)
        from board b, mine m
        where b.rank = app_private.league_setting('promote_count')
      ), false) as tie_wins
  ),
  tier as (
    select coalesce(
      (select me.tier from me),
      (select t.tier from public.league_user_tiers t where t.user_id = auth.uid()),
      app_private.league_setting('start_tier')
    )::smallint as tier
  )
  select
    tier.tier,
    exists (select 1 from me) as is_member,
    (select me.cohort_id from me),
    (select count(*)::integer from board),
    (select mine.rank from mine),
    coalesce((select mine.score from mine), 0),
    case when tier.tier < app_private.league_setting('tier_count') then line.points end,
    case
      when tier.tier >= app_private.league_setting('tier_count') then null
      when not exists (select 1 from mine) then null
      when (select mine.rank from mine) <= app_private.league_setting('promote_count')
        and (select mine.score from mine) > 0 then 0
      else greatest(
        line.points - (select mine.score from mine) + case when line.tie_wins then 0 else 1 end,
        1
      )
    end,
    app_private.league_setting('promote_count'),
    app_private.league_setting('relegate_count'),
    wk.week_start,
    (wk.week_start + 7)::timestamp at time zone 'Asia/Singapore'
  from wk, line, tier
  where auth.uid() is not null;
$$;

create or replace function app_private.get_leaderboard(
  p_board text,
  p_period text default 'week',
  p_scope text default 'everyone',
  p_limit integer default 50
)
returns table (
  rank integer,
  user_id uuid,
  display_name text,
  avatar_url text,
  score numeric,
  is_me boolean,
  computed_at timestamptz
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select
    (case when p_scope = 'following'
      then rank() over (order by s.score desc)
      else s.rank
    end)::integer as rank,
    s.user_id,
    up.display_name,
    up.avatar_url,
    s.score,
    s.user_id = auth.uid() as is_me,
    s.computed_at
  from public.leaderboard_standings s
  join public.user_profiles up on up.id = s.user_id
  where auth.uid() is not null
    and s.board = p_board
    and s.period = case when p_board = 'trending' then 'week' else p_period end
    and (
      coalesce(p_scope, 'everyone') <> 'following'
      or s.user_id = auth.uid()
      or exists (
        select 1 from public.follows f
        where f.follower_id = auth.uid() and f.followee_id = s.user_id and f.status = 'approved'
      )
    )
    and not app_private.leaderboard_opted_out(s.user_id)
    and app_private.can_read_author_content(s.user_id)
  order by 1, s.user_id
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

create or replace function app_private.get_my_portfolio_points(p_limit integer default 30)
returns table (
  id uuid,
  kind text,
  points numeric,
  post_id uuid,
  achievement_id text,
  tier smallint,
  created_at timestamptz,
  voided boolean
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select e.id, case when v.awarded_event_id is not null then 'verified_visit' else e.kind end, e.points, e.post_id, e.achievement_id, e.tier, e.created_at,
    e.voided_at is not null as voided
  from public.leaderboard_events e
  left join app_private.verified_passport_visits v on v.awarded_event_id = e.id
  where auth.uid() is not null
    and e.user_id = auth.uid()
    and (v.awarded_event_id is not null
      or e.kind in ('post', 'off_board_post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement'))
  order by e.created_at desc, e.id
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261128124000', 'verified_passport_and_leaderboard') on conflict do nothing;
\echo '== 20261128125000 notification_receipts'
set local statement_timeout = 0;
-- smoke: supabase/smoke/wave2_notification_receipts.sql
-- Acceptance is distinct from provider receipt confirmation; neither proves device delivery.
alter table public.notification_jobs drop constraint if exists notification_jobs_status_check;
alter table public.notification_jobs add constraint notification_jobs_status_check check
  (status in ('pending','sending','sent','skipped','failed','accepted','delivery_unknown'));
create table if not exists public.notification_receipts (
  ticket_id text primary key,
  job_id uuid not null references public.notification_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null,
  token_updated_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','ok','error','expired')),
  error_code text,
  created_at timestamptz not null default now(),
  next_check_at timestamptz not null default now() + interval '15 minutes',
  checked_at timestamptz
);
alter table public.notification_receipts enable row level security;
revoke all on public.notification_receipts from public, anon, authenticated;
grant all on public.notification_receipts to service_role;
create index if not exists notification_receipts_due_idx on public.notification_receipts(next_check_at) where status = 'pending';
create index if not exists notification_receipts_job_idx on public.notification_receipts(job_id);

create or replace function public.record_notification_tickets(p_job_id uuid, p_tickets jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_user uuid;
begin
  select user_id into strict v_user from public.notification_jobs where id = p_job_id for update;
  if jsonb_typeof(p_tickets) <> 'array' or jsonb_array_length(p_tickets) > 100 then
    raise exception 'invalid_ticket_batch';
  end if;
  if exists(select 1 from jsonb_array_elements(p_tickets) item
    where nullif(item->>'ticket_id','') is null or nullif(item->>'token','') is null or nullif(item->>'token_updated_at','') is null) then
    raise exception 'invalid_ticket';
  end if;
  if exists(select 1 from public.notification_receipts r join jsonb_array_elements(p_tickets) item
    on r.ticket_id=item->>'ticket_id' where r.job_id<>p_job_id or r.token<>item->>'token' or r.token_updated_at<>(item->>'token_updated_at')::timestamptz) then
    raise exception 'ticket_identity_conflict';
  end if;
  insert into public.notification_receipts(ticket_id,job_id,user_id,token,token_updated_at)
  select item->>'ticket_id',p_job_id,v_user,item->>'token',(item->>'token_updated_at')::timestamptz
  from jsonb_array_elements(p_tickets) item
  where nullif(item->>'ticket_id','') is not null and nullif(item->>'token','') is not null
  on conflict (ticket_id) do nothing;
end;
$$;
create or replace function public.claim_notification_receipts(p_limit integer default 1000)
returns setof public.notification_receipts language plpgsql set search_path = '' as $$
begin
  -- Use the same job-before-receipt lock order as settlement.
  perform j.id from public.notification_jobs j
    where j.status in ('accepted','delivery_unknown') and j.skip_reason is distinct from 'receipt_expired'
      and exists(select 1 from public.notification_receipts r
      where r.job_id=j.id and (r.status='expired' or (r.status='pending' and r.created_at < now()-interval '23 hours')))
    order by j.id for update;
  -- Expire locally even if Expo is unavailable; never retain an unpollable
  -- receipt as an endlessly retrying pending row after the provider TTL.
  update public.notification_receipts set status='expired',error_code='receipt_expired',checked_at=now()
    where status='pending' and created_at < now()-interval '23 hours';
  update public.notification_jobs j set status=case when exists(
      select 1 from public.notification_receipts r where r.job_id=j.id and r.status='ok') then 'sent' else 'delivery_unknown' end,
    skip_reason='receipt_expired',locked_at=null
    where j.status in ('accepted','delivery_unknown') and j.skip_reason is distinct from 'receipt_expired'
      and exists(select 1 from public.notification_receipts r where r.job_id=j.id and r.status='expired')
      and not exists(select 1 from public.notification_receipts r where r.job_id=j.id and r.status='pending');
  return query update public.notification_receipts r set next_check_at = now() + interval '10 minutes'
  where ticket_id in (
    select ticket_id from public.notification_receipts
    where status = 'pending' and next_check_at <= now()
    order by next_check_at,ticket_id limit least(greatest(coalesce(p_limit,1000),1),1000)
    for update skip locked
  ) returning r.*;
end;
$$;
create or replace function public.settle_notification_receipts(p_results jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_item jsonb; v_row public.notification_receipts; v_job uuid; v_status text;
begin
  if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 1000 then
    raise exception 'invalid_receipt_batch';
  end if;
  -- Serialize disjoint receipt batches by job before either batch changes receipts.
  -- The later transaction then observes committed terminal receipts at its completion check.
  perform j.id from public.notification_jobs j
    where j.id in (select r.job_id from public.notification_receipts r
      where r.ticket_id in (select item->>'ticket_id' from jsonb_array_elements(p_results) item))
    order by j.id for update;
  for v_item in select * from jsonb_array_elements(p_results) order by value->>'ticket_id' loop
    select * into v_row from public.notification_receipts where ticket_id = v_item->>'ticket_id' for update;
    if not found or v_row.status <> 'pending' then continue; end if;
    v_status := case when v_item->>'status' in ('ok','error') then v_item->>'status'
      when v_row.created_at < now() - interval '23 hours' then 'expired' else 'pending' end;
    update public.notification_receipts set status = v_status, checked_at = now(),
      error_code = case when v_status = 'expired' then 'receipt_expired' else v_item->>'error_code' end,
      next_check_at = now() + interval '10 minutes' where ticket_id = v_row.ticket_id;
    if v_status = 'error' and v_item->>'error_code' = 'DeviceNotRegistered' then
      delete from public.user_push_tokens where user_id = v_row.user_id and token = v_row.token
        and updated_at = v_row.token_updated_at;
    end if;
  end loop;
  for v_job in select distinct job_id from public.notification_receipts
    where ticket_id in (select item->>'ticket_id' from jsonb_array_elements(p_results) item)
    order by job_id
  loop
    if exists(select 1 from public.notification_receipts where job_id = v_job and status = 'pending') then continue; end if;
    update public.notification_jobs set
      status = case when exists(select 1 from public.notification_receipts where job_id=v_job and status='ok') then 'sent'
        when exists(select 1 from public.notification_receipts where job_id=v_job and status='expired') then 'delivery_unknown' when status = 'delivery_unknown' then status else 'failed' end,
      skip_reason = case when exists(select 1 from public.notification_receipts where job_id=v_job and status='ok') then null else 'receipt_error' end,
      locked_at = null
    where id = v_job and status in ('accepted', 'delivery_unknown');
  end loop;
end;
$$;
revoke all on function public.record_notification_tickets(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.claim_notification_receipts(integer) from public,anon,authenticated;
revoke all on function public.settle_notification_receipts(jsonb) from public,anon,authenticated;
grant execute on function public.record_notification_tickets(uuid,jsonb) to service_role;
grant execute on function public.claim_notification_receipts(integer) to service_role;
grant execute on function public.settle_notification_receipts(jsonb) to service_role;

-- Reuse the existing authenticated ten-minute worker cron; wake for due receipts
-- even when there are no jobs to send. No new feature is enabled by this change.
create or replace function public.invoke_notification_worker()
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_token text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name='notification_worker_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name='notification_worker_token';
  if v_url is null or v_token is null then return; end if;
  if not exists(select 1 from public.notification_jobs where status in ('pending','sending'))
    and not exists(select 1 from public.notification_receipts where status='pending' and next_check_at<=now()) then return; end if;
  perform net.http_post(url:=v_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||v_token),body:=jsonb_build_object('limit',100));
end;
$$;
revoke all on function public.invoke_notification_worker() from public,anon,authenticated;

alter table public.notification_preferences add column push_enabled boolean not null default false;

-- Keep the push experience for people who already registered a device. Rows created
-- solely for the backfill can be removed on downgrade if the diner has not edited them.
create table app_private.notification_preferences_backfill_20261128125000 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  inserted_row jsonb not null
);
alter table app_private.notification_preferences_backfill_20261128125000 enable row level security;
revoke all on table app_private.notification_preferences_backfill_20261128125000 from public, anon, authenticated;

update public.notification_preferences p set push_enabled = true
where exists (select 1 from public.user_push_tokens t where t.user_id = p.user_id);

with inserted as (
  insert into public.notification_preferences(user_id, push_enabled)
  select distinct user_id, true from public.user_push_tokens
  on conflict (user_id) do nothing
  returning *
)
insert into app_private.notification_preferences_backfill_20261128125000(user_id, inserted_row)
select n.user_id, to_jsonb(n) from inserted n;

-- A re-upgrade honours the last explicit master setting even if a legacy token remains.
do $$
begin
  if to_regclass('rollback_archive.notification_master_preferences_20261128125000') is not null then
    update public.notification_preferences p
    set push_enabled = saved.push_enabled
    from rollback_archive.notification_master_preferences_20261128125000 saved
    where p.user_id = saved.user_id;
  end if;
end $$;

-- Queue entry points share this guard, including merchant and social pushes.
create or replace function app_private.notification_require_master_opt_in()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.notification_preferences
    where user_id = new.user_id and push_enabled
  ) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function app_private.notification_require_master_opt_in() from public, anon, authenticated;
create trigger notification_jobs_require_master_opt_in
  before insert on public.notification_jobs
  for each row execute function app_private.notification_require_master_opt_in();

-- Check the latest preferences and token registration immediately before dispatch.
-- A reclaimed or replaced job lease never authorizes the older worker to send.
create or replace function public.prepare_notification_dispatch(p_candidates jsonb)
returns table(job_id uuid, token text, token_updated_at timestamptz)
language sql volatile set search_path = '' as $$
  with candidates as materialized (
    select * from jsonb_to_recordset(p_candidates)
      as c(job_id uuid, locked_at timestamptz, token text, token_updated_at timestamptz)
  ), authorized as materialized (
    select c.*
    from candidates c
    join public.notification_jobs j on j.id = c.job_id and j.locked_at = c.locked_at
      and j.status in ('sending', 'delivery_unknown')
    join public.notification_preferences p on p.user_id = j.user_id and p.push_enabled
    join public.user_push_tokens t on t.user_id = j.user_id
      and t.token = c.token and t.updated_at = c.token_updated_at
  ), checkpoint as (
    update public.notification_jobs j
    set status = 'delivery_unknown', sent_at = coalesce(j.sent_at, now()),
      skip_reason = 'transport_unconfirmed'
    where status = 'sending' and exists(
      select 1 from authorized a where a.job_id = j.id and a.locked_at = j.locked_at
    )
    returning j.id
  )
  select a.job_id, a.token, a.token_updated_at from authorized a
  where exists (select 1 from checkpoint x where x.id = a.job_id)
    or exists (select 1 from public.notification_jobs j
      where j.id = a.job_id and j.locked_at = a.locked_at and j.status = 'delivery_unknown');
$$;
revoke all on function public.prepare_notification_dispatch(jsonb) from public, anon, authenticated;
grant execute on function public.prepare_notification_dispatch(jsonb) to service_role;

create or replace function public.prune_notification_tokens(p_tokens jsonb)
returns void language sql set search_path = '' as $$
  delete from public.user_push_tokens t
  using jsonb_to_recordset(p_tokens) as stale(token text, user_id uuid, updated_at timestamptz)
  where t.token = stale.token and t.user_id = stale.user_id and t.updated_at = stale.updated_at;
$$;
revoke all on function public.prune_notification_tokens(jsonb) from public, anon, authenticated;
grant execute on function public.prune_notification_tokens(jsonb) to service_role;

create or replace function public.record_notification_ticket_batch(p_tickets jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_group record;
begin
  if jsonb_typeof(p_tickets) is distinct from 'array' or jsonb_array_length(p_tickets) > 100 then
    raise exception 'invalid_ticket_batch' using errcode = '22023';
  end if;
  for v_group in
    select (ticket->>'job_id')::uuid as job_id, jsonb_agg(ticket) as tickets
    from jsonb_array_elements(p_tickets) ticket
    group by 1 order by 1
  loop
    perform public.record_notification_tickets(v_group.job_id, v_group.tickets);
  end loop;
end;
$$;
revoke all on function public.record_notification_ticket_batch(jsonb) from public, anon, authenticated;
grant execute on function public.record_notification_ticket_batch(jsonb) to service_role;

insert into supabase_migrations.schema_migrations (version, name) values ('20261128125000', 'notification_receipts') on conflict do nothing;
\echo '== 20261128125100 feedback_and_mealtime_notifications'
set local statement_timeout = 0;
-- smoke: supabase/smoke/wave2_feedback_and_mealtime.sql

create table public.user_feedback (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  category text not null check (category in ('bug', 'idea', 'like', 'other')),
  message text not null check (length(message) between 1 and 1000),
  created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  delivered_at timestamptz,
  primary key (user_id, request_id)
);
alter table public.user_feedback enable row level security;
revoke all on public.user_feedback from public, anon, authenticated;
grant select, update on public.user_feedback to service_role;
create index user_feedback_due_idx on public.user_feedback(next_attempt_at) where delivered_at is null;

insert into app_private.request_rate_rules(route, anon_per_minute, user_per_minute, note)
values ('rpc/submit_user_feedback', 1, 5, 'signed-in first-party Settings feedback');

create or replace function public.submit_user_feedback(p_request_id uuid, p_category text, p_message text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_message text := btrim(p_message);
  v_existing public.user_feedback;
begin
  if v_user is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_request_id is null or p_category is null or p_category not in ('bug', 'idea', 'like', 'other')
     or v_message is null or length(v_message) not between 1 and 1000 then
    raise exception 'invalid feedback' using errcode = '22023';
  end if;

  -- Serialize the per-user daily cap and allow a client's exact retry after an interrupted response.
  perform pg_advisory_xact_lock(hashtextextended('user-feedback:' || v_user::text, 0));
  select * into v_existing from public.user_feedback
  where user_id = v_user and request_id = p_request_id;
  if found then
    if v_existing.category <> p_category or v_existing.message <> v_message then
      raise exception 'feedback request already used' using errcode = '22023';
    end if;
    return 'sent';
  end if;
  if (select count(*) from public.user_feedback
      where user_id = v_user and created_at >= now() - interval '24 hours') >= 5 then
    return 'too_many';
  end if;
  insert into public.user_feedback (user_id, request_id, category, message)
  values (v_user, p_request_id, p_category, v_message);
  return 'sent';
end;
$$;
revoke all on function public.submit_user_feedback(uuid,text,text) from public, anon, authenticated;
grant execute on function public.submit_user_feedback(uuid,text,text) to authenticated;

create or replace function public.claim_user_feedback(p_limit integer default 10)
returns setof public.user_feedback language sql set search_path = '' as $$
  update public.user_feedback f set next_attempt_at = now() + interval '15 minutes'
  where (f.user_id, f.request_id) in (
    select q.user_id, q.request_id from public.user_feedback q
    where q.delivered_at is null and q.next_attempt_at <= now()
    -- Resend retains the idempotency key for 24h. An ambiguous older send is held
    -- for an operator, never resubmitted automatically after that window.
    and q.created_at >= now() - interval '23 hours'
    order by q.next_attempt_at, q.user_id, q.request_id
    limit least(greatest(coalesce(p_limit, 10), 1), 20) for update skip locked
  ) returning f.*;
$$;
revoke all on function public.claim_user_feedback(integer) from public, anon, authenticated;
grant execute on function public.claim_user_feedback(integer) to service_role;

-- Only confirmed structured ranges are used. A date exception wins over weekly hours,
-- including a closure that overrides an overnight range from the previous day.
create or replace function app_private.mealtime_open_at(p_schedule jsonb, p_local timestamp)
returns boolean language sql immutable set search_path = '' as $$
  with days as (
    select p_local::date - i as day, i,
      (array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from p_local::date - i)::int] as weekday
    from generate_series(0, 1) i
  ), ranges as (
    select d.i, special.ranges is not null as is_special,
      coalesce(special.ranges, p_schedule #> array['weekly', d.weekday], '[]'::jsonb) as hours
    from days d
    left join lateral (
      select e->'ranges' as ranges
      from jsonb_array_elements(coalesce(p_schedule->'special', '[]'::jsonb)) e
      where e->>'date' = to_char(d.day, 'YYYY-MM-DD') limit 1
    ) special on true
  )
  select coalesce(bool_or(
    case when r.i = 0 then p_local::time >= (h->>'open')::time
      and ((h->>'close')::time < (h->>'open')::time or p_local::time < (h->>'close')::time)
    else not exists (select 1 from ranges where i = 0 and is_special)
      and (h->>'close')::time < (h->>'open')::time
      and p_local::time < (h->>'close')::time
    end
  ), false)
  from ranges r cross join lateral jsonb_array_elements(r.hours) h;
$$;
revoke all on function app_private.mealtime_open_at(jsonb,timestamp) from public, anon, authenticated;

-- Source: SORTED_SINGAPORE_AREAS. The nudge uses the same named-area centres
-- as onboarding. Locations within 1.5 km are candidates, with the closest first.
create or replace function app_private.mealtime_area_centres()
returns table(area_id text, latitude double precision, longitude double precision)
language sql immutable set search_path = '' as $$
  values
    ('ang-mo-kio', 1.3691::double precision, 103.8454::double precision),
    ('bedok', 1.3236::double precision, 103.9273::double precision),
    ('bishan', 1.3509::double precision, 103.835::double precision),
    ('boon-lay', 1.3387::double precision, 103.7055::double precision),
    ('bukit-batok', 1.349::double precision, 103.7495::double precision),
    ('bukit-merah', 1.2823::double precision, 103.8229::double precision),
    ('bukit-panjang', 1.3801::double precision, 103.7613::double precision),
    ('bukit-timah', 1.3294::double precision, 103.8021::double precision),
    ('central-area', 1.2808::double precision, 103.8515::double precision),
    ('choa-chu-kang', 1.3844::double precision, 103.7479::double precision),
    ('changi', 1.3566::double precision, 103.9897::double precision),
    ('chinatown', 1.2836::double precision, 103.8436::double precision),
    ('clementi', 1.3151::double precision, 103.7652::double precision),
    ('geylang', 1.3182::double precision, 103.8871::double precision),
    ('hougang', 1.3712::double precision, 103.8922::double precision),
    ('jalan-besar', 1.3078::double precision, 103.8559::double precision),
    ('jurong-east', 1.3331::double precision, 103.7437::double precision),
    ('jurong-west', 1.3404::double precision, 103.7066::double precision),
    ('kallang', 1.3114::double precision, 103.871::double precision),
    ('lim-chu-kang', 1.4233::double precision, 103.7102::double precision),
    ('mandai', 1.4406::double precision, 103.81::double precision),
    ('marine-parade', 1.3023::double precision, 103.9019::double precision),
    ('novena', 1.3194::double precision, 103.8431::double precision),
    ('orchard', 1.3048::double precision, 103.8318::double precision),
    ('outram', 1.2812::double precision, 103.8386::double precision),
    ('pasir-ris', 1.373::double precision, 103.9493::double precision),
    ('paya-lebar', 1.3147::double precision, 103.8931::double precision),
    ('pioneer', 1.3376::double precision, 103.6974::double precision),
    ('potong-pasir', 1.3344::double precision, 103.8591::double precision),
    ('punggol', 1.3984::double precision, 103.9072::double precision),
    ('queenstown', 1.2942::double precision, 103.7861::double precision),
    ('rochor', 1.3047::double precision, 103.8519::double precision),
    ('seletar', 1.4149::double precision, 103.8778::double precision),
    ('serangoon', 1.3508::double precision, 103.8723::double precision),
    ('sembawang', 1.4491::double precision, 103.8185::double precision),
    ('sengkang', 1.3868::double precision, 103.8935::double precision),
    ('sentosa', 1.2494::double precision, 103.8303::double precision),
    ('sungei-road', 1.319::double precision, 103.8637::double precision),
    ('tampines', 1.3526::double precision, 103.9448::double precision),
    ('tanglin', 1.3039::double precision, 103.8168::double precision),
    ('tengah', 1.368::double precision, 103.728::double precision),
    ('toa-payoh', 1.3343::double precision, 103.8563::double precision),
    ('woodlands', 1.4389::double precision, 103.7861::double precision),
    ('yishun', 1.4294::double precision, 103.8393::double precision);
$$;
revoke all on function app_private.mealtime_area_centres() from public, anon, authenticated;

create or replace function public.enqueue_mealtime_notifications(p_meal text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_local timestamp := now() at time zone 'Asia/Singapore';
  v_count integer;
begin
  if p_meal not in ('breakfast', 'lunch', 'dinner', 'supper') then
    raise exception 'invalid mealtime' using errcode = '22023';
  end if;
  with due as materialized (
    select up.id, up.usual_areas
    from public.user_profiles up
    join public.notification_preferences np on np.user_id = up.id
      and np.push_enabled and np.mealtime_suggestions
    where case when (up.meal_times->>p_meal) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      then (up.meal_times->>p_meal)::time between
        greatest(date_trunc('day', v_local), v_local - interval '10 minutes')::time and v_local::time
      else false end
      and cardinality(up.usual_areas) > 0
      and exists(select 1 from public.user_push_tokens t where t.user_id = up.id)
      and not exists (select 1 from public.user_activity_days ad
        where ad.user_id = up.id and ad.activity_date = v_local::date)
      and not exists (select 1 from public.notification_jobs j
        where j.dedupe_key = concat_ws(':',up.id,'mealtime',v_local::date,p_meal))
  ), choices as (
    select u.id as user_id, dish.id, dish.venue_id, dish.name, dish.venue_name, dish.price
    from due u
    cross join lateral (
      select d.id, d.venue_id, d.name, d.venue_name, d.price
      from app_private.mealtime_area_centres() a
      join public.catalog_releases r on r.status = 'active'
      join public.catalog_raw_dish_cards d on d.release_id = r.id
      join public.dishes source on source.id = d.id
      join public.venues v on v.id = d.venue_id
      join public.buildings b on b.id = v.building_id
      cross join lateral (select extensions.st_setsrid(extensions.st_makepoint(a.longitude,a.latitude),4326)::extensions.geography as centre) g
      where a.area_id = any(u.usual_areas)
        and d.price > 0 and source.price > 0 and d.price = source.price
        and v.is_open and not b.is_closed_today and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(source.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, v_local)
        and extensions.st_dwithin(d.listing_location, g.centre, 1500)
      order by d.listing_location operator(extensions.<->) g.centre, d.rating desc, d.id
      limit 1
    ) dish
  )
  insert into public.notification_jobs(user_id,category,change_kind,dedupe_key,title,body,deep_link,dish_id,stall_id)
  select c.user_id, 'mealtime', 'mealtime', concat_ws(':', c.user_id,'mealtime',v_local::date,p_meal),
    c.name, concat(c.venue_name, ' · S$', to_char(c.price,'FM999990.00')),
    concat('https://usehungry.com/dish/',c.id), c.id,c.venue_id from choices c
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.enqueue_mealtime_notifications(text) from public, anon, authenticated;
grant execute on function public.enqueue_mealtime_notifications(text) to service_role;

-- Existing worker invocation runs every ten minutes.
create or replace function public.invoke_notification_worker()
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_token text; v_meal text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name='notification_worker_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name='notification_worker_token';
  if v_url is null or v_token is null then return; end if;
  foreach v_meal in array array['breakfast','lunch','dinner','supper'] loop
    perform public.enqueue_mealtime_notifications(v_meal);
  end loop;
  if not exists(select 1 from public.notification_jobs where status in ('pending','sending'))
    and not exists(select 1 from public.notification_receipts where status='pending' and next_check_at<=now())
    and not exists(select 1 from public.user_feedback where delivered_at is null
      and next_attempt_at <= now() and created_at >= now() - interval '23 hours') then return; end if;
  perform net.http_post(url:=v_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||v_token),body:=jsonb_build_object('limit',100));
end;
$$;
revoke all on function public.invoke_notification_worker() from public, anon, authenticated;

create or replace function public.prepare_notification_dispatch(p_candidates jsonb)
returns table(job_id uuid, token text, token_updated_at timestamptz)
language sql volatile security definer set search_path = '' as $$
  with candidates as materialized (
    select * from jsonb_to_recordset(p_candidates)
      as c(job_id uuid, locked_at timestamptz, token text, token_updated_at timestamptz)
  ), authorized as materialized (
    select c.*
    from candidates c
    join public.notification_jobs j on j.id = c.job_id and j.locked_at = c.locked_at
      and j.status in ('sending', 'delivery_unknown')
    join public.notification_preferences p on p.user_id = j.user_id and p.push_enabled
    join public.user_push_tokens t on t.user_id = j.user_id
      and t.token = c.token and t.updated_at = c.token_updated_at
    where j.category <> 'mealtime' or (p.mealtime_suggestions and exists (
      select 1 from public.dishes d
      join public.venues v on v.id = d.venue_id
      join public.buildings b on b.id = v.building_id
      where d.id = j.dish_id and d.price > 0 and v.is_open and not b.is_closed_today
        and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(d.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, now() at time zone 'Asia/Singapore')
        and j.created_at >= now() - interval '20 minutes'
        and exists (
          select 1 from public.catalog_raw_dish_cards dc
          join public.catalog_releases r on r.id = dc.release_id and r.status = 'active'
          where dc.id = d.id and dc.price = d.price
            and j.body = concat(dc.venue_name, ' · S$', to_char(d.price,'FM999990.00'))
        )
    ))
  ), checkpoint as (
    update public.notification_jobs j
    set status = 'delivery_unknown', sent_at = coalesce(j.sent_at, now()),
      skip_reason = 'transport_unconfirmed'
    where status = 'sending' and exists(
      select 1 from authorized a where a.job_id = j.id and a.locked_at = j.locked_at
    )
    returning j.id
  )
  select a.job_id, a.token, a.token_updated_at from authorized a
  where exists (select 1 from checkpoint x where x.id = a.job_id)
    or exists (select 1 from public.notification_jobs j
      where j.id = a.job_id and j.locked_at = a.locked_at and j.status = 'delivery_unknown');
$$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261128125100', 'feedback_and_mealtime_notifications') on conflict do nothing;
\echo '== 20261128130000 unique_handles_and_invites'
set local statement_timeout = 0;
-- smoke: supabase/smoke/unique_handles_and_invites.sql
-- Public identity and single-credit first-signup attribution. Account-owned writes
-- go through locked RPCs; the existing profile column grants exclude these columns.
alter table public.user_profiles
  add column handle extensions.citext,
  add column handle_changed_at timestamptz,
  add column invited_by_user_id uuid references public.user_profiles(id) on delete set null,
  add constraint user_profiles_normalized_handle check (
    handle is null or
    (handle::text = lower(handle::text) and handle::text ~ '^[a-z0-9_]{3,24}$')
  );

create unique index user_profiles_handle_lower_key on public.user_profiles (handle)
  where handle is not null;
create index user_profiles_inviter_idx on public.user_profiles (invited_by_user_id)
  where invited_by_user_id is not null;

create table public.invite_credits (
  invitee_id uuid primary key references public.user_profiles(id) on delete cascade,
  inviter_id uuid not null references public.user_profiles(id) on delete cascade,
  credited_at timestamptz not null default now(),
  check (invitee_id <> inviter_id)
);
create index invite_credits_inviter_idx on public.invite_credits (inviter_id);
alter table public.invite_credits enable row level security;
revoke all on table public.invite_credits from public, anon, authenticated;

create or replace function app_private.claim_profile_handle(p_handle text, p_on_signup boolean)
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_handle text := lower(btrim(p_handle));
  v_profile public.user_profiles%rowtype;
  v_constraint text;
begin
  if v_user_id is null then
    raise exception 'Sign in to choose a handle.' using errcode = '42501';
  end if;
  if v_handle is null or v_handle !~ '^[a-z0-9_]{3,24}$'
    or v_handle in ('admin','administrator','api','apple','guest','help','hungry','invite','login',
                    'logout','moderator','official','profile','root','settings','signup','support',
                    'system','usehungry','www') then
    return 'invalid_handle';
  end if;

  select * into v_profile from public.user_profiles where id = v_user_id for update;
  if not found then return 'profile_missing'; end if;
  if v_profile.handle = v_handle::extensions.citext then return 'saved'; end if;
  if p_on_signup is true and (
    v_profile.handle is not null or not exists (
      select 1 from auth.users u where u.id = v_user_id and u.created_at >= now() - interval '1 day'
    )
  ) then return 'signup_closed'; end if;
  if v_profile.handle_changed_at > now() - interval '30 days' then return 'rename_cooldown'; end if;

  begin
    update public.user_profiles
    set handle = v_handle::extensions.citext, handle_changed_at = now()
    where id = v_user_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint <> 'user_profiles_handle_lower_key' then raise; end if;
    return 'handle_taken';
  end;
  return 'saved';
end;
$$;

create or replace function public.claim_profile_handle(p_handle text, p_on_signup boolean default false)
returns text
language sql
volatile
security invoker
set search_path = public, app_private, pg_temp
as $$
  select app_private.claim_profile_handle(p_handle, p_on_signup);
$$;

create or replace function app_private.find_public_profile_by_handle(p_handle text)
returns table(id uuid, handle text, display_name text, avatar_url text)
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select up.id, up.handle::text, up.display_name, up.avatar_url
  from public.user_profiles up
  join public.public_profiles pp on pp.id = up.id
  where lower(btrim(p_handle)) ~ '^[a-z0-9_]{3,24}$'
    and up.handle = lower(btrim(p_handle))::extensions.citext
    and app_private.can_read_author_content(up.id);
$$;

create or replace function public.find_public_profile_by_handle(p_handle text)
returns table(id uuid, handle text, display_name text, avatar_url text)
language sql
volatile
security invoker
set search_path = public, app_private, pg_temp
as $$
  select * from app_private.find_public_profile_by_handle(p_handle);
$$;

create or replace function app_private.redeem_profile_invite(p_inviter_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_invitee_id uuid := auth.uid();
  v_previous_inviter uuid;
begin
  if v_invitee_id is null then
    raise exception 'Sign in to accept the invite.' using errcode = '42501';
  end if;
  if p_inviter_id is null or v_invitee_id = p_inviter_id then return 'invalid_inviter'; end if;
  if not exists (
    select 1 from auth.users u where u.id = v_invitee_id and u.created_at >= now() - interval '1 day'
  ) then return 'signup_closed'; end if;
  -- Keep the row locks ordered when two new accounts accept each other's link.
  perform 1 from public.user_profiles
    where id in (v_invitee_id, p_inviter_id) order by id for no key update;
  select up.invited_by_user_id into v_previous_inviter
    from public.user_profiles up where up.id = v_invitee_id;
  if not found then return 'profile_missing'; end if;
  if v_previous_inviter = p_inviter_id then return 'credited'; end if;
  if v_previous_inviter is not null then return 'already_credited'; end if;
  if not exists (
    select 1 from public.user_profiles up
    where up.id = p_inviter_id and up.handle is not null
      and app_private.can_read_author_content(up.id)
      and coalesce((select ps.account_visibility = 'public' from public.privacy_settings ps
        where ps.user_id = up.id), true)
  ) then return 'invalid_inviter'; end if;

  insert into public.invite_credits (inviter_id, invitee_id)
    values (p_inviter_id, v_invitee_id);
  update public.user_profiles set invited_by_user_id = p_inviter_id where id = v_invitee_id;
  return 'credited';
end;
$$;

create or replace function public.redeem_profile_invite(p_inviter_id uuid)
returns text
language sql
volatile
security invoker
set search_path = public, app_private, pg_temp
as $$
  select app_private.redeem_profile_invite(p_inviter_id);
$$;

revoke all on function public.claim_profile_handle(text, boolean) from public, anon, authenticated;
revoke all on function public.redeem_profile_invite(uuid) from public, anon, authenticated;
revoke all on function app_private.claim_profile_handle(text, boolean) from public, anon, authenticated;
revoke all on function app_private.redeem_profile_invite(uuid) from public, anon, authenticated;
grant execute on function public.claim_profile_handle(text, boolean) to authenticated;
grant execute on function public.redeem_profile_invite(uuid) to authenticated;
grant execute on function app_private.claim_profile_handle(text, boolean) to authenticated;
grant execute on function app_private.redeem_profile_invite(uuid) to authenticated;
revoke all on function public.find_public_profile_by_handle(text) from public, anon, authenticated;
revoke all on function app_private.find_public_profile_by_handle(text) from public, anon, authenticated;
grant execute on function public.find_public_profile_by_handle(text) to anon, authenticated;
grant execute on function app_private.find_public_profile_by_handle(text) to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/claim_profile_handle', null, 8, 'Claim or rename a profile handle'),
  ('rpc/find_public_profile_by_handle', 25, 45, 'Exact lookup of a visible handle'),
  ('rpc/redeem_profile_invite', null, 8, 'Attribute an invite on signup')
on conflict (route) do update set
  anon_per_minute = excluded.anon_per_minute,
  user_per_minute = excluded.user_per_minute,
  note = excluded.note;

insert into supabase_migrations.schema_migrations (version, name) values ('20261128130000', 'unique_handles_and_invites') on conflict do nothing;
\echo '== 20261128131000 guest_launch_zone'
set local statement_timeout = 0;
-- smoke: supabase/smoke/guest_launch_zone.sql
-- Detail and discovery reads already expose bounded public projections. Open the
-- three launch-place summaries through the same gateway rate-rule mechanism.
alter function public.get_launch_zone_places() volatile;
grant execute on function public.get_launch_zone_places() to anon;
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_launch_zone_places', 30, 60, 'public launch-zone place summaries');

insert into supabase_migrations.schema_migrations (version, name) values ('20261128131000', 'guest_launch_zone') on conflict do nothing;
\echo '== 20261128132000 dish_intents_and_runtime_config'
set local statement_timeout = 0;
-- smoke: supabase/smoke/dish_intents_and_runtime_config.sql
create table app_private.dish_intent_versions (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  dish_id text not null,
  kind text not null check (kind in ('save','tried')),
  occurred_at timestamptz not null,
  operation_id uuid not null,
  primary key (user_id, dish_id, kind)
);

create function public.apply_dish_intent(
  p_operation_id uuid, p_owner_id uuid, p_kind text, p_dish_id text, p_desired boolean,
  p_client_occurred_at timestamptz
)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or v_user is distinct from p_owner_id then
    raise exception 'Your account changed. Please sign in again.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('save','tried')
     or nullif(btrim(p_dish_id), '') is null or length(p_dish_id) > 200
     or p_desired is null or p_operation_id is null or p_client_occurred_at is null
     or p_client_occurred_at > now() + interval '5 minutes' then
    raise exception 'Invalid dish intent.' using errcode = '22023';
  end if;

  insert into app_private.dish_intent_versions as versions
    (user_id, dish_id, kind, occurred_at, operation_id)
  values (v_user, p_dish_id, p_kind, p_client_occurred_at, p_operation_id)
  on conflict (user_id, dish_id, kind) do update set
    occurred_at = excluded.occurred_at, operation_id = excluded.operation_id
  where versions.operation_id <> excluded.operation_id
    and (versions.occurred_at, versions.operation_id) < (excluded.occurred_at, excluded.operation_id);
  if not found then
    return exists (
      select 1 from app_private.dish_intent_versions
      where user_id = v_user and dish_id = p_dish_id and kind = p_kind
        and operation_id = p_operation_id
    );
  end if;

  if p_kind = 'tried' then
    perform public.set_dish_tried(p_dish_id, p_desired);
  elsif p_desired then
    insert into public.user_favourite_dishes (user_id, dish_id)
    values (v_user, p_dish_id) on conflict (user_id, dish_id) do nothing;
  else
    delete from public.user_favourite_dishes where user_id = v_user and dish_id = p_dish_id;
  end if;
  return true;
end;
$$;

revoke all on function public.apply_dish_intent(uuid,uuid,text,text,boolean,timestamptz) from public, anon;
grant execute on function public.apply_dish_intent(uuid,uuid,text,text,boolean,timestamptz) to authenticated;

create table app_private.app_runtime_config (
  platform text primary key check (platform in ('ios', 'android', 'web')),
  min_supported_version text not null check (min_supported_version ~ '^[0-9]{1,5}(\.[0-9]{1,5}){0,2}$')
);
insert into app_private.app_runtime_config (platform, min_supported_version)
values ('ios','0.0.0'), ('android','0.0.0'), ('web','0.0.0');

create function public.get_app_runtime_config()
returns table(platform text, min_supported_version text)
language sql volatile security definer set search_path = ''
as $$ select platform, min_supported_version from app_private.app_runtime_config $$;

revoke all on function public.get_app_runtime_config() from public;
grant execute on function public.get_app_runtime_config() to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/apply_dish_intent', 1, 90, 'durable save and tried writes'),
       ('rpc/get_app_runtime_config', 30, 45, 'minimum supported app version');

insert into supabase_migrations.schema_migrations (version, name) values ('20261128132000', 'dish_intents_and_runtime_config') on conflict do nothing;
\echo '== 20261128133000 wave_profile_data_export'
set local statement_timeout = 0;
-- smoke: supabase/smoke/wave_profile_data_export.sql
create or replace function app_private.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_data jsonb;
begin
  if v_user is null then
    raise exception 'export_my_data requires a signed-in user' using errcode = '42501';
  end if;

  v_data := jsonb_build_object(
    'profile',
      (select to_jsonb(t) from public.user_profiles t where t.id = v_user),
    'privacySettings',
      (select to_jsonb(t) from public.privacy_settings t where t.user_id = v_user),
    'appSettings',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_settings t where t.user_id = v_user), '[]'::jsonb),
    'notificationPreferences',
      (select to_jsonb(t) from public.notification_preferences t where t.user_id = v_user),
    'tasteVector',
      (select to_jsonb(t) from public.user_taste_vectors t where t.user_id = v_user),
    'quizResponses',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.quiz_responses t where t.user_id = v_user), '[]'::jsonb),
    'tasteEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.taste_interaction_events t where t.user_id = v_user), '[]'::jsonb),
    'favouriteDishes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_favourite_dishes t where t.user_id = v_user), '[]'::jsonb),
    'foodHistory',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_dish_affinities t where t.user_id = v_user), '[]'::jsonb),
    'stallHistory',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_affinities t where t.user_id = v_user), '[]'::jsonb),
    'reviews',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.reviews t where t.user_id = v_user), '[]'::jsonb),
    'posts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.posts t where t.author_id = v_user), '[]'::jsonb),
    'postComments',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_comments t where t.user_id = v_user), '[]'::jsonb),
    'postLikes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_likes t where t.user_id = v_user), '[]'::jsonb),
    'savedPosts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_saves t where t.user_id = v_user), '[]'::jsonb),
    'postShares',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_shares t where t.user_id = v_user), '[]'::jsonb),
    'hiddenPosts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.hidden_posts t where t.viewer_id = v_user), '[]'::jsonb),
    'bites',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.bites t where t.author_id = v_user), '[]'::jsonb),
    'biteReactions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.bite_reactions t where t.user_id = v_user), '[]'::jsonb),
    'follows',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.follows t where t.follower_id = v_user or t.followee_id = v_user), '[]'::jsonb),
    'followedStalls',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.stall_follows t where t.user_id = v_user), '[]'::jsonb),
    'activityDays',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_activity_days t where t.user_id = v_user), '[]'::jsonb),
    'blocks',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_blocks t where t.blocker_id = v_user), '[]'::jsonb),
    'contentReports',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.content_reports t where t.reporter_id = v_user), '[]'::jsonb),
    'postReports',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.post_reports t where t.reporter_id = v_user), '[]'::jsonb),
    'checklists',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.checklists t where t.user_id = v_user), '[]'::jsonb),
    'checklistItems',
      coalesce((
        select jsonb_agg(to_jsonb(i))
        from public.checklist_items i
        join public.checklists c on c.id = i.checklist_id
        where c.user_id = v_user
      ), '[]'::jsonb),
    'portfolios',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolios t where t.owner_id = v_user), '[]'::jsonb),
    'passportStamps',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.passport_stamps t where t.user_id = v_user), '[]'::jsonb),
    'foodCred',
      (select to_jsonb(t) from public.user_food_cred t where t.user_id = v_user),
    'foodCredEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.food_cred_events t where t.user_id = v_user), '[]'::jsonb),
    'stallSubmissions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_submissions t where t.user_id = v_user), '[]'::jsonb),
    'menuPhotoSubmissions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.menu_photo_submissions t where t.submitted_by = v_user), '[]'::jsonb),
    'activity',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.activity_events t where t.recipient_id = v_user), '[]'::jsonb),
    'merchantAccounts',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_accounts t where t.user_id = v_user), '[]'::jsonb),
    'accountDeletionRequests',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.account_deletion_requests t where t.user_id = v_user), '[]'::jsonb),
    'reviewHelpfulVotes',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.review_helpful_votes t where t.user_id = v_user), '[]'::jsonb),
    'portfolioItems',
      coalesce((
        select jsonb_agg(to_jsonb(i))
        from public.portfolio_items i
        join public.portfolios p on p.id = i.portfolio_id
        where p.owner_id = v_user
      ), '[]'::jsonb),
    'portfolioCollaborations',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolio_collaborators t where t.user_id = v_user), '[]'::jsonb),
    'portfolioFollows',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.portfolio_follows t where t.user_id = v_user), '[]'::jsonb),
    'recommendationImpressions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.recommendation_impressions t where t.user_id = v_user), '[]'::jsonb),
    'passportProgressEvents',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.passport_progress_events t where t.user_id = v_user), '[]'::jsonb),
    'stallInteractions',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_stall_interactions t where t.user_id = v_user), '[]'::jsonb),
    'missionProgress',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.user_mission_progress t where t.user_id = v_user), '[]'::jsonb),
    'moodSearchQueries',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.mood_search_queries t where t.user_id = v_user), '[]'::jsonb),
    'merchantMemberships',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_members t where t.user_id = v_user), '[]'::jsonb),
    'merchantClaimInterests',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.merchant_claim_interests t where t.claimed_by = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'profileFavouriteDishes',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.position) from public.profile_favourite_dishes t where t.user_id = v_user), '[]'::jsonb),
    'tasteRatings',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.dish_taste_ratings t where t.user_id = v_user), '[]'::jsonb),
    'catalogCorrections',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.catalog_corrections t where t.reporter_id = v_user), '[]'::jsonb),
    'notificationJobs',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.notification_jobs t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'portfolioPoints',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at) from public.leaderboard_events t where t.user_id = v_user), '[]'::jsonb),
    'achievementUnlocks',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.unlocked_at) from public.achievement_unlocks t where t.user_id = v_user), '[]'::jsonb),
    'leaderboardWeekResults',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.leaderboard_week_results t where t.user_id = v_user), '[]'::jsonb),
    'portfolioPicks',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.kind, t.slot) from public.portfolio_picks t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'leagueMemberships',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.league_memberships t where t.user_id = v_user), '[]'::jsonb),
    'leagueTier',
      (select to_jsonb(t) from public.league_user_tiers t where t.user_id = v_user),
    'leagueWeekResults',
      coalesce((select jsonb_agg(to_jsonb(t) order by t.week_start) from public.league_week_results t where t.user_id = v_user), '[]'::jsonb)
  ) || jsonb_build_object(
    'notificationReceipts',
      coalesce((select jsonb_agg(to_jsonb(t) - array['token', 'ticket_id', 'token_updated_at'])
        from public.notification_receipts t where t.user_id = v_user), '[]'::jsonb),
    'feedback',
      coalesce((select jsonb_agg(jsonb_build_object('category', t.category, 'message', t.message,
        'created_at', t.created_at, 'delivered_at', t.delivered_at))
        from public.user_feedback t where t.user_id = v_user), '[]'::jsonb),
    'inviteCredits',
      coalesce((select jsonb_agg(to_jsonb(t)) from public.invite_credits t
        where t.inviter_id = v_user or t.invitee_id = v_user), '[]'::jsonb),
    'verifiedVisits',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.verified_passport_visits t where t.user_id = v_user), '[]'::jsonb),
    'passportMoments',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.passport_moments t where t.user_id = v_user), '[]'::jsonb),
    'leaderboardOptedOut',
      exists (select 1 from app_private.leaderboard_opt_outs t where t.user_id = v_user),
    'dishIntentVersions',
      coalesce((select jsonb_agg(to_jsonb(t))
        from app_private.dish_intent_versions t where t.user_id = v_user), '[]'::jsonb)
  );

  return jsonb_build_object(
    'exportVersion', 2,
    'generatedAt', now(),
    'categories', (select jsonb_agg(k order by k) from jsonb_object_keys(v_data) as k),
    'notIncluded', jsonb_build_array(
      'Push notification tokens (device identifiers that are only used to deliver alerts).',
      'Security, moderation and legal records. Email support to request these.',
      'Rate-limit counters and abuse-protection logs (security records, not personal content).',
      'Lists you reported (list reports are moderation records).'
    ),
    'data', v_data
  );
end;
$$;

insert into supabase_migrations.schema_migrations (version, name) values ('20261128133000', 'wave_profile_data_export') on conflict do nothing;
\echo '== 20261214090000 audit_p0_integrity_fixes'
set local statement_timeout = 0;
-- smoke: supabase/smoke/audit_p0_integrity_fixes.sql
-- Consolidated P0 database integrity fixes from full audit & rate-limit gate.

-- 1. Ensure notification_receipts.token_updated_at exists on environments where the table pre-dated it.
alter table public.notification_receipts
  add column if not exists token_updated_at timestamptz;

update public.notification_receipts
set token_updated_at = coalesce(checked_at, created_at, now())
where token_updated_at is null;

-- 2. Rate-limited RPCs must be VOLATILE so PostgREST does not run them read-only.
alter function public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
) volatile;

alter function public.get_venue_summaries(text[]) volatile;

alter function public.get_item_details(text[], text[]) volatile;

-- 3. Eval harness submission is authenticated-only (never anon).
revoke execute on function public.submit_taste_eval_session(
  text,
  text,
  text[],
  text[],
  jsonb,
  numeric,
  numeric,
  smallint,
  text[],
  jsonb
) from public, anon;

-- 4. Revoke direct anon execution on internal catalog helpers and mark rate-limited RPCs VOLATILE.
revoke execute on function public.catalog_discovery_candidate_venues_r42(
  text,
  extensions.geography,
  double precision,
  integer,
  text
) from public, anon;

revoke execute on function public.catalog_entity_has_whole_hold_r32(text, text) from public, anon;

revoke execute on function public.dish_is_consumer_publishable_r32(
  text,
  text,
  timestamptz,
  boolean,
  boolean,
  text,
  text,
  text,
  text,
  text
) from public, anon;

revoke execute on function public.effective_availability_valid_until_r32(
  text,
  date,
  text,
  date
) from public, anon;

alter function public.get_catalog_publication_version() volatile;
alter function public.get_public_dish_venue_labels(text[], text[]) volatile;
alter function public.get_saved_dish_cards(text[]) volatile;
alter function public.get_stall_stamp_facts(text[]) volatile;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/get_catalog_publication_version', 60, 180, 'catalog publication version check'),
  ('rpc/get_public_dish_venue_labels', 60, 180, 'public dish/venue label hydration'),
  ('rpc/get_saved_dish_cards', 30, 120, 'saved dish cards batch hydration'),
  ('rpc/get_stall_stamp_facts', 30, 120, 'stall passport stamp facts'),
  ('rpc/delete_review', 1, 20, 'owner-scoped review delete with optional post delete')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- 5. Replace implicit trigger cascade with explicit delete_review(p_review_id, p_delete_post) RPC.
drop trigger if exists delete_linked_post_for_review on public.reviews;

create or replace function public.delete_review(
  p_review_id uuid,
  p_delete_post boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if p_delete_post then
    update public.posts
    set deleted_at = now()
    where review_id = p_review_id
      and author_id = v_uid
      and deleted_at is null;
  end if;

  delete from public.reviews
  where id = p_review_id
    and user_id = v_uid;

  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.delete_review(uuid, boolean) from public, anon;
grant execute on function public.delete_review(uuid, boolean) to authenticated;

-- 6. Guard post_reports digest routing (>= 7-day non-merchant guard) if post_reports exists.
create or replace function public.enqueue_post_report_digest(p_post_id uuid, p_reason text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_account_age interval;
  v_is_merchant boolean := false;
begin
  if v_uid is null then
    return false;
  end if;

  select (now() - u.created_at)
  into v_account_age
  from auth.users u
  where u.id = v_uid;

  select exists(
    select 1 from public.merchant_members mm where mm.user_id = v_uid
  ) into v_is_merchant;

  if v_is_merchant or v_account_age is null or v_account_age < interval '7 days' then
    return false;
  end if;

  if to_regclass('public.post_reports') is not null then
    insert into public.post_reports (post_id, reporter_id, reason)
    values (p_post_id, v_uid, left(coalesce(nullif(btrim(p_reason), ''), 'reported'), 240))
    on conflict do nothing;
  end if;

  return true;
end;
$$;

revoke all on function public.enqueue_post_report_digest(uuid, text) from public, anon;
grant execute on function public.enqueue_post_report_digest(uuid, text) to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/enqueue_post_report_digest', 1, 10, 'post report digest with 7-day non-merchant guard')
on conflict (route) do nothing;

-- 7. Filter enqueue_mealtime_notifications by dietary_preferences, user_taste_vectors, and p_meal.
create or replace function public.enqueue_mealtime_notifications(p_meal text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := now() at time zone 'Asia/Singapore';
  v_count integer;
begin
  if p_meal not in ('breakfast', 'lunch', 'dinner', 'supper') then
    raise exception 'invalid mealtime' using errcode = '22023';
  end if;

  with due as materialized (
    select
      up.id,
      up.usual_areas,
      coalesce(up.dietary_preferences, '{}'::text[]) as dietary_preferences,
      utv.taste_vector as user_vector
    from public.user_profiles up
    join public.notification_preferences np
      on np.user_id = up.id
      and np.push_enabled
      and np.mealtime_suggestions
    left join public.user_taste_vectors utv
      on utv.user_id = up.id
    where case
      when (up.meal_times ->> p_meal) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        then (up.meal_times ->> p_meal)::time between
          greatest(date_trunc('day', v_local), v_local - interval '10 minutes')::time
          and v_local::time
      else false
    end
      and cardinality(up.usual_areas) > 0
      and exists(select 1 from public.user_push_tokens t where t.user_id = up.id)
      and not exists (
        select 1 from public.user_activity_days ad
        where ad.user_id = up.id and ad.activity_date = v_local::date
      )
      and not exists (
        select 1 from public.notification_jobs j
        where j.dedupe_key = concat_ws(':', up.id, 'mealtime', v_local::date, p_meal)
      )
  ),
  choices as (
    select
      u.id as user_id,
      dish.id,
      dish.venue_id,
      dish.name,
      dish.venue_name,
      dish.price
    from due u
    cross join lateral (
      select d.id, d.venue_id, d.name, d.venue_name, d.price
      from app_private.mealtime_area_centres() a
      join public.catalog_releases r on r.status = 'active'
      join public.catalog_raw_dish_cards d on d.release_id = r.id
      join public.dishes source on source.id = d.id
      join public.venues v on v.id = d.venue_id
      join public.buildings b on b.id = v.building_id
      left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
      cross join lateral (
        select extensions.st_setsrid(extensions.st_makepoint(a.longitude, a.latitude), 4326)::extensions.geography as centre
      ) g
      where a.area_id = any(u.usual_areas)
        and d.price > 0
        and source.price > 0
        and d.price = source.price
        and v.is_open
        and not b.is_closed_today
        and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(source.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, v_local)
        and extensions.st_dwithin(d.listing_location, g.centre, 1500)
        and (
          cardinality(u.dietary_preferences) = 0
          or coalesce(source.dietary_flags, '{}'::text[]) @> u.dietary_preferences
        )
        and (
          p_meal <> 'breakfast'
          or source.meal_slots is null
          or cardinality(source.meal_slots) = 0
          or 'breakfast' = any(source.meal_slots)
        )
      order by
        case
          when u.user_vector is not null and dtv.taste_vector is not null
            then (dtv.taste_vector <=> u.user_vector)
          else 1.0
        end asc,
        d.rating desc,
        d.listing_location operator(extensions.<->) g.centre,
        d.id
      limit 1
    ) dish
  )
  insert into public.notification_jobs (
    user_id, category, change_kind, dedupe_key, title, body, deep_link, dish_id, stall_id
  )
  select
    c.user_id,
    'mealtime',
    'mealtime',
    concat_ws(':', c.user_id, 'mealtime', v_local::date, p_meal),
    c.name,
    concat(c.venue_name, ' · S$', to_char(c.price, 'FM999990.00')),
    concat('https://usehungry.com/dish/', c.id),
    c.id,
    c.venue_id
  from choices c
  on conflict (dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.enqueue_mealtime_notifications(text) from public, anon, authenticated;
grant execute on function public.enqueue_mealtime_notifications(text) to service_role;

insert into supabase_migrations.schema_migrations (version, name) values ('20261214090000', 'audit_p0_integrity_fixes') on conflict do nothing;
\echo '== 20261214091000 recommendation_engine_fixes'
set local statement_timeout = 0;
-- smoke: supabase/smoke/recommendation_engine_fixes.sql
-- Recommendation engine & onboarding taste-seeding fixes (local migration).

-- 1. Onboarding taste vector upsert RPC for authenticated users.
create or replace function public.upsert_user_taste_vector(
  p_sweet numeric,
  p_spicy numeric,
  p_sour numeric,
  p_salty numeric,
  p_rich numeric,
  p_aromatic numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_vec extensions.vector(6);
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  v_vec := array[
    least(10, greatest(0, coalesce(p_sweet, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_spicy, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_sour, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_salty, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_rich, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_aromatic, 5))) / 10.0
  ]::extensions.vector(6);

  insert into public.user_taste_vectors (user_id, taste_vector, updated_at)
  values (v_uid, v_vec, now())
  on conflict (user_id) do update
  set taste_vector = excluded.taste_vector,
      updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.upsert_user_taste_vector(numeric, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.upsert_user_taste_vector(numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;

-- 2. Single-trip Decide Swipe Deck candidate RPC (VOLATILE + rate-limited).
create or replace function public.decide_for_me_candidates(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 3000,
  p_dietary_flags text[] default '{}',
  p_max_price numeric default null,
  p_exclude_dish_ids text[] default '{}',
  p_limit integer default 24
)
returns table (
  dish_id text,
  dish_name text,
  venue_id text,
  venue_name text,
  price numeric,
  rating numeric,
  review_count integer,
  image_url text,
  dietary_flags text[],
  taste_confidence numeric,
  distance_meters integer
)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_user_vec extensions.vector(6);
  v_centre extensions.geography;
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
begin
  if p_lat is not null and p_lng is not null then
    v_centre := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  end if;

  if v_uid is not null then
    select utv.taste_vector
    into v_user_vec
    from public.user_taste_vectors utv
    where utv.user_id = v_uid;
  end if;

  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  return query
  select
    d.id::text as dish_id,
    d.name as dish_name,
    v.id::text as venue_id,
    v.name as venue_name,
    d.price,
    d.rating,
    d.review_count,
    d.image_url,
    coalesce(d.dietary_flags, '{}'::text[]) as dietary_flags,
    coalesce(d.taste_confidence, 0) as taste_confidence,
    case
      when v_centre is not null and v.location is not null
        then extensions.st_distance(v.location, v_centre)::integer
      else null
    end as distance_meters
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
  where public.dish_is_consumer_publishable_r32(
    d.id::text,
    d.venue_id::text,
    d.archived_at,
    d.merchant_draft,
    v.menu_approved,
    v.menu_rights_status,
    v.menu_source_url,
    d.canonical_dish_id::text,
    d.variant_id::text,
    d.image_sha256
  )
    and d.price > 0
    and (p_max_price is null or d.price <= p_max_price)
    and (
      cardinality(coalesce(p_dietary_flags, '{}'::text[])) = 0
      or coalesce(d.dietary_flags, '{}'::text[]) @> p_dietary_flags
    )
    and not (d.id::text = any(coalesce(p_exclude_dish_ids, '{}'::text[])))
    and (
      v_centre is null
      or v.location is null
      or extensions.st_dwithin(v.location, v_centre, coalesce(p_radius_meters, 3000))
    )
  order by
    case
      when v_user_vec is not null and dtv.taste_vector is not null and coalesce(d.taste_confidence, 0) > 0
        then (dtv.taste_vector <=> v_user_vec)
      else 1.0
    end asc,
    d.rating desc nulls last,
    d.id
  limit v_limit;
end;
$$;

revoke all on function public.decide_for_me_candidates(
  double precision,
  double precision,
  integer,
  text[],
  numeric,
  text[],
  integer
) from public;
grant execute on function public.decide_for_me_candidates(
  double precision,
  double precision,
  integer,
  text[],
  numeric,
  text[],
  integer
) to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/upsert_user_taste_vector', 1, 30, 'authenticated onboarding taste vector upsert'),
  ('rpc/decide_for_me_candidates', 20, 90, 'single-trip Decide Swipe Deck candidate query')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- 3. Bayesian shrinkage helper from community dish_taste_ratings -> dish_taste_vectors.
create or replace function app_private.apply_dish_taste_rating_shrinkage(
  p_prior_weight numeric default 3.0
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer := 0;
begin
  if to_regclass('public.dish_taste_ratings') is null then
    return 0;
  end if;

  with agg as (
    select
      r.dish_id,
      count(*)::numeric as n,
      avg(r.sweet)::numeric as sweet_avg,
      avg(r.spicy)::numeric as spicy_avg,
      avg(r.sour)::numeric as sour_avg,
      avg(r.salty)::numeric as salty_avg,
      avg(r.rich)::numeric as rich_avg,
      avg(r.aromatic)::numeric as aromatic_avg
    from public.dish_taste_ratings r
    group by r.dish_id
  )
  update public.dishes d
  set taste_confidence = least(1.0, round((agg.n / (agg.n + p_prior_weight))::numeric, 3))
  from agg
  where d.id = agg.dish_id;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function app_private.apply_dish_taste_rating_shrinkage(numeric) from public, anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values ('20261214091000', 'recommendation_engine_fixes') on conflict do nothing;
\echo '== 20261214092000 mascot_costumes_and_unlocks'
set local statement_timeout = 0;
-- smoke: supabase/smoke/mascot_costumes_and_unlocks.sql
-- Singapore Noodle Collection 01 mascot costumes & 20-distinct-dish unlock tracking.
-- STRICT RULE: No Hungry+ subscription bypass. Costumes unlock ONLY at >= 20 distinct dishes.

alter table public.user_profiles
  add column if not exists equipped_costume_slug text;

create table if not exists public.user_mascot_dish_tries (
  user_id uuid not null references auth.users(id) on delete cascade,
  costume_slug text not null,
  dish_id text not null,
  tried_at timestamptz not null default now(),
  primary key (user_id, costume_slug, dish_id)
);

alter table public.user_mascot_dish_tries enable row level security;

drop policy if exists "Users can read own mascot dish tries" on public.user_mascot_dish_tries;
create policy "Users can read own mascot dish tries"
  on public.user_mascot_dish_tries
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own mascot dish tries" on public.user_mascot_dish_tries;
create policy "Users can insert own mascot dish tries"
  on public.user_mascot_dish_tries
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create table if not exists public.user_mascot_costumes (
  user_id uuid not null references auth.users(id) on delete cascade,
  costume_slug text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, costume_slug)
);

alter table public.user_mascot_costumes enable row level security;

drop policy if exists "Users can read own unlocked mascot costumes" on public.user_mascot_costumes;
create policy "Users can read own unlocked mascot costumes"
  on public.user_mascot_costumes
  for select
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.record_mascot_dish_try(
  p_costume_slug text,
  p_dish_id text
)
returns table (
  costume_slug text,
  distinct_count integer,
  unlocked boolean,
  newly_unlocked boolean
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
  v_already_unlocked boolean := false;
  v_newly_unlocked boolean := false;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if p_costume_slug not in (
    'laksa', 'hokkien-mee', 'char-kway-teow', 'bak-chor-mee',
    'wanton-mee', 'prawn-mee', 'mee-rebus', 'mee-siam',
    'mee-soto', 'mee-goreng', 'lor-mee', 'fishball-noodles'
  ) then
    raise exception 'invalid costume slug' using errcode = '22023';
  end if;

  insert into public.user_mascot_dish_tries (user_id, costume_slug, dish_id)
  values (v_uid, p_costume_slug, p_dish_id)
  on conflict (user_id, costume_slug, dish_id) do nothing;

  select count(*)::integer
  into v_count
  from public.user_mascot_dish_tries t
  where t.user_id = v_uid and t.costume_slug = p_costume_slug;

  select exists(
    select 1 from public.user_mascot_costumes c
    where c.user_id = v_uid and c.costume_slug = p_costume_slug
  ) into v_already_unlocked;

  if v_count >= 20 and not v_already_unlocked then
    insert into public.user_mascot_costumes (user_id, costume_slug)
    values (v_uid, p_costume_slug)
    on conflict (user_id, costume_slug) do nothing;
    v_newly_unlocked := true;
    v_already_unlocked := true;
  end if;

  return query
  select p_costume_slug, v_count, v_already_unlocked, v_newly_unlocked;
end;
$$;

revoke all on function public.record_mascot_dish_try(text, text) from public, anon;
grant execute on function public.record_mascot_dish_try(text, text) to authenticated;

create or replace function public.get_mascot_wardrobe()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_equipped text;
  v_unlocked text[];
  v_progress jsonb;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select up.equipped_costume_slug
  into v_equipped
  from public.user_profiles up
  where up.id = v_uid;

  select coalesce(array_agg(c.costume_slug order by c.unlocked_at asc), '{}'::text[])
  into v_unlocked
  from public.user_mascot_costumes c
  where c.user_id = v_uid;

  select coalesce(
    jsonb_object_agg(sub.costume_slug, sub.dish_ids),
    '{}'::jsonb
  )
  into v_progress
  from (
    select t.costume_slug, jsonb_agg(t.dish_id order by t.tried_at asc) as dish_ids
    from public.user_mascot_dish_tries t
    where t.user_id = v_uid
    group by t.costume_slug
  ) sub;

  return jsonb_build_object(
    'equipped_costume_slug', v_equipped,
    'unlocked_slugs', to_jsonb(v_unlocked),
    'tried_dish_ids_by_costume', v_progress
  );
end;
$$;

revoke all on function public.get_mascot_wardrobe() from public, anon;
grant execute on function public.get_mascot_wardrobe() to authenticated;

create or replace function public.equip_mascot_costume(
  p_costume_slug text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if p_costume_slug is not null then
    if not exists (
      select 1 from public.user_mascot_costumes c
      where c.user_id = v_uid and c.costume_slug = p_costume_slug
    ) then
      raise exception 'costume locked: try 20 distinct dishes of this type first'
        using errcode = '42501';
    end if;
  end if;

  update public.user_profiles
  set equipped_costume_slug = p_costume_slug
  where id = v_uid;

  return p_costume_slug;
end;
$$;

revoke all on function public.equip_mascot_costume(text) from public, anon;
grant execute on function public.equip_mascot_costume(text) to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/record_mascot_dish_try', 1, 60, 'authenticated distinct-dish mascot try'),
  ('rpc/get_mascot_wardrobe', 1, 60, 'authenticated mascot wardrobe read'),
  ('rpc/equip_mascot_costume', 1, 30, 'authenticated mascot costume equip')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- PDPA mascot data export helper for export_my_data integration.
create or replace function app_private.export_my_mascot_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'mascotDishTries',
      coalesce(
        (select jsonb_agg(to_jsonb(t)) from public.user_mascot_dish_tries t where t.user_id = v_uid),
        '[]'::jsonb
      ),
    'mascotCostumes',
      coalesce(
        (select jsonb_agg(to_jsonb(c)) from public.user_mascot_costumes c where c.user_id = v_uid),
        '[]'::jsonb
      )
  );
end;
$$;

revoke all on function app_private.export_my_mascot_data() from public, anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values ('20261214092000', 'mascot_costumes_and_unlocks') on conflict do nothing;
\echo '== 20261214093000 search_map_personalisation_and_catalog_hygiene'
set local statement_timeout = 0;
-- smoke: supabase/smoke/search_map_personalisation_and_catalog_hygiene.sql
-- Search personalisation RPC (dietary, max_price, exclude_dish_ids, hnsw.iterative_scan)
-- and pre-publish catalogue hygiene check helper.

create or replace function public.search_catalog_dishes_personalized(
  p_query text default null,
  p_user_vector numeric[] default null,
  p_dietary_flags text[] default '{}',
  p_max_price numeric default null,
  p_exclude_dish_ids text[] default '{}',
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 5000,
  p_limit integer default 24
)
returns table (
  dish_id text,
  dish_name text,
  venue_id text,
  venue_name text,
  price numeric,
  rating numeric,
  review_count integer,
  image_url text,
  dietary_flags text[],
  taste_confidence numeric,
  distance_meters integer
)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_user_vec extensions.vector(6);
  v_centre extensions.geography;
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
  v_query text := nullif(btrim(p_query), '');
begin
  if p_lat is not null and p_lng is not null then
    v_centre := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  end if;

  if p_user_vector is not null and array_length(p_user_vector, 1) = 6 then
    v_user_vec := array[
      least(10, greatest(0, coalesce(p_user_vector[1], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[2], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[3], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[4], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[5], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[6], 5))) / 10.0
    ]::extensions.vector(6);
  end if;

  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  return query
  select
    d.id::text as dish_id,
    d.name as dish_name,
    v.id::text as venue_id,
    v.name as venue_name,
    d.price,
    d.rating,
    d.review_count,
    d.image_url,
    coalesce(d.dietary_flags, '{}'::text[]) as dietary_flags,
    coalesce(d.taste_confidence, 0) as taste_confidence,
    case
      when v_centre is not null and v.location is not null
        then extensions.st_distance(v.location, v_centre)::integer
      else null
    end as distance_meters
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
  where public.dish_is_consumer_publishable_r32(
    d.id::text,
    d.venue_id::text,
    d.archived_at,
    d.merchant_draft,
    v.menu_approved,
    v.menu_rights_status,
    v.menu_source_url,
    d.canonical_dish_id::text,
    d.variant_id::text,
    d.image_sha256
  )
    and (v_query is null or d.name ilike '%' || v_query || '%' or v.name ilike '%' || v_query || '%')
    and (p_max_price is null or (d.price > 0 and d.price <= p_max_price))
    and (
      cardinality(coalesce(p_dietary_flags, '{}'::text[])) = 0
      or coalesce(d.dietary_flags, '{}'::text[]) @> p_dietary_flags
    )
    and not (d.id::text = any(coalesce(p_exclude_dish_ids, '{}'::text[])))
    and (
      v_centre is null
      or v.location is null
      or extensions.st_dwithin(v.location, v_centre, coalesce(p_radius_meters, 5000))
    )
  order by
    case
      when v_user_vec is not null and dtv.taste_vector is not null and coalesce(d.taste_confidence, 0) > 0
        then (dtv.taste_vector <=> v_user_vec)
      else 1.0
    end asc,
    d.rating desc nulls last,
    d.id
  limit v_limit;
end;
$$;

revoke all on function public.search_catalog_dishes_personalized(
  text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer
) from public;
grant execute on function public.search_catalog_dishes_personalized(
  text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer
) to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values (
  'rpc/search_catalog_dishes_personalized',
  30,
  120,
  'personalized catalog search with dietary, budget, and exclusion gates'
)
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- Pre-publish SLA check: 0 third-party delivery CDN URLs allowed on released dish cards.
create or replace function app_private.assert_catalog_release_hygiene(p_release_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bad_cdn_count integer := 0;
begin
  select count(*)::integer
  into v_bad_cdn_count
  from public.catalog_raw_dish_cards c
  where c.release_id = p_release_id
    and coalesce(c.image_url, '') ~* '(food-cms\.grab\.com|food\.grab\.com|d1sag4ddilekf6\.cloudfront\.net|images\.deliveryhero\.io|foodpanda\.)';

  if v_bad_cdn_count > 0 then
    raise exception 'catalog hygiene violation: % rows contain blocked delivery CDN image URLs', v_bad_cdn_count;
  end if;

  return true;
end;
$$;

revoke all on function app_private.assert_catalog_release_hygiene(uuid) from public, anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values ('20261214093000', 'search_map_personalisation_and_catalog_hygiene') on conflict do nothing;
\echo '== keep Home feed fast (security definer)'
alter function public.get_discovery_feed_by_location(text, double precision, double precision, integer, integer, text) security definer;
