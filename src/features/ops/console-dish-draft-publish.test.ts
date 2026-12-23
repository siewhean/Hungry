// Ops publish a menu photo draft as a dish from the website console, without a merchant account.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach, before } from "node:test";

type Call = { url: URL; method: string; body: unknown; prefer: string | null };

const DRAFT_ID = "11111111-2222-4333-8444-555555555555";
const NOW = new Date("2026-12-16T03:00:00Z");
const ACTOR = {
  email: "ops@example.test",
  role: "ops",
  userId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
};

// The website is outside the app's TypeScript project, so the module is loaded by a path
// the type checker does not follow, and only the parts this test uses are typed here.
const DISH_DRAFTS_MODULE = "../../../marketing/website/web-v2/src/lib/supabase/dishDrafts";
type ReviewResult = Record<string, unknown>;
type DishDraftsModule = {
  DishDraftConflictError: new (...args: never[]) => Error;
  DishDraftInvalidError: new (...args: never[]) => Error;
  listOpenDishDrafts: () => Promise<Record<string, any>[]>;
  reviewDishDraft: (
    actor: typeof ACTOR,
    draftId: string,
    action: "publish" | "reject",
    audit: (input: never) => unknown,
    now: Date,
  ) => Promise<ReviewResult>;
};
let mod: DishDraftsModule;
const originalFetch = globalThis.fetch;

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
  mod = (await import(DISH_DRAFTS_MODULE)) as DishDraftsModule;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function draft(overrides: Record<string, unknown> = {}) {
  return {
    building_id: "bld-1",
    currency: "SGD",
    extraction_confidence: 0.82,
    id: DRAFT_ID,
    name: "Duck Noodles (Soup)",
    price_cents: 450,
    promoted_dish_id: null,
    review_status: "pending",
    venue_id: "ven-BL201140003",
    ...overrides,
  };
}

/** Answers PostgREST calls from a handler and records each one. */
function stub(answer: (call: Call) => unknown) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const call = {
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      method: init?.method ?? "GET",
      prefer: headers.get("Prefer"),
      url: new URL(String(input)),
    };
    calls.push(call);
    return new Response(JSON.stringify(answer(call) ?? []), { status: 200 });
  }) as typeof fetch;
  return calls;
}

function audits() {
  const events: { action: string; targetId?: string; metadata?: Record<string, unknown> }[] = [];
  return { events, audit: async (input: (typeof events)[number]) => void events.push(input) };
}

test("publishing makes one dish the app can show, then moves the draft to promoted if it is still open", async () => {
  const calls = stub((call) => {
    if (call.method === "GET") return [draft()];
    if (call.url.pathname.endsWith("/dishes_draft") && call.method === "PATCH")
      return [{ id: DRAFT_ID }];
    return [];
  });
  const { events, audit } = audits();
  const result = await mod.reviewDishDraft(ACTOR, DRAFT_ID, "publish", audit, NOW);

  assert.deepEqual(result, {
    alreadyPublished: false,
    dishId: `dish-from-${DRAFT_ID}`,
    status: "promoted",
  });
  const insert = calls.find((call) => call.url.pathname.endsWith("/dishes"));
  assert.ok(insert);
  assert.equal(insert.method, "POST");
  assert.equal(insert.url.searchParams.get("on_conflict"), "id");
  assert.match(insert.prefer ?? "", /resolution=ignore-duplicates/);
  const dish = insert.body as Record<string, unknown>;
  assert.equal(dish.id, `dish-from-${DRAFT_ID}`);
  assert.equal(dish.venue_id, "ven-BL201140003");
  assert.equal(dish.building_id, "bld-1");
  assert.equal(dish.price, 4.5);
  assert.equal(dish.price_range, "S$4.50");
  assert.equal(dish.price_confidence, "counter_price");
  assert.equal(dish.menu_approved_for_display, true, "the catalog only shows approved menu rows");
  assert.equal(dish.menu_rights_status, "user_submitted");
  assert.equal(dish.menu_verified_by, ACTOR.userId);
  assert.equal(dish.source_confidence, 0.82);

  const patch = calls.find(
    (call) => call.url.pathname.endsWith("/dishes_draft") && call.method === "PATCH",
  );
  assert.ok(patch);
  assert.equal(patch.url.searchParams.get("promoted_dish_id"), "is.null");
  assert.equal(patch.url.searchParams.get("review_status"), "in.(pending,edited,accepted)");
  assert.deepEqual(patch.body, {
    promoted_dish_id: `dish-from-${DRAFT_ID}`,
    review_status: "promoted",
    reviewed_at: NOW.toISOString(),
    reviewed_by: ACTOR.userId,
  });
  assert.deepEqual(
    events.map((event) => event.action),
    ["dish_draft_published"],
  );
});

test("a second press, or one racing the first, changes nothing and is not audited twice", async () => {
  stub((call) => (call.method === "GET" ? [draft()] : []));
  const { events, audit } = audits();
  const result = await mod.reviewDishDraft(ACTOR, DRAFT_ID, "publish", audit, NOW);
  assert.equal(result.alreadyPublished, true);
  assert.equal(events.length, 0);

  const calls = stub((call) =>
    call.method === "GET" ? [draft({ promoted_dish_id: "dish-x", review_status: "promoted" })] : [],
  );
  const repeat = await mod.reviewDishDraft(ACTOR, DRAFT_ID, "publish", audit, NOW);
  assert.deepEqual(repeat, { alreadyPublished: true, dishId: "dish-x", status: "promoted" });
  assert.equal(calls.length, 1, "an already published draft only reads");
});

test("a draft with no price, no name or a closed status is not published", async () => {
  const { audit } = audits();
  for (const [overrides, error] of [
    [{ price_cents: null }, mod.DishDraftInvalidError],
    [{ price_cents: 0 }, mod.DishDraftInvalidError],
    [{ name: "  " }, mod.DishDraftInvalidError],
    [{ review_status: "rejected" }, mod.DishDraftConflictError],
    [{ review_status: "duplicate" }, mod.DishDraftConflictError],
  ] as const) {
    const calls = stub((call) => (call.method === "GET" ? [draft(overrides)] : []));
    await assert.rejects(mod.reviewDishDraft(ACTOR, DRAFT_ID, "publish", audit, NOW), error);
    assert.equal(calls.filter((call) => call.method !== "GET").length, 0, "nothing is written");
  }
  await assert.rejects(
    mod.reviewDishDraft(ACTOR, "not-a-uuid", "publish", audit, NOW),
    mod.DishDraftInvalidError,
  );
});

test("rejecting only moves an open draft, and says so when it was already decided", async () => {
  const calls = stub((call) => (call.method === "GET" ? [draft()] : [{ id: DRAFT_ID }]));
  const { events, audit } = audits();
  assert.deepEqual(await mod.reviewDishDraft(ACTOR, DRAFT_ID, "reject", audit, NOW), {
    status: "rejected",
  });
  const patch = calls.find((call) => call.method === "PATCH");
  assert.equal(patch?.url.searchParams.get("promoted_dish_id"), "is.null");
  assert.equal((patch?.body as Record<string, unknown>).review_status, "rejected");
  assert.equal(
    calls.some((call) => call.url.pathname.endsWith("/dishes")),
    false,
  );
  assert.deepEqual(
    events.map((event) => event.action),
    ["dish_draft_rejected"],
  );

  stub((call) => (call.method === "GET" ? [draft()] : []));
  await assert.rejects(
    mod.reviewDishDraft(ACTOR, DRAFT_ID, "reject", audit, NOW),
    mod.DishDraftConflictError,
  );
});

test("the open list reads drafts and stall names in two calls, and flags drafts with no price", async () => {
  const calls = stub((call) =>
    call.url.pathname.endsWith("/venues")
      ? [{ id: "ven-1", name: "Heng Huat Boneless Duck Noodles" }]
      : [
          draft({ id: "d1", venue_id: "ven-1" }),
          draft({ id: "d2", venue_id: "ven-1", price_cents: null, name: "Duck Wings" }),
        ],
  );
  const records = await mod.listOpenDishDrafts();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.searchParams.get("review_status"), "in.(pending,edited,accepted)");
  assert.deepEqual(
    records.map((record) => [
      record.title,
      record.subtitle,
      record.metadata.price,
      record.metadata.kind,
    ]),
    [
      ["Duck Noodles (Soup)", "Heng Huat Boneless Duck Noodles", "S$4.50", "dish_draft"],
      ["Duck Wings", "Heng Huat Boneless Duck Noodles", "No price read", "dish_draft"],
    ],
  );
});

test("the console route needs an ops role, same-origin protection and a rate limit", () => {
  const route = readFileSync(
    "marketing/website/web-v2/src/app/api/console/dish-drafts/[draftId]/route.ts",
    "utf8",
  );
  assert.match(route, /requireConsoleRole\(auth, "ops"\)/);
  assert.match(route, /requireConsoleMutationProtection\(request\)/);
  assert.match(route, /await requireRateLimit\(request/);
  assert.match(route, /DishDraftConflictError\)[\s\S]*return jsonError\(error\.message, 409\)/);
});
