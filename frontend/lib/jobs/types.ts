/**
 * Multi-Provider Job Search Types and Canonical Contracts
 * Sprint 12 - Workstream A
 */

export type ProviderId = "jsearch" | "indeed" | "glassdoor";

export type ProviderStatus =
  | "success"
  | "empty"
  | "timeout"
  | "rate_limited"
  | "quota_exhausted"
  | "not_configured"
  | "terms_disabled"
  | "error";

export interface ProviderCapabilities {
  keywordSearch: boolean;
  locationSearch: boolean;
  countryFilter: boolean;
  remoteFilter: boolean;
  employmentTypeFilter: boolean;
  experienceFilter: boolean;
  salaryFilter: boolean;
  postedDateFilter: boolean;
  pagination: boolean;
  attributionRequired: boolean;
  cachingPermitted: boolean | "restricted" | "unknown";
}

export interface NormalizedJobSearchRequest {
  keywords: string;
  location: string;
  countryCode?: string; // Default: "in"
  remote?: boolean;
  employmentType?: string; // "full_time" | "part_time" | "contract" | "internship"
  experienceLevel?: string;
  salaryMin?: number;
  salaryMax?: number;
  postedWithinDays?: number;
  page?: number;
  pageSize?: number;
}

export interface CanonicalJob {
  id: string; // e.g. "jsearch:bDdLVEN...", "indeed:d58f533f017a275e", "glassdoor:1010116036158"
  providerJobId?: string;
  title: string;
  company: string | null;
  location: string | null;
  description: string | null;
  jobUrl: string;
  sourceProviders: ProviderId[];
  sourceUrls?: Partial<Record<ProviderId, string>>;
  publisher?: string | null;
  postedAt: string | null; // ISO timestamp or relative human string
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  employmentType: string | null;
  remote: boolean | "unknown";
  skills?: string[];
  fetchedAt: string;
  verification: "unverified" | "sampled" | "confirmed_active" | "uncertain" | "stale";
  score?: number;
  scoreBreakdown?: JobScoreBreakdown;
  matchScore?: number | null;
  matchStatus?: "calculated" | "unavailable";
}

export interface JobScoreBreakdown {
  titleRelevance: number;
  locationRelevance: number;
  freshness: number;
  employmentTypeMatch: number;
  resumeMatch?: number;
  multiSourceBonus: number;
  total: number;
}

export interface PublicProviderStatus {
  provider: ProviderId;
  status: ProviderStatus;
  elapsedMs: number;
  resultCount: number;
  fromCache?: boolean;
  cacheStatus?: "fresh" | "stale";
  unsupportedFilters: string[];
}

export interface JobSearchApiResponse {
  jobs: CanonicalJob[];
  totalRawCount: number;
  dedupedCount: number;
  overallStatus: "success" | "partial" | "empty" | "failed";
  partial: boolean;
  searchedAt: string;
  elapsedMs: number;
  providerStatus: PublicProviderStatus[];
  unsupportedFilters: string[];
  warnings: string[];
}

export interface MultiProviderSearchResponse {
  jobs: CanonicalJob[];
  totalRawCount: number;
  dedupedCount: number;
  providerResults: Record<ProviderId, ProviderSearchResult>;
  overallStatus: "success" | "partial" | "empty" | "failed";
  elapsedMs: number;
  unsupportedFilters: string[];
  warnings: string[];
}

export type CircuitState = "closed" | "open" | "half_open";

export interface ProviderBudgetConfig {
  provider: ProviderId;
  verifiedPlanLimit: number;
  internalMonthlyBudget: number;
  supportsRateLimitHeaders: boolean;
  lowQuotaRetryThreshold: number;
}

export interface ProviderQuotaSnapshot {
  provider: ProviderId;
  monthKey: string;
  budget: number;
  used: number;
  reserved: number;
  remaining: number;
  upstreamLimit: number | null;
  upstreamRemaining: number | null;
  resetAt: string | null;
  isExhausted: boolean;
  circuitState: CircuitState;
  consecutiveFailures: number;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  lastErrorCode: string | null;
}

export interface AdminQuotaTelemetry {
  generatedAt: string;
  providers: Record<
    ProviderId,
    ProviderQuotaSnapshot & {
      cacheHits: number;
      cacheMisses: number;
      staleFallbacks: number;
    }
  >;
}

export interface ProviderCachePolicy {
  enabled: boolean;
  freshTtlMs: number;
  staleTtlMs: number;
  reason: string;
}

export interface CachedProviderEntry {
  cacheKey: string;
  provider: ProviderId;
  jobs: CanonicalJob[];
  appliedFilters: string[];
  unsupportedFilters: string[];
  cachedAt: number;
  freshUntil: number;
  staleUntil: number;
}

export interface OrchestratorOptions {
  overallTimeoutMs?: number; // Default 11000ms
  perProviderTimeoutMs?: number; // Default 10000ms
  concurrencyLimit?: number; // Default 3
  allowNearbyCities?: boolean; // Default false (strict requested city)
  resumeText?: string; // Optional user resume text for match scoring
  enabledProviders?: ProviderId[]; // Override default eligible providers
  bypassCache?: boolean; // Optional flag to skip cache read (still respects quota)
}

export interface ProviderSearchResult {
  provider: ProviderId;
  status: ProviderStatus;
  jobs: CanonicalJob[];
  elapsedMs: number;
  errorCode?: string;
  quotaRemaining?: number;
  quotaLimit?: number;
  nextResetAt?: string;
  appliedFilters: string[];
  unsupportedFilters: string[];
  fromCache?: boolean;
  cacheStatus?: "fresh" | "stale";
}

export interface JobProviderAdapter {
  readonly providerId: ProviderId;
  readonly capabilities: ProviderCapabilities;
  search(request: NormalizedJobSearchRequest, signal?: AbortSignal): Promise<ProviderSearchResult>;
}

