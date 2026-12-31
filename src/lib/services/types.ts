/**
 * Hungry — Universal Service Interface
 *
 * All data access in the app goes through this interface.
 * Swappable between mock (current) and live Supabase (future).
 */

import type {
  AIBusinessInsight,
  BlogPost,
  BuildingSummary,
  Checklist,
  ChecklistItem,
  CustomerInteraction,
  DishDetail,
  DishTasteRatingSummary,
  DietaryFlag,
  PrivacyConsents,
  PushPreferences,
  LifecycleSnapshot,
  WelcomeBackDish,
  FoodCredAction,
  HawkerTasteTag,
  InteractionType,
  MerchantAccount,
  MerchantAnalytics,
  MerchantDailyPoint,
  MerchantDashboardSummary,
  MerchantNotification,
  MerchantNotificationPreferences,
  MerchantOutlet,
  MerchantPromotion,
  MerchantWeeklySummary,
  MoodSearchIntent,
  MissionType,
  MerchantTeamMember,
  MerchantRole,
  OCRDishDraft,
  PassportProgressEvent,
  PassportStamp,
  PopularVisitorCandidate,
  PopularVisitorPin,
  Portfolio,
  PortfolioCollaborator,
  PortfolioCollaboratorRole,
  PortfolioFlag,
  PortfolioFollow,
  PortfolioItem,
  PublicPortfolio,
  OpeningSchedule,
  PublicMerchantProfile,
  PublicUserProfile,
  ReviewStats,
  PromotionStatus,
  RecommendationBucket,
  RecommendationSurface,
  SearchFilters,
  StallInteraction,
  StallPost,
  Story,
  StoryContent,
  StoryGalleryAsset,
  SubmitUserStallSubmissionInput,
  TasteProfile,
  TasteInteractionEvent,
  TasteVector,
  UserDishAffinity,
  UserFoodCred,
  UserMissionProgress,
  UserStallSubmission,
  UserProfile,
  VerificationEvidence,
  StallStampFacts,
  VenueSummary,
  WeeklyMission,
  PriceBasis,
} from "@/types/domain";
import type { SentStallSignal, UserStallAffinity } from "@/lib/ai/stallHistory";

export type VerificationSubmission = Omit<VerificationEvidence, "id" | "uploadedAt"> & {
  additionalFileUrls?: string[];
};

export interface DecideForMeOptions {
  dietaryFlags?: DietaryFlag[];
  radiusMeters?: number;
  excludeDishIds?: string[];
  neophiliaIndex?: number;
  latitude?: number;
  longitude?: number;
}

// ─── Checklist Input Types ────────────────────────────────────────────────────

export interface ChecklistItemCreateInput {
  checklistId: string;
  itemType: "dish" | "stall" | "custom";
  dishId?: string;
  stallId?: string;
  customText?: string;
  reminderAt?: string;
  plannedVisitDate?: string;
}

// ─── Portfolio Input Types ────────────────────────────────────────────────────

export interface PortfolioCreateInput {
  name: string;
  description?: string;
  type: "recommendation" | "ranking" | "trail" | "collection";
  visibility: "private" | "followers_only" | "public";
}

export interface PortfolioItemCreateInput {
  portfolioId: string;
  itemType: "dish" | "stall";
  dishId?: string;
  stallId?: string;
  score?: number;
  publicNotes?: string;
  privateNotes?: string;
}

export interface PortfolioMutationOptions {
  expectedUpdatedAt?: string;
  portfolioId?: string;
}

/** Name, photo, stall and price of one list item, as get_portfolio_item_details returns it. */
export interface PortfolioItemDetailRow {
  dishId?: string;
  stallId?: string;
  /** Absent when the dish or stall is gone or not visible to this viewer. */
  name?: string;
  stallName?: string;
  price?: number;
  imageUrl?: string;
}

/** One saved dish as the Saved page shows it: the dish, its stall and where the stall is. */
export interface SavedDishCard {
  id: string;
  name: string;
  venueId?: string;
  venueName?: string;
  buildingName?: string;
  unitNumber?: string;
  address?: string;
  postalCode?: string;
  price?: number;
  imageUrl?: string;
  /** The stall's logo, drawn on the placeholder tile while the dish has no photo. */
  logoUrl?: string;
  /** Absent until the dish has a review. */
  rating?: number;
  reviewCount?: number;
  isOpen?: boolean;
  /** The stall's own point, else its building's. */
  latitude?: number;
  longitude?: number;
}

export interface DataRepository {
  getProfile(isAuthenticated: boolean, userId?: string | null): UserProfile;
  listBuildings(): BuildingSummary[];
  listVenuesByBuilding(buildingId: string): VenueSummary[];
  getVenueById(venueId: string): VenueSummary | undefined;
  getDishById(dishId: string): DishDetail | undefined;
  listDishesByVenue(venueId: string): DishDetail[];
  listPopularNearby(): DishDetail[];
  searchDishes(filters: SearchFilters, tasteProfile: TasteVector): DishDetail[];
  getDecideForMe(tasteProfile: TasteVector, options?: DecideForMeOptions): DishDetail | undefined;
  listBlogPosts(): BlogPost[];
  listStallPosts(): StallPost[];

  // ─── Gamification (optional — not all implementations required at launch) ────
  getStallInteraction?(userId: string, stallId: string): Promise<StallInteraction | null>;
  listStallInteractions?(userId: string): Promise<StallInteraction[]>;
  getUserFoodCred?(userId: string): Promise<UserFoodCred | null>;
  listActiveMissions?(): Promise<WeeklyMission[]>;
  listUserMissionProgress?(userId: string): Promise<UserMissionProgress[]>;
  awardFoodCred?(
    action: FoodCredAction,
    relatedEntityId?: string,
    relatedEntityType?: "stall" | "review" | "post" | "collection" | "mission",
    points?: number,
  ): Promise<{ totalPoints: number; levelIndex: number; pointsAwarded: number } | null>;
  upsertStallInteraction?(
    userId: string,
    stallId: string,
    patch: Partial<Pick<StallInteraction, "isSaved" | "isTried" | "isReviewed">>,
  ): Promise<StallInteraction | null>;
  incrementMissionProgress?(userId: string, missionType: MissionType): Promise<void>;

  // ─── Checklist Methods ────────────────────────────────────────────────────────
  insertChecklist?(userId: string, name: string): Promise<Checklist>;
  fetchChecklists?(userId: string): Promise<Checklist[]>;
  fetchChecklist?(id: string): Promise<Checklist | null>;
  updateChecklistName?(id: string, name: string): Promise<void>;
  deleteChecklist?(id: string): Promise<void>;

  insertChecklistItem?(item: ChecklistItemCreateInput): Promise<ChecklistItem>;
  fetchChecklistItems?(checklistId: string): Promise<ChecklistItem[]>;
  updateChecklistItem?(id: string, updates: Partial<ChecklistItemCreateInput>): Promise<void>;
  markChecklistItemTried?(id: string, tried?: boolean): Promise<void>;
  deleteChecklistItem?(id: string): Promise<void>;
  reorderChecklistItems?(checklistId: string, itemIds: string[]): Promise<void>;

  // ─── Portfolio Methods ────────────────────────────────────────────────────────
  insertPortfolio?(userId: string, input: PortfolioCreateInput): Promise<Portfolio>;
  fetchPortfolios?(filters: {
    userId?: string;
    visibility?: string;
    type?: string;
  }): Promise<Portfolio[]>;
  fetchPortfolio?(id: string): Promise<Portfolio | null>;
  updatePortfolio?(id: string, updates: Partial<PortfolioCreateInput>): Promise<void>;
  deletePortfolio?(id: string): Promise<void>;
  publishPortfolio?(id: string): Promise<void>;

  insertPortfolioItem?(item: PortfolioItemCreateInput): Promise<PortfolioItem>;
  fetchPortfolioItems?(portfolioId: string): Promise<PortfolioItem[]>;
  updatePortfolioItem?(id: string, updates: Partial<PortfolioItemCreateInput>): Promise<void>;
  deletePortfolioItem?(id: string): Promise<void>;
  reorderPortfolioItems?(portfolioId: string, itemIds: string[]): Promise<void>;

  insertPortfolioCollaborator?(
    portfolioId: string,
    userId: string,
    role: "viewer" | "editor",
  ): Promise<void>;
  deletePortfolioCollaborator?(portfolioId: string, userId: string): Promise<void>;
  fetchPortfolioCollaborators?(portfolioId: string): Promise<PortfolioCollaborator[]>;

  insertPortfolioFollow?(portfolioId: string, userId: string): Promise<void>;
  deletePortfolioFollow?(portfolioId: string, userId: string): Promise<void>;
  fetchPortfolioFollows?(portfolioId: string): Promise<PortfolioFollow[]>;
  checkPortfolioFollow?(portfolioId: string, userId: string): Promise<boolean>;

  insertPortfolioFlag?(
    portfolioId: string,
    userId: string,
    reason: string,
    details?: string,
  ): Promise<void>;
  fetchPortfolioFlags?(filters?: { status?: string }): Promise<PortfolioFlag[]>;
  updatePortfolioFlagStatus?(flagId: string, status: "dismissed" | "removed"): Promise<void>;

  // ─── Passport Methods ─────────────────────────────────────────────────────────
  fetchPassportStamps?(userId: string): Promise<PassportStamp[]>;
  fetchPassportProgressEvents?(
    userId: string,
    categoryId?: string,
  ): Promise<PassportProgressEvent[]>;
  recordPassportProgress?(
    userId: string,
    categoryId: string,
    eventType: string,
    referenceId?: string,
  ): Promise<void>;

  // ─── Search Methods ───────────────────────────────────────────────────────────
  searchPortfolios?(
    query: string,
    filters?: { type?: string; visibility?: string },
  ): Promise<Portfolio[]>;
}

// ─── Floor Plan Types ──────────────────────────────────────────────────────────

export type StallStatus = "open" | "closed" | "non_food";
export type FloorPolygonKind = "tenant" | "facility" | "corridor";
export type FacilityType = "lift" | "escalator" | "washroom" | "service";

export interface StallPolygon {
  /** Unique stall id → matches venueId when it's a food stall */
  stallId: string;
  unitNumber: string;
  /** SVG-space polygon points e.g. [[0,0],[100,0],[100,80],[0,80]] */
  polygon: [number, number][];
  status: StallStatus;
  /** venueId is set only for food stalls */
  venueId?: string;
  label?: string;
  /** Optional semantic kind for richer mall directory rendering */
  kind?: FloorPolygonKind;
  /** Optional facility subtype, used when kind is "facility" */
  facilityType?: FacilityType;
}

export interface FloorPlan {
  buildingId: string;
  floor: string;
  /** Logical canvas dimensions (SVG viewBox) */
  canvasWidth: number;
  canvasHeight: number;
  /** Optional reference floor map image rendered beneath polygons */
  backgroundImage?: {
    uri: string;
    opacity?: number;
  };
  stalls: StallPolygon[];
}

// ─── Canonical Floor Plan Source Types ───────────────────────────────────────

export type FloorPlanSourceType =
  | "imported_svg"
  | "imported_geojson"
  | "cv_extracted"
  | "fallback_demo";

export interface FloorPlanSourceCanvas {
  width: number;
  height: number;
}

export interface FloorPlanSourceOutline {
  polygon: [number, number][];
  label?: string;
}

export interface FloorPlanSourceStall {
  id: string;
  unitNumber: string;
  polygon: [number, number][];
  kind: FloorPolygonKind;
  facilityType?: FacilityType;
  label?: string;
  venueId?: string;
  statusDefault: StallStatus;
}

export interface FloorPlanSourceMeta {
  sourceType: FloorPlanSourceType;
  sourceConfidence: number;
  verified: boolean;
  updatedAt: string;
}

export interface FloorPlanSourceV1 {
  schemaVersion: "floorplan-source.v1";
  buildingId: string;
  floor: string;
  canvas: FloorPlanSourceCanvas;
  buildingOutline: FloorPlanSourceOutline;
  stalls: FloorPlanSourceStall[];
  meta: FloorPlanSourceMeta;
}

// ─── Bites (Social) Types ─────────────────────────────────────────────────────

export interface TasteStamp {
  sweet: number;
  spicy: number;
  sour: number;
  salty: number;
  rich: number;
  aromatic: number;
}

export interface Bite {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  dishId: string;
  dishName: string;
  venueId: string;
  venueName: string;
  unitNumber: string;
  buildingId: string;
  buildingName: string;
  photoUrl: string;
  mediaUrls?: string[];
  imageSourceType?:
    | "dish"
    | "dish_image"
    | "venue"
    | "building"
    | "representative_dish"
    | "local_fallback";
  mediaType?: "photo" | "video";
  mediaTypes?: ("photo" | "video")[];
  showFoodContextOverlay?: boolean;
  caption: string;
  tags?: string[];
  tasteStamp: TasteStamp;
  tasteConfidence?: number;
  tasteSource?: string;
  cravingCount: number;
  savedCount: number;
  /** Server comment and share totals, when the read returns them. */
  commentCount?: number;
  shareCount?: number;
  /** Server distance from the query point, when the read computed one. */
  distanceMeters?: number;
  /** The viewer's own like/save, when the read returns it (undefined = unknown). */
  viewerHasLiked?: boolean;
  viewerHasSaved?: boolean;
  /** "private" is the viewer's own Only me post; reads that cannot tell leave it out. */
  visibility?: "public" | "private";
  rating: number;
  price: number;
  /** Where the price came from; shown as a tag next to it. Undefined when unknown. */
  priceBasis?: PriceBasis;
  /** Lightweight metadata carried onto feed & catalogue bites for course/diversity ranking. */
  cuisineTags?: string[];
  sectionTags?: string[];
  foodTypeTag?: string;
  /** The dish's food group as labelled (e.g. "Bakery & Desserts", "Drinks"). */
  foodCategory?: string;
  /** Confirmed dietary flags; undefined when the read did not return them (never assume safe). */
  dietaryFlags?: DietaryFlag[];
  course?: DishDetail["course"];
  buildingType?: string;
  expiresAt: string; // ISO 8601 — Bites expire after 7 days
  createdAt: string;
}

export interface BiteDraft {
  dishId: string;
  venueId: string;
  photoUrl: string;
  mediaUrls?: string[];
  mediaType?: "photo" | "video";
  mediaTypes?: ("photo" | "video")[];
  showFoodContextOverlay?: boolean;
  caption: string;
  tags?: string[];
  tasteStamp: TasteStamp;
  /** The poster's own rating; 0 when they gave none (never the dish average). */
  rating: number;
  author?: Pick<UserProfile, "id" | "displayName" | "avatarUrl">;
  /** Client-made post id reused across retries, so a retry resumes the post instead of duplicating it. */
  clientPostId?: string;
  /** Diary visibility: defaults to "public"; "private" creates an Only me diary entry without a public review. */
  visibility?: "public" | "private";
}

// ─── AI / Recommendation Types ────────────────────────────────────────────────

export interface QuizAnswer {
  questionId: string;
  selectedOption: string;
  tasteImpact: Partial<TasteVector>;
}

export interface RecommendationContext {
  tasteProfile: TasteVector;
  latitude: number;
  longitude: number;
  radiusMeters?: number;
  excludeDishIds?: string[];
  timeOfDay?: "morning" | "lunch" | "afternoon" | "dinner" | "late_night";
}

export interface RecommendationResult {
  dish: DishDetail;
  matchScore: number; // 0–1 cosine similarity
  matchReason: string; // "Rich & aromatic — matches your taste profile"
}

// ─── Extended AI Types ────────────────────────────────────────────────────────

export interface ScenarioQuizAnswer {
  scenarioId: string;
  selectedOptionId: string;
}

export interface ExtendedRecommendationContext {
  tasteProfile: TasteProfile;
  dietaryFlags: DietaryFlag[];
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
  excludeDishIds?: string[];
}

export interface RankedRecommendation {
  dish: DishDetail;
  matchScore: number;
  matchPercent: number;
  matchReason: string;
  isSerendipitous: boolean;
}

export interface RecommendationSlateRequest {
  surface: RecommendationSurface;
  tasteProfile: TasteVector;
  dietaryFlags?: DietaryFlag[];
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
  excludeDishIds?: string[];
  query?: string;
  limit?: number;
  neophiliaIndex?: number;
  /** Only the server's ranking: no local fallback over the whole catalog (Home, HOME-X5). */
  liveOnly?: boolean;
}

export interface RecommendationSlate {
  surface: RecommendationSurface;
  generatedAt: string;
  items: RankedRecommendation[];
}

export interface ExplicitFeedbackInput {
  dishId?: string;
  feedbackType:
    | "rating"
    | "review"
    | "save"
    | "unsave"
    | "search_query"
    | "dish_result_click"
    | "dish_like"
    | "food_button_click"
    | "dismissed"
    | "hawker_tag";
  surface?: RecommendationSurface;
  query?: string;
  chipId?: string;
  buttonId?: string;
  rating?: number;
  hawkerTags?: HawkerTasteTag[];
  createdAt?: string;
  applied?: boolean;
  reason?: "missing_dish" | "missing_signal" | "capped";
  userVectorBefore?: TasteVector;
  userVectorAfter?: TasteVector;
  metadata?: Record<string, unknown>;
}

export interface RecordRecommendationFeedbackResult {
  tasteVector: TasteVector;
  event?: TasteInteractionEvent;
  applied: boolean;
  reason?: "missing_dish" | "missing_signal" | "capped";
}

export type RecommendationSurfaceName = "home" | "see_more" | "search" | "decide" | "dish_detail";
export type TasteConfidenceTier = "verified" | "baseline" | "untagged";
export type RecommendationTelemetryEventType =
  | "impression"
  | "card_open"
  | "dwell_light"
  | "dwell_deep"
  | "quick_bounce"
  | "photo_zoom"
  | "directions_tap"
  | "map_open"
  | "save"
  | "mark_tried"
  | "share"
  | "review_submitted"
  | "not_today"
  | "not_for_me"
  | "repeated_skip_3x";

export interface ImplicitSignalInput {
  type:
    | "category_click"
    | "dwell_time"
    | "photo_zoom"
    | "ignored_recommendation"
    | "rapid_scroll_past";
  dishId: string;
  timestamp: number;
  slateId?: string;
  surface?: RecommendationSurfaceName;
  rankingVersion?: string;
  position?: number;
  dwellMs?: number;
  tasteScore?: number;
  tasteConfidenceTier?: TasteConfidenceTier;
  eventType?: RecommendationTelemetryEventType;
}

// ─── Search Types ─────────────────────────────────────────────────────────────

export interface SearchResult {
  dish: DishDetail;
  score: number;
}

export interface DiscoveryLocationFeedRequest {
  areaName?: string;
  lat?: number;
  lng?: number;
  radiusMeters?: number;
  limit?: number;
  /** The mall, hawker centre or food court the viewer is in: its stalls come first. */
  buildingId?: string;
  /** Return the first page before optional dietary, taste and closure enrichment. */
  deferEnrichment?: boolean;
}

export interface TopPicksNearbyRequest {
  lat: number;
  lng: number;
  radiusMeters?: number;
  mealSlot: "breakfast" | "lunch" | "dinner" | "supper";
  dietaryFlags?: DietaryFlag[];
  maxPrice?: number;
  excludeDishIds?: string[];
  perStallLimit?: number;
  limit?: number;
}

export interface FeaturedStallsNearbyRequest {
  lat: number;
  lng: number;
  radiusMeters?: number;
  dietaryFlags?: DietaryFlag[];
  stallLimit?: number;
  dishesPerStall?: number;
  /** Already-rendered venue IDs excluded before KNN candidate slicing for stateless pagination. */
  excludeVenueIds?: string[];
}

export interface FeaturedStallsNearbyResult {
  venues: VenueSummary[];
  dishesByVenueId: Record<string, DishDetail[]>;
  /** True when the client fell back to the pre-migration 6-arg RPC capped at 5 km / 24 stalls. */
  compatibilityFallbackCapped?: boolean;
  /** Number of distinct venues returned by the RPC before client filtering. */
  rawVenueCount?: number;
  /** Cursor includes outlets discarded by evidence and media validation. Never display from this list. */
  rawVenueIds?: string[];
}

export interface DiscoveryLocationFeed {
  /** Only these feed rows returned current menu availability. */
  availabilityCheckedIds?: string[];
  venues: VenueSummary[];
  results: SearchResult[];
  /** True when the live read failed and these rows come from the local cache. */
  isFallback?: boolean;
  /** Hours and dietary filtering must wait for follow-up verification. */
  needsEnrichment?: boolean;
}

export interface VenueLocationSearchRequest extends DiscoveryLocationFeedRequest {
  query?: string;
}

// ─── Session Types ────────────────────────────────────────────────────────────

export interface Session {
  userId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  profile: UserProfile;
  /** Resolves after non-critical OAuth profile provisioning and hydration. */
  profileReady?: Promise<UserProfile>;
}

export type AuthProvider = "email" | "google" | "apple";

export interface SubmitReviewInput {
  dishId: string;
  venueId: string;
  /** A quick log has no star rating. */
  rating: number | null;
  text: string;
  tags: string[];
  photos: string[];
  /** The reviewer's "Recommend" choice. Defaults to true when omitted. */
  wouldRecommend?: boolean;
  /**
   * Client-generated UUID used as the review row id. Retrying with the same id resumes the
   * submission (photo upload) instead of inserting a duplicate review.
   */
  clientReviewId?: string;
  /**
   * Also make the review an entry in the reviewer's Food Portfolio (with the first photo, if
   * any, linked to the review). The server writes the review, the entry and its place in one transaction.
   */
  portfolio?: SubmitReviewPortfolioInput;
  // TODO(api): include upload references (asset ids / signed urls) once media service is wired.
}

export interface SubmitReviewPortfolioInput {
  caption: string;
  tasteStamp: TasteStamp;
  /** "Only me" entries are seen by the owner alone and earn no points. Default public. */
  visibility?: "public" | "private";
  author?: Pick<UserProfile, "id" | "displayName" | "avatarUrl">;
}

export interface SubmitReviewResult {
  /** The linked portfolio entry, when one was asked for. */
  portfolioPostId: string | null;
}

/** Fields an author may change on their own review; identity fields stay locked. */
export interface UpdateReviewInput {
  rating?: number;
  text?: string;
  tags?: string[];
  wouldRecommend?: boolean;
}

export interface RecentReviewFeedEntry {
  review: DishDetail["reviews"][number];
  dishId: string;
  dishName: string;
  venueId: string;
  venueName: string;
}

/** Opaque keyset cursor for the next page of a stall's menu. */
export interface VenueMenuCursor {
  score: number | null;
  id: string;
  /** The stall photo, so later pages drop it from dishes that have no photo of their own. */
  venueImageUrl?: string;
}

export interface StallHeaderRead extends VenueSummary {
  isFallback?: true;
  /**
   * The read that gave this stall carried its opening_schedule column, so `openingSchedule` is
   * the stall's schedule as stored, and undefined means it has none. A page need not ask for the
   * schedule again. Unset when the read did not carry the column (an older server, or a read from
   * memory): then the schedule is not known yet.
   */
  openingScheduleRead?: true;
}

export interface VenueMenuPage {
  dishes: DishDetail[];
  isFallback?: true;
  /** Set while more of the menu may exist. */
  nextCursor?: VenueMenuCursor;
}

/** One page of the review feed, with the cursor taken from the raw rows read. */
export interface RecentReviewFeedPage {
  entries: RecentReviewFeedEntry[];
  /**
   * More rows exist after this page. Based on the raw row count, so reviews dropped from
   * `entries` (for example a dish the viewer cannot read) never end the feed early.
   */
  hasMore: boolean;
  /** Keyset cursor for the next page: the last raw row read, even when its entry was dropped. */
  nextCursor?: { before: string; beforeId: string };
}

/** Keyset paging for one person's reviews (same cursor as the feed). */

export interface ListRecentReviewsOptions {
  /** Page size (defaults to 50). */
  limit?: number;
  /** Only reviews created at or after this ISO timestamp (what is newer than a loaded page). */
  after?: string;
  /** Cursor: only return reviews created strictly before this ISO timestamp. */
  before?: string;
  /**
   * Keyset tie-breaker for `before`: also return reviews created at exactly
   * `before` whose id sorts below this one, so rows sharing a timestamp are not skipped.
   */
  beforeId?: string;
  /** Only reviews of these dishes (for example one stall's menu). An empty list returns none. */
  dishIds?: string[];
  /** Only reviews written for this stall (read by its indexed venue column, not a long dish-id list). */
  venueId?: string;
  /** Only reviews with at least one photo (the Reviews grid); dish and stall pages leave it off. */
  withPhotos?: boolean;
}

/** Search over every review (not only the loaded page): dish, stall, text or taste tag. */
export interface SearchReviewsOptions {
  query: string;
  /** Page size (defaults to 50). */
  limit?: number;
  /** Keyset cursor from the previous page's `nextCursor`. */
  before?: string;
  beforeId?: string;
  /** Only reviews with a photo (the Reviews grid). Defaults to true. */
  withPhotos?: boolean;
}

export type ReviewFeedScope = "everyone" | "following";
export type ReviewFeedSort = "newest" | "liked" | "nearest" | "highest" | "lowest";

/** One page of reviews, sorted and filtered over every review and not only the loaded ones. */
export interface SortedReviewsOptions {
  /** "following": only people the signed-in diner follows. Defaults to everyone. */
  scope?: ReviewFeedScope;
  /** Defaults to newest. "nearest" needs `near`. */
  sort?: ReviewFeedSort;
  /** A dish's food type or its name, e.g. "Laksa". */
  food?: string;
  /** The name of a hawker centre, mall or building. */
  place?: string;
  dishId?: string;
  /** Only reviews with this many stars, 1 to 5. */
  stars?: number;
  withPhotos?: boolean;
  /** Leave out quick star ratings that have neither words nor a photo. */
  writtenOnly?: boolean;
  near?: { latitude: number; longitude: number };
  /** Only dishes this close to `near`. */
  withinMeters?: number;
  /** Page size (defaults to 30). */
  limit?: number;
  /** How many reviews to skip: the last page's `nextOffset`. */
  offset?: number;
}

export type DishRatingBars = [number, number, number, number, number];

export interface SortedReviewsPage {
  entries: RecentReviewFeedEntry[];
  hasMore: boolean;
  nextOffset: number;
  /**
   * False on a backend without the sorted read: these are the newest reviews (of the scope and
   * the dish), and the screen sorts and filters what it has loaded.
   */
  complete: boolean;
}

export interface SubmitMenuPhotoInput {
  venueId: string;
  photoUri: string;
  photoMimeType?: string;
  photoFileSizeBytes?: number;
  dishId?: string;
  reviewText?: string;
  /**
   * What the photo shows. A "stall" photo (the storefront) joins the same review queue, is never
   * sent to Google and is named stall-<time> so a reviewer can tell it from a menu. Default "menu".
   */
  photoKind?: "menu" | "stall";
  /**
   * The person allowed AI features, so the photo may be sent to Google to read the menu.
   * Without it the photo is stored but not sent (App Review 5.1.2(i)).
   */
  allowAiReading?: boolean;
}

export interface DishDisplayFacts {
  savedCount: number;
  priceCheckedAt?: string;
  tasteVerified: boolean;
}

export interface StallRefinementCard {
  id: string;
  name: string;
  unitNumber: string;
  logoUrl?: string;
  imageUrl?: string;
  rating?: number;
  reviewCount?: number;
}

export interface StallRefinements {
  neighbors: StallRefinementCard[];
  startHere: StallRefinementCard[];
  soldOutUntil?: string;
  cleaningUntil?: string;
  /** True when the backend RPC already returned logo/rating fields (skip legacy fallback enrichment). */
  includesCardMetadata?: boolean;
}

export type CatalogCorrectionKind =
  | "closed"
  | "wrong_price"
  | "wrong_hours"
  | "wrong_unit"
  | "wrong_address"
  | "duplicate"
  | "sold_out"
  | "wrong_dish_info"
  | "other";

/** A diner's "Something wrong?" report on a stall or dish, queued for ops. */
export interface SubmitCatalogCorrectionInput {
  venueId: string;
  dishId?: string;
  kind: CatalogCorrectionKind;
  note?: string;
}

/** PDPA access export. `categories` lists every key in `data`; nothing is silently skipped. */
export interface MyDataExport {
  exportVersion: number;
  generatedAt: string;
  categories: string[];
  notIncluded: string[];
  data: Record<string, unknown>;
}

export interface AccountDeletionRequest {
  userId?: string;
  reason?: string;
  /** The code from sendAccountDeletionCode; required with Supabase. */
  code?: string;
}

/**
 * What `auth.signOut` revokes: this device only ("local", the default), every device
 * ("global") or every device except this one ("others").
 */
export type AuthSignOutScope = "local" | "global" | "others";

/** Account deletion runs after a grace period; until then the owner can cancel. */
export const ACCOUNT_DELETION_GRACE_DAYS = 30;

export interface PendingAccountDeletion {
  /** ISO timestamp when the deletion worker may process the request. */
  scheduledFor: string;
}

export type ContentReportTargetType =
  | "review"
  | "bite"
  | "reply"
  | "profile"
  | "post"
  | "post_comment"
  | "story"
  | "message";

export interface ContentReportRequest {
  targetType: ContentReportTargetType;
  targetId: string;
  targetAuthorKey?: string;
  reason: string;
}

/** A stall on someone's Food Portfolio: how many dishes they posted there. */
export interface FoodPortfolioStall {
  venueId: string;
  venueName: string;
  buildingId?: string;
  buildingName?: string;
  dishCount: number;
  lastPostedAt?: string;
}

/** How the viewer and one other person are connected (get_profile_relationship). */
export interface ProfileRelationship {
  /** They follow the viewer (approved): "Follows you" and "Follow back". */
  followsYou: boolean;
  /** People the viewer follows who follow them; 0 when their lists are hidden from the viewer. */
  mutualCount: number;
  /** Up to three of those people, newest follow first. */
  mutuals: { userId: string; displayName: string }[];
}

/** Someone to follow (get_people_suggestions), with why they were suggested. */
export interface PeopleSuggestion {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  /** 0-100 taste match with the viewer; undefined when either palate is still neutral. */
  tasteMatch?: number;
  /** How many of the viewer's follows follow them. */
  mutualCount: number;
  /** Reviews and posts in the last 60 days. */
  recentActivity: number;
  reason: "mutual" | "taste" | "active";
}

/** Someone who reviewed or posted at a stall or a dish (get_place_people). */
export interface PlacePerson {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  /** The viewer follows them (approved); these come first. */
  isFollowed: boolean;
  /** Their reviews and posts at this place. */
  contributions: number;
}

/** The people at a stall or a dish, followed first, and how many there are in all. */
export interface PlacePeople {
  people: PlacePerson[];
  totalPeople: number;
}

/** Exactly one of the two: a stall, or one dish. */
export type PlaceRef =
  | { venueId: string; dishId?: undefined }
  | { dishId: string; venueId?: undefined };

/** A stall loved by people the viewer follows, or by their taste twins when they follow nobody. */
export interface NetworkStallPick {
  venueId: string;
  source: "following" | "taste_twin";
  /** Distinct people who reviewed it 4+ or posted from it in the last 90 days. */
  peopleCount: number;
  /** Up to two of them, newest first. */
  people: { userId: string; displayName: string }[];
  lastAt?: string;
}

/** A pick on a Food Portfolio: the best of a dish type, or a place in the top three. */
export type PortfolioPickKind = "dish_type" | "overall";

/** Who sees a portfolio entry. "Only me" entries are "private" and earn no points. */
export type PortfolioEntryVisibility = "public" | "followers" | "private";

/** A diner's top three (places 1-3) and their best of each dish type (get_portfolio_picks). */
export interface PortfolioPicks {
  topThree: { place: number; post: Bite }[];
  bests: { foodType: string; post: Bite }[];
}

/** What the ranking's owner would tell a friend about a dish. */
export type FoodRankingAdvice = "must_try" | "worth_a_trip" | "if_nearby";

/** The three views every food has; anything else is the id of a style the owner made. */
export type FoodRankingBuiltInView = "ranking" | "recommended" | "location";

/** How an owner's own style works: placed by hand, scored on `labels`, or sorted into `labels`. */
export type FoodRankingMethod = "order" | "score" | "groups";

export interface FoodRankingStyle {
  id: string;
  name: string;
  method: FoodRankingMethod;
  /** What is scored ("Heat", "Value") or the group names; empty for "order". 1 to 5. */
  labels: string[];
}

/** One dish's value in one style. */
export interface FoodRankingStyleValue {
  styleId: string;
  /** "order": 1 is first. */
  position?: number;
  /** "score": 1 to 5 for each label, in label order; 0 where a label was added after scoring. */
  scores?: number[];
  /** "groups": index into labels. */
  group?: number;
}

/** One dish in someone's ranking of a food. Places 1 to 3 are gold, silver and bronze. */
export interface RankedDish {
  place: number;
  post: Bite;
  advice?: FoodRankingAdvice;
  /** What to order or know, in the owner's words (up to 80 characters). */
  tip?: string;
  /** The planning area, for the view by location ("Marine Parade"). */
  area?: string;
  latitude?: number;
  longitude?: number;
  styleValues: FoodRankingStyleValue[];
}

/** One food card on a Food Portfolio. */
export interface RankedFood {
  foodType: string;
  /** The first three dishes, best first. */
  top: { place: number; post: Bite }[];
  dishCount: number;
  likeCount: number;
  viewerHasLiked: boolean;
}

export interface FoodPortfolioRankings {
  foods: RankedFood[];
  styles: FoodRankingStyle[];
  /** The view visitors see first: a built in view or a style id. */
  defaultView: string;
}

export interface FoodRanking {
  foodType: string;
  dishes: RankedDish[];
  likeCount: number;
  viewerHasLiked: boolean;
}

/** One dish as the owner saves it; the order of the list is the order of the ranking. */
export interface FoodRankingItemInput {
  postId: string;
  advice?: FoodRankingAdvice;
  tip?: string;
}

/** What set_portfolio_pick changed: the slot taken and the post it replaced, if any. */
export interface PortfolioPickResult {
  kind: PortfolioPickKind;
  /** The dish type, or the place "1"-"3". */
  slot: string;
  postId: string;
  replacedPostId?: string;
}

/** One entry in a Food Portfolio diary, newest first. */
export interface PortfolioDiaryEntry {
  post: Bite;
  visibility: PortfolioEntryVisibility;
  dishFoodType?: string;
  /** The picks this entry holds. */
  pickKinds: PortfolioPickKind[];
}

/** Keyset paging for the diary: the last entry shown (its createdAt and id). */
export interface PortfolioDiaryPage {
  limit?: number;
  before?: { publishedAt: string; id: string };
}

/** The label beside a review: its author's best of that dish type and/or its top three place. */
export interface ReviewPortfolioLabel {
  reviewId: string;
  foodType?: string;
  /** 1-3 when the dish is in the author's top three. */
  overallPlace?: number;
  /** The author's public dishes (at least 5 for a label to show). */
  dishCount: number;
}

/** Most active ranks Portfolio points; Trending ranks the last 7 days of engagement. */
export type LeaderboardBoard = "active" | "trending";
/** Trending is always the last 7 days, so it ignores the period. */
export type LeaderboardPeriod = "week" | "all";
export type LeaderboardScope = "everyone" | "following";

export interface LeaderboardQuery {
  board: LeaderboardBoard;
  period?: LeaderboardPeriod;
  scope?: LeaderboardScope;
  /** Rows to return (default 50, at most 100). */
  limit?: number;
}

export interface LeaderboardRow {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  score: number;
  isMe: boolean;
}

/** Your own points and ranks (null rank: not on that board yet). */
export interface LeaderboardSummary {
  totalPoints: number;
  weekPoints: number;
  activeWeekRank: number | null;
  activeAllRank: number | null;
  trendingRank: number | null;
  creditedPostsToday: number;
  dailyCap: number;
  computedAt?: string;
}

/** Your Most active rank over time: last week's final rank, all-time when this week began, and now. */
export interface LeaderboardMovement {
  lastWeekRank: number | null;
  weekStartAllRank: number | null;
  allRank: number | null;
}

/** Your weekly league: a group of up to 30 at your tier; the top go up, the bottom go down. */
export interface LeagueStatus {
  /** 1 (Bronze) to 5 (Diamond). */
  tier: number;
  /** False until your first points of the week put you in a group. */
  isMember: boolean;
  cohortSize: number;
  /** Your live place in the group, or null before you join. */
  rank: number | null;
  weekPoints: number;
  /** Points held by the last promoted place, or null with too few to promote. */
  promotionLinePoints: number | null;
  /** Points still needed to reach the promotion places; 0 when you are in them. */
  pointsToPromotion: number | null;
  promoteCount: number;
  relegateCount: number;
  weekStart: string;
  /** When the week closes (next Monday 00:00 Singapore time). */
  weekEndsAt: string;
}

export type PortfolioPointsKind =
  | "post"
  | "off_board_post"
  | "new_stall"
  | "first_dish_photo"
  | "rich_post"
  | "achievement"
  | "verified_visit";

/** One row of your Portfolio points history. */
export interface PortfolioPointsEntry {
  id: string;
  kind: PortfolioPointsKind;
  points: number;
  postId?: string;
  achievementId?: string;
  tier?: number;
  createdAt: string;
  voided: boolean;
}

export interface BitesFeedPage {
  /** Rows per page (default 40). */
  limit?: number;
  /** Continue after this post; omit for the newest page. */
  cursor?: { createdAt: string; postId: string };
}

export interface BlockedUserEntry {
  blockedUserId: string;
  displayName?: string;
  avatarUrl?: string;
  reason?: string;
  createdAt: string;
}

export interface HiddenPostEntry {
  postId: string;
  caption?: string;
  authorId?: string;
  authorName?: string;
  dishName?: string;
  venueName?: string;
  hiddenAt: string;
}

export interface BlockUserRequest {
  /** Auth user id (UUID) of the person being blocked. Never a display name. */
  blockedUserId: string;
  reason?: string;
}

export interface MenuPhotoSubmissionResult {
  submissionId: string;
  storagePath: string;
}

export interface SubmitMerchantClaimInterestInput {
  venueId: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  uen?: string;
  notes?: string;
}

export interface MerchantClaimSubmissionResult {
  claimId: string | null;
  status: "created" | "already_exists";
}

/** Where the signed-in user's claim for a stall stands, in diner-facing terms. */
export type MerchantClaimStatus = "none" | "submitted" | "in_review" | "approved" | "rejected";

/** One of the signed-in user's own stall claims, for the Merchant Centre gate. */
export interface MerchantClaimSummary {
  claimId: string;
  venueId: string;
  venueName: string;
  status: Exclude<MerchantClaimStatus, "none">;
  submittedAt: string;
}

export interface DraftDishRow {
  id: string;
  venueId: string;
  sourcePhotoId: string | null;
  name: string;
  nameNormalized: string;
  price: number | null;
  currency: string;
  modifiers: string[];
  extractionConfidence: number;
  confidenceBumps: number;
  reviewStatus: "pending" | "accepted" | "edited" | "rejected" | "promoted" | "duplicate";
  duplicateOf: string | null;
  createdAt: string;
}

// ─── Building Detail ──────────────────────────────────────────────────────────

export interface BuildingDetail extends BuildingSummary {
  address: string;
  postalCode: string;
  operatingHours: string;
  description?: string;
  famousDishes: string[];
  totalStalls: number;
  openStalls: number;
  avgRating: number;
}

// ─── Universal Service Interface ──────────────────────────────────────────────

export interface HungryService {
  // Auth
  auth: {
    signUp(email: string, password: string, name: string): Promise<Session | null>;
    resendVerificationEmail(email: string): Promise<void>;
    /** Exchanges the `?code` from the signup confirmation link for a session. */
    confirmEmail(code: string): Promise<Session>;
    /**
     * Verifies the 8-digit code from a sign-up or password-reset email, so a link
     * opened on another device is not needed. Signs the user in.
     */
    verifyEmailCode(
      email: string,
      code: string,
      type: "signup" | "recovery" | "email",
    ): Promise<Session | null>;
    /**
     * Emails an 8-digit sign-in code: no password. An address with no account becomes a new
     * account (named `displayName` when given), so the same call serves sign-in and sign-up and
     * never reveals which one it was. Finish with verifyEmailCode(email, code, "email").
     */
    signInWithEmailCode(email: string, options?: { displayName?: string }): Promise<void>;
    signIn(email: string, password: string): Promise<Session>;
    signInWithGoogle(): Promise<Session>;
    signInWithApple(): Promise<Session>;
    /** Ends this device's session by default; "global" and "others" also revoke other devices. */
    signOut(options?: { scope?: AuthSignOutScope }): Promise<void>;
    /** Why this account cannot be deleted yet ("merchant_owner_must_transfer"), or null. */
    getAccountDeletionBlocker(): Promise<"merchant_owner_must_transfer" | null>;
    /** Emails the signed-in user a one-time code to confirm account deletion. */
    sendAccountDeletionCode(): Promise<void>;
    /** Verifies `request.code`, then queues deletion; resolves with the server's scheduled date. */
    requestAccountDeletion(request?: AccountDeletionRequest): Promise<PendingAccountDeletion>;
    getPendingAccountDeletion(): Promise<PendingAccountDeletion | null>;
    cancelAccountDeletion(): Promise<boolean>;
    /** True while the deletion worker is processing this account's request (too late to keep). */
    isAccountDeletionProcessing(): Promise<boolean>;
    forgotPassword(email: string): Promise<void>;
    /** Exchanges the `?code` from the password-reset link; this signs the user in. */
    exchangeRecoveryCode(token: string): Promise<void>;
    /** Sets a new password for the signed-in recovery session. Safe to retry. */
    updatePassword(password: string): Promise<void>;
    /** True when the signed-in account has an email+password identity (not Google/Apple only). */
    canChangePassword(): Promise<boolean>;
    getAccountIdentity(): Promise<{ email: string; providers: AuthProvider[] } | null>;
    /** Re-authenticates with the current password, then sets a new one. No recovery code involved. */
    changePassword(currentPassword: string, newPassword: string): Promise<void>;
    /**
     * Starts a sign-in email change. The address only changes after the user confirms the link
     * sent to the new inbox; until then the current email stays in effect.
     */
    requestEmailChange(newEmail: string): Promise<void>;
    /**
     * Stamps the signed-in account as having finished first-run onboarding, so a later
     * sign-in (on another phone, hours after confirming elsewhere) is not taken for a
     * sign-up. Safe to repeat; a no-op once stamped.
     */
    markOnboarded(): Promise<void>;
    /** The new address of an email change still waiting for confirmation, or null. */
    getPendingEmailChange(): Promise<string | null>;
    getCurrentSession(): Promise<Session | null>;
    refreshSession(): Promise<Session | null>;
  };

  // Discovery
  discovery: {
    listBuildings(lat?: number, lng?: number, radiusMeters?: number): Promise<BuildingSummary[]>;
    countVenuesInArea(
      lat?: number,
      lng?: number,
      radiusMeters?: number,
      areaName?: string,
    ): Promise<number | undefined>;
    getBuildingDetail(id: string): Promise<BuildingDetail | undefined>;
    getFloorPlan(buildingId: string, floor: string): Promise<FloorPlan | undefined>;
    listFloors(buildingId: string): Promise<string[]>;
    getVenue(id: string): Promise<VenueSummary | undefined>;
    getStallHeader?(
      id: string,
      options?: { legacy?: boolean },
    ): Promise<StallHeaderRead | undefined>;
    listVenuesByBuilding(buildingId: string): Promise<VenueSummary[]>;
    getDish(id: string): Promise<DishDetail | undefined>;
    getDishDetail?(id: string): Promise<DishDetail | undefined>;
    getDishDisplayFacts?(dishId: string): Promise<DishDisplayFacts | undefined>;
    getStallRefinements?(venueId: string): Promise<StallRefinements | undefined>;
    /**
     * Diner taste ratings for a dish, averaged per axis (get_dish_taste_rating_summary). Only
     * axes with 3+ raters are returned; {} while no axis has enough. Throws on a failed read.
     */
    getDishTasteRatingSummary(dishId: string): Promise<DishTasteRatingSummary>;
    /** Name, photo, stall and price for a set of dishes and stalls in one call. */
    getItemDetails(input: {
      dishIds: string[];
      stallIds: string[];
    }): Promise<PortfolioItemDetailRow[]>;
    /**
     * Saved-dish cards for a set of dish ids in a few batched reads, never one per dish. Ids
     * that are gone or not visible are left out. Throws when a read fails.
     */
    getSavedDishCards(dishIds: string[]): Promise<SavedDishCard[]>;
    /** Stall summaries (hours, open flag, building) for a set of ids in one call; no menus. */
    getVenuesByIds(ids: string[]): Promise<VenueSummary[]>;
    /**
     * Cuisine, building type and area for a set of stalls in two batched reads, for the
     * Passport stamps. Stalls that are gone are left out. Throws when a read fails.
     */
    getStallStampFacts(ids: string[]): Promise<StallStampFacts[]>;
    listActivePromotionsForTarget(input: {
      venueId: string;
      dishId?: string;
    }): Promise<MerchantPromotion[]>;
    /** Live merchant profile shown on the stall page, if the stall is claimed. */
    getPublicMerchantProfile(venueId: string): Promise<PublicMerchantProfile | undefined>;
    /** Structured weekly + special hours a verified merchant set for this stall, if any. */
    getVenueOpeningSchedule(venueId: string): Promise<OpeningSchedule | undefined>;
    recordDishView(
      dishId: string,
      context?: { sessionId?: string; userId?: string },
    ): Promise<void>;
    recordMerchantActionEvent(input: {
      eventType:
        | "stall_profile_view"
        | "menu_view"
        | "direction_tap"
        | "contact_tap"
        | "social_link_tap"
        | "save"
        | "share"
        | "promotion_impression"
        | "promotion_click"
        | "promotion_save"
        | "promotion_profile_visit"
        | "promotion_dish_view";
      outletId?: string;
      venueId?: string;
      dishId?: string;
      promotionId?: string;
      sessionId?: string;
      userId?: string;
      source?: "customer" | "merchant_preview" | "system";
      metadata?: Record<string, string | number | boolean | null>;
    }): Promise<void>;
    listDishesByVenue(venueId: string): Promise<DishDetail[]>;
    listDishesForVenues?(
      venueIds: readonly string[],
      options?: { limit?: number },
    ): Promise<Record<string, DishDetail[]>>;
    /**
     * A stall's menu one page at a time, so the first dishes show at once. With no cursor it
     * returns the page that comes with the venue detail. Throws when a page cannot be read,
     * so a cut-short menu never looks complete. Services without paging leave it out and the
     * caller uses listDishesByVenue.
     */
    listDishesByVenuePage?(venueId: string, cursor?: VenueMenuCursor): Promise<VenueMenuPage>;
    getStallLegacyMenuPage?(venueId: string, cursor?: VenueMenuCursor): Promise<VenueMenuPage>;
    listStallMenuPage?(
      venueId: string,
      cursor?: string,
    ): Promise<{ dishes: DishDetail[]; nextCursor?: string }>;
    /**
     * `noCatalogFallback` makes a failed server read throw instead of falling back to the cached
     * catalog, whose download is large (onboarding has none cached and shows a Retry instead).
     */
    listPopularNearby(
      lat?: number,
      lng?: number,
      options?: { noCatalogFallback?: boolean },
    ): Promise<DishDetail[]>;
    listDiscoveryFeedByLocation(
      request: DiscoveryLocationFeedRequest,
    ): Promise<DiscoveryLocationFeed | undefined>;
    listTopPicksNearby?(request: TopPicksNearbyRequest): Promise<DiscoveryLocationFeed | undefined>;
    listFeaturedStallsNearby?(
      request: FeaturedStallsNearbyRequest,
    ): Promise<FeaturedStallsNearbyResult | undefined>;
    enrichDiscoveryFeed?(feed: DiscoveryLocationFeed): Promise<DiscoveryLocationFeed>;
    searchVenuesByLocation(
      request: VenueLocationSearchRequest,
    ): Promise<VenueSummary[] | undefined>;
    searchDishes(filters: SearchFilters, tasteProfile: TasteVector): Promise<SearchResult[]>;
    decideForMe(
      tasteProfile: TasteVector,
      lat?: number,
      lng?: number,
    ): Promise<DishDetail | undefined>;
  };

  // Reviews
  reviews: {
    getReviewsForDish(dishId: string): Promise<DishDetail["reviews"]>;
    /**
     * One user's reviews for a profile list, newest first, without photos. Paged on the server
     * (default 200).
     */
    getUserReviews(
      userId: string,
      page?: { limit?: number; offset?: number },
    ): Promise<DishDetail["reviews"]>;
    /** The stars you gave each dish (your newest review of it), keyed by dish id, in one read. */
    getMyRatings(): Promise<Record<string, number>>;
    /** Totals and the 1-5 histogram over all of your reviews; undefined on a backend without it. */
    getMyReviewStats(): Promise<ReviewStats | undefined>;
    getProfileEntrySummary?(
      userId: string,
    ): Promise<{ count: number; hasPublic: boolean } | undefined>;
    submitReview(draft: SubmitReviewInput): Promise<SubmitReviewResult>;
    /** Newest-first review feed across all dishes, fetched as one paginated query. */
    listRecentReviews(options?: ListRecentReviewsOptions): Promise<RecentReviewFeedEntry[]>;
    /** The same feed as listRecentReviews, with paging state that survives dropped rows. */
    listRecentReviewsPage(options?: ListRecentReviewsOptions): Promise<RecentReviewFeedPage>;
    /** The same page shape for a text search over all reviews, newest first. */
    searchReviewsPage(options: SearchReviewsOptions): Promise<RecentReviewFeedPage>;
    /** Reviews by likes, distance or stars, or only from people you follow, a page at a time. */
    listSortedReviewsPage(options: SortedReviewsOptions): Promise<SortedReviewsPage>;
    /**
     * How many ratings of each star a dish has, index 0 = 1 star, over every rating (written or
     * not); undefined on a backend without it.
     */
    getDishRatingBars(dishId: string): Promise<DishRatingBars | undefined>;
    /** One review with its dish and stall names (the shared review page); null when not visible. */
    getReviewById(reviewId: string): Promise<RecentReviewFeedEntry | null>;
    /** Marks (helpful=true) or un-marks a review as helpful for the signed-in user. Idempotent. */
    setReviewHelpful(reviewId: string, helpful: boolean): Promise<void>;
    /** Edits the signed-in author's own review. Throws when it is not theirs or the text is refused. */
    updateReview(reviewId: string, patch: UpdateReviewInput): Promise<void>;
    /** Deletes the signed-in author's own review and its photos; it stops counting in the dish rating. */
    deleteReview(reviewId: string, options?: { deleteLinkedPost?: boolean }): Promise<void>;
  };

  // Profile
  profile: {
    getProfile(): Promise<UserProfile>;
    updateProfile(updates: Partial<UserProfile>): Promise<UserProfile>;
    /** Another user's public profile (name, avatar, bio); undefined when hidden or missing. */
    getPublicProfile(userId: string): Promise<PublicUserProfile | undefined>;
    /**
     * 0-100 taste match with another diner; null when there is none to show (yourself, a blocked
     * or private account, or either of you has no taste fingerprint yet, or an older backend).
     */
    getTasteMatch(userId: string): Promise<number | null>;
    /**
     * The dishes pinned on a profile, in order (at most 4); null on an older backend that has no
     * pins table yet, so callers can tell "none pinned" from "cannot pin".
     */
    listFavouriteDishIds(userId: string): Promise<string[] | null>;
    /** Replaces your pinned dishes (at most 4, each saved or reviewed by you); returns the stored order. */
    setFavouriteDishes(dishIds: string[]): Promise<string[]>;
    /** Every category of the signed-in user's own data. Throws instead of returning partial data. */
    exportMyData(): Promise<MyDataExport>;
    updateDietaryPreferences(flags: DietaryFlag[]): Promise<void>;
    /** Saves the usual max price per dish (SGD); null clears it ("Any price"). */
    updateMaxDishBudget(maxDishBudget: number | null): Promise<void>;
    getGuestProfile(): Promise<UserProfile>;
    /**
     * `expectedUserId` pins the write to the account that initiated it; the
     * implementation must refuse to write if the live session belongs to anyone else.
     */
    toggleFavourite(dishId: string, expectedUserId?: string): Promise<boolean>;
    /** Saves (true) or removes (false) a favourite with one idempotent write; no read first. */
    setFavourite(dishId: string, saved: boolean, expectedUserId?: string): Promise<boolean>;
    /** Saves several favourites with one idempotent multi-row write (a guest's pending saves). */
    addFavourites(dishIds: string[], expectedUserId?: string): Promise<void>;
    /**
     * Saves the dish "Tried" mark on the server and resolves to the updated Tried list.
     * A dish the user reviewed stays in the list when un-ticked.
     */
    setDishTried(dishId: string, tried: boolean): Promise<string[]>;
    getFavouriteDishIds(): Promise<string[]>;
    /** Follow or unfollow a stall; followers get opt-in alerts when its menu changes. */
    setStallFollow(stallId: string, following: boolean): Promise<void>;
    getFollowedStallIds(): Promise<string[]>;
    updateTasteVector(vector: TasteVector): Promise<void>;
    updateTasteProfile(profile: TasteProfile): Promise<void>;
    /** Best-effort log of taste quiz answers; skipped for guests. */
    recordQuizResponse(responses: Record<string, unknown>, tasteVector: TasteVector): Promise<void>;
  };

  feedback: {
    submit(input: {
      requestId: string;
      category: "bug" | "idea" | "like" | "other";
      message: string;
    }): Promise<"sent" | "too_many">;
  };

  // Push notifications (opt-in)
  push: {
    getPreferences(): Promise<PushPreferences>;
    updatePreferences(updates: Partial<PushPreferences>): Promise<PushPreferences>;
    registerPushToken(token: string, platform: "ios" | "android"): Promise<void>;
    /** Unbinds this device's registered push token from the signed-in user. Call before sign-out. */
    unregisterPushToken(): Promise<void>;
    markOpened(notificationId: string): Promise<void>;
  };

  // Consents saved on the account (analytics, AI search)
  privacy: {
    /** Nothing answered yet when nobody is signed in. */
    getConsents(): Promise<PrivacyConsents>;
    /** Saves only the consents named; the others are left as they are. Throws when it cannot save. */
    saveConsents(updates: Partial<PrivacyConsents>): Promise<void>;
  };

  // Lifecycle (new, current, at risk, dormant, ...)
  lifecycle: {
    /**
     * Records today's visit (once per Singapore day; repeat calls are no-ops) and
     * returns the user's lifecycle state. Null when nobody is signed in.
     */
    recordAppOpen(): Promise<LifecycleSnapshot | null>;
    /** Up to 3 dishes added at stalls the user follows on or after a Singapore date (YYYY-MM-DD). */
    getWelcomeBackDishes(sinceDate: string): Promise<WelcomeBackDish[]>;
  };

  // Social (Bites)
  social: {
    /** Newest posts first. `page.cursor` is the last post of the previous page (createdAt + id). */
    getBitesFeed(lat?: number, lng?: number, page?: BitesFeedPage): Promise<Bite[]>;
    /** One author's published posts, newest first, paged on the server (default 60). */
    listUserPosts(userId: string, page?: { limit?: number; offset?: number }): Promise<Bite[]>;
    postBite(draft: BiteDraft): Promise<Bite>;
    /** One readable post for shared links; null when missing or not visible. Works signed out. */
    getPostById(postId: string): Promise<Bite | null>;
    /** Edits the caption of the signed-in user's own post. Throws when it is not theirs. */
    updatePost(postId: string, patch: { caption: string }): Promise<void>;
    /**
     * Deletes the signed-in user's own post. Soft delete: it disappears from every
     * read at once, and the row stays for moderation. Throws when it is not theirs.
     */
    deletePost(postId: string): Promise<void>;
    /** Idempotent: sets the viewer's like/save to `active` (never toggles server state). */
    reactToBite(biteId: string, reaction: "craving" | "save", active: boolean): Promise<void>;
    shareBite(
      biteId: string,
      options?: {
        channel?: "in_app" | "system_share" | "copy_link" | "whatsapp" | "telegram";
        targetConversationId?: string;
        targetUserId?: string;
      },
    ): Promise<void>;

    // Stories
    getStories(): Promise<Story[]>;
    listStoryGalleryAssets(): Promise<StoryGalleryAsset[]>;
    likeStory(storyId: string): Promise<void>;
    saveStory(storyId: string): Promise<void>;
    shareStory(storyId: string): Promise<void>;
    addStory(content: StoryContent): Promise<Story>;
    getLikedStories(): Promise<Story[]>;
    getSavedStories(): Promise<Story[]>;
    getSavedBites(): Promise<Bite[]>;
    getLikedBites(): Promise<Bite[]>;

    // Follows
    /** "pending" when the target's account is private and must approve the request. */
    followUser(userId: string, ownerId?: string): Promise<"approved" | "pending">;
    unfollowUser(userId: string): Promise<void>;
    /** One page of approved followers; `limit` defaults to 100 (max 500). */
    listFollowers(
      userId: string,
      page?: { limit?: number; offset?: number },
    ): Promise<{ userId: string; displayName: string; avatarUrl?: string }[]>;
    /** One page of approved followees; `limit` defaults to 100 (max 500). */
    listFollowing(
      userId: string,
      page?: { limit?: number; offset?: number },
    ): Promise<{ userId: string; displayName: string; avatarUrl?: string }[]>;
    /** Removes one of your approved followers. No-op when they do not follow you. */
    removeFollower(userId: string): Promise<void>;
    /**
     * People search by display name (signed-in only; needs 2+ characters). Public accounts only,
     * never yourself or a blocked pair.
     */
    searchProfiles(
      query: string,
      page?: { limit?: number; offset?: number },
    ): Promise<{ userId: string; displayName: string; avatarUrl?: string }[]>;
    /**
     * Whether this person follows the viewer and which of the viewer's follows follow them; null
     * for yourself, a blocked pair, a signed-out viewer or an older backend without the RPC.
     */
    getProfileRelationship(userId: string): Promise<ProfileRelationship | null>;
    /**
     * Taste match 0-100 for many people in one call (at most 200 ids), keyed by user id. People
     * without a palate or hidden from the viewer are left out; an older backend returns {}.
     */
    getTasteMatches(userIds: string[]): Promise<Record<string, number>>;
    /**
     * Another diner's six taste levels beside yours, with the match; null when no match can be
     * shown (no palate on either side, hidden from you, or an older backend).
     */
    getTasteComparison(
      userId: string,
    ): Promise<{ score: number; mine: TasteVector; theirs: TasteVector } | null>;
    /** People to follow, best first (signed-in only); [] on an older backend. */
    listPeopleSuggestions(limit?: number): Promise<PeopleSuggestion[]>;
    /**
     * People who reviewed or posted at a stall or a dish, followed first (at most 10, signed-in
     * only). The viewer, blocked and deactivated accounts are left out. Empty signed out or on an
     * older backend.
     */
    getPlacePeople(place: PlaceRef, limit?: number): Promise<PlacePeople>;
    /** Stalls loved by people the viewer follows (or taste twins); [] signed out or on an older backend. */
    listNetworkStallPicks(limit?: number): Promise<NetworkStallPick[]>;
    /** False when the viewer may not see this user's follower/following lists (private or blocked). */
    canViewFollowLists(userId: string): Promise<boolean>;
    /** Approved follower/following counts; null when hidden from the viewer or unavailable. */
    getFollowCounts(
      userId: string,
    ): Promise<{ followersCount: number; followingCount: number } | null>;
    isFollowing(userId: string): Promise<boolean>;
    /** The viewer's follow toward this user: approved, a pending request, or none. */
    getFollowStatus(userId: string): Promise<"approved" | "pending" | "none">;
    /** getFollowStatus for many users in one read, keyed by user id. */
    getFollowStatuses(userIds: string[]): Promise<Record<string, "approved" | "pending" | "none">>;
    /** Withdraw the viewer's pending request to follow this user; no-op when there is none. */
    cancelFollowRequest(userId: string): Promise<void>;
    /** One page of the viewer's incoming pending follow requests; `limit` defaults to 50 (max 200). */
    listFollowRequests(page?: {
      limit?: number;
      offset?: number;
    }): Promise<{ userId: string; displayName: string; avatarUrl?: string; requestedAt: string }[]>;
    /** Number of incoming pending follow requests (blocked users excluded). */
    getFollowRequestCount(): Promise<number>;
    /** Approve a pending request: the requester becomes an approved follower. */
    approveFollowRequest(requesterId: string): Promise<void>;
    /** Decline a pending request: it is removed and the requester may ask again later. */
    declineFollowRequest(requesterId: string): Promise<void>;

    // Comments
    createComment(
      postId: string,
      body: string,
      parentCommentId?: string,
    ): Promise<{
      id: string;
      userId: string;
      body: string;
      createdAt: string;
      parentCommentId?: string;
      authorName?: string;
      authorAvatarUrl?: string;
    }>;
    deleteComment(commentId: string): Promise<void>;
    listCommentsForPost(postId: string): Promise<
      {
        id: string;
        userId: string;
        body: string;
        createdAt: string;
        parentCommentId?: string;
        authorName?: string;
        authorAvatarUrl?: string;
      }[]
    >;
  };

  // Food Portfolio (a person's posted dishes, top three, stalls, and the Following feed)
  foodPortfolio: {
    /** A diner's top three and bests by dish type, in one read. */
    getPicks(userId: string): Promise<PortfolioPicks>;
    /**
     * Makes one of your own public published posts the best of its dish type, or puts it at a
     * place (1-3) in your top three. Replaces whatever held that slot. Atomic on the server.
     */
    setPick(postId: string, kind: PortfolioPickKind, place?: number): Promise<PortfolioPickResult>;
    /** Takes a post out of your picks (one kind, or all when kind is left out). Returns how many. */
    removePick(postId: string, kind?: PortfolioPickKind): Promise<number>;
    /** "Public" or "Only me" on one of your entries. Only me drops its picks and its points. */
    setEntryVisibility(
      postId: string,
      visibility: "public" | "private",
    ): Promise<"public" | "private">;
    /** Every entry, newest first (default 30, at most 60). The owner also sees Only me entries. */
    getDiary(userId: string, page?: PortfolioDiaryPage): Promise<PortfolioDiaryEntry[]>;
    /** Best-of and top three labels for up to 50 reviews. One batched read. */
    getReviewPortfolioLabels(reviewIds: string[]): Promise<ReviewPortfolioLabel[]>;
    /** Your live portfolio entry made with this review of yours, or null. */
    getEntryForReview(reviewId: string): Promise<string | null>;
    /** The review this entry of yours was made with, or null when there is none any more. */
    getReviewForEntry(postId: string): Promise<string | null>;
    /** Stalls the person posted from, most dishes first (default 60). */
    listStalls(userId: string, limit?: number): Promise<FoodPortfolioStall[]>;
    /** Newest posts by people you follow (approved follows only). `cursor` is the last post shown. */
    getFollowingFeed(page?: BitesFeedPage): Promise<Bite[]>;
  };

  /** Rankings per food (laksa, chicken rice): medals, advice, own styles and likes. */
  foodRanking: {
    /** Every food this person has ranked, their styles and default view. Hidden dishes are left out. */
    listFoods(userId: string): Promise<FoodPortfolioRankings>;
    /** One food's whole ranking, best first (at most 50 dishes). Empty when nothing is ranked. */
    getRanking(userId: string, foodType: string): Promise<FoodRanking>;
    /**
     * Replaces your ranking of one food in one step; an empty list takes the food off. Every post
     * must be your own, public, live and of this food. `announced` is true when your followers were
     * told (a new or changed top three, with at least 5 dishes of the food posted).
     */
    saveRanking(foodType: string, items: FoodRankingItemInput[]): Promise<{ announced: boolean }>;
    /** Likes someone's ranking of a food, or takes it back. Safe to repeat. */
    setLike(
      ownerId: string,
      foodType: string,
      liked: boolean,
    ): Promise<{ likeCount: number; liked: boolean }>;
    /** Adds a style, or changes one when `id` is given (its method cannot change). At most 5. */
    saveStyle(style: {
      id?: string;
      name: string;
      method: FoodRankingMethod;
      labels: string[];
    }): Promise<FoodRankingStyle>;
    /** Deletes a style and its values. If it was the default, Ranking is the default again. */
    deleteStyle(styleId: string): Promise<void>;
    /** Saves this food's values in one style, replacing the ones there. */
    saveStyleValues(
      styleId: string,
      foodType: string,
      values: ({ postId: string } & Omit<FoodRankingStyleValue, "styleId">)[],
      /** The labels the values were given for; refused when the style has others by now. */
      labels?: string[],
    ): Promise<void>;
    /** What visitors see first on your foods. */
    setDefaultView(view: string): Promise<void>;
  };

  leaderboard: {
    getVisibility?(): Promise<boolean>;
    setVisibility?(visible: boolean): Promise<boolean>;
    /** A board's top rows (signed in only; empty for guests). */
    getLeaderboard(query: LeaderboardQuery): Promise<LeaderboardRow[]>;
    /** Your points, ranks and how many of today's credited posts are used. Null for guests. */
    getMySummary(): Promise<LeaderboardSummary | null>;
    /** Your recent Portfolio points, newest first (default 30). */
    listMyPoints(limit?: number): Promise<PortfolioPointsEntry[]>;
    /** How your rank moved since Monday and where you finished last week. Null for guests. */
    getMyMovement(): Promise<LeaderboardMovement | null>;
    /** Your weekly league standing. Null for guests or before leagues exist on the server. */
    getMyLeagueStatus(): Promise<LeagueStatus | null>;
  };

  communitySafety: {
    reportContent(request: ContentReportRequest): Promise<void>;
    blockUser(request: BlockUserRequest): Promise<void>;
    hidePost(postId: string, reason?: string): Promise<void>;
    unhidePost(postId: string): Promise<void>;
    getBlockedUsers(): Promise<{ blockedUserId: string; reason?: string; createdAt: string }[]>;
    /** Removes a block (the follows it removed do not come back). */
    unblockUser(blockedUserId: string): Promise<void>;
    /** The viewer's blocks with the blocked person's name, newest first. */
    listBlockedUsers(): Promise<BlockedUserEntry[]>;
    /** Posts the viewer hid, newest first. */
    listHiddenPosts(): Promise<HiddenPostEntry[]>;
  };

  contributions: {
    submitDiscoveredStall(input: SubmitUserStallSubmissionInput): Promise<UserStallSubmission>;
    listMyDiscoveredStalls(): Promise<UserStallSubmission[]>;
  };

  // Content
  content: {
    listArticles(): Promise<BlogPost[]>;
    listStallPosts(): Promise<StallPost[]>;
    listPopularVisitorPinsByVenue(venueId: string): Promise<PopularVisitorPin[]>;
    getArticle(id: string): Promise<BlogPost | undefined>;
  };

  recommendations: {
    getSlate(request: RecommendationSlateRequest): Promise<RecommendationSlate>;
    /** Best-effort log of the dishes a surface showed, for tap-rate measurement; skipped for guests. */
    recordImpression(
      surface: RecommendationSurface,
      dishIds: string[],
      buckets?: Record<string, RecommendationBucket>,
    ): Promise<void>;
    /** What the signed-in user has eaten or liked (user_dish_affinities); [] for guests. */
    getFoodHistory(): Promise<UserDishAffinity[]>;
    /** Clear the signed-in user's food history ("Reset food history" in Settings). */
    resetFoodHistory(): Promise<void>;
    /** Which stalls the signed-in user keeps coming back to (user_stall_affinities); [] for guests. */
    getStallHistory(): Promise<UserStallAffinity[]>;
    /** Best-effort: one stall signal (view, review opened, directions, share, Not for me). */
    recordStallSignal(venueId: string, signal: SentStallSignal): Promise<void>;
    /** Clear the signed-in user's stall history (with "Reset food history" in Settings). */
    resetStallHistory(): Promise<void>;
    recordExplicitFeedback(
      feedback: ExplicitFeedbackInput,
    ): Promise<RecordRecommendationFeedbackResult>;
  };

  // AI
  ai: {
    // Legacy (backward-compatible)
    computeTasteVector(answers: QuizAnswer[]): TasteVector;
    getSmartRecommendations(ctx: RecommendationContext): Promise<RecommendationResult[]>;
    /**
     * Saves a reviewer's taste rating for a dish (dish_taste_ratings), already converted to standard
     * 0-10 levels. One per diner per dish: rating again replaces it. Links the review when given.
     */
    adjustCommunityTasteVector(
      dishId: string,
      userRating: Partial<TasteVector>,
      reviewId?: string,
    ): Promise<void>;
    explainMatch(userVector: TasteVector, dishVector: TasteVector): string;

    // Extended — Scenario Quiz
    computeTasteProfile(answers: ScenarioQuizAnswer[]): TasteProfile;

    // Extended — Full Recommendation Pipeline
    getContextualRecommendations(
      ctx: ExtendedRecommendationContext,
    ): Promise<RankedRecommendation[]>;

    // Extended — Feedback Processing
    processExplicitFeedback(feedback: ExplicitFeedbackInput): Promise<TasteVector>;
    processImplicitFeedback(signals: ImplicitSignalInput[]): Promise<TasteVector>;

    // Extended — Community Calibration
    getTagSuggestions(dishId: string): Promise<HawkerTasteTag[]>;
    submitCommunityTags(dishId: string, tags: HawkerTasteTag[]): Promise<void>;

    /**
     * Plain-language search: Claude turns the text into a taste tweak and filters. Null when unavailable.
     * No client caller since the legacy search was removed; kept until mood search is wired into v2 search.
     */
    parseMoodQuery(query: string): Promise<MoodSearchIntent | null>;
  };

  // Merchant Centre
  merchant: {
    // Account & Outlets
    getMerchantAccount(): Promise<MerchantAccount | null>;
    getOutlets(): Promise<MerchantOutlet[]>;
    switchOutlet(outletId: string): Promise<MerchantOutlet>;

    // Verification
    getVerificationStatus(outletId: string): Promise<MerchantOutlet["verification"]>;
    /**
     * Uploads the evidence and marks the outlet submitted once. `additionalFileUrls` are more files
     * for the same method (e.g. home-based photos); every file is recorded or none are.
     */
    submitVerification(outletId: string, evidence: VerificationSubmission): Promise<void>;
    resubmitVerification(outletId: string, evidence: VerificationSubmission): Promise<void>;

    // Profile
    updateBusinessProfile(
      outletId: string,
      updates: Partial<MerchantOutlet>,
    ): Promise<MerchantOutlet>;

    // Menu
    getMenu(outletId: string): Promise<DishDetail[]>;
    addDish(outletId: string, dish: Partial<DishDetail>): Promise<DishDetail>;
    editDish(outletId: string, dishId: string, updates: Partial<DishDetail>): Promise<DishDetail>;
    deleteDish(outletId: string, dishId: string): Promise<void>;
    /** Toggles sold out, or sets it when `soldOut` is given. Returns the new state. */
    toggleSoldOut(outletId: string, dishId: string, soldOut?: boolean): Promise<boolean>;
    /** Sets or clears sold-out on many dishes in one call; resolves with the ids that changed. */
    setDishesSoldOut(outletId: string, dishIds: string[], soldOut: boolean): Promise<string[]>;
    /** Toggles featured, or sets it when `featured` is given (retry-safe). Returns the new state. */
    toggleFeatured(outletId: string, dishId: string, featured?: boolean): Promise<boolean>;

    // OCR Drafts
    getOCRDrafts(outletId: string): Promise<OCRDishDraft[]>;
    /**
     * Publishes a pending draft as a dish, applying optional merchant edits. Idempotent: a draft
     * that was already accepted returns its existing dish instead of inserting again.
     */
    acceptOCRDraft(draftId: string, edits?: Partial<DishDetail>): Promise<DishDetail>;
    /**
     * Accepts many drafts at once. The drafts, outlet and current menu are read once for the whole
     * batch instead of once per draft; a draft that fails is reported and does not stop the rest.
     */
    acceptOCRDrafts(draftIds: string[]): Promise<{ acceptedIds: string[]; failedIds: string[] }>;
    rejectOCRDraft(draftId: string): Promise<void>;

    // Customer Inbox
    getInbox(
      outletId: string,
      filters?: {
        type?: InteractionType;
        unrepliedOnly?: boolean;
        limit?: number;
        /** Keyset page: only items created before this ISO timestamp. */
        before?: string;
        /** With `before`: the id of the oldest item held, so rows sharing its timestamp are kept. */
        beforeId?: string;
      },
    ): Promise<CustomerInteraction[]>;
    /** Posts a public reply, or replaces the existing one. */
    replyToInteraction(interactionId: string, text: string): Promise<void>;
    /** Takes down the merchant's public reply. */
    removeInteractionReply(interactionId: string): Promise<void>;
    reportInteraction(interactionId: string, reason: string): Promise<void>;

    // Featured Visitors
    /** Keyset page on (visitedAt, reviewId): `before` and `beforeId` of the oldest row held. */
    listPopularVisitorCandidates(
      outletId: string,
      options?: { limit?: number; before?: string; beforeId?: string },
    ): Promise<PopularVisitorCandidate[]>;
    listPopularVisitorPins(outletId: string): Promise<PopularVisitorPin[]>;
    pinPopularVisitor(outletId: string, reviewId: string): Promise<PopularVisitorPin>;
    unpinPopularVisitor(pinId: string): Promise<void>;
    reorderPopularVisitorPins(
      outletId: string,
      orderedPinIds: string[],
    ): Promise<PopularVisitorPin[]>;

    // Promotions
    getPromotions(outletId: string, status?: PromotionStatus): Promise<MerchantPromotion[]>;
    createPromotion(
      outletId: string,
      promo: Omit<MerchantPromotion, "id" | "outletId" | "createdAt" | "analytics">,
    ): Promise<MerchantPromotion>;
    updatePromotion(
      promoId: string,
      updates: Partial<MerchantPromotion>,
    ): Promise<MerchantPromotion>;
    /** Permanently removes a promotion (any status). */
    deletePromotion(promoId: string): Promise<void>;
    getPromotionAnalytics(promoId: string): Promise<NonNullable<MerchantPromotion["analytics"]>>;

    // Analytics
    getAnalytics(outletId: string, dateRange: "today" | "7d" | "30d"): Promise<MerchantAnalytics>;
    /**
     * Visits and actions per Singapore day for the Performance chart, oldest first. `previous`
     * is the same number of days just before the range, for the chart's comparison bars.
     */
    getDailySeries(
      outletId: string,
      dateRange: "7d" | "30d",
      period?: "current" | "previous",
    ): Promise<MerchantDailyPoint[]>;
    getDashboardSummary(outletId: string): Promise<MerchantDashboardSummary>;
    getWeeklySummaryStats(outletId: string): Promise<MerchantWeeklySummary>;
    getMerchantNotifications(merchantAccountId: string): Promise<MerchantNotification[]>;

    // AI Tools
    generateDishDescription(dishName: string, ingredients?: string[]): Promise<string>;
    suggestIngredients(dishName: string): Promise<string[]>;
    suggestAllergens(ingredients: string[]): Promise<string[]>;
    suggestTags(dishName: string, description?: string): Promise<string[]>;
    generateAIReply(interactionId: string): Promise<string>;
    getAIInsights(outletId: string): Promise<AIBusinessInsight[]>;
    getWeeklySummary(outletId: string): Promise<AIBusinessInsight>;
    getProfileSuggestions(outletId: string): Promise<AIBusinessInsight[]>;
    getMenuCleanupSuggestions(outletId: string): Promise<AIBusinessInsight[]>;
    getDemandInsights(outletId: string): Promise<AIBusinessInsight[]>;

    // Team Management
    getTeamMembers(merchantAccountId: string): Promise<MerchantTeamMember[]>;
    addTeamMember(
      merchantAccountId: string,
      email: string,
      role: MerchantRole,
      displayName?: string,
    ): Promise<MerchantTeamMember>;
    removeTeamMember(memberId: string): Promise<void>;
    updateTeamMemberRole(memberId: string, role: MerchantRole): Promise<void>;

    // Notification Preferences
    getNotificationPreferences(merchantAccountId: string): Promise<MerchantNotificationPreferences>;
    updateNotificationPreferences(
      merchantAccountId: string,
      prefs: Partial<MerchantNotificationPreferences>,
    ): Promise<void>;
  };

  // Supply priming (developer/ops-only)
  supply: {
    submitMenuPhoto(input: SubmitMenuPhotoInput): Promise<MenuPhotoSubmissionResult>;
    submitCatalogCorrection(input: SubmitCatalogCorrectionInput): Promise<void>;
    submitMerchantClaimInterest(
      input: SubmitMerchantClaimInterestInput,
    ): Promise<MerchantClaimSubmissionResult>;
    /** The caller's own claim for this stall ("none" when there is no claim or no session). */
    getMerchantClaimStatus(venueId: string): Promise<MerchantClaimStatus>;
    /** The caller's own claims, newest first, with the stall names. Empty when signed out. */
    getMyMerchantClaims(): Promise<MerchantClaimSummary[]>;
    listDraftDishesQueue(venueId?: string): Promise<DraftDishRow[]>;
    reviewDraftDish(
      draftDishId: string,
      decision: "accepted" | "rejected" | "duplicate",
      notes?: string,
    ): Promise<void>;
  };

  // Checklist
  checklist: {
    createChecklist(name: string): Promise<Checklist>;
    getChecklists(): Promise<Checklist[]>;
    getChecklist(id: string): Promise<Checklist>;
    updateChecklist(id: string, name: string): Promise<void>;
    deleteChecklist(id: string): Promise<void>;

    addChecklistItem(input: ChecklistItemCreateInput): Promise<ChecklistItem>;
    getChecklistItems(checklistId: string): Promise<ChecklistItem[]>;
    /** Items of several checklists in one read, keyed by checklist id. */
    getChecklistItemsForChecklists(
      checklistIds: string[],
    ): Promise<Record<string, ChecklistItem[]>>;
    updateChecklistItem(id: string, updates: Partial<ChecklistItemCreateInput>): Promise<void>;
    /** `tried` false undoes a mistaken tap (clears the tried date). */
    markChecklistItemTried(id: string, tried?: boolean): Promise<void>;
    deleteChecklistItem(id: string): Promise<void>;
    reorderChecklistItems(checklistId: string, itemIds: string[]): Promise<void>;
  };

  // Portfolio
  portfolio: {
    createPortfolio(input: PortfolioCreateInput): Promise<Portfolio>;
    getPortfolios(filters?: {
      userId?: string;
      visibility?: string;
      type?: string;
      /** Only these list ids (the Following and Shared tabs). */
      ids?: string[];
    }): Promise<Portfolio[]>;
    getPortfolio(id: string): Promise<Portfolio>;
    /** A public list by id for anyone, signed in or not; null when private or missing. */
    getPublicPortfolio(id: string): Promise<PublicPortfolio | null>;
    updatePortfolio(
      id: string,
      updates: Partial<PortfolioCreateInput>,
      options?: PortfolioMutationOptions,
    ): Promise<void>;
    deletePortfolio(id: string, options?: PortfolioMutationOptions): Promise<void>;
    publishPortfolio(id: string, options?: PortfolioMutationOptions): Promise<void>;

    addPortfolioItem(
      input: PortfolioItemCreateInput,
      options?: PortfolioMutationOptions,
    ): Promise<PortfolioItem>;
    getPortfolioItems(portfolioId: string): Promise<PortfolioItem[]>;
    /** Items of several lists in one read, keyed by list id. */
    /** Display names of list owners, keyed by user id, in one read. Unknown ids are left out. */
    getPortfolioOwnerNames(ownerIds: string[]): Promise<Record<string, string>>;
    getPortfolioItemsForPortfolios(
      portfolioIds: string[],
    ): Promise<Record<string, PortfolioItem[]>>;
    /** Names, photos and prices for every item of a list in one call. */
    getPortfolioItemDetails(portfolioId: string): Promise<PortfolioItemDetailRow[]>;
    updatePortfolioItem(
      id: string,
      updates: Partial<PortfolioItemCreateInput>,
      options?: PortfolioMutationOptions,
    ): Promise<void>;
    deletePortfolioItem(id: string, options?: PortfolioMutationOptions): Promise<void>;
    reorderPortfolioItems(
      portfolioId: string,
      itemIds: string[],
      options?: PortfolioMutationOptions,
    ): Promise<void>;

    addPortfolioCollaborator(
      portfolioId: string,
      userId: string,
      role: "viewer" | "editor",
      options?: PortfolioMutationOptions,
    ): Promise<void>;
    removePortfolioCollaborator(
      portfolioId: string,
      userId: string,
      options?: PortfolioMutationOptions,
    ): Promise<void>;
    updatePortfolioCollaboratorRole(
      portfolioId: string,
      userId: string,
      role: "viewer" | "editor",
      options?: PortfolioMutationOptions,
    ): Promise<void>;
    getPortfolioCollaborators(portfolioId: string): Promise<PortfolioCollaborator[]>;

    followPortfolio(portfolioId: string): Promise<void>;
    unfollowPortfolio(portfolioId: string): Promise<void>;
    getPortfolioFollows(portfolioId: string): Promise<PortfolioFollow[]>;
    isFollowingPortfolio(portfolioId: string): Promise<boolean>;
    /** Ids of the lists the signed-in user follows (empty when signed out). */
    getFollowedPortfolioIds(): Promise<string[]>;
    /**
     * Ids of the lists the signed-in user collaborates on (empty when signed out);
     * `role: "editor"` keeps only lists they may add items to.
     */
    getSharedPortfolioIds(options?: { role?: PortfolioCollaboratorRole }): Promise<string[]>;

    flagPortfolio(portfolioId: string, reason: string, details?: string): Promise<void>;
    getPortfolioFlags(filters?: { status?: string }): Promise<PortfolioFlag[]>;
    resolvePortfolioFlag(flagId: string, resolution: "dismissed" | "removed"): Promise<void>;

    searchPortfolios(
      query: string,
      filters?: { type?: string; visibility?: string },
    ): Promise<Portfolio[]>;
  };

  // Passport
  passport: {
    recordVerifiedVisit?(input: {
      userId: string;
      venueId: string;
      latitude: number;
      longitude: number;
      accuracy: number;
      fixedAt: string;
    }): Promise<number>;
    getLaunchZoneVisits?(): Promise<Record<string, number>>;
    claimMoments?(userId: string, ids: string[]): Promise<string[]>;
    getPassportStamps(): Promise<PassportStamp[]>;
    getPassportProgressEvents(categoryId?: string): Promise<PassportProgressEvent[]>;
    recordProgress(
      categoryId: string,
      eventType: PassportProgressEvent["eventType"],
      referenceId?: string,
    ): Promise<void>;
  };

  // Notifications / Activity
  notifications: {
    listActivityEvents(page?: { limit?: number; offset?: number }): Promise<
      {
        id: string;
        actorId: string;
        actorName: string;
        actorAvatarUrl?: string;
        eventType:
          | "new_like"
          | "new_comment"
          | "new_reply"
          | "new_follower"
          | "follow_request"
          | "board_top_ten"
          | "top_picks"
          | "catalog_correction_resolved";
        targetType: "post" | "comment" | "profile" | "catalog_correction" | "food_ranking";
        targetId: string;
        /** "top_picks" only: the food whose ranking changed. */
        foodType?: string;
        /** The post a comment target belongs to, so a reply update can open it. */
        postId?: string;
        readAt?: string;
        createdAt: string;
      }[]
    >;
    markActivityRead(eventId: string): Promise<void>;
    /** Marks every unread update read in one call; resolves with how many changed. */
    markAllActivityRead(): Promise<number>;
  };

  mascot?: {
    recordDishTry(costumeSlug: string, dishId: string): Promise<void>;
    equipCostume(costumeSlug: string | null): Promise<void>;
  };
}
