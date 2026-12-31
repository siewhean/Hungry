import assert from "node:assert/strict";
import test from "node:test";
import { readRepoFile } from "@/test/sourceContracts";

test("signup and profile edit use the shared handle claim and inline error handling", () => {
  const signup = readRepoFile("src/app/screens/auth/SignupHandleField.tsx");
  const editor = readRepoFile("src/app/screens/profile/ProfileHandleEditor.tsx");
  const persistence = readRepoFile("src/features/profile/pendingProfileIdentity.ts");

  assert.match(signup, /isValidProfileHandle/);
  assert.match(readRepoFile("src/app/screens/auth/SignUpScreen.tsx"), /suggestProfileHandle/);
  assert.match(editor, /claimProfileHandle/);
  assert.match(editor, /profileHandleError/);
  assert.match(persistence, /expiresAt/);
  assert.match(persistence, /hashEmail\(profile\.email\)/);
});

test("launch sections use published places and supplemental search renders dedicated rows", () => {
  assert.match(
    readRepoFile("src/app/screens/discover/DiscoverHomeScreen.tsx"),
    /useEndlessPlacesRail\(/,
  );
  assert.match(readRepoFile("src/features/discover/useEndlessPlacesRail.ts"), /listPlaces/);
  assert.match(
    readRepoFile("src/features/review/ZoneFirstReviewDishes.tsx"),
    /listLaunchZonePlaces|listPopularNearby/,
  );
  assert.match(readRepoFile("src/features/saved/ZoneStarterLists.tsx"), /listLaunchZonePlaces/);
  const results = readRepoFile("src/features/search/SearchSupplementalResults.tsx");
  assert.match(results, /Reviews|ReviewDetail/);
  assert.match(results, /handle|person/i);
});

test("server-backed Passport and onboarding delegate private operations to their repositories", () => {
  assert.match(readRepoFile("src/features/passport/serverMoments.ts"), /claimPassportMoments/);
  assert.match(readRepoFile("src/lib/services/supabase/onboardingPicks.ts"), /rpc\(/);
  assert.match(
    readRepoFile("src/lib/services/waveAccountOperations.ts"),
    /rpc\("apply_dish_intent"/,
  );
  assert.match(readRepoFile("src/lib/services/runtimeConfig.ts"), /rpc\("get_app_runtime_config"/);
});
