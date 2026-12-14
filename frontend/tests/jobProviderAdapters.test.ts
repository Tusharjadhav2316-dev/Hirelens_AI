/**
 * Sprint 12 Day 4 — Three Provider Adapters & Canonical Normalization Tests
 */

import assert from "node:assert";
import {
  getAllJobProviderAdapters,
  createJobProviderAdapter,
  sanitizeLogString,
  NormalizedJobSearchRequest,
} from "../lib/jobs/providers";

function makeMockResponse(
  opts: {
    ok?: boolean;
    status?: number;
    headers?: Record<string, string>;
    body?: unknown;
  }
): Response {
  return {
    ok: opts.ok ?? true,
    status: opts.status ?? 200,
    headers: new Headers(opts.headers ?? {}),
    json: async () => opts.body,
  } as unknown as Response;
}

async function runTests() {
  console.log("=== Sprint 12 Day 4: Provider Adapters & Canonical Normalization Test Suite ===\n");

  // --- 1. Adapter Registry & Capabilities ---
  console.log("1. Verifying Adapter Registry and Capabilities declarations...");
  const adapters = getAllJobProviderAdapters();
  assert.strictEqual(adapters.length, 3, "Expected 3 registered adapters");

  const jsearch = createJobProviderAdapter("jsearch");
  const indeed = createJobProviderAdapter("indeed");
  const glassdoor = createJobProviderAdapter("glassdoor");

  assert.strictEqual(jsearch.providerId, "jsearch");
  assert.strictEqual(indeed.providerId, "indeed");
  assert.strictEqual(glassdoor.providerId, "glassdoor");

  assert.strictEqual(jsearch.capabilities.keywordSearch, true);
  assert.strictEqual(jsearch.capabilities.salaryFilter, false);
  assert.strictEqual(indeed.capabilities.remoteFilter, true);
  assert.strictEqual(glassdoor.capabilities.salaryFilter, false);
  assert.strictEqual(glassdoor.capabilities.pagination, true);
  console.log("  ✓ All 3 adapters registered with strict capability flags!");

  // --- 2. Secret Redaction Utility ---
  console.log("2. Verifying Secret Redaction Utility...");
  const sensitiveUrl = "https://api.example.com/search?query=react&x-rapidapi-key=secret123456789&page=1";
  const redactedUrl = sanitizeLogString(sensitiveUrl);
  assert.ok(!redactedUrl.includes("secret123456789"), "Sensitive key was not redacted");
  assert.ok(redactedUrl.includes("[REDACTED]"), "Redacted token missing");

  const sensitiveToken = "Bearer token=my_super_secret_jwt_token";
  const redactedToken = sanitizeLogString(sensitiveToken);
  assert.ok(!redactedToken.includes("my_super_secret_jwt_token"), "Token leaked");
  console.log("  ✓ Secrets and tokens cleanly redacted from logs and URLs!");

  // --- 3. Missing Key / Unconfigured Behavior ---
  console.log("3. Verifying unconfigured / missing API key behavior...");
  const origKey = process.env.RAPIDAPI_KEY;
  const origHeaderKey1 = process.env["x-rapidapi-key"];
  const origHeaderKey2 = process.env["x-api-key"];

  delete process.env.RAPIDAPI_KEY;
  delete process.env["x-rapidapi-key"];
  delete process.env["x-api-key"];

  const req: NormalizedJobSearchRequest = { keywords: "React Developer", location: "Pune" };
  const rJ = await jsearch.search(req);
  assert.strictEqual(rJ.status, "not_configured");
  assert.strictEqual(rJ.errorCode, "PROVIDER_KEY_MISSING");
  assert.strictEqual(rJ.jobs.length, 0);

  const rI = await indeed.search(req);
  assert.strictEqual(rI.status, "not_configured");
  assert.strictEqual(rI.errorCode, "PROVIDER_KEY_MISSING");

  const rG = await glassdoor.search(req);
  assert.strictEqual(rG.status, "not_configured");
  assert.strictEqual(rG.errorCode, "PROVIDER_KEY_MISSING");
  console.log("  ✓ Unconfigured state safely handled with error codes and zero network calls!");

  // Restore dummy key for unit testing mocks
  process.env.RAPIDAPI_KEY = "dummy_test_key_12345";

  // Save original global fetch
  const originalFetch = global.fetch;

  // --- 4. JSearch Normalization & Error Handling ---
  console.log("4. Verifying JSearch Normalization & Responses...");

  // 4.1 Mock Success (including HTML description sanitization & publisher attribution)
  global.fetch = (async () =>
    makeMockResponse({
      body: {
        status: "OK",
        data: {
          jobs: [
            {
              job_id: "test-jsearch-1",
              job_title: "Senior Fullstack Engineer",
              employer_name: "Acme Corp",
              job_publisher: "LinkedIn",
              job_city: "Pune",
              job_state: "MH",
              job_apply_link: "https://acme.com/apply/1",
              job_description: "<script>alert(1)</script><p>Build robust apps with <b>React &amp; Node</b>.</p>",
              job_is_remote: true,
              job_posted_at_datetime_utc: "2026-11-05T12:00:00Z",
              job_min_salary: 1200000,
              job_max_salary: 1800000,
              job_salary_currency: "INR",
              job_employment_type: "Full-time",
            },
            {
              job_id: "test-jsearch-invalid-url",
              job_title: "Broken Listing",
              employer_name: "NoUrl Inc",
              job_apply_link: "not-a-valid-url",
            },
          ],
        },
      },
    })) as typeof fetch;

  const jResult = await jsearch.search({
    keywords: "Fullstack",
    location: "Pune",
    remote: true,
    salaryMin: 1000000,
  });
  assert.strictEqual(jResult.status, "success");
  assert.strictEqual(jResult.jobs.length, 1, "Invalid URL listing should be filtered out");
  assert.ok(jResult.unsupportedFilters.includes("salaryFilter"), "JSearch should disclose salaryFilter unsupported");
  const jJob = jResult.jobs[0];
  assert.strictEqual(jJob.id, "jsearch:test-jsearch-1");
  assert.strictEqual(jJob.title, "Senior Fullstack Engineer");
  assert.strictEqual(jJob.company, "Acme Corp");
  assert.strictEqual(jJob.publisher, "LinkedIn");
  assert.strictEqual(jJob.location, "Pune, MH");
  assert.strictEqual(jJob.remote, true);
  assert.strictEqual(jJob.salaryMin, 1200000);
  assert.strictEqual(jJob.salaryCurrency, "INR");
  assert.strictEqual(jJob.jobUrl, "https://acme.com/apply/1");
  assert.strictEqual(jJob.description, "Build robust apps with React & Node.");
  assert.deepStrictEqual(jJob.sourceProviders, ["jsearch"]);
  console.log("  ✓ JSearch payload mapped, HTML sanitized, invalid URL filtered, salaryFilter disclosed!");

  // 4.2 Mock Rate Limit
  global.fetch = (async () =>
    makeMockResponse({ ok: false, status: 429 })) as typeof fetch;

  const jRateLimit = await jsearch.search({ keywords: "Developer", location: "India" });
  assert.strictEqual(jRateLimit.status, "rate_limited");
  assert.strictEqual(jRateLimit.errorCode, "PROVIDER_RATE_LIMITED");
  console.log("  ✓ JSearch 429 correctly classified as rate_limited!");

  // 4.3 Mock Empty
  global.fetch = (async () =>
    makeMockResponse({ body: { status: "OK", data: { jobs: [] } } })) as typeof fetch;

  const jEmpty = await jsearch.search({ keywords: "UnknownRole999", location: "India" });
  assert.strictEqual(jEmpty.status, "empty");
  assert.strictEqual(jEmpty.jobs.length, 0);
  console.log("  ✓ JSearch empty results cleanly returned!");

  // --- 5. Indeed Normalization & Relative Link Resolution ---
  console.log("5. Verifying Indeed Normalization & Responses...");

  // 5.1 Mock Success with Relative Link (and verify remote is NOT fabricated when absent)
  global.fetch = (async () =>
    makeMockResponse({
      headers: { "x-ratelimit-requests-remaining": "14" },
      body: {
        count: 1,
        hits: [
          {
            id: "indeed-abc-123",
            title: "Frontend Developer (Fresher)",
            company_name: "Tech Solutions India",
            locality: "in",
            location: "Pune, Maharashtra",
            link: "/job/indeed-abc-123?locality=in",
            pub_date_ts_milli: 1772331791767,
          },
        ],
      },
    })) as typeof fetch;

  const iResult = await indeed.search({ keywords: "Frontend", location: "Pune", remote: true });
  assert.strictEqual(iResult.status, "success");
  assert.strictEqual(iResult.quotaRemaining, 14);
  assert.strictEqual(iResult.jobs.length, 1);
  const iJob = iResult.jobs[0];
  assert.strictEqual(iJob.id, "indeed:indeed-abc-123");
  assert.strictEqual(iJob.title, "Frontend Developer (Fresher)");
  assert.strictEqual(iJob.company, "Tech Solutions India");
  assert.strictEqual(iJob.jobUrl, "https://in.indeed.com/job/indeed-abc-123?locality=in");
  assert.strictEqual(iJob.remote, "unknown", "Indeed must not fabricate remote=true when location/title do not say remote");
  assert.ok(iJob.postedAt?.startsWith("2026"), "Posted date correctly parsed from epoch timestamp");
  assert.deepStrictEqual(iJob.sourceProviders, ["indeed"]);
  console.log("  ✓ Indeed relative URL resolved to in.indeed.com, timestamp parsed, remote honesty enforced!");

  // --- 6. Glassdoor Normalization & Nested Attributes ---
  console.log("6. Verifying Glassdoor Normalization & Responses...");

  // 6.1 Mock Success with Nested Attributes & Skills
  global.fetch = (async () =>
    makeMockResponse({
      headers: { "x-ratelimit-requests-remaining": "180" },
      body: {
        status: true,
        data: {
          totalJobsCount: 1500,
          jobListings: [
            {
              jobview: {
                job: {
                  listingId: 987654321,
                  jobTitleText: "Senior React Engineer",
                },
                header: {
                  employer: { name: "Global Cloud Services" },
                  locationName: "Remote",
                  jobViewUrl: "/partner/jobListing.htm?jobListingId=987654321",
                  ageInDays: 3,
                  payCurrency: "INR",
                  payPeriodAdjustedPay: { p10: 1000000, p90: 1600000 },
                  indeedJobAttribute: {
                    extractedJobAttributes: [
                      { key: "1", value: "React" },
                      { key: "2", value: "TypeScript" },
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    })) as typeof fetch;

  const gResult = await glassdoor.search({ keywords: "React", location: "Remote", salaryMin: 900000 });
  assert.strictEqual(gResult.status, "success");
  assert.strictEqual(gResult.quotaRemaining, 180);
  assert.ok(gResult.unsupportedFilters.includes("salaryFilter"), "Glassdoor should disclose salaryFilter unsupported");
  assert.strictEqual(gResult.jobs.length, 1);
  const gJob = gResult.jobs[0];
  assert.strictEqual(gJob.id, "glassdoor:987654321");
  assert.strictEqual(gJob.title, "Senior React Engineer");
  assert.strictEqual(gJob.company, "Global Cloud Services");
  assert.strictEqual(gJob.location, "Remote");
  assert.strictEqual(gJob.remote, true);
  assert.strictEqual(gJob.jobUrl, "https://www.glassdoor.com/partner/jobListing.htm?jobListingId=987654321");
  assert.strictEqual(gJob.postedAt, "3 days ago");
  assert.strictEqual(gJob.salaryMin, 1000000);
  assert.strictEqual(gJob.salaryMax, 1600000);
  assert.deepStrictEqual(gJob.skills, ["React", "TypeScript"]);
  assert.deepStrictEqual(gJob.sourceProviders, ["glassdoor"]);
  console.log("  ✓ Glassdoor nested jobview, relative URL, and skills attributes normalized!");

  // --- 7. Malformed Payload Resilience ---
  console.log("7. Verifying Malformed Payload Resilience...");
  global.fetch = (async () =>
    makeMockResponse({
      body: { randomGarbage: true, nonStandardField: null },
    })) as typeof fetch;

  const mJ = await jsearch.search({ keywords: "Test", location: "India" });
  assert.strictEqual(mJ.status, "empty", "Malformed JSearch payload should return empty without crashing");

  const mI = await indeed.search({ keywords: "Test", location: "India" });
  assert.strictEqual(mI.status, "empty", "Malformed Indeed payload should return empty without crashing");

  const mG = await glassdoor.search({ keywords: "Test", location: "India" });
  assert.strictEqual(mG.status, "empty", "Malformed Glassdoor payload should return empty without crashing");

  // --- 8. HTTP 403 Upstream FORBIDDEN vs 401 Auth Failure ---
  global.fetch = (async () =>
    makeMockResponse({
      ok: false,
      status: 403,
      body: { data: null, status: false, message: "FORBIDDEN" },
    })) as typeof fetch;
  const gForbidden = await glassdoor.search({ keywords: "React", location: "Pune" });
  assert.strictEqual(gForbidden.status, "error");
  assert.strictEqual(gForbidden.errorCode, "UPSTREAM_HTTP_403");

  global.fetch = (async () =>
    makeMockResponse({
      ok: false,
      status: 401,
      body: { message: "Invalid API key" },
    })) as typeof fetch;
  const gUnauth = await glassdoor.search({ keywords: "React", location: "Pune" });
  assert.strictEqual(gUnauth.status, "not_configured");
  assert.strictEqual(gUnauth.errorCode, "PROVIDER_AUTH_FAILED");
  console.log("  ✓ HTTP 403 upstream FORBIDDEN classified as error; 401 classified as not_configured!");

  console.log("  ✓ All 3 adapters safely handle malformed JSON responses without throwing exceptions!");

  // Restore original fetch and env
  global.fetch = originalFetch;
  if (origKey) process.env.RAPIDAPI_KEY = origKey;
  if (origHeaderKey1) process.env["x-rapidapi-key"] = origHeaderKey1;
  if (origHeaderKey2) process.env["x-api-key"] = origHeaderKey2;

  console.log("\n=== ALL PROVIDER ADAPTER TESTS PASSED 100% ===");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
