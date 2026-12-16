// Photos the brand published on its own website (media_rights_status 'brand_official') show in
// the app; photos with no permission on record, and delivery-app photos, still do not.
import assert from "node:assert/strict";
import test from "node:test";

import { sanitizeCatalogCardImageUrl, sanitizeCatalogMediaUrl } from "./media";
import { readRepoFile } from "@/test/sourceContracts";

const MIGRATION = "supabase/migrations/20261216210000_brand_official_media_rights.sql";
const migration = readRepoFile(MIGRATION);
const rollback = readRepoFile(
  "supabase/rollbacks/20261216210000_brand_official_media_rights.down.sql",
);
const repository = readRepoFile("src/lib/services/supabase/supabaseRepository.ts");

const BRAND_PHOTO = "https://www.starbucks.com.sg/menu/latte.jpg";

test("a brand website photo shows once it is approved, and an unverified one stays hidden", () => {
  assert.equal(sanitizeCatalogMediaUrl(BRAND_PHOTO, "brand_official", true), BRAND_PHOTO);
  assert.equal(sanitizeCatalogMediaUrl(BRAND_PHOTO, "brand_official", false), undefined);
  assert.equal(sanitizeCatalogMediaUrl(BRAND_PHOTO, "unverified", true), undefined);
  assert.equal(
    sanitizeCatalogCardImageUrl(BRAND_PHOTO, "some_other_rpc", {
      rightsStatus: "brand_official",
      approvedForDisplay: true,
    }),
    BRAND_PHOTO,
  );
});

test("the server display rule allows brand_official and still hides delivery-app photos", () => {
  assert.match(
    migration,
    /not in \('merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official'\) then null/,
  );
  assert.match(
    migration,
    /catalog_url_is_delivery_app\(concat_ws\(' ', p_url, p_source_url\)\)\s+and coalesce\(p_rights_status, 'unverified'\) <> 'licensed' then null/,
  );
  assert.match(migration, /images\.unsplash\.com/);
  assert.match(migration, /set search_path = public, pg_catalog/);
  for (const table of ["dishes", "venues", "dish_images", "buildings"]) {
    assert.match(
      migration,
      new RegExp(
        `alter table public\\.${table} validate constraint ${table}_media_rights_status_check`,
      ),
    );
  }
  assert.doesNotMatch(
    migration,
    /\bupdate public\./,
    "the migration marks no rows; the data step does",
  );
});

test("the undo file restores the old rule and hides any brand_official photo again", () => {
  assert.doesNotMatch(rollback, /'licensed', 'brand_official'/);
  for (const table of ["dishes", "venues", "dish_images", "buildings"]) {
    assert.match(
      rollback,
      new RegExp(
        `update public\\.${table} set media_rights_status = 'unverified', media_approved_for_display = false where media_rights_status = 'brand_official'`,
      ),
    );
  }
});

test("the app's raw dish reads accept the same statuses as the server rule", () => {
  assert.match(repository, /DISPLAYABLE_MEDIA_RIGHTS_STATUSES = \[[^\]]*"brand_official"/);
  assert.match(repository, /if \(!DISPLAYABLE_MEDIA_RIGHTS_STATUSES\.includes\(rightsStatus\)\)/);
});
