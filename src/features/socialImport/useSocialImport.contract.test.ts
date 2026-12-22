import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const controller = readFileSync("src/features/socialImport/useSocialImport.ts", "utf8");
const app = readFileSync("src/app/AppBody.tsx", "utf8");

test("useSocialImport starts once in the root and drains after auth on both native entry paths", () => {
  assert.match(
    app,
    /useStartSocialImport\(isBootstrapReady && isAuthReady && !configurationError\)/,
  );
  assert.match(controller, /AppState.addEventListener\("change"/);
  assert.match(
    controller,
    /DeviceEventEmitter.addListener\("HungryShareInboxChanged", scheduleDrain\)/,
  );
  assert.match(
    controller,
    /await local.setOwner\(account\);\s+const received = await local.read\(\)/,
  );
  assert.match(controller, /await commit\(updated\);[\s\S]*?await local.acknowledge\(id\)/);
});

test("account changes clear cached imports and fence in-flight list results", () => {
  assert.match(
    controller,
    /function switchOwner\(\)[\s\S]*?accountVersion \+= 1;[\s\S]*?cloud.clear\(\)/,
  );
  assert.match(
    controller,
    /await getSocialImportService\(\)\.list\(account,[\s\S]*?version !== accountVersion/,
  );
});
