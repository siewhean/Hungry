import assert from "node:assert/strict";
import test from "node:test";

import { FakeSupabase, json, loadEdgeFunction, post, type QueryCall, type Result } from "./harness";

const ENV = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service-role",
  GOOGLE_CLOUD_VISION_API_KEY: "vision-key",
  GEMINI_API_KEY: "gemini-key",
  INGEST_MENU_PHOTO_ALLOWED_ORIGINS: "https://usehungry.com",
};
const NOW = new Date("2026-10-22T04:00:00Z");
const SUBMISSION = {
  id: "sub-1",
  venue_id: "ven-1",
  building_id: "b-1",
  submitted_by: "u1",
  storage_bucket: "menu-photos",
  storage_path: "u1/menu.jpg",
  ocr_attempts: 0,
  ocr_status: "pending",
};

interface Options {
  submission?: Record<string, unknown> | null;
  claim?: Result;
  rate?: unknown;
  rateError?: boolean;
  completion?: Result;
  signed?: Result;
  imageType?: string | null;
  imageStatus?: number;
  visionText?: string;
  visionStatus?: number;
  gemini?: unknown;
  geminiStatus?: number;
  env?: Record<string, string>;
  /** The caller's AI-features consent row: true (default), false, or a lookup failure. */
  consent?: boolean | "error";
}

async function load(options: Options = {}) {
  const supabase = new FakeSupabase();
  supabase.getUser = async () => ({ data: { user: { id: "u1" } }, error: null });
  supabase.tables.menu_photo_submissions = (query: QueryCall) => {
    const update = query.ops.find(([op]) => op === "update");
    if (!update) return { data: "submission" in options ? options.submission : SUBMISSION };
    if ((update[1][0] as { ocr_status?: string }).ocr_status === "processing") {
      return (
        options.claim ?? { data: { ...SUBMISSION, ocr_attempts: 1, ocr_status: "processing" } }
      );
    }
    return { data: null };
  };
  supabase.tables.privacy_settings = () =>
    options.consent === "error"
      ? { data: null, error: { message: "down" } }
      : { data: { ai_search_consent: options.consent ?? true } };
  supabase.rpc.app_can_make_user_request = () =>
    options.rateError
      ? { error: { message: "down" } }
      : { data: "rate" in options ? options.rate : true };
  supabase.rpc.app_finish_menu_photo_ingestion = ({ p_items }) =>
    options.completion ?? { data: (p_items as unknown[]).length };
  supabase.storage.createSignedUrl = () =>
    options.signed ?? { data: { signedUrl: "https://storage.test/signed.jpg" } };

  const fetches: string[] = [];
  const fetchFake = (async (url: string, init?: RequestInit) => {
    fetches.push(url);
    if (url.startsWith("https://storage.test/")) {
      const type = options.imageType === undefined ? "image/jpeg" : options.imageType;
      return new Response(new Uint8Array([1, 2, 3]), {
        status: options.imageStatus ?? 200,
        headers: type ? { "content-type": type } : {},
      });
    }
    if (url.startsWith("https://vision.googleapis.com/")) {
      return new Response(
        JSON.stringify({
          responses: [
            {
              fullTextAnnotation: { text: options.visionText ?? "Laksa $6.50\nChicken Rice 5.00" },
            },
          ],
        }),
        {
          status: options.visionStatus ?? 200,
        },
      );
    }
    if (url.includes("generativelanguage.googleapis.com")) {
      const text =
        typeof options.gemini === "string" ? options.gemini : JSON.stringify(options.gemini ?? []);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
        status: options.geminiStatus ?? 200,
      });
    }
    throw new Error(`unexpected fetch ${url} ${init?.method}`);
  }) as unknown as typeof fetch;

  const handler = await loadEdgeFunction("ingest-menu-photo", {
    env: { ...ENV, ...options.env },
    supabase,
    fetch: fetchFake,
    now: NOW,
  });
  return { supabase, handler, fetches };
}

const ORIGIN = { origin: "https://usehungry.com" };
const ingest = (body: unknown = { submissionId: "sub-1" }, headers: Record<string, string> = {}) =>
  post(body, "user-jwt", { ...ORIGIN, ...headers });
const status = async (response: Response) => [response.status, (await json(response)).error];

function finalUpdate(supabase: FakeSupabase) {
  return supabase
    .queriesOn("menu_photo_submissions")
    .map(
      (query) =>
        query.ops.find(([op]) => op === "update")?.[1][0] as Record<string, unknown> | undefined,
    )
    .filter((fields) => fields && fields.ocr_status !== "processing")
    .at(-1);
}

test("ingest-menu-photo handles CORS: allowed origin, native clients, and strangers", async () => {
  const { handler } = await load();
  const preflight = await handler(
    new Request("https://edge.test/fn", { method: "OPTIONS", headers: ORIGIN }),
  );
  assert.equal(preflight.status, 200);
  assert.equal(preflight.headers.get("access-control-allow-origin"), ORIGIN.origin);

  const stranger = await handler(
    ingest({ submissionId: "sub-1" }, { origin: "https://evil.example" }),
  );
  assert.equal(stranger.status, 403);

  const native = await handler(post({ submissionId: "sub-1" }, "user-jwt"));
  assert.equal(native.status, 200, "a native request without Origin is allowed");
  assert.equal(native.headers.get("access-control-allow-origin"), "*");
});

test("ingest-menu-photo needs POST, its keys, and a signed-in caller", async () => {
  const { handler } = await load();
  assert.equal(
    (await handler(new Request("https://edge.test/fn", { method: "GET", headers: ORIGIN }))).status,
    405,
  );

  assert.equal(
    (await (await load({ env: { SUPABASE_ANON_KEY: "" } })).handler(ingest())).status,
    500,
  );
  assert.deepEqual(
    await status(
      await (await load({ env: { GOOGLE_CLOUD_VISION_API_KEY: "" } })).handler(ingest()),
    ),
    [500, "missing_vision_api_key"],
  );
  assert.deepEqual(
    await status(await handler(post({ submissionId: "sub-1" }, undefined, ORIGIN))),
    [401, "missing_authorization"],
  );

  const badJwt = await load();
  badJwt.supabase.getUser = async () => ({ data: { user: null }, error: { message: "expired" } });
  assert.deepEqual(await status(await badJwt.handler(ingest())), [401, "invalid_authorization"]);
});

test("ingest-menu-photo only works on the caller's own queued submission", async () => {
  assert.deepEqual(await status(await (await load()).handler(ingest({}))), [
    400,
    "submission_id_required",
  ]);
  assert.deepEqual(await status(await (await load({ submission: null })).handler(ingest())), [
    404,
    "submission_not_found",
  ]);
  assert.deepEqual(
    await status(
      await (
        await load({ submission: { ...SUBMISSION, submitted_by: "someone-else" } })
      ).handler(ingest()),
    ),
    [403, "forbidden_submission"],
  );
  const processing = await load({ submission: { ...SUBMISSION, ocr_status: "processing" } });
  assert.deepEqual(await status(await processing.handler(ingest())), [409, "submission_not_queued"]);
  for (const [ocr_status, extractedCount] of [["succeeded", 2], ["skipped", 0]] as const) {
    const completed = await load({
      submission: { ...SUBMISSION, ocr_status, vision_response: { extractedCount } },
    });
    assert.deepEqual(await json(await completed.handler(ingest())), {
      ok: true, submissionId: "sub-1", extracted: extractedCount,
    });
    assert.equal(completed.fetches.length, 0);
    assert.equal(completed.supabase.callsTo("app_finish_menu_photo_ingestion").length, 0);
  }
  assert.deepEqual(
    await status(
      await (
        await load({ submission: { ...SUBMISSION, ocr_status: "failed", ocr_attempts: 3 } })
      ).handler(ingest()),
    ),
    [429, "ocr_retry_limit_exceeded"],
  );
  const retry = await load({
    submission: { ...SUBMISSION, ocr_status: "failed", ocr_attempts: 2 },
  });
  assert.equal(
    (await retry.handler(ingest())).status,
    200,
    "a failed submission may be retried until the third attempt",
  );
});

test("only an unchanged expired OCR attempt can be reclaimed with a new job ID", async () => {
  const processing = {
    ...SUBMISSION,
    ocr_status: "processing",
    ocr_job_id: "former-job",
    ocr_attempts: 1,
    updated_at: new Date(NOW.getTime() - 10 * 60 * 1000).toISOString(),
  };
  const fresh = await load({ submission: { ...processing, updated_at: NOW.toISOString() } });
  assert.deepEqual(await status(await fresh.handler(ingest())), [409, "submission_not_queued"]);
  assert.equal(fresh.fetches.length, 0);

  const denied = await load({ submission: processing, consent: false });
  assert.deepEqual(await status(await denied.handler(ingest())), [403, "ai_search_consent_required"]);
  assert.equal(denied.supabase.queriesOn("menu_photo_submissions").length, 1);

  const lost = await load({ submission: processing, claim: { data: null } });
  assert.deepEqual(await status(await lost.handler(ingest())), [409, "submission_not_queued"]);
  assert.equal(lost.fetches.length, 0);

  const reclaimed = await load({ submission: processing });
  assert.equal((await reclaimed.handler(ingest())).status, 200);
  const claim = reclaimed.supabase.queriesOn("menu_photo_submissions")[1].ops;
  const update = claim.find(([operation]) => operation === "update")?.[1][0] as typeof processing;
  assert.equal(update.ocr_attempts, 2);
  assert.notEqual(update.ocr_job_id, processing.ocr_job_id);
  assert.ok(claim.some(([operation, args]) =>
    operation === "eq" && args[0] === "updated_at" && args[1] === processing.updated_at));
  assert.equal(
    reclaimed.supabase.rpcCalls.find((call) => call.name === "app_finish_menu_photo_ingestion")
      ?.args.p_ocr_job_id,
    update.ocr_job_id,
  );
  const exhausted = await load({ submission: { ...processing, ocr_attempts: 3 } });
  assert.deepEqual(await status(await exhausted.handler(ingest())), [429, "ocr_retry_limit_exceeded"]);
  assert.equal(finalUpdate(exhausted.supabase)?.ocr_status, "failed");
  assert.equal(exhausted.fetches.length, 0);
});

test("ingest-menu-photo is rate limited per user and claims the submission atomically", async () => {
  const limited = await load({ rate: false });
  assert.deepEqual(await status(await limited.handler(ingest())), [429, "rate_limited"]);
  assert.deepEqual(limited.supabase.callsTo("app_can_make_user_request")[0].args, {
    p_actor_user_id: "u1",
    p_action: "ingest-menu-photo",
    p_limit: 10,
  });
  assert.deepEqual(await status(await (await load({ rateError: true })).handler(ingest())), [
    429,
    "rate_limited",
  ]);

  const lost = await load({ claim: { data: null } });
  assert.deepEqual(await status(await lost.handler(ingest())), [409, "submission_not_queued"]);
  assert.equal(lost.fetches.length, 0, "a lost claim means no vision spend");

  const { handler, supabase } = await load();
  await handler(ingest());
  const claim = supabase.queriesOn("menu_photo_submissions")[1].ops;
  assert.deepEqual(claim.find(([op]) => op === "in")![1], ["ocr_status", ["pending", "failed"]]);
  assert.deepEqual(claim.find(([op]) => op === "lt")![1], ["ocr_attempts", 3]);
  assert.deepEqual(claim.find(([op, args]) => op === "eq" && args[0] === "submitted_by")![1], [
    "submitted_by",
    "u1",
  ]);
  assert.equal((claim[0][1][0] as { ocr_attempts: number }).ocr_attempts, 1);
  assert.deepEqual(
    claim.find(([op, args]) => op === "eq" && args[0] === "ocr_attempts")![1],
    ["ocr_attempts", Number(SUBMISSION.ocr_attempts ?? 0)],
    "the claim only matches the attempt count that was just read, so two callers cannot both win",
  );
});

test("ingest-menu-photo reads the photo, runs OCR, and saves each line as a pending draft dish (fallback parser)", async () => {
  const { handler, supabase, fetches } = await load({ gemini: [] });
  const body = await json(await handler(ingest()));
  assert.deepEqual(body, { ok: true, submissionId: "sub-1", extracted: 2 });
  assert.ok(fetches[0].startsWith("https://storage.test/"));
  assert.ok(
    fetches[1].startsWith("https://vision.googleapis.com/v1/images:annotate?key=vision-key"),
  );

  const completions = supabase.callsTo("app_finish_menu_photo_ingestion");
  assert.equal(completions.length, 1);
  const { p_submission_id, p_submitted_by, p_ocr_job_id, p_items, p_ocr_text } = completions[0].args;
  assert.equal(p_submission_id, "sub-1");
  assert.equal(p_submitted_by, "u1");
  const claim = supabase.queriesOn("menu_photo_submissions")[1].ops[0][1][0] as {
    ocr_job_id: string;
  };
  assert.equal(p_ocr_job_id, claim.ocr_job_id);
  assert.deepEqual(p_items, [
    { name: "Laksa", price_cents: 650, modifiers: [], extraction_confidence: 0.72 },
    { name: "Chicken Rice", price_cents: 500, modifiers: [], extraction_confidence: 0.72 },
  ]);
  assert.match(String(p_ocr_text), /Laksa/);
  assert.equal(supabase.queriesOn("dishes_draft").length, 0);
  assert.equal(finalUpdate(supabase), undefined);

});

test("ingest-menu-photo prefers the Gemini extraction, cleans it, and falls back when it is unusable", async () => {
  const gemini = [
    {
      name: "  Bak Chor Mee ",
      price: 5.5,
      modifiers: ["extra vinegar", " "],
      extraction_confidence: 3,
    },
    { name: "", price: 1 },
    { name: "Fishball Soup", price: "cheap", extraction_confidence: -1 },
  ];
  const { handler, supabase } = await load({ gemini });
  assert.equal((await json(await handler(ingest()))).extracted, 2);
  const inserts = supabase.callsTo("app_finish_menu_photo_ingestion")[0].args.p_items as
    Record<string, unknown>[];
  assert.deepEqual(
    [inserts[0].name, inserts[0].modifiers, inserts[0].extraction_confidence],
    ["Bak Chor Mee", ["extra vinegar"], 1],
  );
  assert.deepEqual([inserts[1].price_cents, inserts[1].extraction_confidence], [null, 0]);

  for (const options of [
    { geminiStatus: 500 },
    { gemini: "not json" },
    { gemini: "{}" },
    { env: { GEMINI_API_KEY: "" } },
  ]) {
    const fallback = await load(options as Options);
    assert.equal(
      (await json(await fallback.handler(ingest()))).extracted,
      2,
      JSON.stringify(options),
    );
  }
});

test("ingest-menu-photo preserves names, modifiers, and unknown prices for transactional matching", async () => {
  const { handler, supabase } = await load({
    gemini: [
      { name: "Café  Laksa", price: 6.5, modifiers: ["More chili", "Egg"] },
      { name: "Fish Soup", price: 6 },
      { name: "Fish Soup", price: 5, modifiers: ["Large"] },
      { name: "Fish Soup", price: null },
    ],
  });
  assert.equal((await json(await handler(ingest()))).extracted, 4);
  const items = supabase.callsTo("app_finish_menu_photo_ingestion")[0].args.p_items as
    Record<string, unknown>[];
  assert.deepEqual(items.map((row) => [row.name, row.price_cents, row.modifiers]), [
    ["Café  Laksa", 650, ["More chili", "Egg"]],
    ["Fish Soup", 600, []],
    ["Fish Soup", 500, ["Large"]],
    ["Fish Soup", null, []],
  ]);
});

test("ingest-menu-photo preserves quantities and item numbers when parsing trailing prices", async () => {
  const { handler, supabase } = await load({ visionText: "2 pcs Fish Cake $5.00\nSet 21 Laksa.....6.50" });
  assert.equal((await handler(ingest())).status, 200);
  const items = supabase.callsTo("app_finish_menu_photo_ingestion")[0].args.p_items as
    Record<string, unknown>[];
  assert.deepEqual(items.map((row) => [row.name, row.price_cents]), [
    ["2 pcs Fish Cake", 500],
    ["Set 21 Laksa", 650],
  ]);
});

test("OCR completion failure fences its failure status to the claimed job", async () => {
  const { handler, supabase } = await load({ completion: { error: { message: "down" } } });
  assert.deepEqual(await status(await handler(ingest())), [500, "ocr_pipeline_failed"]);
  const call = supabase.callsTo("app_finish_menu_photo_ingestion")[0];
  const failedQuery = supabase.queriesOn("menu_photo_submissions").at(-1);
  assert.ok(failedQuery);
  assert.deepEqual(failedQuery.ops.filter(([op]) => op === "eq").map(([, args]) => args), [
    ["id", "sub-1"],
    ["submitted_by", "u1"],
    ["ocr_status", "processing"],
    ["ocr_job_id", call.args.p_ocr_job_id],
  ]);
  assert.equal(finalUpdate(supabase)?.ocr_status, "failed");
  assert.equal(supabase.queriesOn("dishes_draft").length, 0);
});

test("ingest-menu-photo passes an empty extraction to the database to mark it skipped", async () => {
  const { handler, supabase } = await load({ visionText: "", gemini: [] });
  assert.equal((await json(await handler(ingest()))).extracted, 0);
  assert.deepEqual(supabase.callsTo("app_finish_menu_photo_ingestion")[0].args.p_items, []);
  assert.equal(finalUpdate(supabase), undefined);
});

test("ingest-menu-photo caps one photo at 50 dishes", async () => {
  const gemini = Array.from({ length: 80 }, (_, index) => ({
    name: `Dish number ${index} abc${"x".repeat(index)}`,
    price: 3,
  }));
  const { handler } = await load({ gemini });
  assert.equal((await json(await handler(ingest()))).extracted, 50);
});

test("ingest-menu-photo fails the submission with a generic message when any OCR step breaks", async () => {
  const failures: Options[] = [
    { signed: { error: { message: "secret signing detail" } } },
    { imageStatus: 404 },
    { imageType: "text/html" },
    { imageType: null },
    { visionStatus: 500 },
  ];
  for (const options of failures) {
    const { handler, supabase } = await load(options);
    const response = await handler(ingest());
    assert.deepEqual(await status(response), [500, "ocr_pipeline_failed"], JSON.stringify(options));
    const failed = finalUpdate(supabase)!;
    assert.deepEqual(
      [failed.ocr_status, failed.ocr_error],
      ["failed", "Processing failed. Please try again."],
    );
    assert.ok(
      !JSON.stringify(failed).includes("secret signing detail"),
      "internal detail is not stored for users",
    );
  }
});

test("ingest-menu-photo accepts only jpeg, png, heic and webp photos", async () => {
  for (const imageType of [
    "image/jpeg",
    "image/png",
    "image/heic",
    "image/webp",
    "IMAGE/PNG; charset=binary",
  ]) {
    const { handler } = await load({ imageType });
    assert.equal((await handler(ingest())).status, 200, imageType);
  }
  for (const imageType of ["image/gif", "application/pdf", "image/svg+xml"]) {
    const { handler } = await load({ imageType });
    assert.equal((await handler(ingest())).status, 500, imageType);
  }
});

test("ingest-menu-photo sends no photo to Google unless the account allowed AI features", async () => {
  for (const consent of [false, "error"] as const) {
    const { supabase, handler, fetches } = await load({ consent });
    const response = await handler(ingest());
    assert.deepEqual(
      await status(response),
      consent === "error" ? [500, "consent_lookup_failed"] : [403, "ai_search_consent_required"],
    );
    assert.equal(fetches.length, 0, "nothing was fetched or sent to Google");
    assert.equal(
      supabase
        .queriesOn("menu_photo_submissions")
        .some((query) => query.ops.some(([op]) => op === "update")),
      false,
      "the submission was not claimed for processing",
    );
  }
});
