import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

type Storage = {
  getItem(name: string): Promise<string | null>;
  setItem(name: string, value: string): Promise<void>;
  removeItem(name: string): Promise<void>;
};
function load(
  file: string,
  primary: Storage,
  secure?: {
    getItemAsync: Storage["getItem"];
    setItemAsync: Storage["setItem"];
    deleteItemAsync: Storage["removeItem"];
  },
) {
  const source = readFileSync(path.join(process.cwd(), "src/store", file), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} as Record<string, Storage> };
  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    process: { env: {} },
    console,
    require(name: string) {
      if (name === "zustand/middleware")
        return { createJSONStorage: (get: () => Storage) => get() };
      if (name === "@react-native-async-storage/async-storage") return { default: primary };
      if (name === "expo-secure-store") {
        if (!secure) throw new Error("secure unavailable");
        return secure;
      }
      throw new Error(`Unexpected module: ${name}`);
    },
  });
  return file === "persistStorage.ts"
    ? module.exports.safeAsyncStorage
    : module.exports.hungrySecurePersistStorage;
}
function memory(initial: [string, string][] = []) {
  const values = new Map(initial);
  let failWrite = false;
  return {
    values,
    set fail(value: boolean) {
      failWrite = value;
    },
    adapter: {
      getItem: async (name: string) => values.get(name) ?? null,
      setItem: async (name: string, value: string) => {
        if (failWrite) throw new Error("unavailable");
        values.set(name, value);
      },
      removeItem: async (name: string) => {
        if (failWrite) throw new Error("unavailable");
        values.delete(name);
      },
    },
  };
}
function secureAdapter(store: ReturnType<typeof memory>) {
  return {
    getItemAsync: store.adapter.getItem,
    setItemAsync: store.adapter.setItem,
    deleteItemAsync: store.adapter.removeItem,
  };
}

test("CR-S02 app fallback remains authoritative then reconciles primary without breaking public raw storage", async () => {
  const primary = memory([["key", "V1"]]);
  primary.fail = true;
  const storage = load("persistStorage.ts", primary.adapter);
  await storage.setItem("key", "V2");
  assert.equal(await storage.getItem("key"), "V2");
  primary.fail = false;
  assert.equal(await storage.getItem("key"), "V2");
  assert.equal(primary.values.get("key"), "V2");
  await storage.setItem("key", "V3");
  assert.equal(await storage.getItem("key"), "V3");
});

test("CR-S02 app failed removal stays authoritative and cleans legacy before retiring tombstone", async () => {
  const primary = memory([["key", "V1"]]);
  const legacy = memory([["key", "legacy"]]);
  const storage = load("persistStorage.ts", primary.adapter, secureAdapter(legacy));
  primary.fail = true;
  await storage.removeItem("key");
  assert.equal(await storage.getItem("key"), null);
  primary.fail = false;
  assert.equal(await storage.getItem("key"), null);
  assert.equal(primary.values.has("key"), false);
  assert.equal(legacy.values.has("key"), false);
});

test("CR-S02 secure fallback wins over stale primary, including restart and recovery", async () => {
  const fallback = memory();
  const secure = memory([["key", "V1"]]);
  secure.fail = true;
  let storage = load("secureStorage.ts", fallback.adapter, secureAdapter(secure));
  await storage.setItem("key", "V2");
  assert.equal(await storage.getItem("key"), "V2");
  storage = load("secureStorage.ts", fallback.adapter, secureAdapter(secure));
  assert.equal(await storage.getItem("key"), "V2");
  secure.fail = false;
  assert.equal(await storage.getItem("key"), "V2");
  assert.equal(secure.values.get("key"), "V2");
  assert.equal(fallback.values.has("hungry-secure-fallback-v1:key"), false);
});

test("CR-S02 secure deletion tombstone survives restart and retires stale secure/legacy data", async () => {
  const fallback = memory([["key", "old fallback"]]);
  const secure = memory([["key", "V1"]]);
  secure.fail = true;
  let storage = load("secureStorage.ts", fallback.adapter, secureAdapter(secure));
  await storage.removeItem("key");
  storage = load("secureStorage.ts", fallback.adapter, secureAdapter(secure));
  assert.equal(await storage.getItem("key"), null);
  secure.fail = false;
  assert.equal(await storage.getItem("key"), null);
  assert.equal(secure.values.has("key"), false);
  assert.equal(fallback.values.has("key"), false);
});

test("CR-S02 serializes same-key writes so an older completion cannot overwrite a newer value", async () => {
  const primary = memory();
  let release!: () => void;
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const storage = load("persistStorage.ts", {
    ...primary.adapter,
    async setItem(name, value) {
      if (value === "V1") {
        entered();
        await gate;
      }
      await primary.adapter.setItem(name, value);
    },
  });
  const first = storage.setItem("key", "V1");
  await started;
  const second = storage.setItem("key", "V2");
  release();
  await Promise.all([first, second]);
  assert.equal(await storage.getItem("key"), "V2");
});

test("preserves CR-S01 main fix: missing secure module never deletes the sole legacy copy", async () => {
  const fallback = memory([["key", "legacy"]]);
  const storage = load("secureStorage.ts", fallback.adapter);
  assert.equal(await storage.getItem("key"), "legacy");
  assert.equal(await storage.getItem("key"), "legacy");
  assert.equal(fallback.values.get("key"), "legacy");
});

for (const replacement of [null, "V2"]) {
  test(`CR-R2-01 fallback read failure after restart cannot resurrect V1 after ${replacement === null ? "deletion" : "replacement"}`, async () => {
    const fallback = memory();
    const secure = memory([["key", "V1"]]);
    secure.fail = true;
    let storage = load("secureStorage.ts", fallback.adapter, secureAdapter(secure));
    if (replacement === null) await storage.removeItem("key");
    else await storage.setItem("key", replacement);
    let failRead = true;
    let secureReads = 0;
    storage = load(
      "secureStorage.ts",
      {
        ...fallback.adapter,
        async getItem(name) {
          if (failRead) throw new Error("fallback read unavailable");
          return fallback.adapter.getItem(name);
        },
      },
      {
        ...secureAdapter(secure),
        async getItemAsync(name) {
          secureReads += 1;
          return secure.adapter.getItem(name);
        },
      },
    );
    await assert.rejects(async () => storage.getItem("key"), /fallback read unavailable/);
    assert.equal(secureReads, 0);
    assert.equal(secure.values.get("key"), "V1");
    assert.equal(
      fallback.values.get("hungry-secure-fallback-v1:key"),
      JSON.stringify({ value: replacement }),
    );
    failRead = false;
    secure.fail = false;
    assert.equal(await storage.getItem("key"), replacement);
    assert.equal(secure.values.get("key") ?? null, replacement);
    assert.equal(fallback.values.has("hungry-secure-fallback-v1:key"), false);
  });
}
