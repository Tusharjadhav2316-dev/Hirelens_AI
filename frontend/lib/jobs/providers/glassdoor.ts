/**
 * Glassdoor Real-Time Provider Adapter (glassdoor-real-time.p.rapidapi.com)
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
import { isValidHttpUrl, sanitizeJobDescription } from "../dedupe";

interface RawGlassdoorAttribute {
  key?: string;
  value?: string;
}

interface RawGlassdoorListing {
  jobview?: {
    job?: {
      listingId?: string | number;
      jobTitleText?: string;
    };
    header?: {
      adOrderId?: string | number;
      normalizedJobTitle?: string;
      employerNameFromSearch?: string;
      employer?: { name?: string };
      locationName?: string;
      jobViewUrl?: string;
      ageInDays?: number;
      payCurrency?: string;
      payPeriodAdjustedPay?: { p10?: number; p90?: number };
      indeedJobAttribute?: {
        extractedJobAttributes?: RawGlassdoorAttribute[];
      };
    };
  };
}

export class GlassdoorAdapter implements JobProviderAdapter {
  readonly providerId: ProviderId = "glassdoor";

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
    // Glassdoor mandatory parameter is 'query'
    let queryText = request.keywords.trim();
    if (request.remote && !queryText.toLowerCase().includes("remote")) {
      queryText += " remote";
    }
    params.set("query", queryText);

    if (request.location && request.location.trim()) {
      params.set("location", request.location.trim());
      appliedFilters.push("location");
    } else {
      params.set("location", "India");
    }

    if (request.page && request.page > 1) {
      params.set("page", String(request.page));
      appliedFilters.push("page");
    }

    if (request.remote) appliedFilters.push("remote");
    if (request.employmentType) unsupportedFilters.push("employmentTypeFilter");
    if (request.experienceLevel) unsupportedFilters.push("experienceFilter");
    if (request.salaryMin != null || request.salaryMax != null) unsupportedFilters.push("salaryFilter");
    if (request.postedWithinDays) unsupportedFilters.push("postedDateFilter");

    const url = `https://${config.glassdoorHost}/jobs/search?${params.toString()}`;

    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          "x-rapidapi-key": config.apiKey,
          "x-rapidapi-host": config.glassdoorHost,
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

      const json = (await res.json()) as {
        status?: boolean;
        errors?: Record<string, unknown>;
        data?: { jobListings?: RawGlassdoorListing[] };
      };

      // Check if Glassdoor returned status: false
      if (json.status === false && json.errors) {
        return {
          provider: this.providerId,
          status: "error",
          jobs: [],
          elapsedMs,
          errorCode: "INVALID_PARAMETERS",
          appliedFilters,
          unsupportedFilters,
        };
      }

      const rawListings: RawGlassdoorListing[] = Array.isArray(json.data?.jobListings)
        ? json.data.jobListings
        : [];

      if (rawListings.length === 0) {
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

      const canonicalJobs: CanonicalJob[] = rawListings
        .filter((l) => l && l.jobview && Boolean(l.jobview.header?.jobViewUrl))
        .map((l) => {
          const jv = l.jobview || {};
          const h = jv.header || {};
          const j = jv.job || {};

          const rawUrl = (h.jobViewUrl || "").trim();
          const jobUrl = rawUrl.startsWith("http")
            ? rawUrl
            : `https://www.glassdoor.com${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`;

          const extractedSkills: string[] = Array.isArray(
            h.indeedJobAttribute?.extractedJobAttributes
          )
            ? h.indeedJobAttribute.extractedJobAttributes
                .map((attr) => attr.value)
                .filter((val): val is string => Boolean(val))
            : [];

          const title = j.jobTitleText || h.normalizedJobTitle || "Software Engineer";
          const company = h.employer?.name || h.employerNameFromSearch || null;
          const location = h.locationName || null;
          const mentionsRemote =
            Boolean(h.locationName?.toLowerCase().includes("remote")) ||
            title.toLowerCase().includes("remote");
          const remote: boolean | "unknown" = mentionsRemote ? true : "unknown";

          let salaryMin: number | null = null;
          let salaryMax: number | null = null;
          if (h.payPeriodAdjustedPay) {
            salaryMin = typeof h.payPeriodAdjustedPay.p10 === "number" ? Math.round(h.payPeriodAdjustedPay.p10) : null;
            salaryMax = typeof h.payPeriodAdjustedPay.p90 === "number" ? Math.round(h.payPeriodAdjustedPay.p90) : null;
          }

          const postedAt =
            typeof h.ageInDays === "number" ? `${h.ageInDays} days ago` : null;

          return {
            id: `glassdoor:${j.listingId || h.adOrderId || Math.random().toString(36).slice(2)}`,
            providerJobId: j.listingId ? String(j.listingId) : (h.adOrderId ? String(h.adOrderId) : undefined),
            title,
            company,
            location,
            description:
              extractedSkills.length > 0
                ? sanitizeJobDescription(`Required skills: ${extractedSkills.join(", ")}`)
                : null,
            jobUrl,
            sourceProviders: ["glassdoor" as const],
            postedAt,
            salaryMin,
            salaryMax,
            salaryCurrency: h.payCurrency || null,
            employmentType: null,
            remote,
            skills: extractedSkills,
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

