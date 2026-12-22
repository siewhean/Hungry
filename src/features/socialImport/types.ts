export type SocialImportRecord = {
  id: string;
  localId: string;
  sourceUrl: string | null;
  note: string | null;
  createdAt: string;
  revision: number;
  venueId: string | null;
  dishId: string | null;
  venueName: string | null;
  dishName: string | null;
  pending: boolean;
  unsupported?: boolean;
};

export type ImportContent = Pick<SocialImportRecord, "sourceUrl" | "note">;

export type NativeShare = {
  id: string;
  text: string;
  receivedAt: number;
  ownerAccountId: string | null;
};

export type ShareInbox = {
  isEnabled(): Promise<boolean>;
  read(): Promise<NativeShare[]>;
  acknowledge(id: string): Promise<void>;
  setOwner(ownerAccountId: string | null): Promise<void>;
  readState(): Promise<string | null>;
  writeState(state: string): Promise<void>;
};

export class SocialImportServiceError extends Error {
  constructor(readonly code: string) {
    super("The shared item could not be updated.");
  }
}
