/**
 * Multi-Factor Job Ranking Engine
 * Sprint 12 - Workstream A (Day 5)
 *
 * Implements deterministic ranking based on:
 * 1. Title and skills relevance
 * 2. Exact vs nearby location matching (with strict nearby city policy)
 * 3. Reliable freshness
 * 4. Employment type alignment
 * 5. Resume ATS match scoring (optional integration with jdMatcher)
 * 6. Multi-source provenance confirmation
 */

import { CanonicalJob, JobScoreBreakdown, NormalizedJobSearchRequest, OrchestratorOptions } from "./types";
import { normalizeJobTitle, normalizeLocation } from "./dedupe";
import { expandRelatedRoleTokens } from "./roleSuggestions";
import { analyzeJobMatch } from "../jdMatcher";

// Stop words to exclude from keyword relevance calculation
const QUERY_STOP_WORDS = new Set([
  "a", "an", "the", "in", "at", "for", "with", "and", "or", "of", "to", "from",
  "job", "jobs", "hiring", "urgent", "immediate", "opening", "openings", "role"
]);

/**
 * Tokenizes search query into clean, significant keywords
 */
export function extractQueryTokens(query: string): string[] {
  if (!query) return [];
  const normalized = query.toLowerCase().replace(/[^a-z0-9.+#/]/g, " ");
  return normalized
    .split(/\s+/)
    .filter(token => token.length > 1 && !QUERY_STOP_WORDS.has(token));
}

/**
 * Parses postedAt string (ISO date or relative text) into age in days
 */
export function parseAgeInDays(postedAt: string | null): number | null {
  if (!postedAt) return null;

  // 1. Try parsing ISO / standard Date string
  const parsedDate = Date.parse(postedAt);
  if (!isNaN(parsedDate)) {
    const diffMs = Date.now() - parsedDate;
    if (diffMs >= 0) {
      return diffMs / (1000 * 60 * 60 * 24);
    }
  }

  // 2. Try parsing relative strings (e.g. "2 days ago", "just posted", "today", "1 week ago")
  const lower = postedAt.toLowerCase().trim();
  if (lower.includes("just") || lower.includes("today") || lower.includes("hour") || lower.includes("minute")) {
    return 0.5;
  }
  if (lower.includes("yesterday") || lower.includes("1 day")) {
    return 1;
  }

  const daysMatch = lower.match(/(\d+)\s*day/);
  if (daysMatch) {
    return parseInt(daysMatch[1], 10);
  }

  const weeksMatch = lower.match(/(\d+)\s*week/);
  if (weeksMatch) {
    return parseInt(weeksMatch[1], 10) * 7;
  }

  const monthsMatch = lower.match(/(\d+)\s*month/);
  if (monthsMatch) {
    return parseInt(monthsMatch[1], 10) * 30;
  }

  return null;
}

/**
 * Determines whether the job location strictly matches the user's requested location
 */
export function evaluateLocationMatch(
  jobLocation: string | null,
  jobRemote: boolean | "unknown",
  requestedLocation: string,
  requestedRemote?: boolean,
  allowNearbyCities: boolean = false
): { score: number; isAcceptable: boolean } {
  const normReq = normalizeLocation(requestedLocation);
  const normJob = normalizeLocation(jobLocation);

  // If user explicitly requested remote
  if (requestedRemote === true || normReq.includes("remote")) {
    if (jobRemote === true || normJob.includes("remote")) {
      return { score: 25, isAcceptable: true };
    }
    return { score: 5, isAcceptable: allowNearbyCities };
  }

  // If job is explicitly remote, it is generally accessible from any requested city
  if (jobRemote === true || normJob.includes("remote")) {
    return { score: 20, isAcceptable: true };
  }

  if (!normReq) {
    return { score: 20, isAcceptable: true };
  }

  if (!normJob) {
    // Unknown location
    return { score: 10, isAcceptable: true };
  }

  // Exact city match
  if (normJob === normReq || normJob.includes(normReq) || normReq.includes(normJob)) {
    return { score: 25, isAcceptable: true };
  }

  // Major metro cluster matching (nearby cities / suburbs)
  const metroClusters: Record<string, string[]> = {
    pune: ["pune", "hinjewadi", "pcmc", "pimpri", "chinchwad"],
    mumbai: ["mumbai", "navi mumbai", "thane", "andheri"],
    bengaluru: ["bengaluru", "whitefield", "electronic city", "bellandur"],
    delhi: ["delhi", "new delhi", "noida", "gurugram", "faridabad", "ghaziabad"],
    gurugram: ["gurugram", "delhi", "noida"],
    hyderabad: ["hyderabad", "secunderabad", "cyberabad", "gachibowli", "hitec city"],
  };

  for (const aliases of Object.values(metroClusters)) {
    if (aliases.some(a => normReq.includes(a))) {
      const matchInCluster = aliases.some(a => normJob.includes(a));
      if (matchInCluster) {
        return { score: 22, isAcceptable: true };
      }
    }
  }

  // Different city entirely
  if (allowNearbyCities) {
    return { score: 8, isAcceptable: true };
  }

  // Per Day 5 requirement 11: Do not include nearby/unrelated cities unless user permits expansion
  return { score: 0, isAcceptable: false };
}

/**
 * Calculates a comprehensive multi-factor relevance score (0-100) for a job
 */
export function scoreJob(
  job: CanonicalJob,
  request: NormalizedJobSearchRequest,
  options?: OrchestratorOptions
): {
  totalScore: number;
  breakdown: JobScoreBreakdown;
  isAcceptable: boolean;
  matchScore: number | null;
  matchStatus: "calculated" | "unavailable";
} {
  const allowNearbyCities = options?.allowNearbyCities ?? false;
  const resumeText = options?.resumeText;

  // 1. Title and Keyword Relevance (Max 35 points)
  let titleRelevance = 0;
  const queryTokens = extractQueryTokens(request.keywords);
  const normTitle = normalizeJobTitle(job.title);
  const normDesc = (job.description || "").toLowerCase();

  if (queryTokens.length > 0) {
    const relatedTokens = expandRelatedRoleTokens(queryTokens);
    let matchedInTitle = 0;
    let matchedRelatedInTitle = 0;
    let matchedInSkillsOrDesc = 0;

    for (const token of queryTokens) {
      if (normTitle.includes(token)) {
        matchedInTitle++;
      } else if (normDesc.includes(token) || (job.skills || []).some(s => s.toLowerCase().includes(token))) {
        matchedInSkillsOrDesc++;
      }
    }

    // Give partial title credit when job title uses a related role synonym (e.g. Software Developer vs Software Engineer)
    for (const syn of relatedTokens) {
      if (!queryTokens.includes(syn) && normTitle.includes(syn)) {
        matchedRelatedInTitle++;
      }
    }

    const effectiveTitleMatches = Math.min(
      queryTokens.length,
      matchedInTitle + Math.min(matchedRelatedInTitle, 1) * 0.65
    );
    const titleRatio = effectiveTitleMatches / queryTokens.length;
    const descRatio = matchedInSkillsOrDesc / queryTokens.length;

    // Full match in title gives max 30 pts, partial gives proportional
    titleRelevance += Math.round(titleRatio * 30);
    // Residual keywords in description/skills give up to 5 pts
    titleRelevance += Math.min(5, Math.round(descRatio * 5));
  } else {
    // If no keywords specified, give default baseline
    titleRelevance = 25;
  }

  // 2. Location Relevance (Max 25 points)
  const locEvaluation = evaluateLocationMatch(
    job.location,
    job.remote,
    request.location,
    request.remote,
    allowNearbyCities
  );
  const locationRelevance = locEvaluation.score;

  // 3. Reliable Freshness (Max 15 points)
  let freshness = 2; // Default baseline for unknown age
  const ageDays = parseAgeInDays(job.postedAt);
  if (ageDays != null) {
    if (ageDays <= 1) freshness = 15;
    else if (ageDays <= 3) freshness = 12;
    else if (ageDays <= 7) freshness = 9;
    else if (ageDays <= 14) freshness = 6;
    else if (ageDays <= 30) freshness = 3;
    else freshness = 1;
  }

  // 4. Employment Type Match (Max 10 points)
  let employmentTypeMatch = 10;
  if (request.employmentType) {
    const reqEmp = request.employmentType.toLowerCase().replace(/[^a-z]/g, "");
    const jobEmp = (job.employmentType || "").toLowerCase().replace(/[^a-z]/g, "");
    if (!jobEmp) {
      employmentTypeMatch = 6; // Neutral
    } else if (jobEmp.includes(reqEmp) || reqEmp.includes(jobEmp)) {
      employmentTypeMatch = 10; // Exact match
    } else {
      employmentTypeMatch = 0; // Conflicting employment type
    }
  }

  // 5. Resume Match (Max 13 points if resume provided & job has sufficient text evidence)
  let resumeMatch = 0;
  let matchScore: number | null = null;
  let matchStatus: "calculated" | "unavailable" = "unavailable";
  const hasSufficientEvidence =
    Boolean(resumeText && resumeText.trim().length >= 30) &&
    ((job.description || "").trim().length >= 40 || (job.skills?.length ?? 0) >= 2);

  if (resumeText && hasSufficientEvidence) {
    try {
      const fullJobText = `${job.title}\n${job.description || ""}\n${(job.skills || []).join(" ")}`;
      const matchResult = analyzeJobMatch(resumeText, fullJobText);
      // matchScore is 0-100, scale to 0-13 points
      matchScore = Math.min(100, Math.max(0, Math.round(matchResult.matchScore)));
      matchStatus = "calculated";
      resumeMatch = Math.round((matchScore / 100) * 13);
    } catch {
      matchScore = null;
      matchStatus = "unavailable";
      resumeMatch = 0;
    }
  }

  // 6. Multi-Source Bonus (+2 points if job found in >1 provider)
  const multiSourceBonus = job.sourceProviders.length > 1 ? 2 : 0;

  // Calculate total (capped at 100)
  let total = titleRelevance + locationRelevance + freshness + employmentTypeMatch + multiSourceBonus;
  if (matchStatus === "calculated") {
    total += resumeMatch;
  } else {
    // Normalize to 100 when resume evidence is unavailable
    total = Math.round((total / 87) * 100);
  }
  total = Math.min(100, Math.max(0, total));

  const breakdown: JobScoreBreakdown = {
    titleRelevance,
    locationRelevance,
    freshness,
    employmentTypeMatch,
    resumeMatch: matchStatus === "calculated" ? resumeMatch : undefined,
    multiSourceBonus,
    total,
  };

  return {
    totalScore: total,
    breakdown,
    isAcceptable: locEvaluation.isAcceptable,
    matchScore,
    matchStatus,
  };
}

/**
 * Deterministically ranks jobs according to multi-factor score and handles tie-breaks
 */
export function rankJobs(
  jobs: CanonicalJob[],
  request: NormalizedJobSearchRequest,
  options?: OrchestratorOptions
): CanonicalJob[] {
  const scoredJobs: { job: CanonicalJob; totalScore: number; breakdown: JobScoreBreakdown; isAcceptable: boolean }[] = [];

  for (const job of jobs) {
    const { totalScore, breakdown, isAcceptable, matchScore, matchStatus } = scoreJob(
      job,
      request,
      options
    );
    scoredJobs.push({
      job: {
        ...job,
        score: totalScore,
        scoreBreakdown: breakdown,
        matchScore,
        matchStatus,
      },
      totalScore,
      breakdown,
      isAcceptable,
    });
  }

  // Filter out unacceptable jobs unless allowNearbyCities is true
  const filtered = options?.allowNearbyCities
    ? scoredJobs
    : scoredJobs.filter(item => item.isAcceptable);

  // Deterministic multi-tier sort:
  // 1. Total score descending
  // 2. Freshness age ascending (more recent first)
  // 3. Number of source providers descending
  // 4. Stable tie-break by job ID ascending
  filtered.sort((a, b) => {
    if (b.totalScore !== a.totalScore) {
      return b.totalScore - a.totalScore;
    }

    const ageA = parseAgeInDays(a.job.postedAt) ?? 999;
    const ageB = parseAgeInDays(b.job.postedAt) ?? 999;
    if (ageA !== ageB) {
      return ageA - ageB;
    }

    if (b.job.sourceProviders.length !== a.job.sourceProviders.length) {
      return b.job.sourceProviders.length - a.job.sourceProviders.length;
    }

    return a.job.id.localeCompare(b.job.id);
  });

  return filtered.map(item => item.job);
}

