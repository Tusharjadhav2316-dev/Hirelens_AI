/**
 * Indeed Third-Party Provider Adapter (indeed12.p.rapidapi.com)
 * Sprint 12 - Workstream A
 */

import {
  JobProviderAdapter,
  ProviderId,
  ProviderCapabilities,
  NormalizedJobSearchRequest,
  ProviderSearchResult,
  CanonicalJob,
} from "../types";
import { getRapidApiConfig } from "../config";
import { isValidHttpUrl } from "../dedupe";

interface RawIndeedHit {
  id?: string | number;
  title?: string;
  job_title?: string;
  company_name?: string;
  location?: string;
  locality?: string;
  link?: string;
  pub_date_ts_milli?: number;
}

/**
 * Normalizes Indeed links from RapidAPI (`/job/<id>?locality=in`) into valid
 * canonical Indeed web links (`/viewjob?jk=<id>`) so clicking Apply never fails
 * with `Missing required parameter: jk`.
 */
export function normalizeIndeedJobUrl(
  rawLink: string,
  fallbackId?: string | number,
  fallbackLocality?: string
): string {
  const trimmed = (rawLink || "").trim();
  if (!trimmed && !fallbackId) return "";

  const absUrl = trimmed.startsWith("http")
    ? trimmed
    : trimmed
    ? `https://${(fallbackLocality || "in").toLowerCase()}.indeed.com${trimmed.startsWith("/") ? "" : "/"}${trimmed}`
    : "";

  if (!absUrl) {
    return `https://${(fallbackLocality || "in").toLowerCase()}.indeed.com/viewjob?jk=${encodeURIComponent(String(fallbackId))}`;
  }

  try {
    const parsed = new URL(absUrl);
    if (!/(^|\.)indeed\.[a-z.]+$/i.test(parsed.hostname)) {
      return absUrl;
    }
    if (parsed.searchParams.get("jk")) {
      return parsed.toString();
    }
    const jobPathMatch = parsed.pathname.match(/^\/job\/([A-Za-z0-9_-]+)/);
    const jk = jobPathMatch?.[1] || (fallbackId ? String(fallbackId).trim() : "");
    if (!jk) {
      return absUrl;
    }
    const localityParam = (parsed.searchParams.get("locality") || fallbackLocality || "").trim().toLowerCase();
    const host =
      localityParam && /^[a-z]{2}$/.test(localityParam)
        ? `${localityParam}.indeed.com`
        : parsed.hostname;
    return `https://${host}/viewjob?jk=${encodeURIComponent(jk)}`;
  } catch {
    return absUrl;
  }
}

export class IndeedAdapter implements JobProviderAdapter {
  readonly providerId: ProviderId = "indeed";

  readonly capabilities: ProviderCapabilities = {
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
    cachingPermitted: true,
  };

  async search(
    request: NormalizedJobSearchRequest,
    signal?: AbortSignal
  ): Promise<ProviderSearchResult> {
    const start = Date.now();
    const config = getRapidApiConfig();

    if (!config.apiKey) {
      return {
        provider: this.providerId,
        status: "not_configured",
        jobs: [],
        elapsedMs: Date.now() - start,
        errorCode: "PROVIDER_KEY_MISSING",
        appliedFilters: [],
        unsupportedFilters: [],
      };
    }

    const appliedFilters: string[] = ["keywords"];
    const unsupportedFilters: string[] = [];

    const params = new URLSearchParams();
    let queryText = request.keywords.trim();
    if (request.remote && !queryText.toLowerCase().includes("remote")) {
      queryText += " remote";
    }
    params.set("query", queryText);
    params.set("locality", request.countryCode || "in");

    if (request.location && request.location.trim()) {
      params.set("location", request.location.trim());
      appliedFilters.push("location");
    } else {
      params.set("location", "India");
    }

    if (request.page && request.page > 1) {
      params.set("page_id", String(request.page - 1));
      appliedFilters.push("page");
    }

    if (request.remote) {
      appliedFilters.push("remote");
    }

    if (request.employmentType) unsupportedFilters.push("employmentTypeFilter");
    if (request.experienceLevel) unsupportedFilters.push("experienceFilter");
    if (request.salaryMin != null || request.salaryMax != null) unsupportedFilters.push("salaryFilter");
    if (request.postedWithinDays) unsupportedFilters.push("postedDateFilter");

    const url = `https://${config.indeedHost}/jobs/search?${params.toString()}`;

    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          "x-rapidapi-key": config.apiKey,
          "x-rapidapi-host": config.indeedHost,
        },
        signal,
      });

      const elapsedMs = Date.now() - start;
      const remainingHeader = res.headers.get("x-ratelimit-requests-remaining");
      const limitHeader = res.headers.get("x-ratelimit-requests-limit");
      const resetHeader = res.headers.get("x-ratelimit-requests-reset");
      const parsedRemaining = remainingHeader ? parseInt(remainingHeader, 10) : undefined;
      const quotaRemaining =
        parsedRemaining !== undefined && !Number.isNaN(parsedRemaining) ? parsedRemaining : undefined;
      const parsedLimit = limitHeader ? parseInt(limitHeader, 10) : undefined;
      const quotaLimit =
        parsedLimit !== undefined && !Number.isNaN(parsedLimit) ? parsedLimit : undefined;
      const resetSeconds = resetHeader ? parseInt(resetHeader, 10) : undefined;
      const nextResetAt =
        resetSeconds !== undefined && !Number.isNaN(resetSeconds)
          ? new Date(Date.now() + resetSeconds * 1000).toISOString()
          : undefined;

      if (res.status === 429) {
        return {
          provider: this.providerId,
          status: "rate_limited",
          jobs: [],
          elapsedMs,
          errorCode: "PROVIDER_RATE_LIMITED",
          quotaRemaining,
          quotaLimit,
          nextResetAt,
          appliedFilters,
          unsupportedFilters,
        };
      }

      if (res.status === 401) {
        return {
          provider: this.providerId,
          status: "not_configured",
          jobs: [],
          elapsedMs,
          errorCode: "PROVIDER_AUTH_FAILED",
          appliedFilters,
          unsupportedFilters,
        };
      }

      if (res.status === 403) {
        let isSubscriptionAuth = false;
        try {
          const errBody = (await res.json()) as { message?: string };
          const msg = (errBody?.message || "").toLowerCase();
          isSubscriptionAuth = msg.includes("not subscribed") || msg.includes("invalid api key");
        } catch {
          isSubscriptionAuth = false;
        }
        return {
          provider: this.providerId,
          status: isSubscriptionAuth ? "not_configured" : "error",
          jobs: [],
          elapsedMs,
          errorCode: isSubscriptionAuth ? "PROVIDER_AUTH_FAILED" : "UPSTREAM_HTTP_403",
          quotaRemaining,
          quotaLimit,
          nextResetAt,
          appliedFilters,
          unsupportedFilters,
        };
      }

      if (!res.ok) {
        return {
          provider: this.providerId,
          status: "error",
          jobs: [],
          elapsedMs,
          errorCode: `UPSTREAM_HTTP_${res.status}`,
          appliedFilters,
          unsupportedFilters,
        };
      }

      const json = (await res.json()) as { hits?: RawIndeedHit[] };
      const rawHits: RawIndeedHit[] = Array.isArray(json.hits) ? json.hits : [];

      if (rawHits.length === 0) {
        return {
          provider: this.providerId,
          status: "empty",
          jobs: [],
          elapsedMs,
          quotaRemaining,
          quotaLimit,
          nextResetAt,
          appliedFilters,
          unsupportedFilters,
        };
      }

      const canonicalJobs: CanonicalJob[] = rawHits
        .filter((h) => h && (h.title || h.job_title) && Boolean(h.link))
        .map((h) => {
          const rawLink = (h.link || "").trim();
          const jobUrl = normalizeIndeedJobUrl(
            rawLink,
            h.id,
            h.locality || request.countryCode || "in"
          );

          let postedAt: string | null = null;
          if (h.pub_date_ts_milli) {
            try {
              postedAt = new Date(h.pub_date_ts_milli).toISOString();
            } catch {
              postedAt = null;
            }
          }

          const titleText = h.title || h.job_title || "Software Developer";
          const mentionsRemote =
            Boolean(h.location?.toLowerCase().includes("remote")) ||
            titleText.toLowerCase().includes("remote");
          const remote: boolean | "unknown" = mentionsRemote ? true : "unknown";

          return {
            id: `indeed:${h.id || Math.random().toString(36).slice(2)}`,
            providerJobId: h.id ? String(h.id) : undefined,
            title: titleText,
            company: h.company_name || null,
            location: h.location || h.locality || "India",
            description: null,
            jobUrl,
            sourceProviders: ["indeed" as const],
            postedAt,
            salaryMin: null,
            salaryMax: null,
            salaryCurrency: null,
            employmentType: null,
            remote,
            fetchedAt: new Date().toISOString(),
            verification: "unverified" as const,
          };
        })
        .filter((job) => isValidHttpUrl(job.jobUrl));

      return {
        provider: this.providerId,
        status: canonicalJobs.length > 0 ? "success" : "empty",
        jobs: canonicalJobs,
        elapsedMs,
        quotaRemaining,
        quotaLimit,
        nextResetAt,
        appliedFilters,
        unsupportedFilters,
      };
    } catch (err: unknown) {
      const elapsedMs = Date.now() - start;
      const errName = err instanceof Error ? err.name : "";
      const isTimeout = errName === "AbortError" || signal?.aborted;
      return {
        provider: this.providerId,
        status: isTimeout ? "timeout" : "error",
        jobs: [],
        elapsedMs,
        errorCode: isTimeout ? "TIMEOUT" : "FETCH_EXCEPTION",
        appliedFilters,
        unsupportedFilters,
      };
    }
  }
}

