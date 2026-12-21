/**
 * UI Request & Canonical Job Mapping Utilities
 * Sprint 12 - Workstream A (Day 7 + Live Filter Polish)
 *
 * Bridges UI JobFilterState <-> NormalizedJobSearchRequest and
 * CanonicalJob -> JobListing while strictly enforcing product honesty:
 * - No fabricated salaries, dates, locations, or match percentages
 * - Smooth deterministic client-side filtering across Experience, Salary,
 *   Work Mode (Remote/Hybrid/On-site), Company Type, Job Type & Date Posted
 * - Explicit source provenance and unsupported filter disclosure
 */

import {
  CanonicalJob,
  JobSearchApiResponse,
  MultiProviderSearchResponse,
  NormalizedJobSearchRequest,
  ProviderId,
} from "./types";
import { parseAgeInDays } from "./ranking";
import { normalizeIndeedJobUrl } from "./providers/indeed";
import {
  CompanyTypeOption,
  ExperienceLevel,
  JobFilterState,
  JobListing,
  SalaryRangeOption,
  WorkMode,
} from "../../components/job-search/JobTypes";

const MONOGRAM_GRADIENTS = [
  "from-blue-600 to-indigo-700",
  "from-purple-600 to-pink-600",
  "from-amber-500 to-orange-600",
  "from-emerald-600 to-teal-700",
  "from-cyan-600 to-blue-700",
  "from-rose-600 to-pink-700",
];

function pickGradient(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_GRADIENTS[hash % MONOGRAM_GRADIENTS.length];
}

function getInitials(company: string | null): string {
  if (!company) return "?";
  const words = company
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/**
 * Extracts annual INR salary bounds from structured fields or explicit LPA text
 * without fabricating missing values.
 */
export function extractAnnualInrSalary(
  job: CanonicalJob
): { minInr: number | null; maxInr: number | null } {
  if (job.salaryMin != null || job.salaryMax != null) {
    const currency = (job.salaryCurrency || "INR").toUpperCase();
    if (currency === "INR") {
      // If upstream returned a monthly figure (< 100,000), don't distort if ambiguous;
      // treat >= 100,000 directly as annual INR.
      const minRaw = job.salaryMin ?? job.salaryMax ?? null;
      const maxRaw = job.salaryMax ?? job.salaryMin ?? null;
      return {
        minInr: minRaw !== null && minRaw >= 100000 ? minRaw : null,
        maxInr: maxRaw !== null && maxRaw >= 100000 ? maxRaw : null,
      };
    }
    return { minInr: null, maxInr: null };
  }

  const text = `${job.title} ${job.description || ""}`;
  const lpaRangeMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(\d+(?:\.\d+)?)\s*lpa\b/i);
  if (lpaRangeMatch) {
    const min = Math.round(parseFloat(lpaRangeMatch[1]) * 100000);
    const max = Math.round(parseFloat(lpaRangeMatch[2]) * 100000);
    if (!Number.isNaN(min) && !Number.isNaN(max)) {
      return { minInr: Math.min(min, max), maxInr: Math.max(min, max) };
    }
  }

  const singleLpaMatch = text.match(/(?:up\s*to\s*)?₹?\s*(\d+(?:\.\d+)?)\s*lpa\b/i);
  if (singleLpaMatch) {
    const val = Math.round(parseFloat(singleLpaMatch[1]) * 100000);
    if (!Number.isNaN(val)) {
      return { minInr: val, maxInr: val };
    }
  }

  return { minInr: null, maxInr: null };
}

function formatSalaryRange(job: CanonicalJob): {
  text: string;
  isEstimated: boolean;
  minInr: number | null;
  maxInr: number | null;
} {
  const annualInr = extractAnnualInrSalary(job);

  if (job.salaryMin == null && job.salaryMax == null) {
    return {
      text: "Salary unavailable",
      isEstimated: false,
      minInr: annualInr.minInr,
      maxInr: annualInr.maxInr,
    };
  }

  const currency = job.salaryCurrency || "";
  const isGlassdoorEstimate =
    job.sourceProviders.length === 1 && job.sourceProviders[0] === "glassdoor";

  const fmtNum = (val: number): string => {
    if (currency.toUpperCase() === "INR" && val >= 100000) {
      const lpa = val / 100000;
      return `₹${Number.isInteger(lpa) ? lpa : lpa.toFixed(1)} LPA`;
    }
    return `${currency ? `${currency} ` : ""}${val.toLocaleString("en-IN")}`;
  };

  let text = "";
  if (job.salaryMin != null && job.salaryMax != null && job.salaryMin !== job.salaryMax) {
    text = `${fmtNum(job.salaryMin)} – ${fmtNum(job.salaryMax)}`;
  } else {
    text = fmtNum((job.salaryMin ?? job.salaryMax) as number);
  }

  if (isGlassdoorEstimate) {
    text += " (Est.)";
  }

  return {
    text,
    isEstimated: isGlassdoorEstimate,
    minInr: annualInr.minInr,
    maxInr: annualInr.maxInr,
  };
}

function formatPostedDate(postedAt: string | null): string {
  if (!postedAt) return "Date unavailable";
  const ageDays = parseAgeInDays(postedAt);
  if (ageDays === null) return postedAt;
  if (ageDays < 1) return "Today";
  const rounded = Math.round(ageDays);
  if (rounded === 1) return "1 day ago";
  if (rounded < 30) return `${rounded} days ago`;
  const months = Math.floor(rounded / 30);
  return months === 1 ? "1 month ago" : `${months} months ago`;
}

/**
 * Infers WorkMode from explicit boolean or verifiable title/location/description cues
 */
export function inferWorkMode(job: CanonicalJob): WorkMode {
  const combined = `${job.title} ${job.location || ""} ${job.description || ""}`.toLowerCase();
  if (/\bhybrid\b/.test(combined)) {
    return "Hybrid";
  }
  if (job.remote === true || /\b(remote|work from home|wfh)\b/.test(combined)) {
    return "Remote";
  }
  if (
    job.remote === false ||
    /\b(work from office|wfo|on-site|onsite|in-office)\b/.test(combined)
  ) {
    return "On-site";
  }
  return "Unspecified";
}

function formatEmploymentType(job: CanonicalJob): string {
  const emp = job.employmentType;
  if (emp) {
    const lower = emp.toLowerCase();
    if (lower.includes("full")) return "Full-time";
    if (lower.includes("part")) return "Part-time";
    if (lower.includes("contract")) return "Contract";
    if (lower.includes("intern")) return "Internship";
    return emp;
  }

  const titleLower = job.title.toLowerCase();
  if (/\b(intern|internship)\b/.test(titleLower)) return "Internship";
  if (/\b(contract|contractor|freelance)\b/.test(titleLower)) return "Contract";
  if (/\bpart[- ]?time\b/.test(titleLower)) return "Part-time";
  if (/\bfull[- ]?time\b/.test(titleLower)) return "Full-time";

  const descLower = (job.description || "").toLowerCase();
  if (/\b(full[- ]?time|permanent role)\b/.test(descLower)) return "Full-time";
  if (/\bpart[- ]?time\b/.test(descLower)) return "Part-time";
  if (/\b(contract role|contractor)\b/.test(descLower)) return "Contract";
  if (/\binternship\b/.test(descLower)) return "Internship";
  return "Type unavailable";
}

/**
 * Infers experience level strictly from observable title/description keywords
 */
export function inferExperienceLevel(job: CanonicalJob): ExperienceLevel | "Experience unavailable" {
  const titleLower = job.title.toLowerCase();
  const fullLower = `${job.title} ${job.description || ""}`.toLowerCase();

  if (/\b(lead|tech lead|team lead|principal|staff|architect|engineering manager|head of)\b/.test(titleLower)) {
    return "Lead";
  }
  if (/\b(senior|sr\.?|sde[- ]?3|sde[- ]?iii)\b/.test(titleLower)) {
    return "Senior";
  }
  if (/\b(intern|internship|fresher|junior|jr\.?|entry[- ]?level|trainee|graduate)\b/.test(titleLower)) {
    return "Entry Level";
  }

  // Fallback to explicit year ranges in description
  if (/\b(8\+|9\+|10\+|8-\d+|10-\d+)\s*years?\b/.test(fullLower)) return "Lead";
  if (/\b(5\+|6\+|7\+|5-8|5-7|6-8)\s*years?\b/.test(fullLower)) return "Senior";
  if (/\b(2-4|2-5|3-5|3\+|4\+|mid[- ]?level|sde[- ]?2|sde[- ]?ii)\b/.test(fullLower)) return "Mid Level";
  if (/\b(0-1|0-2|1-2|0\s*to\s*2)\s*years?\b/.test(fullLower)) return "Entry Level";

  return "Experience unavailable";
}

const KNOWN_ENTERPRISES = [
  "tcs",
  "tata consultancy",
  "infosys",
  "wipro",
  "cognizant",
  "accenture",
  "capgemini",
  "citibank",
  "citi",
  "ibm",
  "microsoft",
  "google",
  "amazon",
  "oracle",
  "sap",
  "deloitte",
  "ey",
  "pwc",
  "kpmg",
  "hcl",
  "tech mahindra",
  "synechron",
  "persistent",
  "dassault",
  "hitachi",
  "jpmorgan",
  "goldman sachs",
  "barclays",
  "hsbc",
  "siemens",
  "bosch",
];

/**
 * Infers company category strictly from observable employer/description cues
 */
export function inferCompanyType(job: CanonicalJob): CompanyTypeOption {
  const companyLower = (job.company || "").toLowerCase();
  const textLower = `${job.company || ""} ${job.description || ""}`.toLowerCase();

  if (
    KNOWN_ENTERPRISES.some((name) => companyLower.includes(name)) ||
    /\b(fortune 500|mnc|multinational|global enterprise|global services)\b/.test(textLower)
  ) {
    return "Enterprise";
  }

  if (
    /\b(startup|seed[- ]?stage|series\s+[a-c]|early[- ]?stage|fast[- ]?growing startup)\b/.test(
      textLower
    )
  ) {
    return "Startup";
  }

  if (
    /\b(saas|product[- ]?based|product company|b2b platform|b2c platform|fintech platform)\b/.test(
      textLower
    )
  ) {
    return "Product";
  }

  return "Any";
}

/**
 * Maps UI filter state to normalized backend search payload
 */
export function mapFiltersToSearchRequest(
  filters: JobFilterState,
  resumeText?: string
): NormalizedJobSearchRequest & { allowNearbyCities: boolean; resumeText?: string } {
  const jobTypeMap: Record<string, string | undefined> = {
    "All Types": undefined,
    "Full-time": "full_time",
    "Part-time": "part_time",
    Contract: "contract",
    Internship: "internship",
  };

  const dateMap: Record<string, number | undefined> = {
    Any: undefined,
    "Past 24h": 1,
    "Past Week": 7,
    "Past Month": 30,
  };

  const salaryMinMap: Record<string, number | undefined> = {
    Any: undefined,
    "₹6–10 LPA": 600000,
    "₹10–18 LPA": 1000000,
    "₹18–30 LPA": 1800000,
    "₹30+ LPA": 3000000,
  };

  const salaryMaxMap: Record<string, number | undefined> = {
    Any: undefined,
    "₹6–10 LPA": 1000000,
    "₹10–18 LPA": 1800000,
    "₹18–30 LPA": 3000000,
    "₹30+ LPA": undefined,
  };

  let keywords = filters.searchQuery.trim() || "Software Developer";
  if (filters.remote === "Hybrid" && !/\bhybrid\b/i.test(keywords)) {
    keywords = `${keywords} Hybrid`;
  }
  if (
    filters.experience === "Entry Level" &&
    !/\b(entry|junior|intern|fresher)\b/i.test(keywords)
  ) {
    keywords = `${keywords} Entry Level`;
  } else if (
    filters.experience === "Senior" &&
    !/\b(senior|sr\.?)\b/i.test(keywords)
  ) {
    keywords = `${keywords} Senior`;
  } else if (
    filters.experience === "Lead" &&
    !/\b(lead|principal|architect)\b/i.test(keywords)
  ) {
    keywords = `${keywords} Lead`;
  }

  const remoteFlag =
    filters.remote === "Remote" ? true : filters.remote === "On-site" ? false : undefined;

  return {
    keywords,
    location: filters.location.trim() || "India",
    countryCode: "in",
    remote: remoteFlag,
    employmentType: jobTypeMap[filters.jobType],
    experienceLevel: filters.experience !== "Any" ? filters.experience : undefined,
    salaryMin: salaryMinMap[filters.salary],
    salaryMax: salaryMaxMap[filters.salary],
    postedWithinDays: dateMap[filters.datePosted],
    allowNearbyCities: Boolean(filters.allowNearbyCities),
    resumeText: resumeText?.trim() ? resumeText.trim().slice(0, 8000) : undefined,
  };
}

/**
 * Converts a CanonicalJob returned by /api/jobs/search into a UI JobListing
 * without inventing missing fields or match percentages.
 */
export function mapCanonicalJobToListing(job: CanonicalJob): JobListing {
  const company = job.company?.trim() || "Company unavailable";
  const salary = formatSalaryRange(job);
  const workMode = inferWorkMode(job);
  const matchScore =
    job.matchStatus === "calculated" && typeof job.matchScore === "number"
      ? job.matchScore
      : null;

  return {
    id: job.id,
    title: job.title,
    company,
    companyInitials: getInitials(job.company),
    companyColor: pickGradient(company),
    location: job.location?.trim() || (workMode === "Remote" ? "Remote" : "Location unavailable"),
    workMode,
    jobType: formatEmploymentType(job),
    salaryRange: salary.text,
    salaryIsEstimated: salary.isEstimated,
    salaryMinInr: salary.minInr,
    salaryMaxInr: salary.maxInr,
    skills: Array.isArray(job.skills) ? job.skills.slice(0, 8) : [],
    matchScore,
    matchStatus: job.matchStatus ?? (matchScore !== null ? "calculated" : "unavailable"),
    relevanceScore: job.score,
    isBestMatch: matchScore !== null && matchScore >= 75,
    postedDate: formatPostedDate(job.postedAt),
    postedAtRaw: job.postedAt,
    experienceLevel: inferExperienceLevel(job),
    companyType: inferCompanyType(job),
    description: job.description || undefined,
    applyUrl: normalizeIndeedJobUrl(job.jobUrl),
    sourceProviders: job.sourceProviders,
    sourceUrls: job.sourceUrls,
    publisher: job.publisher ?? null,
  };
}

const SALARY_BOUNDS: Record<SalaryRangeOption, { min: number; max: number | null } | null> = {
  Any: null,
  "₹6–10 LPA": { min: 600000, max: 1000000 },
  "₹10–18 LPA": { min: 1000000, max: 1800000 },
  "₹18–30 LPA": { min: 1800000, max: 3000000 },
  "₹30+ LPA": { min: 3000000, max: null },
};

export interface FilterListingsResult {
  filtered: JobListing[];
  totalCount: number;
  excludedMissingCount: number;
  activeFilterLabels: string[];
}

/**
 * Applies all UI filter chips smoothly and deterministically to live job listings.
 * Tracks when jobs were excluded due to missing provider metadata (e.g., undisclosed salary).
 */
export function filterJobListings(
  listings: JobListing[],
  filters: JobFilterState,
  includeUnspecified: boolean = false
): FilterListingsResult {
  let excludedMissingCount = 0;
  const activeFilterLabels: string[] = [];

  if (filters.jobType !== "All Types") activeFilterLabels.push(filters.jobType);
  if (filters.experience !== "Any") activeFilterLabels.push(filters.experience);
  if (filters.salary !== "Any") activeFilterLabels.push(filters.salary);
  if (filters.remote !== "Any") activeFilterLabels.push(filters.remote);
  if (filters.companyType !== "Any") activeFilterLabels.push(filters.companyType);
  if (filters.datePosted !== "Any") activeFilterLabels.push(filters.datePosted);

  const filtered = listings.filter((job) => {
    let missingRelevantMetadata = false;

    // 1. Job Type
    if (filters.jobType !== "All Types") {
      if (job.jobType === "Type unavailable") {
        missingRelevantMetadata = true;
        if (!includeUnspecified) return false;
      } else if (job.jobType.toLowerCase() !== filters.jobType.toLowerCase()) {
        return false;
      }
    }

    // 2. Experience Level
    if (filters.experience !== "Any") {
      if (job.experienceLevel === "Experience unavailable") {
        missingRelevantMetadata = true;
        if (!includeUnspecified) return false;
      } else if (job.experienceLevel !== filters.experience) {
        return false;
      }
    }

    // 3. Salary Range (overlap check against INR annual bounds)
    const salaryBracket = SALARY_BOUNDS[filters.salary];
    if (salaryBracket) {
      if (job.salaryMinInr == null && job.salaryMaxInr == null) {
        missingRelevantMetadata = true;
        if (!includeUnspecified) return false;
      } else {
        const jMin = job.salaryMinInr ?? job.salaryMaxInr ?? 0;
        const jMax = job.salaryMaxInr ?? job.salaryMinInr ?? jMin;
        const overlapsMin = jMax >= salaryBracket.min;
        const overlapsMax = salaryBracket.max === null || jMin <= salaryBracket.max;
        if (!overlapsMin || !overlapsMax) {
          return false;
        }
      }
    }

    // 4. Work Mode (Remote / Hybrid / On-site)
    if (filters.remote !== "Any") {
      if (job.workMode === "Unspecified") {
        missingRelevantMetadata = true;
        if (!includeUnspecified) return false;
      } else if (job.workMode !== filters.remote) {
        return false;
      }
    }

    // 5. Company Type
    if (filters.companyType !== "Any") {
      if (job.companyType === "Any") {
        missingRelevantMetadata = true;
        if (!includeUnspecified) return false;
      } else if (job.companyType !== filters.companyType) {
        return false;
      }
    }

    // 6. Date Posted
    if (filters.datePosted !== "Any") {
      const ageDays = parseAgeInDays(job.postedAtRaw ?? null);
      if (ageDays === null) {
        missingRelevantMetadata = true;
        if (!includeUnspecified) return false;
      } else {
        const maxDays =
          filters.datePosted === "Past 24h"
            ? 1.5
            : filters.datePosted === "Past Week"
            ? 7
            : 31;
        if (ageDays > maxDays) {
          return false;
        }
      }
    }

    if (missingRelevantMetadata && includeUnspecified) {
      // Kept via includeUnspecified toggle
    }
    return true;
  });

  // Compute exact count of items excluded purely because metadata was missing
  if (!includeUnspecified && activeFilterLabels.length > 0) {
    const withUnspecified = filterJobListings(listings, filters, true).filtered.length;
    excludedMissingCount = Math.max(0, withUnspecified - filtered.length);
  }

  return {
    filtered,
    totalCount: listings.length,
    excludedMissingCount,
    activeFilterLabels,
  };
}

/**
 * Strips private quota/account telemetry before returning search results to client UI
 */
export function toPublicSearchResponse(
  res: MultiProviderSearchResponse,
  searchedAt: string = new Date().toISOString()
): JobSearchApiResponse {
  const providers: ProviderId[] = ["jsearch", "indeed", "glassdoor"];
  const providerStatus = providers.map((p) => {
    const r = res.providerResults[p];
    return {
      provider: p,
      status: r.status,
      elapsedMs: r.elapsedMs,
      resultCount: r.jobs.length,
      fromCache: r.fromCache,
      cacheStatus: r.cacheStatus,
      unsupportedFilters: r.unsupportedFilters,
    };
  });

  return {
    jobs: res.jobs,
    totalRawCount: res.totalRawCount,
    dedupedCount: res.dedupedCount,
    overallStatus: res.overallStatus,
    partial: res.overallStatus === "partial",
    searchedAt,
    elapsedMs: res.elapsedMs,
    providerStatus,
    unsupportedFilters: res.unsupportedFilters,
    warnings: res.warnings,
  };
}

/**
 * Computes human-readable upstream filter notices (preserved for contract visibility)
 */
export function collectUnsupportedFilterNotices(
  filters: JobFilterState,
  backendUnsupported: string[]
): string[] {
  const notices: string[] = [];
  if (filters.experience !== "Any") {
    notices.push("Experience level filter is not supported by upstream job providers.");
  }
  if (filters.salary !== "Any") {
    notices.push("Salary range filter is not supported by upstream search APIs.");
  }
  if (filters.companyType !== "Any") {
    notices.push("Company type filter is not available from live provider metadata.");
  }
  if (filters.remote === "Hybrid") {
    notices.push("Hybrid work mode is not directly queryable; showing broader location matches.");
  }
  if (filters.jobType !== "All Types" && backendUnsupported.some((u) => u.includes("employmentType"))) {
    notices.push("Employment type filter is only applied by JSearch (Indeed & Glassdoor do not support it).");
  }
  if (filters.datePosted !== "Any" && backendUnsupported.some((u) => u.includes("postedDate"))) {
    notices.push("Date posted filter is only applied by JSearch (Indeed & Glassdoor do not support it).");
  }
  return Array.from(new Set(notices));
}
