# API Contracts and Data Models — Multi-Provider Job Search

## Provider adapter contract

```ts
type ProviderId = "jsearch" | "indeed" | "glassdoor";

type ProviderStatus =
  | "success" | "empty" | "timeout" | "rate_limited"
  | "quota_exhausted" | "not_configured" | "terms_disabled" | "error";

interface ProviderCapabilities {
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

interface NormalizedJobSearchRequest {
  keywords: string;
  location: string;
  countryCode?: string;
  remote?: boolean;
  employmentType?: string;
  experienceLevel?: string;
  salaryMin?: number;
  salaryMax?: number;
  postedWithinDays?: number;
  page?: number;
  pageSize?: number;
}

interface ProviderSearchResult {
  provider: ProviderId;
  status: ProviderStatus;
  jobs: CanonicalJob[];
  elapsedMs: number;
  errorCode?: string;
  quotaRemaining?: number;
  nextResetAt?: string;
  appliedFilters: string[];
  unsupportedFilters: string[];
}

interface CanonicalJob {
  id: string;
  providerJobId?: string;
  title: string;
  company: string | null;
  location: string | null;
  description: string | null;
  jobUrl: string;
  sourceProviders: ProviderId[];
  postedAt: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  employmentType: string | null;
  remote: boolean | "unknown";
  fetchedAt: string;
  verification: "unverified" | "sampled" | "confirmed_active" | "uncertain" | "stale";
}
```

## Search response

```ts
interface MultiProviderSearchResponse {
  jobs: CanonicalJob[];
  providerStatus: Array<{
    provider: ProviderId;
    status: ProviderStatus;
    elapsedMs: number;
    resultCount: number;
    quotaRemaining?: number;
    reason?: string;
  }>;
  partial: boolean;
  searchedAt: string;
  page?: number;
  hasMore?: boolean;
}
```

## Important contract rules

- These are conceptual contracts. Reconcile them with existing types before coding.
- Do not invent endpoint paths or request parameters for RapidAPI products.
- Each adapter maps its own documented request and response format.
- Null means unavailable; do not replace null with guessed values.
- `sourceProviders` must preserve all sources after deduplication.
- `jobUrl` must be a valid provider-returned destination URL.
- `postedAt` must be parseable and provider-supplied.
- Store quota telemetry server-side only.
- Keep the existing resume matching contract and wrap it rather than creating a second scoring engine.
