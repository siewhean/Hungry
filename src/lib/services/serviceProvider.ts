import { similarityScore } from "@/lib/ai/similarityScore";
import {
  CatalogAuthenticationRequiredError,
  CatalogSessionInvalidError,
  CatalogUnavailableError,
  classifyCatalogAccessError,
  isCatalogAuthenticationError,
  isCatalogFallbackEligibleError,
  type CatalogPage,
  type catalogRawService,
} from "@/lib/services/catalog";
import {
  clearLaunchZoneOfflineCache,
  getLaunchZoneCacheGeneration,
  LAUNCH_ZONE_OFFLINE_RELEASE_ID,
  readCachedLaunchZoneDishesPage,
  readCachedLaunchZonePlaces,
  readCachedLaunchZoneVenuesPage,
  rememberLaunchZoneDishesPage,
  rememberLaunchZonePlaces,
  rememberLaunchZoneVenuesPage,
} from "@/lib/services/catalog/launchZoneOfflineCache";
import {
  getAppEnvironment,
  getConfiguredDataSource,
  isSupabaseConfigured,
  setConfiguredDataSource,
} from "@/lib/services/supabase/client";
import {
  canReadPublicCatalogAsGuest,
  catalogRequestScope,
  requireCurrentCatalogScope,
} from "@/lib/services/catalogReads";
import type { DataRepository, HungryService } from "@/lib/services/types";
import type { TasteVector } from "@/types/domain";
import type { CatalogRawService } from "@/lib/services/catalog";
export { getAppEnvironment, isSupabaseConfigured };

export interface ServiceProvider {
  mode: "mock" | "supabase" | "excel";
  service: HungryService;
  repository: DataRepository;
  similarityScore: (left: TasteVector, right: TasteVector) => number;
}

type CatalogReadService = typeof catalogRawService;
type DiscoveryService = HungryService["discovery"];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sessionStoreState() {
  const { useSessionStore } =
    require("@/store/useSessionStore") as typeof import("@/store/useSessionStore");
  return useSessionStore.getState();
}

function hasValidAuthenticatedSession(): boolean {
  const state = sessionStoreState();
  return Boolean(
    state.isAuthReady &&
    state.isAuthenticated &&
    state.authDataSource === "supabase" &&
    state.authenticatedUserId &&
    UUID_PATTERN.test(state.authenticatedUserId),
  );
}

function requireAuthenticatedCatalogFallbackSession(): void {
  if (!hasValidAuthenticatedSession()) {
    throw new CatalogAuthenticationRequiredError(
      "Sign in with a valid Hungry account before using the food directory.",
    );
  }
}

function expireRejectedSession(error: unknown): void {
  if (!isCatalogAuthenticationError(error)) return;
  const state = sessionStoreState();
  if (state.isAuthenticated) state.expireSession();
}

function requireCatalogRelease<T>(page: CatalogPage<T>): CatalogPage<T> {
  if (!page.releaseId) {
    throw new CatalogUnavailableError("No active Hungry catalog release is available.");
  }
  return page;
}

function requireMapRelease<T extends { releaseId: string }>(value: T): T {
  if (!value.releaseId) {
    throw new CatalogUnavailableError("No active Hungry map catalog is available.");
  }
  return value;
}

async function runAuthenticatedCatalogFallback<T>(
  primary: () => Promise<T>,
  fallback: () => Promise<T>,
): Promise<T> {
  if (canReadPublicCatalogAsGuest()) return primary();
  requireAuthenticatedCatalogFallbackSession();
  try {
    // A successful empty result is authoritative. Fallback is used only for
    // classified availability failures, never to replace legitimate no matches.
    return await primary();
  } catch (error) {
    expireRejectedSession(error);
    if (!isCatalogFallbackEligibleError(error)) throw error;
    requireAuthenticatedCatalogFallbackSession();
    return fallback();
  }
}

/**
 * Best-effort reads (typeahead, place search): a rejected session is expired and nothing is
 * shown; an availability failure falls back only for a signed-in session, like the other
 * catalog fallbacks. Every failure is reported. Resolves to an empty list otherwise.
 */
async function bestEffortCatalogFallback<T>(
  error: unknown,
  action: string,
  fallback: () => Promise<T[]>,
): Promise<T[]> {
  expireRejectedSession(error);
  try {
    const { reportError } =
      require("@/lib/monitoring/reportError") as typeof import("@/lib/monitoring/reportError");
    reportError(error, { screen: "service", action });
  } catch {
    // Reporting must never break the read.
  }
  if (!isCatalogFallbackEligibleError(error) || !hasValidAuthenticatedSession()) return [];
  try {
    return await fallback();
  } catch {
    // The fallback can throw while it is resolved (no Excel catalog in a release bundle).
    return [];
  }
}

export async function runAuthenticatedDiscoveryFallback<T>(
  primary: () => Promise<T>,
  fallback: () => Promise<T>,
): Promise<T> {
  try {
    return await primary();
  } catch (error) {
    const classified = classifyCatalogAccessError(error, "rpc");
    expireRejectedSession(classified);
    if (!isCatalogFallbackEligibleError(classified)) throw classified;
    requireAuthenticatedCatalogFallbackSession();
    return fallback();
  }
}

async function runStrictDiscoveryRead<T>(read: () => Promise<T>): Promise<T> {
  const scope = catalogRequestScope();
  try {
    const result = await read();
    requireCurrentCatalogScope(scope);
    return result;
  } catch (error) {
    requireCurrentCatalogScope(scope);
    expireRejectedSession(classifyCatalogAccessError(error, "rpc"));
    throw error;
  }
}

/** The split stall reads (get_stall_header, get_stall_menu_page); off: get_venue_detail. */
export function stallReadsV2Enabled(): boolean {
  return process.env.EXPO_PUBLIC_ENABLE_STALL_READS_V2 === "true";
}

function getExcelDiscoveryService(): DiscoveryService {
  try {
    const { excelService } =
      require("@/lib/services/excel/excelService") as typeof import("@/lib/services/excel/excelService");
    return excelService.discovery;
  } catch (error) {
    // A release bundle has no offline copy: the failure is the retryable "unavailable" one the
    // screens handle, not a raw error.
    throw new CatalogUnavailableError(undefined, error);
  }
}

export function createResilientDiscoveryService(primary: DiscoveryService): DiscoveryService {
  let fallback: DiscoveryService | null = null;
  const getFallback = () => {
    fallback ??= getExcelDiscoveryService();
    return fallback;
  };
  const getDishDetail = primary.getDishDetail;
  const getStallHeader = primary.getStallHeader;
  const getStallLegacyMenuPage = primary.getStallLegacyMenuPage;
  const listStallMenuPage = primary.listStallMenuPage;
  const enrichDiscoveryFeed = primary.enrichDiscoveryFeed;

  return {
    ...primary,
    getDishDetail: getDishDetail && ((id) => runStrictDiscoveryRead(() => getDishDetail(id))),
    getStallHeader:
      getStallHeader &&
      ((id, options) =>
        runStrictDiscoveryRead(() =>
          getStallHeader(id, {
            legacy: options?.legacy === true || !stallReadsV2Enabled(),
          }),
        )),
    getStallLegacyMenuPage:
      getStallLegacyMenuPage &&
      ((id, cursor) => runStrictDiscoveryRead(() => getStallLegacyMenuPage(id, cursor))),
    get listStallMenuPage(): DiscoveryService["listStallMenuPage"] {
      if (!listStallMenuPage || !stallReadsV2Enabled()) return undefined;
      return (id, cursor) => runStrictDiscoveryRead(() => listStallMenuPage(id, cursor));
    },
    enrichDiscoveryFeed:
      enrichDiscoveryFeed && ((feed) => runStrictDiscoveryRead(() => enrichDiscoveryFeed(feed))),
    async listBuildings(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.listBuildings(...args),
        () => getFallback().listBuildings(...args),
      );
    },
    async countVenuesInArea(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.countVenuesInArea(...args),
        () => getFallback().countVenuesInArea(...args),
      );
    },
    async getVenue(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.getVenue(...args),
        () => getFallback().getVenue(...args),
      );
    },
    async listVenuesByBuilding(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.listVenuesByBuilding(...args),
        () => getFallback().listVenuesByBuilding(...args),
      );
    },
    async getDish(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.getDish(...args),
        () => getFallback().getDish(...args),
      );
    },
    async listDishesByVenue(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.listDishesByVenue(...args),
        () => getFallback().listDishesByVenue(...args),
      );
    },
    async listPopularNearby(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.listPopularNearby(...args),
        () => getFallback().listPopularNearby(...args),
      );
    },
    async listDiscoveryFeedByLocation(...args) {
      return runStrictDiscoveryRead(() => primary.listDiscoveryFeedByLocation(...args));
    },
    async searchVenuesByLocation(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.searchVenuesByLocation(...args),
        () => getFallback().searchVenuesByLocation(...args),
      );
    },
    async searchDishes(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.searchDishes(...args),
        () => getFallback().searchDishes(...args),
      );
    },
    async decideForMe(...args) {
      return runAuthenticatedDiscoveryFallback(
        () => primary.decideForMe(...args),
        () => getFallback().decideForMe(...args),
      );
    },
  };
}

function createMockProvider(): ServiceProvider {
  const { hungryService: mockHungryService } =
    require("@/lib/services/mock/mockService") as typeof import("@/lib/services/mock/mockService");
  const { dataRepositoryMock } =
    require("@/lib/services/mock/repositories") as typeof import("@/lib/services/mock/repositories");
  return {
    mode: "mock",
    service: mockHungryService,
    repository: dataRepositoryMock as DataRepository,
    similarityScore,
  };
}

function createSupabaseProvider(): ServiceProvider {
  let cachedService: HungryService | null = null;
  let cachedRepository: DataRepository | null = null;

  const loadModules = () => {
    if (cachedService && cachedRepository) return;
    const { supabaseRepository } =
      require("@/lib/services/supabase/supabaseRepository") as typeof import("@/lib/services/supabase/supabaseRepository");
    const { supabaseService } =
      require("@/lib/services/supabase/supabaseService") as typeof import("@/lib/services/supabase/supabaseService");
    cachedRepository = supabaseRepository;
    cachedService = {
      ...supabaseService,
      discovery: createResilientDiscoveryService(supabaseService.discovery),
    };
  };

  return {
    mode: "supabase",
    get service() {
      loadModules();
      return cachedService as HungryService;
    },
    get repository() {
      loadModules();
      return cachedRepository as DataRepository;
    },
    similarityScore,
  };
}

function createExcelProvider(): ServiceProvider {
  let cachedService: HungryService | null = null;
  let cachedRepository: DataRepository | null = null;

  const loadModules = () => {
    if (cachedService && cachedRepository) return;
    const { excelRepository } =
      require("@/lib/services/excel/repositories") as typeof import("@/lib/services/excel/repositories");
    const { excelService } =
      require("@/lib/services/excel/excelService") as typeof import("@/lib/services/excel/excelService");
    cachedRepository = excelRepository;
    cachedService = excelService;
  };

  return {
    mode: "excel",
    get service() {
      loadModules();
      return cachedService as HungryService;
    },
    get repository() {
      loadModules();
      return cachedRepository as DataRepository;
    },
    similarityScore,
  };
}

/**
 * Release bundles replace the mock and Excel modules with a stub that throws on any read. A
 * build whose environment still says "excel" or "mock" (for example a stale env file) would
 * otherwise crash on the first catalog read; it uses Supabase instead.
 */
export function isStubbedDataModule(load: () => unknown): boolean {
  try {
    const loaded = load() as { __hungryReleaseStub?: boolean } | undefined;
    return !loaded || loaded.__hungryReleaseStub === true;
  } catch {
    return true;
  }
}

function createProviderFromEnv(): ServiceProvider {
  const dataSource = getConfiguredDataSource();
  if (dataSource === "supabase") return createSupabaseProvider();
  if (dataSource === "excel") {
    return isStubbedDataModule(() => require("@/lib/services/excel/repositories"))
      ? createSupabaseProvider()
      : createExcelProvider();
  }
  return isStubbedDataModule(() => require("@/lib/services/mock/mockService"))
    ? createSupabaseProvider()
    : createMockProvider();
}

let activeProvider: ServiceProvider | null = null;
let cachedCatalogReadService: CatalogReadService | null = null;

function getActiveProvider(): ServiceProvider {
  if (!activeProvider) activeProvider = createProviderFromEnv();
  return activeProvider;
}

function getExcelCatalogFallbackService(): CatalogReadService {
  // Release bundles stub the Excel data. Requiring excelFallback there would run its load-time
  // reads, which throw inside Metro's module loader: Metro reports that as a fatal error (the
  // app closes) and hands back an empty module, so the try/catch around this call never sees
  // it. Look at the stub first and never load the module in such a bundle.
  if (isStubbedDataModule(() => require("@/lib/services/excel/repositories"))) {
    throw new Error("The offline catalog is not available in this build.");
  }
  const loaded = require("@/lib/services/catalog/excelFallback") as
    | typeof import("@/lib/services/catalog/excelFallback")
    | undefined;
  // A module that failed to load once comes back empty the next time it is required.
  if (!loaded?.excelCatalogFallbackService) {
    throw new Error("The offline catalog is not available in this build.");
  }
  return loaded.excelCatalogFallbackService;
}

function isExcelFallbackRelease(releaseId?: string): boolean {
  return Boolean(releaseId?.startsWith("excel-fallback"));
}

/**
 * Cached launch-zone offline pages omit/strip non-UUID release identifiers so detail and
 * continuation RPCs resolve the current active release instead of sending a non-UUID string.
 */
function normalizeCatalogReleaseId(releaseId?: string): string | undefined {
  const trimmed = releaseId?.trim();
  if (!trimmed || trimmed === LAUNCH_ZONE_OFFLINE_RELEASE_ID) return undefined;
  return trimmed;
}

/** Excel cursors are offset tokens prefixed with `excel:`; anything else is a live RPC cursor. */
export function isExcelCatalogCursor(cursor?: string): boolean {
  return Boolean(cursor?.startsWith("excel:"));
}

/**
 * Raised when a continuation page of an online cursor chain fails. The caller
 * keeps the rows it already has and offers a retry; the request is never
 * re-served from Excel because an online cursor has no meaning there and would
 * silently restart (and duplicate) the list from a different source.
 */
export class CatalogPaginationError extends CatalogUnavailableError {
  constructor(
    message = "Couldn't load more results. Check your connection and try again.",
    cause?: unknown,
  ) {
    super(message, cause);
    this.name = "CatalogPaginationError";
  }
}

type PagedCatalogRequest = { cursor?: string; releaseId?: string };

/**
 * Routes one paged catalog read so a cursor is only ever sent to the source
 * that issued it:
 * - Excel release or Excel cursor -> Excel only.
 * - Live continuation cursor -> online only; failures surface as a retryable
 *   CatalogPaginationError instead of switching source mid-list.
 * - First page (no cursor) -> online with the classified Excel fallback.
 */
async function runPagedCatalogRead<T>(
  request: PagedCatalogRequest,
  primary: () => Promise<CatalogPage<T>>,
  fallback: () => Promise<CatalogPage<T>>,
): Promise<CatalogPage<T>> {
  if (isExcelFallbackRelease(request.releaseId) || isExcelCatalogCursor(request.cursor)) {
    requireAuthenticatedCatalogFallbackSession();
    return fallback();
  }
  if (request.cursor) {
    if (!canReadPublicCatalogAsGuest()) requireAuthenticatedCatalogFallbackSession();
    try {
      return requireCatalogRelease(await primary());
    } catch (error) {
      expireRejectedSession(error);
      if (!isCatalogFallbackEligibleError(error)) throw error;
      throw new CatalogPaginationError(undefined, error);
    }
  }
  return runAuthenticatedCatalogFallback(
    async () => requireCatalogRelease(await primary()),
    fallback,
  );
}

/**
 * The Excel fallback loads its whole catalogue when its module is first required, and
 * release bundles stub that data out (it throws on access). So the module is resolved
 * on the first fallback read, never when the service is built: opening Discover must
 * not touch it while Supabase is healthy.
 */
function createLazyExcelCatalogFallback(): CatalogReadService {
  let resolved: CatalogReadService | null = null;
  return new Proxy({} as CatalogReadService, {
    get(_target, property) {
      if (property === "clearCache" && !resolved) return () => undefined;
      if (!resolved) {
        try {
          resolved = getExcelCatalogFallbackService();
        } catch (error) {
          // A release bundle cannot load the stubbed Excel data: surface the retryable
          // unavailable error the screens handle rather than crashing the app.
          throw new CatalogUnavailableError(undefined, error);
        }
      }
      const value = Reflect.get(resolved, property);
      return typeof value === "function" ? value.bind(resolved) : value;
    },
  });
}

export function createResilientCatalogReadService(
  primary: CatalogReadService = (
    require("@/lib/services/catalog") as typeof import("@/lib/services/catalog")
  ).catalogRawService,
  fallback: CatalogReadService = createLazyExcelCatalogFallback(),
): CatalogReadService {
  let primingPlacesPromise: Promise<void> | null = null;
  const ensureLaunchZonePlacesPrimed = () => {
    if (primingPlacesPromise) return;
    const gen = getLaunchZoneCacheGeneration();
    primingPlacesPromise = readCachedLaunchZonePlaces()
      .then((cached) => {
        if (cached && cached.length > 0) return;
        return primary.listLaunchZonePlaces().then((places) => {
          void rememberLaunchZonePlaces(places, undefined, gen);
        });
      })
      .catch(() => undefined)
      .finally(() => {
        primingPlacesPromise = null;
      });
  };

  return {
    clearCache() {
      primary.clearCache();
      fallback.clearCache();
      clearLaunchZoneOfflineCache();
      primingPlacesPromise = null;
    },
    async listDishes(request, options) {
      const normalized = { ...request, releaseId: normalizeCatalogReleaseId(request.releaseId) };
      if (normalized.buildingId) ensureLaunchZonePlacesPrimed();
      return runPagedCatalogRead(
        normalized,
        async () => {
          const gen = getLaunchZoneCacheGeneration();
          const page = requireCatalogRelease(await primary.listDishes(normalized, options));
          void rememberLaunchZoneDishesPage(normalized, page, undefined, gen);
          return page;
        },
        async () =>
          (await readCachedLaunchZoneDishesPage(normalized)) ?? fallback.listDishes(normalized),
      );
    },
    async listVenues(request, options) {
      const normalized = { ...request, releaseId: normalizeCatalogReleaseId(request.releaseId) };
      if (normalized.buildingId) ensureLaunchZonePlacesPrimed();
      return runPagedCatalogRead(
        normalized,
        async () => {
          const gen = getLaunchZoneCacheGeneration();
          const page = requireCatalogRelease(await primary.listVenues(normalized, options));
          void rememberLaunchZoneVenuesPage(normalized, page, undefined, gen);
          return page;
        },
        async () =>
          (await readCachedLaunchZoneVenuesPage(normalized)) ?? fallback.listVenues(normalized),
      );
    },
    async getDish(id, releaseId) {
      if (isExcelFallbackRelease(releaseId)) {
        requireAuthenticatedCatalogFallbackSession();
        return fallback.getDish(id, releaseId);
      }
      const liveReleaseId = normalizeCatalogReleaseId(releaseId);
      return runAuthenticatedCatalogFallback(
        () => primary.getDish(id, liveReleaseId),
        () => fallback.getDish(id, liveReleaseId),
      );
    },
    async getVenue(id, releaseId) {
      if (isExcelFallbackRelease(releaseId)) {
        requireAuthenticatedCatalogFallbackSession();
        return fallback.getVenue(id, releaseId);
      }
      const liveReleaseId = normalizeCatalogReleaseId(releaseId);
      return runAuthenticatedCatalogFallback(
        () => primary.getVenue(id, liveReleaseId),
        () => fallback.getVenue(id, liveReleaseId),
      );
    },
    async listVenueMenu(venueId, request = {}) {
      const normalized = { ...request, releaseId: normalizeCatalogReleaseId(request.releaseId) };
      return runPagedCatalogRead(
        normalized,
        () => primary.listVenueMenu(venueId, normalized),
        () => fallback.listVenueMenu(venueId, request),
      );
    },
    async getMapViewport(request) {
      const normalized = { ...request, releaseId: normalizeCatalogReleaseId(request.releaseId) };
      if (isExcelFallbackRelease(normalized.releaseId)) {
        requireAuthenticatedCatalogFallbackSession();
        return fallback.getMapViewport(normalized);
      }
      return runAuthenticatedCatalogFallback(
        async () => requireMapRelease(await primary.getMapViewport(normalized)),
        () => fallback.getMapViewport(normalized),
      );
    },
    // Typeahead is best effort: an unavailable live catalog just gives no suggestions.
    async suggest(prefix) {
      return primary
        .suggest(prefix)
        .catch((error: unknown) =>
          bestEffortCatalogFallback(error, "catalog_suggest", () => fallback.suggest(prefix)),
        );
    },
    // First-letter answers come from the live catalog only: the offline copy has no such read,
    // and a failure is the caller's to show (it hides the rows).
    async listFirstLetter(request, options) {
      return primary.listFirstLetter(request, options);
    },
    peekFirstLetter(request) {
      return primary.peekFirstLetter(request);
    },
    peekDishes(request) {
      return primary.peekDishes({
        ...request,
        releaseId: normalizeCatalogReleaseId(request.releaseId),
      });
    },
    peekVenues(request) {
      return primary.peekVenues({
        ...request,
        releaseId: normalizeCatalogReleaseId(request.releaseId),
      });
    },
    // Place search is best effort too: an unavailable live catalog finds no places.
    async listPlaces(request) {
      return primary
        .listPlaces(request)
        .catch((error: unknown) =>
          bestEffortCatalogFallback(error, "catalog_list_places", () =>
            fallback.listPlaces(request),
          ),
        );
    },
    // The launch zone list caches to device storage so weak hawker-centre signal still serves it.
    async listLaunchZonePlaces() {
      const gen = getLaunchZoneCacheGeneration();
      return primary
        .listLaunchZonePlaces()
        .then((places) => {
          void rememberLaunchZonePlaces(places, undefined, gen);
          return places;
        })
        .catch((error: unknown) =>
          bestEffortCatalogFallback(error, "catalog_launch_zone_places", async () => {
            const cached = await readCachedLaunchZonePlaces();
            return cached ?? fallback.listLaunchZonePlaces();
          }),
        );
    },
  };
}

export function getServiceProvider(): ServiceProvider {
  return getActiveProvider();
}

export function setServiceProvider(provider: ServiceProvider): void {
  setConfiguredDataSource();
  activeProvider = provider;
  cachedCatalogReadService = null;
}

export function setMockServiceProvider(): void {
  setConfiguredDataSource("mock");
  activeProvider = createProviderFromEnv();
  cachedCatalogReadService = null;
}

export function setSupabaseServiceProvider(): void {
  setConfiguredDataSource("supabase");
  activeProvider = createProviderFromEnv();
  cachedCatalogReadService = null;
}

export function setExcelServiceProvider(): void {
  setConfiguredDataSource("excel");
  activeProvider = createProviderFromEnv();
  cachedCatalogReadService = null;
}

export function resetServiceProvider(): void {
  setConfiguredDataSource();
  activeProvider = null;
  cachedCatalogReadService = null;
}

export function getHungryService(): HungryService {
  return getActiveProvider().service;
}

let localCatalog: { provider: ServiceProvider; service: CatalogRawService } | null = null;

/**
 * The paged catalog behind Search, Browse, the map and catalog detail. Supabase
 * serves authenticated, release-versioned RPCs (with the strictly classified
 * Excel fallback); Excel is reachable only through the authenticated, read-only
 * catalog wrapper; mock serves the same contract from its local repository.
 */
export function getCatalogRawService(): CatalogRawService {
  const provider = getActiveProvider();
  if (provider.mode === "supabase") {
    if (!cachedCatalogReadService) cachedCatalogReadService = createResilientCatalogReadService();
    return cachedCatalogReadService;
  }
  if (provider.mode === "excel") {
    requireAuthenticatedCatalogFallbackSession();
    return getExcelCatalogFallbackService();
  }
  if (localCatalog?.provider !== provider) {
    const { createLocalCatalogService } =
      require("@/lib/services/mock/catalogMockService") as typeof import("@/lib/services/mock/catalogMockService");
    localCatalog = { provider, service: createLocalCatalogService(provider.repository) };
  }
  return localCatalog.service;
}

export function getDataRepository(): DataRepository {
  return getActiveProvider().repository;
}

export function getSimilarityScore(left: TasteVector, right: TasteVector): number {
  return getActiveProvider().similarityScore(left, right);
}

/** @deprecated Use getDataRepository() directly. */
export const dataRepository = new Proxy({} as DataRepository, {
  get(_target, property, receiver) {
    const repository = getDataRepository() as unknown as Record<PropertyKey, unknown>;
    const value = Reflect.get(repository, property, receiver);
    if (typeof value === "function") return value.bind(repository);
    return value;
  },
});

export { getConfiguredDataSource };
export { getOnboardingZoneDishes } from "./supabase/onboardingPicks";
