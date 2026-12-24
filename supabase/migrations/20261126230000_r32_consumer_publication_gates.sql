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
