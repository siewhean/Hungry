import type { ImportContent, SocialImportRecord } from "./types";

const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_LOCAL_IMPORTS = 100;

export type ImportDraft = {
  id: string;
  owner: string | null;
  receivedAt: number;
  content: ImportContent | null;
  showPrompt: boolean;
  attempted: boolean;
  discarded: boolean;
  awaitingNativeAck?: boolean;
  unsupported?: boolean;
  serverId?: string;
  ownsServerRecord?: boolean;
  pendingDeletionId?: string;
  preview?: SocialImportRecord;
};

export type ImportLedger = {
  version: 1;
  entries: ImportDraft[];
};

export const emptyLedger: ImportLedger = { version: 1, entries: [] };

export function expireDrafts(ledger: ImportLedger, now: number): ImportLedger {
  const entries = ledger.entries.filter((entry) => entry.receivedAt + DRAFT_TTL_MS > now);
  return entries.length === ledger.entries.length ? ledger : { ...ledger, entries };
}

export function makeRoom(ledger: ImportLedger, additions: number): ImportLedger {
  const excess = ledger.entries.length + additions - MAX_LOCAL_IMPORTS;
  if (excess <= 0) return ledger;
  const removable = ledger.entries
    .filter(
      (entry) =>
        !entry.awaitingNativeAck &&
        !entry.showPrompt &&
        !entry.content &&
        !entry.unsupported &&
        !entry.pendingDeletionId,
    )
    .sort((a, b) => a.receivedAt - b.receivedAt)
    .slice(0, excess);
  const evicted = new Set(removable.map((entry) => entry.id));
  return { ...ledger, entries: ledger.entries.filter((entry) => !evicted.has(entry.id)) };
}

export function finishDraft(draft: ImportDraft, record: SocialImportRecord | null): ImportDraft {
  return {
    ...draft,
    content: null,
    serverId: record?.id,
    ownsServerRecord: record?.localId === draft.id,
    pendingDeletionId: undefined,
    preview: draft.showPrompt && record ? record : undefined,
    showPrompt: draft.showPrompt && record !== null,
  };
}

export function initialDraft(
  id: string,
  owner: string | null,
  content: ImportContent,
  receivedAt: number,
  showPrompt: boolean,
): ImportDraft {
  return { id, owner, receivedAt, content, showPrompt, attempted: false, discarded: false };
}

function pendingRecord(draft: ImportDraft): SocialImportRecord | undefined {
  if (draft.discarded || (!draft.content && !draft.unsupported)) return undefined;
  return {
    sourceUrl: draft.content?.sourceUrl ?? null,
    note: draft.content?.note ?? null,
    unsupported: draft.unsupported,
    id: draft.id,
    localId: draft.id,
    createdAt: new Date(draft.receivedAt).toISOString(),
    revision: 0,
    venueId: null,
    dishId: null,
    venueName: null,
    dishName: null,
    pending: true,
  };
}

function newestFirst(records: Iterable<SocialImportRecord>) {
  return [...records].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function projectImports(
  ledger: ImportLedger,
  owner: string | null,
  cloudRecords: ReadonlyMap<string, SocialImportRecord>,
) {
  const records = new Map(cloudRecords);
  const prompts = new Map<string, SocialImportRecord>();
  const aliases = new Map<string, string>();
  let unclaimedCount = 0;
  let hasUnclaimed = false;

  for (const draft of ledger.entries) {
    if (!draft.owner && (draft.content || draft.unsupported) && !draft.discarded) {
      hasUnclaimed = true;
      if (draft.showPrompt) unclaimedCount += 1;
    }
    if (!owner || draft.owner !== owner || draft.discarded) continue;
    if (draft.serverId) aliases.set(draft.id, draft.serverId);
    const record =
      (draft.serverId ? cloudRecords.get(draft.serverId) : undefined) ??
      draft.preview ??
      pendingRecord(draft);
    if (!record) continue;
    records.set(record.id, record);
    if (draft.showPrompt) prompts.set(record.id, record);
  }

  return {
    records: newestFirst(records.values()),
    promptRecords: newestFirst(prompts.values()),
    unclaimedCount: owner ? unclaimedCount : 0,
    hasUnclaimed: !!owner && hasUnclaimed,
    resolveRecord(key: string): SocialImportRecord | undefined {
      return (
        records.get(aliases.get(key) ?? key) ??
        [...records.values()].find((record) => record.localId === key)
      );
    },
  };
}
