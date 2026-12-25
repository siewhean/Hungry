import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import * as web from "./riveRuntime.web";

const read = (file: string) => readFileSync(file, "utf8");

test("the web build never loads the Rive package, so the app starts in a browser", () => {
  assert.doesNotMatch(read("src/features/paywall/riveRuntime.web.ts"), /@rive-app/);
  assert.match(read("src/features/paywall/MunchyMascot.tsx"), /riveRuntime/);
});

test("riveRuntime.web.ts names everything riveRuntime.ts exports, all missing", () => {
  const list = /export \{([^}]*)\}/.exec(read("src/features/paywall/riveRuntime.ts"))?.[1] ?? "";
  const names = list
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  assert.ok(names.includes("RiveView"));
  assert.deepEqual(Object.keys(web).sort(), names.sort());
  assert.ok(Object.values(web).every((value) => value === undefined));
});
