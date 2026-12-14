/**
 * JSearch Provider Adapter (RapidAPI search-v2)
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

interface RawJSearchJob {
  job_id?: string | number;
  job_title?: string;
  title?: string;
  employer_name?: string;
  company?: string;
  job_publisher?: string;
  job_city?: string;
  job_state?: string;
  job_country?: string;
  job_location?: string;
  job_description?: string;
  job_apply_link?: string;
  job_posted_at_datetime_utc?: string;
  job_posted_at?: string;
  job_min_salary?: number | null;
  job_max_salary?: number | null;
  job_salary_currency?: string | null;
  job_employment_type?: string | null;
  job_employment_types?: string[];
  job_is_remote?: boolean;
}

export class JSearchAdapter implements JobProviderAdapter {
  readonly providerId: ProviderId = "jsearch";

  readonly capabilities: ProviderCapabilities = {
    keywordSearch: true,
    locationSearch: true,
    countryFilter: true,
    remoteFilter: true,
    employmentTypeFilter: true,
    experienceFilter: false,
    salaryFilter: false,
    postedDateFilter: true,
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

    // Construct query string
    let query = request.keywords.trim();
    if (request.location && request.location.trim()) {
      query += ` in ${request.location.trim()}`;
      appliedFilters.push("location");
    }

    const params = new URLSearchParams();
    params.set("query", query);
    params.set("country", request.countryCode || "in");
    params.set("num_pages", "1");

    if (request.page && request.page > 1) {
      params.set("page", String(request.page));
      appliedFilters.push("page");
    }

    if (request.remote) {
      params.set("remote_jobs_only", "true");
      appliedFilters.push("remote");
    }

    if (request.employmentType) {
      const typeMap: Record<string, string> = {
        full_time: "FULLTIME",
        part_time: "PARTTIME",
        contract: "CONTRACTOR",
        internship: "INTERN",
      };
      if (typeMap[request.employmentType]) {
        params.set("employment_types", typeMap[request.employmentType]);
        appliedFilters.push("employmentType");
      }
    }

    if (request.postedWithinDays) {
      let datePosted = "all";
      if (request.postedWithinDays <= 1) datePosted = "today";
      else if (request.postedWithinDays <= 3) datePosted = "3days";
      else if (request.postedWithinDays <= 7) datePosted = "week";
      else datePosted = "month";
      params.set("date_posted", datePosted);
      appliedFilters.push("datePosted");
    }

    if (request.experienceLevel) {
      unsupportedFilters.push("experienceFilter");
    }
    if (request.salaryMin != null || request.salaryMax != null) {
      unsupportedFilters.push("salaryFilter");
    }

    const url = `https://${config.jsearchHost}/search-v2?${params.toString()}`;

    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          "x-rapidapi-key": config.apiKey,
          "x-rapidapi-host": config.jsearchHost,
        },
        signal,
      });

      const elapsedMs = Date.now() - start;

      if (res.status === 429) {
        return {
          provider: this.providerId,
          status: "rate_limited",
          jobs: [],
          elapsedMs,
          errorCode: "PROVIDER_RATE_LIMITED",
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

      const json = (await res.json()) as { data?: { jobs?: RawJSearchJob[] } };
      const rawJobs: RawJSearchJob[] = Array.isArray(json.data?.jobs) ? json.data.jobs : [];

      if (rawJobs.length === 0) {
        return {
          provider: this.providerId,
          status: "empty",
          jobs: [],
          elapsedMs,
          appliedFilters,
          unsupportedFilters,
        };
      }

      const canonicalJobs: CanonicalJob[] = rawJobs
        .filter((j) => j && (j.job_title || j.title) && isValidHttpUrl(j.job_apply_link))
        .map((j) => {
          const title = j.job_title || j.title || "Software Engineer";
          const company = j.employer_name || j.company || null;
          const locationParts = [j.job_city, j.job_state].filter(Boolean);
          const location =
            locationParts.length > 0
              ? locationParts.join(", ")
              : j.job_country || j.job_location || null;

          return {
            id: `jsearch:${j.job_id || Math.random().toString(36).slice(2)}`,
            providerJobId: j.job_id ? String(j.job_id) : undefined,
            title,
            company,
            location,
            description: sanitizeJobDescription(j.job_description),
            jobUrl: (j.job_apply_link || "").trim(),
            sourceProviders: ["jsearch"],
            publisher: j.job_publisher || null,
            postedAt: j.job_posted_at_datetime_utc || j.job_posted_at || null,
            salaryMin: typeof j.job_min_salary === "number" ? j.job_min_salary : null,
            salaryMax: typeof j.job_max_salary === "number" ? j.job_max_salary : null,
            salaryCurrency: j.job_salary_currency || null,
            employmentType:
              j.job_employment_type ||
              (Array.isArray(j.job_employment_types) && j.job_employment_types.length > 0
                ? j.job_employment_types[0]
                : null),
            remote: typeof j.job_is_remote === "boolean" ? j.job_is_remote : "unknown",
            fetchedAt: new Date().toISOString(),
            verification: "unverified",
          };
        });

      return {
        provider: this.providerId,
        status: canonicalJobs.length > 0 ? "success" : "empty",
        jobs: canonicalJobs,
        elapsedMs,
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

