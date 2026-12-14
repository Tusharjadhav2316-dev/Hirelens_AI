/**
 * Multi-Provider Job Search Intelligent Orchestrator
 * Sprint 12 - Workstream A (Day 5)
 *
 * Coordinates concurrent job search across JSearch, Indeed, and Glassdoor:
 * - Evaluates provider eligibility (credentials, terms, quota, health)
 * - Dispatches concurrent queries with bounded timeouts and overall deadline
 * - Isolates failures using settled outcomes (partial failure resilience)
 * - Conservatively deduplicates listings while preserving source provenance
 * - Ranks results deterministically using location, relevance, and freshness
 */

import {
  CanonicalJob,
  JobProviderAdapter,
  MultiProviderSearchResponse,
  NormalizedJobSearchRequest,
  OrchestratorOptions,
  ProviderId,
  ProviderSearchResult,
  ProviderStatus,
} from "./types";
import { getRapidApiConfig } from "./config";
import { ProviderQuotaManager } from "./quota";
import { JobSearchCache } from "./cache";
import { createJobProviderAdapter } from "./providers";
import { deduplicateJobs } from "./dedupe";
import { rankJobs } from "./ranking";

// Default configuration constants (calibrated from Day 3 & live E2E latency profiling)
const DEFAULT_OVERALL_TIMEOUT_MS = 11000;
const DEFAULT_PER_PROVIDER_TIMEOUT_MS = 10000;
const DEFAULT_CONCURRENCY_LIMIT = 3;
const ALL_PROVIDERS: ProviderId[] = ["jsearch", "indeed", "glassdoor"];

/**
 * Executes async tasks with a strict bounded concurrency limit while preserving order
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const safeLimit = Math.max(1, Math.min(limit, items.length || 1));
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      try {
        const value = await worker(items[current]);
        results[current] = { status: "fulfilled", value };
      } catch (reason) {
        results[current] = { status: "rejected", reason };
      }
    }
  }

  const workers = Array.from({ length: safeLimit }, () => runWorker());
  await Promise.all(workers);
  return results;
}

// Configurable terms enforcement (all active RapidAPI providers enabled by default per Day 3 decision)
const disabledByTerms = new Set<ProviderId>();

export class JobOrchestrator {
  private adapters: Map<ProviderId, JobProviderAdapter>;

  constructor(adapters?: JobProviderAdapter[]) {
    this.adapters = new Map();
    if (adapters && adapters.length > 0) {
      for (const adapter of adapters) {
        this.adapters.set(adapter.providerId, adapter);
      }
    } else {
      for (const providerId of ALL_PROVIDERS) {
        this.adapters.set(providerId, createJobProviderAdapter(providerId));
      }
    }
  }

  /**
   * Sets terms-enabled status for a provider
   */
  static setTermsEnabled(providerId: ProviderId, enabled: boolean): void {
    if (enabled) {
      disabledByTerms.delete(providerId);
    } else {
      disabledByTerms.add(providerId);
    }
  }

  /**
   * Checks whether a provider is enabled by terms of service policy
   */
  static isTermsEnabled(providerId: ProviderId): boolean {
    return !disabledByTerms.has(providerId);
  }

  /**
   * Evaluates provider eligibility before initiating any network requests
   */
  public evaluateEligibility(
    providerId: ProviderId,
    request: NormalizedJobSearchRequest
  ): { eligible: boolean; ineligibilityReason?: ProviderStatus; unsupportedFilters: string[] } {
    const adapter = this.adapters.get(providerId);
    const config = getRapidApiConfig();
    const unsupported: string[] = [];

    // 1. Terms enabled check
    if (!JobOrchestrator.isTermsEnabled(providerId)) {
      return { eligible: false, ineligibilityReason: "terms_disabled", unsupportedFilters: [] };
    }

    // 2. Configured credentials check
    if (!config.apiKey) {
      return { eligible: false, ineligibilityReason: "not_configured", unsupportedFilters: [] };
    }

    // 3. Quota headroom check
    if (ProviderQuotaManager.isQuotaExhausted(providerId)) {
      return { eligible: false, ineligibilityReason: "quota_exhausted", unsupportedFilters: [] };
    }

    // 4. Circuit breaker / health check (skip only while circuit is strictly open; half_open allows recovery probe)
    const circuitState = ProviderQuotaManager.getCircuitState(providerId);
    if (circuitState === "open") {
      return { eligible: false, ineligibilityReason: "error", unsupportedFilters: [] };
    }

    // 5. Capability & filter analysis
    if (adapter) {
      if ((request.salaryMin != null || request.salaryMax != null) && !adapter.capabilities.salaryFilter) {
        unsupported.push("salaryFilter");
      }
      if (request.experienceLevel && !adapter.capabilities.experienceFilter) {
        unsupported.push("experienceFilter");
      }
      if (request.postedWithinDays && !adapter.capabilities.postedDateFilter) {
        unsupported.push("postedDateFilter");
      }
      if (request.remote && !adapter.capabilities.remoteFilter) {
        unsupported.push("remoteFilter");
      }
      if (request.employmentType && !adapter.capabilities.employmentTypeFilter) {
        unsupported.push("employmentTypeFilter");
      }
    }

    return { eligible: true, unsupportedFilters: unsupported };
  }

  /**
   * Executes concurrent search across all eligible providers with deadline and partial failure handling
   */
  public async search(
    request: NormalizedJobSearchRequest,
    options?: OrchestratorOptions
  ): Promise<MultiProviderSearchResponse> {
    const startTime = Date.now();
    const overallTimeoutMs = options?.overallTimeoutMs ?? DEFAULT_OVERALL_TIMEOUT_MS;
    const perProviderTimeoutMs = options?.perProviderTimeoutMs ?? DEFAULT_PER_PROVIDER_TIMEOUT_MS;
    const concurrencyLimit = options?.concurrencyLimit ?? DEFAULT_CONCURRENCY_LIMIT;
    const targetProviders = options?.enabledProviders ?? ALL_PROVIDERS;

    const providerResults: Record<ProviderId, ProviderSearchResult> = {
      jsearch: this.createEmptyResult("jsearch"),
      indeed: this.createEmptyResult("indeed"),
      glassdoor: this.createEmptyResult("glassdoor"),
    };

    const aggregatedUnsupportedFilters = new Set<string>();
    const warnings: string[] = [];
    const eligibleProviders: ProviderId[] = [];

    // Step 1: Evaluate eligibility for each requested provider
    for (const providerId of targetProviders) {
      const eligibility = this.evaluateEligibility(providerId, request);
      eligibility.unsupportedFilters.forEach(f => aggregatedUnsupportedFilters.add(`${providerId}:${f}`));

      if (!eligibility.eligible) {
        // Attempt emergency stale cache fallback if terms allow & provider isn't terms_disabled/not_configured
        if (
          !options?.bypassCache &&
          (eligibility.ineligibilityReason === "quota_exhausted" ||
            eligibility.ineligibilityReason === "error")
        ) {
          const staleEntry = await JobSearchCache.getStale(providerId, request);
          if (staleEntry && staleEntry.jobs.length > 0) {
            providerResults[providerId] = {
              provider: providerId,
              status: "success",
              jobs: staleEntry.jobs,
              elapsedMs: 0,
              appliedFilters: staleEntry.appliedFilters,
              unsupportedFilters: staleEntry.unsupportedFilters,
              fromCache: true,
              cacheStatus: "stale",
            };
            warnings.push(
              `Provider ${providerId} served stale cached results (${eligibility.ineligibilityReason})`
            );
            continue;
          }
        }

        providerResults[providerId] = {
          provider: providerId,
          status: eligibility.ineligibilityReason || "not_configured",
          jobs: [],
          elapsedMs: 0,
          errorCode: `PROVIDER_${(eligibility.ineligibilityReason || "INELIGIBLE").toUpperCase()}`,
          appliedFilters: [],
          unsupportedFilters: eligibility.unsupportedFilters,
        };
        warnings.push(`Provider ${providerId} skipped: ${eligibility.ineligibilityReason}`);
      } else {
        eligibleProviders.push(providerId);
      }
    }

    // Step 2: Check fresh terms-permitted cache before reserving quota or making network calls
    const providersToQuery: ProviderId[] = [];
    for (const providerId of eligibleProviders) {
      if (!options?.bypassCache) {
        const freshEntry = await JobSearchCache.getFresh(providerId, request);
        if (freshEntry) {
          providerResults[providerId] = {
            provider: providerId,
            status: freshEntry.jobs.length > 0 ? "success" : "empty",
            jobs: freshEntry.jobs,
            elapsedMs: 0,
            appliedFilters: freshEntry.appliedFilters,
            unsupportedFilters: freshEntry.unsupportedFilters,
            fromCache: true,
            cacheStatus: "fresh",
          };
          continue;
        }
      }
      providersToQuery.push(providerId);
    }

    // Step 3: Concurrently dispatch remaining uncached eligible providers with bounded concurrency and timeouts
    if (providersToQuery.length > 0) {
      // Global deadline abort controller
      const globalAbort = new AbortController();
      const globalTimeout = setTimeout(() => {
        globalAbort.abort();
      }, overallTimeoutMs);

      try {
        const executeProviderSearch = async (providerId: ProviderId): Promise<ProviderSearchResult> => {
          const adapter = this.adapters.get(providerId);
          if (!adapter) {
            return {
              provider: providerId,
              status: "not_configured",
              jobs: [],
              elapsedMs: 0,
              appliedFilters: [],
              unsupportedFilters: [],
            };
          }

          // Atomic pre-flight quota reservation & circuit probe gate
          const reservation = await ProviderQuotaManager.reserveQuota(providerId);
          if (!reservation.reserved) {
            if (!options?.bypassCache) {
              const staleEntry = await JobSearchCache.getStale(providerId, request);
              if (staleEntry && staleEntry.jobs.length > 0) {
                warnings.push(`Provider ${providerId} served stale cached results (${reservation.reason})`);
                return {
                  provider: providerId,
                  status: "success",
                  jobs: staleEntry.jobs,
                  elapsedMs: 0,
                  appliedFilters: staleEntry.appliedFilters,
                  unsupportedFilters: staleEntry.unsupportedFilters,
                  fromCache: true,
                  cacheStatus: "stale",
                };
              }
            }
            const status: ProviderStatus =
              reservation.reason === "quota_exhausted" ? "quota_exhausted" : "error";
            return {
              provider: providerId,
              status,
              jobs: [],
              elapsedMs: 0,
              errorCode: (reservation.reason || "QUOTA_BLOCKED").toUpperCase(),
              quotaRemaining: reservation.remaining,
              appliedFilters: [],
              unsupportedFilters: [],
            };
          }

          // If global deadline already expired while queued behind concurrencyLimit, release reservation unused
          if (globalAbort.signal.aborted) {
            await ProviderQuotaManager.releaseReservation(providerId, reservation.monthKey);
            return {
              provider: providerId,
              status: "timeout",
              jobs: [],
              elapsedMs: 0,
              errorCode: "REQUEST_TIMEOUT",
              appliedFilters: [],
              unsupportedFilters: [],
            };
          }

          // Per-provider timeout controller
          const providerAbort = new AbortController();
          const providerTimer = setTimeout(() => {
            providerAbort.abort();
          }, perProviderTimeoutMs);

          // Listen to global abort as well
          const onGlobalAbort = () => providerAbort.abort();
          globalAbort.signal.addEventListener("abort", onGlobalAbort);

          const provStart = Date.now();
          try {
            let result = await adapter.search(request, providerAbort.signal);

            // Bounded retry (max 1) ONLY for approved transient errors when deadline & quota allow
            if (
              result.status === "error" &&
              ProviderQuotaManager.canRetryTransientError(providerId, result.errorCode) &&
              Date.now() - provStart < perProviderTimeoutMs * 0.6 &&
              !providerAbort.signal.aborted &&
              !globalAbort.signal.aborted
            ) {
              await new Promise((r) => setTimeout(r, 250));
              if (!providerAbort.signal.aborted && !globalAbort.signal.aborted) {
                const retryReservation = await ProviderQuotaManager.reserveQuota(providerId);
                if (retryReservation.reserved) {
                  if (globalAbort.signal.aborted || providerAbort.signal.aborted) {
                    await ProviderQuotaManager.releaseReservation(
                      providerId,
                      retryReservation.monthKey
                    );
                  } else {
                    result = await adapter.search(request, providerAbort.signal);
                  }
                }
              }
            }

            const provElapsed = Date.now() - provStart;

            // Normalise status
            let finalStatus: ProviderStatus = result.status;
            if (finalStatus === "success" && result.jobs.length === 0) {
              finalStatus = "empty";
            }

            // Track quota usage & failure circuit breaker accurately across all adapter outcomes
            if (finalStatus === "success" || finalStatus === "empty") {
              ProviderQuotaManager.recordResponse(
                providerId,
                result.quotaRemaining,
                result.quotaLimit,
                result.nextResetAt
              );
              if (!options?.bypassCache) {
                await JobSearchCache.set(providerId, request, {
                  jobs: result.jobs,
                  appliedFilters: result.appliedFilters,
                  unsupportedFilters: result.unsupportedFilters,
                });
              }
              return {
                ...result,
                status: finalStatus,
                elapsedMs: provElapsed,
                quotaRemaining: result.quotaRemaining ?? reservation.remaining,
                fromCache: false,
              };
            }

            if (finalStatus === "rate_limited") {
              if (result.quotaRemaining !== undefined && result.quotaRemaining <= 0) {
                ProviderQuotaManager.setQuotaExhausted(providerId, true);
              }
              ProviderQuotaManager.recordFailure(providerId, result.errorCode);
            } else if (finalStatus === "error" || finalStatus === "timeout") {
              ProviderQuotaManager.recordFailure(providerId, result.errorCode);
            }

            // Stale emergency fallback on live failure if terms permit and cached jobs exist
            if (!options?.bypassCache) {
              const staleEntry = await JobSearchCache.getStale(providerId, request);
              if (staleEntry && staleEntry.jobs.length > 0) {
                warnings.push(`Provider ${providerId} served stale cached results after ${finalStatus}`);
                return {
                  provider: providerId,
                  status: "success",
                  jobs: staleEntry.jobs,
                  elapsedMs: provElapsed,
                  appliedFilters: staleEntry.appliedFilters,
                  unsupportedFilters: staleEntry.unsupportedFilters,
                  fromCache: true,
                  cacheStatus: "stale",
                };
              }
            }

            return {
              ...result,
              status: finalStatus,
              elapsedMs: provElapsed,
            };
          } catch (err: unknown) {
            const provElapsed = Date.now() - provStart;
            const errName = err instanceof Error ? err.name : "";
            const errMessage = err instanceof Error ? err.message : "";
            const isTimeout =
              providerAbort.signal.aborted ||
              globalAbort.signal.aborted ||
              errName === "AbortError" ||
              /timeout|aborted/i.test(errMessage);

            ProviderQuotaManager.recordFailure(
              providerId,
              isTimeout ? "REQUEST_TIMEOUT" : errMessage
            );

            if (!options?.bypassCache) {
              const staleEntry = await JobSearchCache.getStale(providerId, request);
              if (staleEntry && staleEntry.jobs.length > 0) {
                warnings.push(
                  `Provider ${providerId} served stale cached results after ${isTimeout ? "timeout" : "error"}`
                );
                return {
                  provider: providerId,
                  status: "success",
                  jobs: staleEntry.jobs,
                  elapsedMs: provElapsed,
                  appliedFilters: staleEntry.appliedFilters,
                  unsupportedFilters: staleEntry.unsupportedFilters,
                  fromCache: true,
                  cacheStatus: "stale",
                };
              }
            }

            if (isTimeout) {
              return {
                provider: providerId,
                status: "timeout",
                jobs: [],
                elapsedMs: provElapsed,
                errorCode: "REQUEST_TIMEOUT",
                appliedFilters: [],
                unsupportedFilters: [],
              };
            }

            return {
              provider: providerId,
              status: "error",
              jobs: [],
              elapsedMs: provElapsed,
              errorCode: errMessage || "SEARCH_EXECUTION_ERROR",
              appliedFilters: [],
              unsupportedFilters: [],
            };
          } finally {
            clearTimeout(providerTimer);
            globalAbort.signal.removeEventListener("abort", onGlobalAbort);
          }
        };

        // Wait for all settled outcomes with bounded concurrency
        const settledOutcomes = await mapWithConcurrency(
          providersToQuery,
          concurrencyLimit,
          executeProviderSearch
        );

        for (let i = 0; i < providersToQuery.length; i++) {
          const providerId = providersToQuery[i];
          const outcome = settledOutcomes[i];

          if (outcome.status === "fulfilled") {
            providerResults[providerId] = outcome.value;
            // Collect any adapter reported unsupported filters
            (outcome.value.unsupportedFilters || []).forEach(f =>
              aggregatedUnsupportedFilters.add(`${providerId}:${f}`)
            );
          } else {
            // Promise itself rejected unexpectedly (should be rare due to inner try/catch)
            const reasonMsg =
              outcome.reason instanceof Error ? outcome.reason.message : "UNHANDLED_SETTLED_ERROR";
            providerResults[providerId] = {
              provider: providerId,
              status: "error",
              jobs: [],
              elapsedMs: Date.now() - startTime,
              errorCode: reasonMsg,
              appliedFilters: [],
              unsupportedFilters: [],
            };
            ProviderQuotaManager.recordFailure(providerId, reasonMsg);
          }
        }
      } finally {
        clearTimeout(globalTimeout);
      }
    }

    // Step 3: Collect all raw jobs from successfully responded providers
    const rawJobs: CanonicalJob[] = [];
    let successCount = 0;
    let failedCount = 0;
    let emptyCount = 0;

    for (const providerId of targetProviders) {
      const res = providerResults[providerId];
      if (res.status === "success") {
        successCount++;
        rawJobs.push(...res.jobs);
      } else if (res.status === "empty") {
        emptyCount++;
      } else {
        failedCount++;
      }
    }

    // Step 4: Conservative deduplication
    const { deduped, duplicateCount } = deduplicateJobs(rawJobs);

    // Step 5: Multi-factor ranking with strict location policy
    const rankedJobs = rankJobs(deduped, request, options);

    // Step 6: Determine overall system search status
    let overallStatus: MultiProviderSearchResponse["overallStatus"] = "success";
    if (successCount === 0) {
      if (emptyCount > 0) {
        overallStatus = "empty";
      } else {
        overallStatus = "failed";
      }
    } else if (failedCount > 0 || emptyCount > 0) {
      overallStatus = "partial";
    }

    const elapsedMs = Date.now() - startTime;

    return {
      jobs: rankedJobs,
      totalRawCount: rawJobs.length,
      dedupedCount: duplicateCount,
      providerResults,
      overallStatus,
      elapsedMs,
      unsupportedFilters: Array.from(aggregatedUnsupportedFilters),
      warnings,
    };
  }

  private createEmptyResult(provider: ProviderId): ProviderSearchResult {
    return {
      provider,
      status: "not_configured",
      jobs: [],
      elapsedMs: 0,
      appliedFilters: [],
      unsupportedFilters: [],
    };
  }
}

/**
 * Convenient standalone search execution function
 */
export async function searchMultiProviderJobs(
  request: NormalizedJobSearchRequest,
  options?: OrchestratorOptions
): Promise<MultiProviderSearchResponse> {
  const orchestrator = new JobOrchestrator();
  return orchestrator.search(request, options);
}

