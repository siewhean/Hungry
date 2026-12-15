import { isSupabaseServiceConfigured, supabaseFetchOnDemand } from "./server";

/**
 * Menu photo drafts for ops. A diner or ops photographs a stall's menu board, ingest-menu-photo
 * reads it into dishes_draft rows, and here ops publish each checked row as a real dish without
 * needing a merchant account. Kept free of "@/" imports so the root test suite can load it.
 */

type Row = Record<string, unknown>;

export type DishDraftAction = "publish" | "reject";

export type DishDraftRecord = {
  id: string;
  metadata: Record<string, string | number | boolean | null>;
  status: string;
  subtitle?: string;
  title: string;
  updatedAt?: string;
};

export type DishDraftActor = {
  email: string;
  role: string;
  userId?: string;
};

export type DishDraftAudit = (input: {
  action: string;
  metadata?: Record<string, unknown>;
  targetId?: string;
  targetType: string;
}) => Promise<void>;

/** The draft was already decided, so this action did not change it (the route answers 409). */
export class DishDraftConflictError extends Error {}

/** The draft cannot be published as it stands, for example it has no price (the route answers 400). */
export class DishDraftInvalidError extends Error {}

const OPEN_STATUSES = ["pending", "edited", "accepted"];
const READ_LIMIT = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asRows(value: unknown): Row[] {
  return Array.isArray(value)
    ? value.filter((row): row is Row => Boolean(row) && typeof row === "object" && !Array.isArray(row))
    : [];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : undefined;
}

function formatPrice(cents: number) {
  return `S$${(cents / 100).toFixed(2)}`;
}

export function isDishDraftId(value: string | undefined): value is string {
  return UUID_RE.test(value ?? "");
}

/** The dish id a draft becomes. The merchant flow uses the same id, so a draft is only ever one dish. */
export function dishIdForDraft(draftId: string) {
  return `dish-from-${draftId}`;
}

/** Open drafts, newest first, with the stall's name so ops know where each dish belongs. */
export async function listOpenDishDrafts(): Promise<DishDraftRecord[]> {
  if (!isSupabaseServiceConfigured()) return [];
  const { data } = await supabaseFetchOnDemand<Row[]>("rest/v1/dishes_draft", {
    params: {
      limit: READ_LIMIT,
      order: "created_at.desc",
      review_status: `in.(${OPEN_STATUSES.join(",")})`,
      select: "id,venue_id,name,price_cents,extraction_confidence,review_status,source_photo_id,created_at",
    },
    serviceRole: true,
  });
  const drafts = asRows(data);
  const venueIds = [...new Set(drafts.map((row) => asString(row.venue_id)).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  if (venueIds.length > 0) {
    // One read for every stall name, not one per draft.
    const { data: venues } = await supabaseFetchOnDemand<Row[]>("rest/v1/venues", {
      params: {
        id: `in.(${venueIds.map((id) => `"${id.replace(/"/g, '\\"')}"`).join(",")})`,
        select: "id,name",
      },
      serviceRole: true,
    });
    for (const venue of asRows(venues)) {
      const id = asString(venue.id);
      const name = asString(venue.name);
      if (id && name) names.set(id, name);
    }
  }

  return drafts.map((row) => {
    const venueId = asString(row.venue_id) ?? "";
    const cents = asNumber(row.price_cents);
    const confidence = asNumber(row.extraction_confidence);
    return {
      id: asString(row.id) ?? "unknown",
      metadata: {
        confidence: confidence === undefined ? null : Math.round(confidence * 100) / 100,
        kind: "dish_draft",
        price: cents === undefined ? "No price read" : formatPrice(cents),
        source_photo_id: asString(row.source_photo_id) ?? null,
        stall_id: venueId,
      },
      status: asString(row.review_status) ?? "pending",
      subtitle: names.get(venueId) ?? venueId,
      title: asString(row.name) ?? "Unnamed dish",
      updatedAt: asString(row.created_at),
    };
  });
}

async function readDraft(draftId: string): Promise<Row | undefined> {
  const { data } = await supabaseFetchOnDemand<Row[]>("rest/v1/dishes_draft", {
    params: {
      id: `eq.${draftId}`,
      limit: 1,
      select:
        "id,venue_id,building_id,name,price_cents,currency,extraction_confidence,review_status,promoted_dish_id",
    },
    serviceRole: true,
  });
  return asRows(data)[0];
}

/**
 * Publish one draft as a dish, or reject it. Publishing is safe to repeat: the dish id comes from
 * the draft id and is inserted with "ignore duplicates", and the draft only moves to promoted
 * if it is still open, so two ops pressing Publish together make one dish.
 */
export async function reviewDishDraft(
  actor: DishDraftActor,
  draftId: string,
  action: DishDraftAction,
  audit: DishDraftAudit,
  now: Date = new Date(),
) {
  if (!isDishDraftId(draftId)) throw new DishDraftInvalidError("Invalid draft ID.");
  const draft = await readDraft(draftId);
  if (!draft) throw new DishDraftConflictError("This draft no longer exists.");
  const status = asString(draft.review_status) ?? "pending";

  if (action === "reject") {
    const { data: changed } = await supabaseFetchOnDemand<unknown[]>("rest/v1/dishes_draft", {
      body: {
        review_status: "rejected",
        reviewed_at: now.toISOString(),
        ...(actor.userId ? { reviewed_by: actor.userId } : {}),
      },
      method: "PATCH",
      params: {
        id: `eq.${draftId}`,
        promoted_dish_id: "is.null",
        review_status: `in.(${OPEN_STATUSES.join(",")})`,
        select: "id",
      },
      prefer: "return=representation",
      serviceRole: true,
    });
    if (!Array.isArray(changed) || changed.length === 0) {
      throw new DishDraftConflictError("This draft is already published or rejected, so it was not changed.");
    }
    await audit({ action: "dish_draft_rejected", targetId: draftId, targetType: "dish_draft" });
    return { status: "rejected" as const };
  }

  const existingDishId = asString(draft.promoted_dish_id);
  if (existingDishId) {
    return { alreadyPublished: true, dishId: existingDishId, status: "promoted" as const };
  }
  if (!OPEN_STATUSES.includes(status)) {
    throw new DishDraftConflictError(`This draft is ${status}, so it can't be published.`);
  }

  const venueId = asString(draft.venue_id);
  const buildingId = asString(draft.building_id);
  const name = asString(draft.name)?.trim();
  const cents = asNumber(draft.price_cents);
  if (!venueId || !buildingId) throw new DishDraftInvalidError("This draft has no stall, so it can't be published.");
  if (!name) throw new DishDraftInvalidError("This draft has no dish name, so it can't be published.");
  if (cents === undefined || cents <= 0) {
    throw new DishDraftInvalidError("This draft has no price, so it can't be published yet.");
  }

  const dishId = dishIdForDraft(draftId);
  const confidence = Math.min(1, Math.max(0, asNumber(draft.extraction_confidence) ?? 0.5));
  await supabaseFetchOnDemand<unknown>("rest/v1/dishes", {
    body: {
      building_id: buildingId,
      id: dishId,
      menu_approved_for_display: true,
      menu_rights_status: "user_submitted",
      menu_verified_at: now.toISOString(),
      ...(actor.userId ? { menu_verified_by: actor.userId } : {}),
      name,
      price: cents / 100,
      price_checked_at: now.toISOString(),
      // A menu board at the stall shows what you pay at the counter.
      price_confidence: "counter_price",
      price_range: formatPrice(cents),
      source_confidence: confidence,
      source_type: "menu_photo",
      venue_id: venueId,
    },
    method: "POST",
    params: { on_conflict: "id" },
    prefer: "resolution=ignore-duplicates,return=minimal",
    serviceRole: true,
  });

  // Compare and set: only an open draft moves, so a second press records nothing twice.
  const { data: changed } = await supabaseFetchOnDemand<unknown[]>("rest/v1/dishes_draft", {
    body: {
      promoted_dish_id: dishId,
      review_status: "promoted",
      reviewed_at: now.toISOString(),
      ...(actor.userId ? { reviewed_by: actor.userId } : {}),
    },
    method: "PATCH",
    params: {
      id: `eq.${draftId}`,
      promoted_dish_id: "is.null",
      review_status: `in.(${OPEN_STATUSES.join(",")})`,
      select: "id",
    },
    prefer: "return=representation",
    serviceRole: true,
  });
  const recorded = Array.isArray(changed) && changed.length > 0;
  if (recorded) {
    await audit({
      action: "dish_draft_published",
      metadata: { dishId, priceCents: cents, venueId },
      targetId: draftId,
      targetType: "dish_draft",
    });
  }
  return { alreadyPublished: !recorded, dishId, status: "promoted" as const };
}
