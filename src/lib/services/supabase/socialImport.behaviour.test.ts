import assert from "node:assert/strict";
import test, { before, beforeEach } from "node:test";
import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();
const owner = "11111111-1111-4111-8111-111111111111";
const row = {
  id: "saved-link",
  request_id: "device-draft",
  source_url: "https://example.com/post",
  note: "A private note",
  created_at: "2026-11-27T00:00:00Z",
  revision: 1,
  venue_id: null,
  venue_name: null,
  dish_id: null,
  dish_name: null,
};
let service: typeof import("./socialImport").socialImportService;
before(async () => {
  service = (await import("./socialImport")).socialImportService;
});
beforeEach(() => {
  fake.rpc = {};
  fake.rpcCalls.length = 0;
});

test("save_shared_food replays the same request ID and maps an accepted private draft", async () => {
  fake.rpc.save_shared_food = () => ({ data: row, error: null });
  const record = await service.save(owner, "device-draft", {
    sourceUrl: row.source_url,
    note: row.note,
  });
  assert.equal(record?.id, row.id);
  assert.equal(record?.localId, row.request_id);
  assert.equal(record?.pending, false);
  assert.deepEqual(fake.callsTo("save_shared_food")[0].args, {
    p_expected_owner: owner,
    p_request_id: "device-draft",
    p_source_url: row.source_url,
    p_source_key: row.source_url,
    p_note: row.note,
  });
  fake.rpc.save_shared_food = () => ({ data: null, error: null });
  assert.equal(
    await service.save(owner, "device-draft", { sourceUrl: row.source_url, note: row.note }),
    null,
  );
});

test("list, get, confirm and delete fence reads and writes to the expected account", async () => {
  fake.rpc.list_shared_food = () => ({ data: [row], error: null });
  fake.rpc.get_shared_food = () => ({ data: row, error: null });
  fake.rpc.confirm_shared_food = () => ({
    data: {
      ...row,
      revision: 2,
      venue_id: "stall",
      venue_name: "Stall",
      dish_id: "dish",
      dish_name: "Dish",
    },
    error: null,
  });
  fake.rpc.delete_shared_food = () => ({ data: true, error: null });
  const [record] = await service.list(owner, 1, { id: "cursor", createdAt: row.created_at });
  assert.equal(record.note, row.note);
  assert.deepEqual(fake.callsTo("list_shared_food")[0].args, {
    p_expected_owner: owner,
    p_before: row.created_at,
    p_before_id: "cursor",
    p_limit: 1,
  });
  assert.deepEqual(await service.get(owner, row.id), record);
  assert.equal((await service.confirm(owner, record, "stall", "dish"))?.dishName, "Dish");
  assert.equal(fake.callsTo("confirm_shared_food")[0].args.p_revision, 1);
  assert.ok(await service.remove(owner, row.id));
  assert.ok(fake.rpcCalls.every((call) => call.args.p_expected_owner === owner));
});

test("the service preserves retry classification without throwing private RPC details", async () => {
  fake.rpc.get_shared_food = () => ({ data: null, error: { code: "42501", message: row.note } });
  await assert.rejects(service.get(owner, row.id), {
    code: "42501",
    message: "The shared item could not be updated.",
  });
});
