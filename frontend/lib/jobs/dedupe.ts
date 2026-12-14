/**
 * Conservative Job Deduplication Module
 * Sprint 12 - Workstream A (Day 5)
 *
 * Merges identical job listings across JSearch, Indeed, and Glassdoor
 * while strictly preserving source provenance and destination links.
 */

import { CanonicalJob, ProviderId } from "./types";

/**
 * Validates that a URL uses http or https scheme
 */
export function isValidHttpUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Sanitizes HTML job descriptions into clean plain text
 */
export function sanitizeJobDescription(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  let cleaned = raw
    // Remove script and style blocks completely
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, " ")
    // Replace line-breaking tags with spaces/newlines
    .replace(/<\/?(p|div|br|li|ul|ol|h[1-6]|tr)[^>]*>/gi, " ")
    // Strip remaining inline HTML tags
    .replace(/<[^>]+>/g, " ")
    // Decode common HTML entities
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();

  if (!cleaned) return null;
  // Cap oversized descriptions while keeping rich context
  if (cleaned.length > 8000) {
    cleaned = cleaned.slice(0, 8000).trim();
  }
  return cleaned;
}

/**
 * Strips tracking parameters, query noise, and fragments from job URLs
 */
export function normalizeJobUrl(rawUrl: string): string {
  if (!rawUrl) return "";
  try {
    const parsed = new URL(rawUrl);
    // Common tracking and session parameters across job boards
    const stripParams = [
      "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
      "ref", "referrer", "from", "vjs", "sessionId", "source", "tk", "trk",
      "action", "fbclid", "gclid", "pos"
    ];
    for (const param of stripParams) {
      parsed.searchParams.delete(param);
    }
    // Remove trailing slash from pathname
    let path = parsed.pathname;
    if (path.length > 1 && path.endsWith("/")) {
      path = path.slice(0, -1);
    }
    parsed.pathname = path;
    parsed.hash = "";
    return parsed.toString().toLowerCase();
  } catch {
    // If invalid URL, clean basic string
    return rawUrl.trim().toLowerCase().replace(/\/+$/, "");
  }
}

/**
 * Normalizes job titles by removing parenthetical noise, brackets, and standardizing common abbreviations
 */
export function normalizeJobTitle(title: string): string {
  if (!title) return "";
  let clean = title.toLowerCase();

  // Remove common parenthetical noise like (Full Time), [Remote], (M/F/D), #12345
  clean = clean.replace(/\([^)]*\)/g, " ");
  clean = clean.replace(/\[[^\]]*\]/g, " ");
  clean = clean.replace(/#\d+/g, " ");
  clean = clean.replace(/req[:\s]*\w+/gi, " ");

  // Normalize common engineering title abbreviations
  clean = clean.replace(/\bsr\.?\b/g, "senior");
  clean = clean.replace(/\bjr\.?\b/g, "junior");
  clean = clean.replace(/\bmgr\.?\b/g, "manager");
  clean = clean.replace(/\beng\.?\b/g, "engineer");
  clean = clean.replace(/\bdev\.?\b/g, "developer");
  clean = clean.replace(/\bfront[- ]?end\b/g, "frontend");
  clean = clean.replace(/\bback[- ]?end\b/g, "backend");
  clean = clean.replace(/\bfull[- ]?stack\b/g, "fullstack");
  clean = clean.replace(/\bsw[- ]?eng\b/g, "software engineer");

  // Remove punctuation except letters and digits
  clean = clean.replace(/[^a-z0-9]/g, " ");
  // Collapse whitespace
  return clean.replace(/\s+/g, " ").trim();
}

/**
 * Normalizes company names by removing corporate entity suffixes
 */
export function normalizeCompanyName(company: string | null): string {
  if (!company) return "";
  let clean = company.toLowerCase();

  // Strip corporate suffixes
  const corporateSuffixes = [
    /\b(pvt\.?\s*ltd\.?|private\s*limited)\b/g,
    /\b(inc\.?|incorporated)\b/g,
    /\b(llc|l\.l\.c\.)\b/g,
    /\b(ltd\.?|limited)\b/g,
    /\b(corp\.?|corporation)\b/g,
    /\b(technologies|technology|tech)\b/g,
    /\b(solutions|services|group|holdings|consultancy)\b/g,
    /\b(co\.?|company)\b/g,
    /\bgmbh\b/g,
  ];

  for (const pattern of corporateSuffixes) {
    clean = clean.replace(pattern, " ");
  }

  clean = clean.replace(/[^a-z0-9]/g, " ");
  return clean.replace(/\s+/g, " ").trim();
}

/**
 * Normalizes location strings and recognizes Indian city variants
 */
export function normalizeLocation(location: string | null): string {
  if (!location) return "";
  let clean = location.toLowerCase();

  // Standardize Indian city aliases
  clean = clean.replace(/\b(bangalore|bengaluru)\b/g, "bengaluru");
  clean = clean.replace(/\b(gurgaon|gurugram)\b/g, "gurugram");
  clean = clean.replace(/\b(mumbai|bombay)\b/g, "mumbai");
  clean = clean.replace(/\b(chennai|madras)\b/g, "chennai");
  clean = clean.replace(/\b(kolkata|calcutta)\b/g, "kolkata");

  clean = clean.replace(/[^a-z0-9]/g, " ");
  return clean.replace(/\s+/g, " ").trim();
}

/**
 * Checks whether two locations are compatible / matching
 */
export function areLocationsCompatible(loc1: string | null, loc2: string | null, remote1?: boolean | string, remote2?: boolean | string): boolean {
  // If both are remote, compatible
  if (remote1 === true && remote2 === true) return true;

  const nLoc1 = normalizeLocation(loc1);
  const nLoc2 = normalizeLocation(loc2);

  if (!nLoc1 || !nLoc2) {
    // Only consider compatible if both are explicitly remote
    return remote1 === true && remote2 === true;
  }

  // Exact match
  if (nLoc1 === nLoc2) return true;

  // Substring match (e.g. "pune maharashtra" and "pune")
  const primaryCities = ["pune", "bengaluru", "mumbai", "hyderabad", "delhi", "noida", "gurugram", "chennai", "kolkata", "ahmedabad"];
  for (const city of primaryCities) {
    if (nLoc1.includes(city) && nLoc2.includes(city)) {
      return true;
    }
  }

  return false;
}

const SENIORITY_MARKERS = [
  "senior",
  "junior",
  "intern",
  "internship",
  "lead",
  "principal",
  "staff",
  "manager",
  "architect",
  "trainee",
  "fresher",
  "head",
  "director",
  "vp",
];

function extractSenioritySet(normalizedTitle: string): Set<string> {
  const tokens = normalizedTitle.split(/\s+/);
  const found = new Set<string>();
  for (const t of tokens) {
    if (SENIORITY_MARKERS.includes(t)) {
      found.add(t);
    }
  }
  // Distinguish explicit numeric/roman levels (e.g. "ii", "iii", "2", "3")
  for (const t of tokens) {
    if (/^(i|ii|iii|iv|1|2|3|4)$/.test(t)) {
      found.add(`lvl_${t}`);
    }
  }
  return found;
}

function haveCompatibleSeniority(normTitle1: string, normTitle2: string): boolean {
  const s1 = extractSenioritySet(normTitle1);
  const s2 = extractSenioritySet(normTitle2);
  if (s1.size !== s2.size) return false;
  for (const item of s1) {
    if (!s2.has(item)) return false;
  }
  return true;
}

/**
 * Evaluates whether two canonical jobs represent the exact same listing
 */
export function areJobsDuplicate(j1: CanonicalJob, j2: CanonicalJob): boolean {
  // Check 1: Same clean URL
  const url1 = normalizeJobUrl(j1.jobUrl);
  const url2 = normalizeJobUrl(j2.jobUrl);
  if (url1 && url2 && url1 === url2) {
    return true;
  }

  // Check 2: Normalized Title + Company + Location
  const title1 = normalizeJobTitle(j1.title);
  const title2 = normalizeJobTitle(j2.title);
  if (!title1 || !title2) return false;

  // Prevent merging distinct seniority levels (e.g. "React Developer" vs "React Developer Intern")
  if (!haveCompatibleSeniority(title1, title2)) {
    return false;
  }

  const comp1 = normalizeCompanyName(j1.company);
  const comp2 = normalizeCompanyName(j2.company);
  if (!comp1 || !comp2) return false;

  // Title must match or have high overlap
  const titleMatch = title1 === title2 ||
    (title1.length > 5 && title2.length > 5 && (title1.includes(title2) || title2.includes(title1)));

  // Company must match or have high overlap
  const companyMatch = comp1 === comp2 ||
    (comp1.length > 4 && comp2.length > 4 && (comp1.includes(comp2) || comp2.includes(comp1)));

  if (titleMatch && companyMatch) {
    return areLocationsCompatible(j1.location, j2.location, j1.remote, j2.remote);
  }

  return false;
}

/**
 * Merges two duplicate jobs, preserving all provider sources, destination URLs, and richer metadata
 */
export function mergeDuplicateJobs(existing: CanonicalJob, incoming: CanonicalJob): CanonicalJob {
  // 1. Combine source providers without duplicates
  const sourceProviders: ProviderId[] = Array.from(
    new Set([...existing.sourceProviders, ...incoming.sourceProviders])
  );

  // 2. Preserve all destination URLs
  const sourceUrls: Partial<Record<ProviderId, string>> = {
    ...(existing.sourceUrls || {}),
    ...(incoming.sourceUrls || {}),
  };
  for (const p of existing.sourceProviders) {
    if (existing.jobUrl && !sourceUrls[p]) {
      sourceUrls[p] = existing.jobUrl;
    }
  }
  for (const p of incoming.sourceProviders) {
    if (incoming.jobUrl && !sourceUrls[p]) {
      sourceUrls[p] = incoming.jobUrl;
    }
  }

  // 3. Select richer description (prefer longer, more descriptive)
  const desc1 = existing.description || "";
  const desc2 = incoming.description || "";
  const richerDescription = desc1.length >= desc2.length ? existing.description : incoming.description;

  // 4. Select salary (prefer explicit salary over null)
  let salaryMin = existing.salaryMin;
  let salaryMax = existing.salaryMax;
  let salaryCurrency = existing.salaryCurrency;

  if (salaryMin == null && incoming.salaryMin != null) {
    salaryMin = incoming.salaryMin;
    salaryMax = incoming.salaryMax;
    salaryCurrency = incoming.salaryCurrency;
  } else if (incoming.salaryMin != null && (salaryMin == null || incoming.salaryMin > salaryMin)) {
    // If incoming has more complete range
    if (incoming.salaryMax != null && salaryMax == null) {
      salaryMin = incoming.salaryMin;
      salaryMax = incoming.salaryMax;
      salaryCurrency = incoming.salaryCurrency;
    }
  }

  // 5. Employment type (prefer defined over null/unknown)
  let employmentType = existing.employmentType;
  if (!employmentType && incoming.employmentType) {
    employmentType = incoming.employmentType;
  }

  // 6. Remote status (prefer boolean over "unknown")
  let remote = existing.remote;
  if (remote === "unknown" && incoming.remote !== "unknown") {
    remote = incoming.remote;
  } else if (incoming.remote === true) {
    remote = true;
  }

  // 7. Combine skills arrays
  const combinedSkillsSet = new Set<string>();
  (existing.skills || []).forEach(s => combinedSkillsSet.add(s.trim()));
  (incoming.skills || []).forEach(s => combinedSkillsSet.add(s.trim()));
  const skills = combinedSkillsSet.size > 0 ? Array.from(combinedSkillsSet) : undefined;

  // 8. Verification status (confirmed_active takes precedence over unverified)
  const verification =
    existing.verification === "confirmed_active" || incoming.verification === "confirmed_active"
      ? "confirmed_active"
      : existing.verification !== "unverified"
      ? existing.verification
      : incoming.verification;

  // 9. Posted at (keep earlier or more specific timestamp)
  const postedAt = existing.postedAt || incoming.postedAt;
  const publisher = existing.publisher || incoming.publisher || null;

  return {
    ...existing,
    description: richerDescription,
    salaryMin,
    salaryMax,
    salaryCurrency,
    employmentType,
    remote,
    skills,
    verification,
    postedAt,
    publisher,
    sourceProviders,
    sourceUrls,
  };
}

/**
 * Conservatively deduplicates an array of CanonicalJobs across multiple providers
 */
export function deduplicateJobs(jobs: CanonicalJob[]): { deduped: CanonicalJob[]; duplicateCount: number } {
  const result: CanonicalJob[] = [];
  let duplicateCount = 0;

  for (const job of jobs) {
    let duplicateIndex = -1;
    for (let i = 0; i < result.length; i++) {
      if (areJobsDuplicate(result[i], job)) {
        duplicateIndex = i;
        break;
      }
    }

    if (duplicateIndex >= 0) {
      // Merge into existing job
      result[duplicateIndex] = mergeDuplicateJobs(result[duplicateIndex], job);
      duplicateCount++;
    } else {
      // New distinct job
      const initializedJob: CanonicalJob = {
        ...job,
        sourceUrls: job.sourceUrls || {
          [job.sourceProviders[0]]: job.jobUrl,
        },
      };
      result.push(initializedJob);
    }
  }

  return {
    deduped: result,
    duplicateCount,
  };
}

