import {
  SocialImportServiceError,
  type ImportContent,
  type SocialImportRecord,
} from "@/features/socialImport/types";
import { getSupabaseClient } from "./client";

type ImportRow = {
  id: string;
  request_id: string;
  source_url: string | null;
  note: string | null;
  created_at: string;
  revision: number;
  venue_id: string | null;
  dish_id: string | null;
  venue_name: string | null;
  dish_name: string | null;
};

async function call<T>(name: string, parameters: Record<string, unknown>): Promise<T> {
  const client = getSupabaseClient();
  if (!client) throw new SocialImportServiceError("unavailable");
  const { data, error } = await client.rpc(name, parameters);
  if (error) throw new SocialImportServiceError(error.code || "unavailable");
  return data as T;
}

function mapRecord(row: ImportRow): SocialImportRecord {
  return {
    id: row.id,
    localId: row.request_id,
    sourceUrl: row.source_url,
    note: row.note,
    createdAt: row.created_at,
    revision: row.revision,
    venueId: row.venue_id,
    dishId: row.dish_id,
    venueName: row.venue_name,
    dishName: row.dish_name,
    pending: false,
  };
}

export const socialImportService = {
  async save(owner: string, requestId: string, content: ImportContent) {
    const row = await call<ImportRow | null>("save_shared_food", {
      p_expected_owner: owner,
      p_request_id: requestId,
      p_source_url: content.sourceUrl,
      p_source_key: content.sourceUrl,
      p_note: content.note,
    });
    return row ? mapRecord(row) : null;
  },
  async list(owner: string, limit: number, before?: Pick<SocialImportRecord, "createdAt" | "id">) {
    const rows = await call<ImportRow[]>("list_shared_food", {
      p_expected_owner: owner,
      p_before: before?.createdAt ?? null,
      p_before_id: before?.id ?? null,
      p_limit: limit,
    });
    return rows.map(mapRecord);
  },
  async get(owner: string, id: string) {
    const row = await call<ImportRow | null>("get_shared_food", {
      p_expected_owner: owner,
      p_id: id,
    });
    return row ? mapRecord(row) : null;
  },
  async confirm(owner: string, record: SocialImportRecord, venueId: string, dishId?: string) {
    const row = await call<ImportRow | null>("confirm_shared_food", {
      p_expected_owner: owner,
      p_id: record.id,
      p_revision: record.revision,
      p_venue_id: venueId,
      p_dish_id: dishId ?? null,
    });
    return row ? mapRecord(row) : null;
  },
  async remove(owner: string, id: string) {
    return call<boolean>("delete_shared_food", { p_expected_owner: owner, p_id: id });
  },
};
