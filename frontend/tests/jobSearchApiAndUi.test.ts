/**
 * Sprint 12 Day 7 — Job Search API Route, UI Mapper & Product Honesty Tests
 */

import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { POST as jobSearchPost } from "../app/api/jobs/search/route";
import {
  CanonicalJob,
  MultiProviderSearchResponse,
  collectUnsupportedFilterNotices,
  expandRelatedRoleTokens,
  filterJobListings,
  getRoleSuggestions,
  mapCanonicalJobToListing,
  mapFiltersToSearchRequest,
  scoreJob,
  toPublicSearchResponse,
} from "../lib/jobs";
import { JobFilterState } from "../components/job-search/JobTypes";

async function runTests() {
  console.log("=== Sprint 12 Day 7: Job Search API, UI Mapping & Honesty Suite ===\n");

  // 1. Auth boundary on POST /api/jobs/search
  console.log("1. Verifying /api/jobs/search rejects unauthenticated requests...");
  const unauthReq = new Request("http://localhost:3000/api/jobs/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keywords: "React Developer", location: "Pune" }),
  });
  const unauthRes = await jobSearchPost(unauthReq);
  assert.strictEqual(unauthRes.status, 401, "Expected 401 when Authorization header is missing");
  console.log("  ✓ Unauthenticated POST /api/jobs/search returns HTTP 401!");

  // 2. Public response strips private quota telemetry
  console.log("2. Verifying toPublicSearchResponse strips internal quota fields...");
  const mockMulti: MultiProviderSearchResponse = {
    jobs: [],
    totalRawCount: 10,
    dedupedCount: 1,
    overallStatus: "partial",
    elapsedMs: 1234,
    unsupportedFilters: ["indeed:employmentTypeFilter"],
    warnings: ["Provider glassdoor skipped: quota_exhausted"],
    providerResults: {
      jsearch: {
        provider: "jsearch",
        status: "success",
        jobs: [],
        elapsedMs: 900,
        quotaRemaining: 170,
        quotaLimit: 175,
        appliedFilters: ["keywords"],
        unsupportedFilters: [],
        fromCache: false,
      },
      indeed: {
        provider: "indeed",
        status: "empty",
        jobs: [],
        elapsedMs: 1200,
        quotaRemaining: 19,
        quotaLimit: 25,
        appliedFilters: ["keywords"],
        unsupportedFilters: ["employmentTypeFilter"],
      },
      glassdoor: {
        provider: "glassdoor",
        status: "quota_exhausted",
        jobs: [],
        elapsedMs: 0,
        errorCode: "PROVIDER_QUOTA_EXHAUSTED",
        quotaRemaining: 0,
        appliedFilters: [],
        unsupportedFilters: [],
      },
    },
  };
  const pub = toPublicSearchResponse(mockMulti);
  assert.strictEqual(pub.partial, true);
  const pubJson = JSON.stringify(pub);
  assert.ok(!pubJson.includes("quotaRemaining"), "Private quotaRemaining must not leak to client");
  assert.ok(!pubJson.includes("quotaLimit"), "Private quotaLimit must not leak to client");
  assert.ok(!pubJson.includes("170"), "Internal quota counts must not leak to client");
  console.log("  ✓ Public API payload strips private quota counts and sets partial=true!");

  // 3. Honest CanonicalJob -> JobListing mapping (no fabricated fields)
  console.log("3. Verifying CanonicalJob -> JobListing product honesty...");
  const sparseIndeedJob: CanonicalJob = {
    id: "indeed:123",
    title: "React Developer",
    company: null,
    location: "Pune, Maharashtra",
    description: null,
    jobUrl: "https://in.indeed.com/job/123?locality=in",
    sourceProviders: ["indeed"],
    postedAt: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    employmentType: null,
    remote: "unknown",
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
  };
  const mappedSparse = mapCanonicalJobToListing(sparseIndeedJob);
  assert.strictEqual(mappedSparse.company, "Company unavailable");
  assert.strictEqual(mappedSparse.salaryRange, "Salary unavailable");
  assert.strictEqual(mappedSparse.postedDate, "Date unavailable");
  assert.strictEqual(mappedSparse.workMode, "Unspecified");
  assert.strictEqual(mappedSparse.matchScore, null);
  assert.strictEqual(mappedSparse.isBestMatch, false);

  const glassdoorEstJob: CanonicalJob = {
    id: "glassdoor:456",
    title: "Senior Frontend Engineer",
    company: "CloudCo",
    location: "Pune",
    description: "Required skills: React, TypeScript, Next.js",
    jobUrl: "https://www.glassdoor.com/partner/jobListing.htm?jobListingId=456",
    sourceProviders: ["glassdoor"],
    postedAt: "3 days ago",
    salaryMin: 1000000,
    salaryMax: 1600000,
    salaryCurrency: "INR",
    employmentType: null,
    remote: false,
    skills: ["React", "TypeScript", "Next.js"],
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
    matchScore: 82,
    matchStatus: "calculated",
  };
  const mappedEst = mapCanonicalJobToListing(glassdoorEstJob);
  assert.strictEqual(mappedEst.salaryIsEstimated, true);
  assert.ok(mappedEst.salaryRange.includes("(Est.)"), "Glassdoor estimate must be labeled (Est.)");
  assert.strictEqual(mappedEst.matchScore, 82);
  assert.strictEqual(mappedEst.isBestMatch, true);
  console.log("  ✓ Missing fields remain unavailable; estimates labeled; matchScore never fabricated!");

  // 4. Match score evidence gating in scoreJob
  console.log("4. Verifying scoreJob requires sufficient evidence for matchScore...");
  const resumeText = "Senior React Developer with 5 years experience in React, TypeScript, Next.js, Tailwind CSS.";
  const scoredSparse = scoreJob(sparseIndeedJob, { keywords: "React Developer", location: "Pune" }, { resumeText });
  assert.strictEqual(scoredSparse.matchStatus, "unavailable");
  assert.strictEqual(scoredSparse.matchScore, null);

  const richJob: CanonicalJob = {
    ...sparseIndeedJob,
    id: "jsearch:789",
    sourceProviders: ["jsearch"],
    description: "We are hiring a React Developer skilled in TypeScript, Next.js, and Tailwind CSS in Pune.",
  };
  const scoredRich = scoreJob(richJob, { keywords: "React Developer", location: "Pune" }, { resumeText });
  assert.strictEqual(scoredRich.matchStatus, "calculated");
  assert.ok(typeof scoredRich.matchScore === "number" && scoredRich.matchScore > 0);
  console.log("  ✓ Match score is unavailable without evidence and calculated with rich descriptions!");

  // 5. Filter mapping & unsupported filter disclosure
  console.log("5. Verifying UI filter mapping & unsupported filter notices...");
  const filters: JobFilterState = {
    searchQuery: "React Developer",
    location: "Pune",
    jobType: "Full-time",
    experience: "Senior",
    salary: "₹10–18 LPA",
    remote: "Remote",
    companyType: "Product",
    datePosted: "Past Week",
    sortBy: "relevance",
    allowNearbyCities: true,
  };
  const mappedReq = mapFiltersToSearchRequest(filters, resumeText);
  assert.ok(mappedReq.keywords.includes("React Developer"));
  assert.ok(mappedReq.keywords.includes("Senior"));
  assert.strictEqual(mappedReq.location, "Pune");
  assert.strictEqual(mappedReq.employmentType, "full_time");
  assert.strictEqual(mappedReq.postedWithinDays, 7);
  assert.strictEqual(mappedReq.remote, true);
  assert.strictEqual(mappedReq.allowNearbyCities, true);

  const notices = collectUnsupportedFilterNotices(filters, [
    "indeed:employmentTypeFilter",
    "glassdoor:postedDateFilter",
  ]);
  assert.ok(notices.some((n) => n.includes("Experience level")));
  assert.ok(notices.some((n) => n.includes("Salary range")));
  assert.ok(notices.some((n) => n.includes("Company type")));
  assert.ok(notices.some((n) => n.includes("Employment type")));
  assert.ok(notices.some((n) => n.includes("Date posted")));
  console.log("  ✓ All unsupported UI filters transparently disclosed!");

  // 6. Verify DEMO_JOB_LISTINGS removed from production job-matcher page
  console.log("6. Verifying zero DEMO_JOB_LISTINGS in job-matcher/page.tsx...");
  const pageSrc = fs.readFileSync(
    path.resolve("app/dashboard/job-matcher/page.tsx"),
    "utf-8"
  );
  assert.ok(
    !pageSrc.includes("DEMO_JOB_LISTINGS"),
    "Production job-matcher page must not import or reference DEMO_JOB_LISTINGS"
  );
  assert.ok(
    pageSrc.includes('"Link Opened"'),
    "Production page must record Link Opened on external apply"
  );
  console.log("  ✓ Production page uses live /api/jobs/search with zero demo fallback!");

  // 7. Smooth Live Client Filtering across Experience, Salary, Hybrid, Company Type, Job Type & Date Posted
  console.log("7. Verifying smooth multi-chip filtering (Experience, Salary, Hybrid, Company, Date, JobType)...");
  const seniorHybridProductJob = mapCanonicalJobToListing({
    id: "jsearch:f1",
    title: "Senior React Developer (Hybrid)",
    company: "Acme SaaS Labs",
    location: "Pune, Maharashtra",
    description: "Build our B2B SaaS platform in a hybrid model. Compensation 14-18 LPA.",
    jobUrl: "https://example.com/f1",
    sourceProviders: ["jsearch"],
    postedAt: new Date().toISOString(), // Today
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    employmentType: "FULLTIME",
    remote: false,
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
  });
  const internOnsiteEnterpriseJob = mapCanonicalJobToListing({
    id: "indeed:f2",
    title: "React Developer Intern",
    company: "Infosys",
    location: "Pune, Maharashtra",
    description: null,
    jobUrl: "https://in.indeed.com/job/f2",
    sourceProviders: ["indeed"],
    postedAt: new Date(Date.now() - 12 * 86400000).toISOString(), // 12 days ago
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    employmentType: null,
    remote: "unknown",
    fetchedAt: new Date().toISOString(),
    verification: "unverified",
  });

  const baseFilterState: JobFilterState = {
    searchQuery: "React Developer",
    location: "Pune",
    jobType: "All Types",
    experience: "Any",
    salary: "Any",
    remote: "Any",
    companyType: "Any",
    datePosted: "Any",
    sortBy: "relevance",
    allowNearbyCities: false,
  };

  // Experience filter
  const seniorRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, experience: "Senior" }
  );
  assert.strictEqual(seniorRes.filtered.length, 1);
  assert.strictEqual(seniorRes.filtered[0].id, "jsearch:f1");

  const entryRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, experience: "Entry Level" }
  );
  assert.strictEqual(entryRes.filtered.length, 1);
  assert.strictEqual(entryRes.filtered[0].id, "indeed:f2");

  // Salary filter (extracts 14-18 LPA from description) + excludedMissingCount
  const salaryRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, salary: "₹10–18 LPA" }
  );
  assert.strictEqual(salaryRes.filtered.length, 1);
  assert.strictEqual(salaryRes.filtered[0].id, "jsearch:f1");
  assert.strictEqual(salaryRes.excludedMissingCount, 1);

  const salaryIncRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, salary: "₹10–18 LPA" },
    true
  );
  assert.strictEqual(salaryIncRes.filtered.length, 2, "includeUnspecified=true keeps missing-salary listing");

  // Hybrid work mode filter & upstream keyword forwarding
  const hybridRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, remote: "Hybrid" }
  );
  assert.strictEqual(hybridRes.filtered.length, 1);
  assert.strictEqual(hybridRes.filtered[0].id, "jsearch:f1");

  const hybridReq = mapFiltersToSearchRequest({ ...baseFilterState, remote: "Hybrid" });
  assert.ok(hybridReq.keywords.toLowerCase().includes("hybrid"), "Hybrid filter forwards hybrid keyword upstream");

  // Company type filter
  const enterpriseRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, companyType: "Enterprise" }
  );
  assert.strictEqual(enterpriseRes.filtered.length, 1);
  assert.strictEqual(enterpriseRes.filtered[0].id, "indeed:f2");

  const productRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, companyType: "Product" }
  );
  assert.strictEqual(productRes.filtered.length, 1);
  assert.strictEqual(productRes.filtered[0].id, "jsearch:f1");

  // Job type filter (including inferred Internship on Indeed)
  const internRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, jobType: "Internship" }
  );
  assert.strictEqual(internRes.filtered.length, 1);
  assert.strictEqual(internRes.filtered[0].id, "indeed:f2");

  // Date posted filter
  const past24hRes = filterJobListings(
    [seniorHybridProductJob, internOnsiteEnterpriseJob],
    { ...baseFilterState, datePosted: "Past 24h" }
  );
  assert.strictEqual(past24hRes.filtered.length, 1);
  assert.strictEqual(past24hRes.filtered[0].id, "jsearch:f1");
  console.log("  ✓ All 6 filters (Experience, Salary, Hybrid, Company, JobType, Date) work smoothly!");

  // 8. Role Autocomplete Suggestions & Related Role Synonyms
  console.log("8. Verifying role autocomplete suggestions & related role synonyms...");
  const softwareSuggestions = getRoleSuggestions("software", 7).map((s) => s.title);
  assert.ok(softwareSuggestions.includes("Software Engineer"), "Expected Software Engineer suggestion");
  assert.ok(softwareSuggestions.includes("Software Developer"), "Expected Software Developer suggestion");
  assert.ok(softwareSuggestions.some((s) => s.includes("Intern")), "Expected Software Engineer Intern suggestion");

  const expanded = expandRelatedRoleTokens(["software", "engineer"]);
  assert.ok(expanded.includes("developer"), "engineer should expand to developer");
  assert.ok(expanded.includes("sde"), "engineer/software should expand to sde");
  console.log("  ✓ Typing 'software' suggests Software Engineer, Software Developer, Intern, etc.!");

  console.log("\n=== ALL DAY 7 API & UI CONTRACT TESTS PASSED 100% ===");
}

runTests().catch((err) => {
  console.error("Day 7 Test Suite Failed:\n", err);
  process.exit(1);
});
