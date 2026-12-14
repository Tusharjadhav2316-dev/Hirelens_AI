/**
 * Sprint 12 Day 6 — Quota Manager, Terms-Aware Cache, Circuit Breaker,
 * Bounded Retry & Per-User Rate Limiting Test Suite
 */

import assert from "node:assert";
import {
  CanonicalJob,
  InMemoryCacheStore,
  JobOrchestrator,
  JobProviderAdapter,
  JobSearchCache,
  NormalizedJobSearchRequest,
  ProviderId,
  ProviderQuotaManager,
  ProviderSearchResult,
  VERIFIED_PROVIDER_BUDGETS,
  checkAndIncrementJobSearchUsage,
  InMemoryUserRateLimitStore,
  setUserRateLimitStore,
  resetUserRateLimits,
} from "../lib/jobs";

function makeSampleJob(provider: ProviderId, idx: number): CanonicalJob {
  return {
    id: `${provider}:job-${idx}`,
    providerJobId: `job-${idx}`,
    title: `React Developer ${idx}`,
    company: `TechCorp ${idx}`,
    location: "Pune, Maharashtra",
    description: "Build React and TypeScript web applications.",
    jobUrl: `https://example.com/${provider}/job-${idx}`,
    sourceProviders: [provider],
    postedAt: new Date().toISOString(),
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    employmentType: "full_time",
    remote: false,
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
  };
}

function makeCapabilities() {
  return {
    keywordSearch: true,
    locationSearch: true,
    countryFilter: true,
    remoteFilter: true,
    employmentTypeFilter: false,
    experienceFilter: false,
    salaryFilter: false,
    postedDateFilter: false,
    pagination: true,
    attributionRequired: true,
    cachingPermitted: true as const,
  };
}

async function runTests() {
  console.log("=== Sprint 12 Day 6: Quota, Cache, Circuit Breaker & Rate Limit Suite ===\n");

  const origKey = process.env.RAPIDAPI_KEY;
  process.env.RAPIDAPI_KEY = "test_secret_rapidapi_key_do_not_leak";

  ProviderQuotaManager.enableInMemoryStore();
  JobSearchCache.enableInMemoryStore();
  setUserRateLimitStore(new InMemoryUserRateLimitStore());
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();
  await resetUserRateLimits();

  const req: NormalizedJobSearchRequest = {
    keywords: "React Developer",
    location: "Pune",
    countryCode: "in",
  };

  // =========================================================================
  // 1. Verified Plan Limits & Conservative Internal Budgets
  // =========================================================================
  console.log("1. Verifying Conservative Internal Budgets Below Plan Limits...");
  assert.strictEqual(VERIFIED_PROVIDER_BUDGETS.jsearch.verifiedPlanLimit, 200);
  assert.strictEqual(VERIFIED_PROVIDER_BUDGETS.jsearch.internalMonthlyBudget, 175);
  assert.strictEqual(VERIFIED_PROVIDER_BUDGETS.indeed.verifiedPlanLimit, 25);
  assert.strictEqual(VERIFIED_PROVIDER_BUDGETS.indeed.internalMonthlyBudget, 20);
  assert.strictEqual(VERIFIED_PROVIDER_BUDGETS.glassdoor.verifiedPlanLimit, 200);
  assert.strictEqual(VERIFIED_PROVIDER_BUDGETS.glassdoor.internalMonthlyBudget, 180);
  console.log("  ✓ Conservative ceilings (175 / 20 / 180) strictly below plan limits (200 / 25 / 200)!");

  // =========================================================================
  // 2. Atomic Concurrent Quota Reservation & Isolation
  // =========================================================================
  console.log("2. Verifying Atomic Concurrent Quota Reservation (Zero Overspend)...");
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();

  // Pre-consume 17 out of 20 units on Indeed, leaving 3 units
  for (let i = 0; i < 17; i++) {
    const r = await ProviderQuotaManager.reserveQuota("indeed");
    assert.strictEqual(r.reserved, true);
  }

  let indeedOutboundCalls = 0;
  let jsearchOutboundCalls = 0;

  const countingIndeed: JobProviderAdapter = {
    providerId: "indeed",
    capabilities: makeCapabilities(),
    async search(): Promise<ProviderSearchResult> {
      indeedOutboundCalls++;
      await new Promise((r) => setTimeout(r, 15));
      return {
        provider: "indeed",
        status: "success",
        jobs: [makeSampleJob("indeed", indeedOutboundCalls)],
        elapsedMs: 15,
        appliedFilters: ["keywords", "location"],
        unsupportedFilters: [],
      };
    },
  };

  const countingJSearch: JobProviderAdapter = {
    providerId: "jsearch",
    capabilities: makeCapabilities(),
    async search(): Promise<ProviderSearchResult> {
      jsearchOutboundCalls++;
      return {
        provider: "jsearch",
        status: "success",
        jobs: [makeSampleJob("jsearch", jsearchOutboundCalls)],
        elapsedMs: 10,
        appliedFilters: ["keywords", "location"],
        unsupportedFilters: [],
      };
    },
  };

  const orch = new JobOrchestrator([countingJSearch, countingIndeed]);

  // Launch 25 simultaneous searches bypassing cache
  const concurrentRuns = await Promise.all(
    Array.from({ length: 25 }, () =>
      orch.search(req, { enabledProviders: ["jsearch", "indeed"], bypassCache: true })
    )
  );

  assert.strictEqual(
    indeedOutboundCalls,
    3,
    `Expected exactly 3 Indeed calls (remaining out of 20), got ${indeedOutboundCalls}`
  );
  assert.strictEqual(
    jsearchOutboundCalls,
    25,
    "JSearch must remain unaffected and serve all 25 searches when Indeed exhausts"
  );
  const exhaustedCount = concurrentRuns.filter(
    (r) => r.providerResults.indeed.status === "quota_exhausted"
  ).length;
  assert.strictEqual(exhaustedCount, 22, "22 concurrent searches must report indeed=quota_exhausted");
  assert.strictEqual(
    concurrentRuns.every((r) => r.overallStatus === "partial" || r.overallStatus === "success"),
    true,
    "Indeed quota exhaustion must never fail JSearch results"
  );
  console.log("  ✓ Concurrent atomic reservation stopped Indeed at 20/20 while JSearch continued!");

  // =========================================================================
  // 3. Header Reconciliation & Missing-Header Conservative Handling
  // =========================================================================
  console.log("3. Verifying Upstream Header Reconciliation & Missing-Header Safety...");
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();

  // Indeed reports upstreamRemaining = 6 out of 25 (safety buffer = 25 - 20 = 5 -> 1 unit left)
  ProviderQuotaManager.recordResponse("indeed", 6, 25);
  const res1 = await ProviderQuotaManager.reserveQuota("indeed");
  assert.strictEqual(res1.reserved, true, "1 buffered unit should remain when upstreamRemaining=6");
  const res2 = await ProviderQuotaManager.reserveQuota("indeed");
  assert.strictEqual(res2.reserved, false, "Must stop BEFORE touching the 5-call safety buffer");
  assert.strictEqual(res2.reason, "quota_exhausted");

  // JSearch omits headers -> internal ledger counts down from 175
  ProviderQuotaManager.recordResponse("jsearch", undefined);
  const jTel = (await ProviderQuotaManager.getAdminTelemetry()).providers.jsearch;
  assert.strictEqual(jTel.upstreamRemaining, null);
  assert.strictEqual(jTel.remaining, 175);
  console.log("  ✓ Header reconciliation preserves 5-call RapidAPI buffer; missing headers use internal ledger!");

  // =========================================================================
  // 4. Terms-Aware Cache (Zero Quota Spend on Hit & Policy Disable)
  // =========================================================================
  console.log("4. Verifying Terms-Aware Cache (Zero Quota Spend & Disable Toggle)...");
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();

  let glassdoorCalls = 0;
  const countingGlassdoor: JobProviderAdapter = {
    providerId: "glassdoor",
    capabilities: makeCapabilities(),
    async search(): Promise<ProviderSearchResult> {
      glassdoorCalls++;
      return {
        provider: "glassdoor",
        status: "success",
        jobs: [makeSampleJob("glassdoor", glassdoorCalls)],
        elapsedMs: 12,
        appliedFilters: ["keywords", "location"],
        unsupportedFilters: [],
      };
    },
  };

  const cacheOrch = new JobOrchestrator([countingGlassdoor]);

  // First call: cache miss -> 1 upstream call, 1 quota spent
  const firstSearch = await cacheOrch.search(req, { enabledProviders: ["glassdoor"] });
  assert.strictEqual(glassdoorCalls, 1);
  assert.strictEqual(firstSearch.providerResults.glassdoor.fromCache, false);

  // Second identical call: fresh cache hit -> 0 upstream calls, 0 quota spent
  const secondSearch = await cacheOrch.search(req, { enabledProviders: ["glassdoor"] });
  assert.strictEqual(glassdoorCalls, 1, "Fresh cache hit must NOT call upstream adapter");
  assert.strictEqual(secondSearch.providerResults.glassdoor.fromCache, true);
  assert.strictEqual(secondSearch.providerResults.glassdoor.cacheStatus, "fresh");

  const telAfterCache = (await ProviderQuotaManager.getAdminTelemetry()).providers.glassdoor;
  assert.strictEqual(telAfterCache.used, 1, "Cache hit must NOT consume quota");
  assert.strictEqual(telAfterCache.cacheHits, 1);
  assert.strictEqual(telAfterCache.cacheMisses, 1);

  // Policy disable test: when caching is prohibited/disabled, bypass read & write
  JobSearchCache.setPolicy("glassdoor", { enabled: false });
  await cacheOrch.search(req, { enabledProviders: ["glassdoor"] });
  assert.strictEqual(glassdoorCalls, 2, "Disabled cache policy must not read cached data");
  JobSearchCache.setPolicy("glassdoor", { enabled: true });
  console.log("  ✓ Fresh cache saves quota; policy toggle disables caching cleanly!");

  // =========================================================================
  // 5. Emergency Stale Cache Fallback on Upstream Failure
  // =========================================================================
  console.log("5. Verifying Emergency 24h Stale Cache Fallback...");
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();

  const customCacheStore = new InMemoryCacheStore();
  JobSearchCache.setStore(customCacheStore);
  // Write cache entry backdated 8 hours ago (past 6h fresh TTL, inside 24h stale TTL)
  const eightHoursAgo = Date.now() - 8 * 60 * 60 * 1000;
  await JobSearchCache.set(
    "jsearch",
    req,
    {
      jobs: [makeSampleJob("jsearch", 99)],
      appliedFilters: ["keywords", "location"],
      unsupportedFilters: [],
    },
    eightHoursAgo
  );

  const failingJSearch: JobProviderAdapter = {
    providerId: "jsearch",
    capabilities: makeCapabilities(),
    async search(): Promise<ProviderSearchResult> {
      return {
        provider: "jsearch",
        status: "error",
        jobs: [],
        elapsedMs: 10,
        errorCode: "UPSTREAM_HTTP_503",
        appliedFilters: [],
        unsupportedFilters: [],
      };
    },
  };
  const staleOrch = new JobOrchestrator([failingJSearch]);
  const staleRes = await staleOrch.search(req, { enabledProviders: ["jsearch"] });
  assert.strictEqual(staleRes.providerResults.jsearch.status, "success");
  assert.strictEqual(staleRes.providerResults.jsearch.fromCache, true);
  assert.strictEqual(staleRes.providerResults.jsearch.cacheStatus, "stale");
  assert.strictEqual(staleRes.jobs.length, 1);
  assert.ok(staleRes.warnings.some((w) => w.includes("stale cached results")));
  console.log("  ✓ Stale fallback served cached jobs transparently when upstream failed!");

  // =========================================================================
  // 6. Circuit Breaker Lifecycle (Open -> Cooldown -> Half-Open Probe -> Closed)
  // =========================================================================
  console.log("6. Verifying Circuit Breaker Open / Half-Open Recovery Probe...");
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();
  ProviderQuotaManager.configureCircuitBreaker({ failureThreshold: 3, cooldownMs: 60 });

  let probeShouldSucceed = false;
  let cbCalls = 0;
  const flakyAdapter: JobProviderAdapter = {
    providerId: "glassdoor",
    capabilities: makeCapabilities(),
    async search(): Promise<ProviderSearchResult> {
      cbCalls++;
      if (!probeShouldSucceed) {
        return {
          provider: "glassdoor",
          status: "error",
          jobs: [],
          elapsedMs: 5,
          errorCode: "INVALID_PARAMETERS", // non-retryable so 1 call per search
          appliedFilters: [],
          unsupportedFilters: [],
        };
      }
      return {
        provider: "glassdoor",
        status: "success",
        jobs: [makeSampleJob("glassdoor", 1)],
        elapsedMs: 5,
        appliedFilters: ["keywords"],
        unsupportedFilters: [],
      };
    },
  };

  const cbOrch = new JobOrchestrator([flakyAdapter]);
  for (let i = 0; i < 3; i++) {
    await cbOrch.search(req, { enabledProviders: ["glassdoor"], bypassCache: true });
  }
  assert.strictEqual(ProviderQuotaManager.getCircuitState("glassdoor"), "open");

  // While open, search fails fast with 0 adapter calls
  const callsBeforeOpen = cbCalls;
  const openRes = await cbOrch.search(req, { enabledProviders: ["glassdoor"], bypassCache: true });
  assert.strictEqual(cbCalls, callsBeforeOpen, "Open circuit must NOT invoke adapter");
  assert.strictEqual(openRes.providerResults.glassdoor.status, "error");

  // Wait past 60ms cooldown -> half_open probe succeeds -> closes circuit
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(ProviderQuotaManager.getCircuitState("glassdoor"), "half_open");
  probeShouldSucceed = true;
  const recoveryRes = await cbOrch.search(req, { enabledProviders: ["glassdoor"], bypassCache: true });
  assert.strictEqual(recoveryRes.providerResults.glassdoor.status, "success");
  assert.strictEqual(ProviderQuotaManager.getCircuitState("glassdoor"), "closed");
  console.log("  ✓ Circuit breaker opened, blocked calls, recovered on single half-open probe!");

  // =========================================================================
  // 7. Bounded Transient Retry Policy (Retry 503 Once, Never Retry 401/429/Low-Quota)
  // =========================================================================
  console.log("7. Verifying Bounded Retry Policy & Non-Retry Guards...");
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();

  let attempt503 = 0;
  const transient503Adapter: JobProviderAdapter = {
    providerId: "jsearch",
    capabilities: makeCapabilities(),
    async search(): Promise<ProviderSearchResult> {
      attempt503++;
      if (attempt503 === 1) {
        return {
          provider: "jsearch",
          status: "error",
          jobs: [],
          elapsedMs: 5,
          errorCode: "UPSTREAM_HTTP_503",
          appliedFilters: [],
          unsupportedFilters: [],
        };
      }
      return {
        provider: "jsearch",
        status: "success",
        jobs: [makeSampleJob("jsearch", 1)],
        elapsedMs: 5,
        appliedFilters: ["keywords"],
        unsupportedFilters: [],
      };
    },
  };
  const retryOrch = new JobOrchestrator([transient503Adapter]);
  const retryRes = await retryOrch.search(req, { enabledProviders: ["jsearch"], bypassCache: true });
  assert.strictEqual(attempt503, 2, "503 should retry exactly once");
  assert.strictEqual(retryRes.providerResults.jsearch.status, "success");

  // 401 auth error must NEVER retry
  let attempt401 = 0;
  const authFailAdapter: JobProviderAdapter = {
    providerId: "glassdoor",
    capabilities: makeCapabilities(),
    async search(): Promise<ProviderSearchResult> {
      attempt401++;
      return {
        provider: "glassdoor",
        status: "not_configured",
        jobs: [],
        elapsedMs: 5,
        errorCode: "PROVIDER_AUTH_FAILED",
        appliedFilters: [],
        unsupportedFilters: [],
      };
    },
  };
  await new JobOrchestrator([authFailAdapter]).search(req, {
    enabledProviders: ["glassdoor"],
    bypassCache: true,
  });
  assert.strictEqual(attempt401, 1, "Auth failure (401/403) must NEVER retry");

  // Low-quota guard on Indeed (<= 5 remaining) disables retry even on 503
  ProviderQuotaManager.recordResponse("indeed", 8, 25); // 8 - 5 buffer = 3 remaining (<= threshold 5)
  let attemptLowQuota = 0;
  const lowQuota503: JobProviderAdapter = {
    providerId: "indeed",
    capabilities: makeCapabilities(),
    async search(): Promise<ProviderSearchResult> {
      attemptLowQuota++;
      return {
        provider: "indeed",
        status: "error",
        jobs: [],
        elapsedMs: 5,
        errorCode: "UPSTREAM_HTTP_503",
        appliedFilters: [],
        unsupportedFilters: [],
      };
    },
  };
  await new JobOrchestrator([lowQuota503]).search(req, {
    enabledProviders: ["indeed"],
    bypassCache: true,
  });
  assert.strictEqual(attemptLowQuota, 1, "Low-quota Indeed must NOT spend extra retry unit");
  console.log("  ✓ Transient 503 retried once; 401 & low-quota calls never retried!");

  // =========================================================================
  // 8. Per-User Rate Limiting & Burst Controls
  // =========================================================================
  console.log("8. Verifying Per-User Daily & Burst Rate Limits...");
  await resetUserRateLimits();
  const baseNow = Date.now();
  const burstChecks = await Promise.all(
    Array.from({ length: 8 }, () =>
      checkAndIncrementJobSearchUsage("user-123", {
        now: baseNow,
        dailyLimit: 30,
        burstLimit: 4,
        burstWindowMs: 60_000,
      })
    )
  );
  const allowedBurst = burstChecks.filter((c) => c.allowed).length;
  const blockedBurst = burstChecks.filter((c) => !c.allowed && c.reason === "BURST_LIMIT_REACHED").length;
  assert.strictEqual(allowedBurst, 4);
  assert.strictEqual(blockedBurst, 4);

  // Daily ceiling check (advance past burst window)
  const fifthCheck = await checkAndIncrementJobSearchUsage("user-123", {
    now: baseNow + 65_000,
    dailyLimit: 5,
    burstLimit: 4,
    burstWindowMs: 60_000,
  });
  assert.strictEqual(fifthCheck.allowed, true);
  assert.strictEqual(fifthCheck.dailyCount, 5);

  const sixthCheck = await checkAndIncrementJobSearchUsage("user-123", {
    now: baseNow + 66_000,
    dailyLimit: 5,
    burstLimit: 4,
    burstWindowMs: 60_000,
  });
  assert.strictEqual(sixthCheck.allowed, false);
  assert.strictEqual(sixthCheck.reason, "DAILY_LIMIT_REACHED");
  console.log("  ✓ Per-user burst and daily rate limits enforced atomically!");

  // =========================================================================
  // 9. Admin-Safe Telemetry & Zero Secret Leakage
  // =========================================================================
  console.log("9. Verifying Admin-Safe Telemetry & Zero Secret Leakage...");
  const adminTelemetry = await ProviderQuotaManager.getAdminTelemetry();
  const telJson = JSON.stringify(adminTelemetry);
  assert.ok(!telJson.includes("test_secret_rapidapi_key_do_not_leak"), "Secret leaked in telemetry!");
  assert.ok(adminTelemetry.providers.jsearch.budget === 175);
  assert.ok(adminTelemetry.providers.indeed.budget === 20);
  assert.ok(adminTelemetry.providers.glassdoor.budget === 180);
  console.log("  ✓ Admin telemetry exposes quota/cache/health stats with zero secrets or PII!");

  if (origKey) process.env.RAPIDAPI_KEY = origKey;
  else delete process.env.RAPIDAPI_KEY;
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();
  await resetUserRateLimits();

  console.log("\n=== ALL DAY 6 QUOTA, CACHE & RELIABILITY TESTS PASSED 100% ===");
}

runTests().catch((err) => {
  console.error("Day 6 Test Suite Failed:\n", err);
  process.exit(1);
});
