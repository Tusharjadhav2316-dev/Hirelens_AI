/**
 * Sprint 12 Day 5 — Intelligent Orchestrator, Deduplication, and Multi-Factor Ranking Tests
 */

import assert from "node:assert";
import {
  CanonicalJob,
  JobProviderAdapter,
  NormalizedJobSearchRequest,
  ProviderId,
  ProviderSearchResult,
} from "../lib/jobs/types";
import {
  areLocationsCompatible,
  deduplicateJobs,
  isValidHttpUrl,
  normalizeCompanyName,
  normalizeJobTitle,
  normalizeJobUrl,
  normalizeLocation,
  sanitizeJobDescription,
} from "../lib/jobs/dedupe";
import {
  rankJobs,
  scoreJob,
} from "../lib/jobs/ranking";
import { ProviderQuotaManager } from "../lib/jobs/quota";
import { JobSearchCache } from "../lib/jobs/cache";
import { JobOrchestrator } from "../lib/jobs/orchestrator";

// --- Mock Adapter Generator for Controlled Deterministic Concurrency & Failure Tests ---
class MockJobAdapter implements JobProviderAdapter {
  constructor(
    public readonly providerId: ProviderId,
    private readonly behavior: {
      delayMs?: number;
      throwError?: boolean;
      errorMessage?: string;
      quotaRemaining?: number;
      jobs?: CanonicalJob[];
      status?: ProviderSearchResult["status"];
    } = {}
  ) {}

  readonly capabilities = {
    keywordSearch: true,
    locationSearch: true,
    countryFilter: true,
    remoteFilter: this.providerId !== "glassdoor",
    employmentTypeFilter: true,
    experienceFilter: this.providerId === "jsearch",
    salaryFilter: this.providerId === "jsearch",
    postedDateFilter: this.providerId !== "indeed",
    pagination: true,
    attributionRequired: true,
    cachingPermitted: true as const,
  };

  async search(request: NormalizedJobSearchRequest, signal?: AbortSignal): Promise<ProviderSearchResult> {
    const delay = this.behavior.delayMs || 10;

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        resolve();
      }, delay);

      if (signal) {
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new Error("Request aborted / timed out"));
        });
      }
    });

    if (this.behavior.throwError) {
      throw new Error(this.behavior.errorMessage || `Simulated failure for ${this.providerId}`);
    }

    const jobs = this.behavior.jobs || [];
    const status = this.behavior.status || (jobs.length > 0 ? "success" : "empty");

    return {
      provider: this.providerId,
      status,
      jobs,
      elapsedMs: delay,
      quotaRemaining: this.behavior.quotaRemaining,
      appliedFilters: ["keywords", "location"],
      unsupportedFilters: [],
    };
  }
}

async function runTests() {
  console.log("=== Sprint 12 Day 5: Multi-Provider Orchestrator, Dedupe & Ranking Test Suite ===\n");
  ProviderQuotaManager.enableInMemoryStore();
  JobSearchCache.enableInMemoryStore();
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();

  // =========================================================================
  // TEST SECTION 1: Normalization and Deduplication Engine
  // =========================================================================
  console.log("1. Verifying Normalization Utilities...");
  assert.strictEqual(
    normalizeJobUrl("https://in.indeed.com/viewjob?jk=12345&utm_source=mailer&utm_medium=email#section"),
    "https://in.indeed.com/viewjob?jk=12345"
  );
  assert.strictEqual(
    normalizeJobTitle("Senior Software Engineer (Full-Time) [Remote] #9021"),
    "senior software engineer"
  );
  assert.strictEqual(
    normalizeJobTitle("Sr. React Dev / Front-End Engineer"),
    "senior react developer frontend engineer"
  );
  assert.strictEqual(
    normalizeCompanyName("Infosys Technologies Pvt. Ltd."),
    "infosys"
  );
  assert.strictEqual(
    normalizeCompanyName("Google India Private Limited"),
    "google india"
  );
  assert.strictEqual(
    normalizeLocation("Bangalore, Karnataka"),
    "bengaluru karnataka"
  );
  assert.strictEqual(
    normalizeLocation("Gurgaon, Haryana"),
    "gurugram haryana"
  );
  console.log("  ✓ String normalizers handle abbreviations, legal suffixes, and city aliases!");

  console.log("2. Verifying Deduplication & Source Provenance Preservation...");
  const jobFromJSearch: CanonicalJob = {
    id: "jsearch:job-101",
    providerJobId: "job-101",
    title: "Senior Fullstack Developer",
    company: "Tata Consultancy Services Ltd",
    location: "Pune, Maharashtra",
    description: "Short description of TCS fullstack role.",
    jobUrl: "https://tcs.com/careers/job101?utm_campaign=campus",
    sourceProviders: ["jsearch"],
    postedAt: "2026-11-05T10:00:00.000Z",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    employmentType: "full_time",
    remote: false,
    skills: ["React", "Node.js"],
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
  };

  const jobFromIndeed: CanonicalJob = {
    id: "indeed:job-202",
    providerJobId: "job-202",
    title: "Sr. Full-Stack Developer",
    company: "Tata Consultancy Services",
    location: "Pune",
    description: "Much richer and extensive description of TCS fullstack role including detailed responsibilities and perks.",
    jobUrl: "https://in.indeed.com/viewjob?jk=job-202",
    sourceProviders: ["indeed"],
    postedAt: "2026-11-05T08:00:00.000Z",
    salaryMin: 1200000,
    salaryMax: 1800000,
    salaryCurrency: "INR",
    employmentType: "full_time",
    remote: false,
    skills: ["React", "TypeScript", "AWS"],
    fetchedAt: new Date().toISOString(),
    verification: "confirmed_active",
  };

  const jobDistinct: CanonicalJob = {
    id: "glassdoor:job-303",
    providerJobId: "job-303",
    title: "Junior QA Engineer",
    company: "Wipro",
    location: "Pune",
    description: "QA engineer position at Wipro Pune.",
    jobUrl: "https://glassdoor.com/job/303",
    sourceProviders: ["glassdoor"],
    postedAt: "2026-11-06T12:00:00.000Z",
    salaryMin: 500000,
    salaryMax: 700000,
    salaryCurrency: "INR",
    employmentType: "full_time",
    remote: false,
    skills: ["Selenium", "Java"],
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
  };

  const rawJobs = [jobFromJSearch, jobFromIndeed, jobDistinct];
  const { deduped, duplicateCount } = deduplicateJobs(rawJobs);

  assert.strictEqual(duplicateCount, 1, "Expected exactly 1 duplicate merged");
  assert.strictEqual(deduped.length, 2, "Expected 2 distinct jobs remaining");

  // Verify merged job provenance
  const mergedTcsJob = deduped.find(j => j.company?.toLowerCase().includes("tata"));
  assert.ok(mergedTcsJob, "Merged TCS job missing");
  assert.strictEqual(mergedTcsJob.sourceProviders.length, 2, "Expected 2 source providers preserved");
  assert.ok(mergedTcsJob.sourceProviders.includes("jsearch"));
  assert.ok(mergedTcsJob.sourceProviders.includes("indeed"));

  // Verify destination links preserved
  assert.ok(mergedTcsJob.sourceUrls?.jsearch, "JSearch destination link missing");
  assert.ok(mergedTcsJob.sourceUrls?.indeed, "Indeed destination link missing");

  // Verify richer data selection
  assert.ok(
    mergedTcsJob.description && mergedTcsJob.description.includes("Much richer"),
    "Richer description was not preserved"
  );
  assert.strictEqual(mergedTcsJob.salaryMin, 1200000, "Salary min not preserved from richer listing");
  assert.strictEqual(mergedTcsJob.salaryMax, 1800000, "Salary max not preserved from richer listing");
  assert.strictEqual(mergedTcsJob.verification, "confirmed_active", "Active verification not preserved");
  assert.ok(mergedTcsJob.skills?.includes("TypeScript"), "Merged skills missing TypeScript");
  assert.ok(mergedTcsJob.skills?.includes("Node.js"), "Merged skills missing Node.js");

  // Verify seniority guard prevents merging distinct vacancies (e.g. React Dev vs Senior React Dev vs Intern)
  const juniorRole: CanonicalJob = {
    ...jobFromJSearch,
    id: "jsearch:junior-1",
    title: "React Developer",
    company: "Persistent Systems",
    jobUrl: "https://persistent.com/jobs/react-dev",
  };
  const seniorRole: CanonicalJob = {
    ...jobFromIndeed,
    id: "indeed:senior-1",
    title: "Senior React Developer",
    company: "Persistent Systems",
    jobUrl: "https://in.indeed.com/job/senior-1",
  };
  const internRole: CanonicalJob = {
    ...jobFromIndeed,
    id: "glassdoor:intern-1",
    title: "React Developer Intern",
    company: "Persistent Systems",
    jobUrl: "https://www.glassdoor.com/job/intern-1",
    sourceProviders: ["glassdoor"],
  };
  const seniorityCheck = deduplicateJobs([juniorRole, seniorRole, internRole]);
  assert.strictEqual(seniorityCheck.deduped.length, 3, "Distinct seniority roles must NOT be merged");
  assert.strictEqual(seniorityCheck.duplicateCount, 0);

  // Verify HTML description sanitizer, URL check, and location compatibility guard
  assert.strictEqual(
    sanitizeJobDescription("<style>body{}</style><p>Hello <b>World</b> &amp; AI</p>"),
    "Hello World & AI"
  );
  assert.strictEqual(isValidHttpUrl("https://example.com/job/1"), true);
  assert.strictEqual(isValidHttpUrl("javascript:alert(1)"), false);
  assert.strictEqual(
    areLocationsCompatible("Pune, Maharashtra", null, false, true),
    false,
    "Onsite job with city should not merge with unknown-location remote job"
  );
  console.log("  ✓ Conservative deduplication, seniority guard, sanitizer & provenance verified!");

  // =========================================================================
  // TEST SECTION 2: Multi-Factor Ranking Engine & Strict Location Policy
  // =========================================================================
  console.log("3. Verifying Ranking Engine & Strict Location Enforcement...");
  const searchReq: NormalizedJobSearchRequest = {
    keywords: "React Developer",
    location: "Pune",
    remote: false,
    employmentType: "full_time",
  };

  // Job A: Pune, exact title match, fresh (today)
  const jobPuneExact: CanonicalJob = {
    id: "job-a",
    title: "React Developer",
    company: "Acme Corp",
    location: "Pune, Maharashtra",
    description: "Looking for an experienced React Developer with Redux and TypeScript in Pune.",
    jobUrl: "https://example.com/job-a",
    sourceProviders: ["jsearch", "indeed"],
    postedAt: new Date().toISOString(), // Posted today
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    employmentType: "full_time",
    remote: false,
    skills: ["React", "TypeScript"],
    fetchedAt: new Date().toISOString(),
    verification: "confirmed_active",
  };

  // Job B: Pune, partial title match, older (20 days ago)
  const jobPuneOld: CanonicalJob = {
    id: "job-b",
    title: "Software Engineer",
    company: "Beta Systems",
    location: "Pune",
    description: "Software engineering role with some React experience.",
    jobUrl: "https://example.com/job-b",
    sourceProviders: ["glassdoor"],
    postedAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString(),
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    employmentType: "full_time",
    remote: false,
    skills: ["Java", "React"],
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
  };

  // Job C: Unrelated city (Bengaluru), not remote
  const jobBengaluru: CanonicalJob = {
    id: "job-c",
    title: "React Developer",
    company: "Gamma Tech",
    location: "Bengaluru, Karnataka",
    description: "React Developer role in Bengaluru office.",
    jobUrl: "https://example.com/job-c",
    sourceProviders: ["indeed"],
    postedAt: new Date().toISOString(),
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    employmentType: "full_time",
    remote: false,
    skills: ["React"],
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
  };

  // Strict location test (allowNearbyCities = false)
  const rankedStrict = rankJobs([jobPuneOld, jobBengaluru, jobPuneExact], searchReq, {
    allowNearbyCities: false,
  });

  assert.strictEqual(rankedStrict.length, 2, "Out-of-city job must be excluded when allowNearbyCities is false");
  assert.strictEqual(rankedStrict[0].id, "job-a", "Fresh exact match must rank first");
  assert.strictEqual(rankedStrict[1].id, "job-b", "Older partial match must rank second");
  assert.ok(rankedStrict[0].score! > rankedStrict[1].score!, "Score order must be strictly descending");

  // Relaxed location test (allowNearbyCities = true)
  const rankedRelaxed = rankJobs([jobPuneOld, jobBengaluru, jobPuneExact], searchReq, {
    allowNearbyCities: true,
  });
  assert.strictEqual(rankedRelaxed.length, 3, "All jobs included when allowNearbyCities is true");
  assert.strictEqual(rankedRelaxed[0].id, "job-a", "Exact city match must rank highest");
  assert.ok(
    rankedRelaxed.find(j => j.id === "job-a")!.score! >
    rankedRelaxed.find(j => j.id === "job-c")!.score!,
    "Exact city job must score higher than out-of-city job with identical title"
  );
  console.log("  ✓ Ranking orders by relevance + freshness; strictly enforces user location preference!");

  console.log("4. Verifying Resume ATS Match Scoring Integration...");
  const mockResumeText = "Experienced Frontend Engineer with 4 years in React, Redux, TypeScript, TailwindCSS, and Next.js.";
  const scoredWithResume = scoreJob(jobPuneExact, searchReq, { resumeText: mockResumeText });
  assert.ok(scoredWithResume.breakdown.resumeMatch! > 0, "Resume match points must be awarded for matching skills");
  console.log(`  ✓ Resume ATS keyword matching evaluated (Resume points: ${scoredWithResume.breakdown.resumeMatch}/13)!`);

  // =========================================================================
  // TEST SECTION 3: Provider Eligibility & Required Status Values
  // =========================================================================
  console.log("5. Verifying Eligibility & Required Provider Statuses...");
  ProviderQuotaManager.resetAll();

  // Test status 1: not_configured
  const origKey = process.env.RAPIDAPI_KEY;
  const origHeaderKey1 = process.env["x-rapidapi-key"];
  const origHeaderKey2 = process.env["x-api-key"];
  delete process.env.RAPIDAPI_KEY;
  delete process.env["x-rapidapi-key"];
  delete process.env["x-api-key"];

  const unconfiguredOrchestrator = new JobOrchestrator();
  const unconfiguredEligibility = unconfiguredOrchestrator.evaluateEligibility("jsearch", searchReq);
  assert.strictEqual(unconfiguredEligibility.eligible, false);
  assert.strictEqual(unconfiguredEligibility.ineligibilityReason, "not_configured");

  // Restore credentials
  if (origKey) process.env.RAPIDAPI_KEY = origKey;
  else process.env.RAPIDAPI_KEY = "test_rapidapi_key_valid";

  // Test status 2: terms_disabled
  JobOrchestrator.setTermsEnabled("glassdoor", false);
  const termsEligibility = unconfiguredOrchestrator.evaluateEligibility("glassdoor", searchReq);
  assert.strictEqual(termsEligibility.eligible, false);
  assert.strictEqual(termsEligibility.ineligibilityReason, "terms_disabled");
  JobOrchestrator.setTermsEnabled("glassdoor", true); // Re-enable

  // Test status 3: quota_exhausted
  ProviderQuotaManager.setQuotaExhausted("indeed", true);
  const quotaEligibility = unconfiguredOrchestrator.evaluateEligibility("indeed", searchReq);
  assert.strictEqual(quotaEligibility.eligible, false);
  assert.strictEqual(quotaEligibility.ineligibilityReason, "quota_exhausted");
  ProviderQuotaManager.setQuotaExhausted("indeed", false); // Reset

  // Test unsupported filters detection
  const filterReq: NormalizedJobSearchRequest = {
    keywords: "React",
    location: "Pune",
    salaryMin: 1000000,
    postedWithinDays: 7,
  };
  const filterEligibility = unconfiguredOrchestrator.evaluateEligibility("indeed", filterReq);
  assert.ok(
    filterEligibility.unsupportedFilters.includes("salaryFilter") ||
    filterEligibility.unsupportedFilters.includes("postedDateFilter"),
    "Unsupported filters must be surfaced"
  );
  console.log("  ✓ All eligibility checks (not_configured, terms_disabled, quota_exhausted, unsupported filters) verified!");

  // =========================================================================
  // TEST SECTION 4: Concurrent Execution, Fault Isolation & Timeouts
  // =========================================================================
  console.log("6. Verifying Concurrent Execution & Fault Isolation (Promise.allSettled)...");
  // Setup 3 mock adapters:
  // - JSearch: Succeeds in 20ms with 2 jobs
  // - Indeed: Throws an unhandled 500 error in 15ms
  // - Glassdoor: Returns 0 jobs (empty) in 25ms
  const mockJSearch = new MockJobAdapter("jsearch", {
    delayMs: 20,
    jobs: [jobPuneExact],
  });
  const mockIndeed = new MockJobAdapter("indeed", {
    delayMs: 15,
    throwError: true,
    errorMessage: "Indeed upstream 503 Service Unavailable",
  });
  const mockGlassdoor = new MockJobAdapter("glassdoor", {
    delayMs: 25,
    jobs: [],
  });

  const orchestrator = new JobOrchestrator([mockJSearch, mockIndeed, mockGlassdoor]);
  const searchStart = Date.now();
  const multiResult = await orchestrator.search(searchReq, {
    overallTimeoutMs: 2000,
    perProviderTimeoutMs: 1000,
  });
  const searchDuration = Date.now() - searchStart;

  // Verify concurrent execution (all ran in parallel, took ~30ms total, not 60ms sequential)
  assert.ok(searchDuration < 500, `Expected rapid concurrent execution, took ${searchDuration}ms`);

  // Verify fault isolation
  assert.strictEqual(multiResult.overallStatus, "partial", "Overall status must be partial when 1 succeeds, 1 fails, 1 empty");
  assert.strictEqual(multiResult.providerResults.jsearch.status, "success");
  assert.strictEqual(multiResult.providerResults.jsearch.jobs.length, 1);
  assert.strictEqual(multiResult.providerResults.indeed.status, "error");
  assert.ok(multiResult.providerResults.indeed.errorCode?.includes("503"));
  assert.strictEqual(multiResult.providerResults.glassdoor.status, "empty");

  // Output jobs must contain JSearch jobs without being blocked by Indeed error
  assert.strictEqual(multiResult.jobs.length, 1, "JSearch jobs must be returned despite Indeed error");
  assert.strictEqual(multiResult.jobs[0].id, "job-a");
  console.log("  ✓ Partial failure isolation verified: Indeed failure did not drop JSearch results!");

  console.log("7. Verifying Per-Provider & Global Timeout Enforcement...");
  // Adapter that hangs indefinitely (3000ms delay), but per-provider timeout is 100ms
  const mockHangingAdapter = new MockJobAdapter("indeed", {
    delayMs: 3000,
    jobs: [jobPuneOld],
  });
  const mockFastAdapter = new MockJobAdapter("jsearch", {
    delayMs: 20,
    jobs: [jobPuneExact],
  });

  const timeoutOrchestrator = new JobOrchestrator([mockFastAdapter, mockHangingAdapter]);
  const timeoutStart = Date.now();
  const timeoutResult = await timeoutOrchestrator.search(searchReq, {
    overallTimeoutMs: 500,
    perProviderTimeoutMs: 100, // Timeout after 100ms
  });
  const timeoutElapsed = Date.now() - timeoutStart;

  assert.ok(
    timeoutElapsed < 400,
    `Search must not wait indefinitely for slowest provider (took ${timeoutElapsed}ms)`
  );
  assert.strictEqual(timeoutResult.providerResults.jsearch.status, "success");
  assert.strictEqual(timeoutResult.providerResults.indeed.status, "timeout");
  assert.strictEqual(timeoutResult.jobs.length, 1, "Fast provider results returned successfully");
  console.log(`  ✓ Slowest provider timed out cleanly in ${timeoutElapsed}ms without hanging the search!`);

  console.log("8. Verifying Empty and Failed Search Statuses...");
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();
  // All empty
  const allEmptyOrchestrator = new JobOrchestrator([
    new MockJobAdapter("jsearch", { jobs: [] }),
    new MockJobAdapter("indeed", { jobs: [] }),
  ]);
  const emptyRes = await allEmptyOrchestrator.search(searchReq);
  assert.strictEqual(emptyRes.overallStatus, "empty");
  assert.strictEqual(emptyRes.jobs.length, 0);

  // All failed (clear cache so failing adapters are actually invoked)
  await JobSearchCache.resetAll();
  const allFailedOrchestrator = new JobOrchestrator([
    new MockJobAdapter("jsearch", { throwError: true }),
    new MockJobAdapter("indeed", { throwError: true }),
  ]);
  const failedRes = await allFailedOrchestrator.search(searchReq);
  assert.strictEqual(failedRes.overallStatus, "failed");
  assert.strictEqual(failedRes.jobs.length, 0);
  console.log("  ✓ Empty and Failed overall statuses computed accurately!");

  console.log("9. Verifying Circuit Breaker on Returned Adapter Errors & Bounded Concurrency...");
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();
  // Adapter returns status="error" (without throwing), just like real production adapters
  const errorReturningAdapter = new MockJobAdapter("glassdoor", {
    delayMs: 5,
    status: "error",
  });
  const cbOrchestrator = new JobOrchestrator([errorReturningAdapter]);
  for (let i = 0; i < 5; i++) {
    await cbOrchestrator.search(searchReq, { enabledProviders: ["glassdoor"] });
  }
  const cbState = ProviderQuotaManager.getQuotaState("glassdoor");
  assert.strictEqual(cbState.consecutiveFailures, 5, "Returned adapter errors must increment consecutiveFailures");
  const cbEligibility = cbOrchestrator.evaluateEligibility("glassdoor", searchReq);
  assert.strictEqual(cbEligibility.eligible, false);
  assert.strictEqual(cbEligibility.ineligibilityReason, "error");

  // Concurrency limit verification (limit = 2 across 3 providers)
  ProviderQuotaManager.resetAll();
  await JobSearchCache.resetAll();
  let activeCalls = 0;
  let maxObservedCalls = 0;
  const makeTrackedAdapter = (providerId: ProviderId): JobProviderAdapter => ({
    providerId,
    capabilities: mockJSearch.capabilities,
    async search() {
      activeCalls++;
      if (activeCalls > maxObservedCalls) maxObservedCalls = activeCalls;
      await new Promise((r) => setTimeout(r, 40));
      activeCalls--;
      return {
        provider: providerId,
        status: "empty",
        jobs: [],
        elapsedMs: 40,
        appliedFilters: [],
        unsupportedFilters: [],
      };
    },
  });
  const boundedOrch = new JobOrchestrator([
    makeTrackedAdapter("jsearch"),
    makeTrackedAdapter("indeed"),
    makeTrackedAdapter("glassdoor"),
  ]);
  await boundedOrch.search(searchReq, { concurrencyLimit: 2 });
  assert.ok(maxObservedCalls <= 2, `Expected max 2 concurrent calls, observed ${maxObservedCalls}`);
  console.log(`  ✓ Circuit breaker & bounded concurrency (max active=${maxObservedCalls}) verified!`);

  // Cleanup environment
  if (origKey) process.env.RAPIDAPI_KEY = origKey;
  else delete process.env.RAPIDAPI_KEY;
  if (origHeaderKey1) process.env["x-rapidapi-key"] = origHeaderKey1;
  if (origHeaderKey2) process.env["x-api-key"] = origHeaderKey2;

  console.log("\n=== ALL ORCHESTRATOR, DEDUPE & RANKING TESTS PASSED 100% ===");
}

runTests().catch((err) => {
  console.error("Test Suite Failed with error:\n", err);
  process.exit(1);
});

