/**
 * Media domain contracts for Hungry Image Architecture.
 * Supports Cloudflare R2 and Supabase Storage with immutable keys,
 * variant resolution, provenance, and moderation statuses.
 */

export type MediaProvider = 'cloudflare_r2' | 'supabase_storage' | 'external_cdn';

export type MediaOriginType =
  | 'ai_generated'
  | 'merchant_upload'
  | 'user_upload'
  | 'licensed_external';

export type MediaModerationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'removed';

export type MediaRightsStatus =
  | 'unverified'
  | 'public_domain'
  | 'licensed'
  | 'merchant_owned'
  | 'user_granted'
  | 'ai_illustrative';

export type ImageVariant = 'thumb' | 'detail' | 'cover' | 'original';

export interface MediaAsset {
  id: string; // UUID
  provider: MediaProvider;
  bucket: string;
  objectKey: string;
  thumbnailKey?: string | null;
  contentSha256?: string | null;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
  thumbhash?: string | null;
  originType: MediaOriginType;
  isAiGenerated: boolean;
  sourceArchive?: string | null;
  sourceMember?: string | null;
  sourceUrl?: string | null;
  rightsStatus: MediaRightsStatus;
  moderationStatus: MediaModerationStatus;
  ownerUserId?: string | null;
  version: number;
  createdAt: string;
}

export interface MediaResolvedUrl {
  assetId: string;
  version: number;
  variant: ImageVariant;
  url: string;
  thumbhash?: string | null;
  isAiGenerated: boolean;
  moderationStatus: MediaModerationStatus;
  rightsStatus: MediaRightsStatus;
}

export interface ImageManifestEntry {
  sourceArchive: string;
  sourceMember: string;
  brandKey: string;
  productKey?: string;
  dishId?: string; // Text ID in Hungry dishes
  venueId?: string; // Text ID in Hungry venues
  appliesToOutlets?: string[];
  isAiGenerated: boolean;
  renderLabel: 'illustrative' | 'verified_merchant' | 'ugc_review';
  sourceNotes?: string;
  matchStatus: 'unmatched' | 'candidate' | 'verified' | 'rejected';
  mediaApprovedForDisplay: boolean;
  rightsStatus: MediaRightsStatus;
  contentSha256: string;
  assetId?: string;
  imageVersion: number;
}
