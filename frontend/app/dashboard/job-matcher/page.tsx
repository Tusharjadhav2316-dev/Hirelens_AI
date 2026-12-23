"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useResume } from "@/contexts/ResumeContext";
import { useAuth } from "@/contexts/AuthContext";
import { formatResumeToText } from "@/lib/jdMatcher";
import {
  filterJobListings,
  mapCanonicalJobToListing,
  mapFiltersToSearchRequest,
} from "@/lib/jobs/uiMapper";
import type { JobSearchApiResponse, PublicProviderStatus } from "@/lib/jobs/types";
import JDMatcherPanel from "@/components/resume-builder/JDMatcherPanel";
import JobSearchHeader from "@/components/job-search/JobSearchHeader";
import SearchBar from "@/components/job-search/SearchBar";
import FilterChipsRow from "@/components/job-search/FilterChipsRow";
import JobCard from "@/components/job-search/JobCard";
import SavedJobsCard from "@/components/job-search/SavedJobsCard";
import ApplicationTrackerCard from "@/components/job-search/ApplicationTrackerCard";
import AIMatchingPromoCard from "@/components/job-search/AIMatchingPromoCard";
import TrackApplicationsDrawer from "@/components/job-search/TrackApplicationsDrawer";
import {
  JobListing,
  JobFilterState,
  ApplicationRecord,
  ApplicationStatus,
  SortOption,
} from "@/components/job-search/JobTypes";
import {
  Sparkles,
  Briefcase,
  ArrowUpDown,
  SearchX,
  AlertTriangle,
  RefreshCw,
  Info,
  Loader2,
  Search,
} from "lucide-react";
import { toast } from "sonner";

const INITIAL_FILTERS: JobFilterState = {
  searchQuery: "",
  location: "",
  jobType: "All Types",
  experience: "Any",
  salary: "Any",
  remote: "Any",
  companyType: "Any",
  datePosted: "Any",
  sortBy: "relevance",
  allowNearbyCities: false,
};

const QUICK_SEARCH_PRESETS = [
  { label: "Software Developer · Pune", query: "Software Developer", location: "Pune" },
  { label: "React Developer · Pune", query: "React Developer", location: "Pune" },
  { label: "Python Developer · Pune", query: "Python Developer", location: "Pune" },
  { label: "Entry-level Full Stack · India", query: "Entry-level Full Stack Developer", location: "India" },
];

const SAVED_JOBS_STORAGE_KEY = "hirelens_saved_job_items";
const TRACKED_APPS_STORAGE_KEY = "hirelens_tracked_applications";
const LAST_SEARCH_STORAGE_KEY = "hirelens_last_job_search";

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  jsearch: "JSearch",
  indeed: "Indeed",
  glassdoor: "Glassdoor",
};

const PROVIDER_STATUS_LABELS: Record<string, string> = {
  error: "temporarily unavailable",
  timeout: "timed out",
  rate_limited: "rate limited",
  quota_exhausted: "monthly quota reached",
  not_configured: "not configured",
  terms_disabled: "disabled by policy",
};

export default function JobMatcherPage() {
  const { resume } = useResume();
  const { user } = useAuth();

  // Active Tab: "listings" | "ai-matched"
  const [activeTab, setActiveTab] = useState<"listings" | "ai-matched">("listings");

  // Filters State
  const [filters, setFilters] = useState<JobFilterState>(INITIAL_FILTERS);

  // Live Search State (NO demo fallback)
  const [listings, setListings] = useState<JobListing[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [overallStatus, setOverallStatus] = useState<JobSearchApiResponse["overallStatus"] | null>(null);
  const [providerStatuses, setProviderStatuses] = useState<PublicProviderStatus[]>([]);
  const [searchLatencyMs, setSearchLatencyMs] = useState<number | null>(null);
  const [includeUnspecified, setIncludeUnspecified] = useState(false);
  const activeAbortRef = useRef<AbortController | null>(null);

  // Saved Jobs State (persisted snapshots in localStorage)
  const [savedJobs, setSavedJobs] = useState<JobListing[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem(SAVED_JOBS_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          return Array.isArray(parsed) ? parsed : [];
        }
      } catch {
        return [];
      }
    }
    return [];
  });

  // Track Applications State (persisted to localStorage)
  const [applications, setApplications] = useState<ApplicationRecord[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem(TRACKED_APPS_STORAGE_KEY);
        return saved ? JSON.parse(saved) : [];
      } catch {
        return [];
      }
    }
    return [];
  });

  const [isTrackerOpen, setIsTrackerOpen] = useState(false);

  // Sync saved jobs & applications to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(SAVED_JOBS_STORAGE_KEY, JSON.stringify(savedJobs));
    } catch (e) {
      console.error(e);
    }
  }, [savedJobs]);

  useEffect(() => {
    try {
      localStorage.setItem(TRACKED_APPS_STORAGE_KEY, JSON.stringify(applications));
    } catch (e) {
      console.error(e);
    }
  }, [applications]);

  // Restore last search results from sessionStorage on mobile/tab reload
  useEffect(() => {
    try {
      const cachedSearch = sessionStorage.getItem(LAST_SEARCH_STORAGE_KEY);
      if (cachedSearch) {
        const parsed = JSON.parse(cachedSearch);
        if (parsed && Array.isArray(parsed.listings)) {
          setListings(parsed.listings);
          setHasSearched(Boolean(parsed.hasSearched));
          setOverallStatus(parsed.overallStatus ?? null);
          setProviderStatuses(Array.isArray(parsed.providerStatuses) ? parsed.providerStatuses : []);
          setSearchLatencyMs(typeof parsed.searchLatencyMs === "number" ? parsed.searchLatencyMs : null);
          if (parsed.filters) {
            setFilters((prev) => ({ ...prev, ...parsed.filters }));
          }
        }
      }
    } catch {
      // Ignore malformed session cache
    }
  }, []);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  const savedJobIds = useMemo(() => savedJobs.map((j) => j.id), [savedJobs]);

  const applicationStatusByJobId = useMemo(() => {
    const map = new Map<string, ApplicationStatus>();
    for (const app of applications) {
      map.set(app.jobId, app.status);
    }
    return map;
  }, [applications]);

  const executeLiveSearch = useCallback(
    async (overrideFilters?: JobFilterState) => {
      const targetFilters = overrideFilters ?? filters;
      if (!targetFilters.searchQuery.trim()) {
        toast.info("Enter a job title, skill, or role to search live listings");
        return;
      }

      if (!user) {
        setHasSearched(true);
        setSearchError("Please sign in to run live multi-provider job searches.");
        setListings([]);
        setOverallStatus("failed");
        return;
      }

      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      setIsLoading(true);
      setHasSearched(true);
      setSearchError(null);

      try {
        const token = await user.getIdToken();
        const resumeSummary = resume ? formatResumeToText(resume) : undefined;
        const payload = mapFiltersToSearchRequest(targetFilters, resumeSummary);

        const res = await fetch("/api/jobs/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        const data = await res.json().catch(() => null);

        if (!res.ok) {
          const msg =
            data?.error ||
            (res.status === 429
              ? "Search rate limit reached. Please wait a moment and try again."
              : "Live job providers are temporarily unavailable. Please retry.");
          setSearchError(msg);
          setListings([]);
          setOverallStatus("failed");
          setProviderStatuses(Array.isArray(data?.providerStatus) ? data.providerStatus : []);
          return;
        }

        const apiRes = data as JobSearchApiResponse;
        const mappedListings = (apiRes.jobs || []).map(mapCanonicalJobToListing);
        setListings(mappedListings);
        setOverallStatus(apiRes.overallStatus);
        setProviderStatuses(apiRes.providerStatus || []);
        setSearchLatencyMs(apiRes.elapsedMs ?? null);
        try {
          sessionStorage.setItem(
            LAST_SEARCH_STORAGE_KEY,
            JSON.stringify({
              listings: mappedListings,
              hasSearched: true,
              overallStatus: apiRes.overallStatus,
              providerStatuses: apiRes.providerStatus || [],
              searchLatencyMs: apiRes.elapsedMs ?? null,
              filters: targetFilters,
            })
          );
        } catch {
          // Ignore storage quota errors
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setSearchError("Network error while fetching live jobs. Please check your connection and retry.");
        setListings([]);
        setOverallStatus("failed");
      } finally {
        if (activeAbortRef.current === controller) {
          setIsLoading(false);
        }
      }
    },
    [filters, resume, user]
  );

  // Filter Updates
  const handleFilterChange = (updates: Partial<JobFilterState>) => {
    setFilters((prev) => ({ ...prev, ...updates }));
  };

  const handleClearFilters = () => {
    setFilters(INITIAL_FILTERS);
    setIncludeUnspecified(false);
    setListings([]);
    setHasSearched(false);
    setSearchError(null);
    setOverallStatus(null);
    setProviderStatuses([]);
    try {
      sessionStorage.removeItem(LAST_SEARCH_STORAGE_KEY);
    } catch {
      // Ignore
    }
    toast.info("Filters cleared");
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.jobType !== "All Types") count++;
    if (filters.experience !== "Any") count++;
    if (filters.salary !== "Any") count++;
    if (filters.remote !== "Any") count++;
    if (filters.companyType !== "Any") count++;
    if (filters.datePosted !== "Any") count++;
    if (filters.allowNearbyCities) count++;
    return count;
  }, [filters]);

  // Saved Jobs Toggle (persists full listing snapshot)
  const handleToggleSave = (jobId: string) => {
    setSavedJobs((prev) => {
      const exists = prev.some((j) => j.id === jobId);
      if (exists) {
        toast.info("Job removed from saved list");
        return prev.filter((j) => j.id !== jobId);
      }
      const target = listings.find((j) => j.id === jobId);
      if (!target) return prev;
      toast.success("Job saved to your bookmarks");
      return [target, ...prev];
    });
  };

  // External Apply Handler: records "Link Opened", NEVER "Applied" without confirmation
  const handleApplyClick = (job: JobListing) => {
    const existing = applications.find((a) => a.jobId === job.id);
    if (!existing) {
      const newApp: ApplicationRecord = {
        id: `app-${Date.now()}`,
        jobId: job.id,
        jobTitle: job.title,
        company: job.company,
        location: job.location,
        salary: job.salaryRange,
        status: "Link Opened",
        appliedDate: new Date().toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
        lastUpdated: new Date().toISOString(),
      };
      setApplications((prev) => [newApp, ...prev]);
      toast.info(`Opened job link for ${job.title} — marked as "Link Opened". Click "Mark Applied" once submitted.`);
    } else {
      toast.info(`Opened job link for ${job.title} (current status: ${existing.status})`);
    }
  };

  // Explicit User Confirmation for "Applied"
  const handleConfirmApplied = (job: JobListing) => {
    const nowIso = new Date().toISOString();
    setApplications((prev) => {
      const existing = prev.find((a) => a.jobId === job.id);
      if (existing) {
        return prev.map((a) =>
          a.jobId === job.id ? { ...a, status: "Applied", lastUpdated: nowIso } : a
        );
      }
      return [
        {
          id: `app-${Date.now()}`,
          jobId: job.id,
          jobTitle: job.title,
          company: job.company,
          location: job.location,
          salary: job.salaryRange,
          status: "Applied",
          appliedDate: new Date().toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          lastUpdated: nowIso,
        },
        ...prev,
      ];
    });
    toast.success(`Application confirmed as Applied for ${job.title}`);
  };

  // Application CRUD handlers
  const handleAddApplication = (appData: Omit<ApplicationRecord, "id" | "lastUpdated">) => {
    const newApp: ApplicationRecord = {
      ...appData,
      id: `app-${Date.now()}`,
      lastUpdated: new Date().toISOString(),
    };
    setApplications((prev) => [newApp, ...prev]);
    toast.success("Application added to tracker");
  };

  const handleUpdateStatus = (id: string, newStatus: ApplicationStatus) => {
    setApplications((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: newStatus, lastUpdated: new Date().toISOString() } : a))
    );
    toast.success(`Status updated to ${newStatus}`);
  };

  const handleDeleteApplication = (id: string) => {
    setApplications((prev) => prev.filter((a) => a.id !== id));
    toast.info("Application removed");
  };

  // Live filter + sort pipeline across all 6 filter chips
  const filterResult = useMemo(
    () => filterJobListings(listings, filters, includeUnspecified),
    [listings, filters, includeUnspecified]
  );

  const sortedJobs = useMemo(() => {
    return [...filterResult.filtered].sort((a, b) => {
      if (filters.sortBy === "match") {
        const ma = a.matchScore ?? -1;
        const mb = b.matchScore ?? -1;
        if (mb !== ma) return mb - ma;
      }
      if (filters.sortBy === "date") {
        const da = a.postedAtRaw ? Date.parse(a.postedAtRaw) || 0 : 0;
        const db = b.postedAtRaw ? Date.parse(b.postedAtRaw) || 0 : 0;
        if (db !== da) return db - da;
      }
      return (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0);
    });
  }, [filterResult.filtered, filters.sortBy]);

  const partialProvidersSummary = useMemo(() => {
    if (overallStatus !== "partial" || providerStatuses.length === 0) return null;
    const succeeded = providerStatuses
      .filter((p) => p.status === "success")
      .map((p) => PROVIDER_DISPLAY_NAMES[p.provider] || p.provider);
    const failed = providerStatuses
      .filter((p) => p.status !== "success" && p.status !== "empty")
      .map(
        (p) =>
          `${PROVIDER_DISPLAY_NAMES[p.provider] || p.provider} (${PROVIDER_STATUS_LABELS[p.status] || p.status.replace("_", " ")})`
      );
    if (failed.length === 0) return null;
    return `Partial results: returned listings from ${succeeded.join(", ") || "available sources"}; unavailable from ${failed.join(", ")}.`;
  }, [overallStatus, providerStatuses]);

  return (
    <div className="w-full max-w-7xl mx-auto px-3 py-3.5 sm:px-0 sm:py-0 space-y-4 sm:space-y-6 pb-10">
      {/* 1. Page Header matching Sprint 11 design */}
      <JobSearchHeader
        onTrackApplicationsClick={() => setIsTrackerOpen(true)}
        applicationsCount={applications.length}
      />

      {/* 2. Search Bar */}
      <SearchBar
        filters={filters}
        onFilterChange={handleFilterChange}
        onSearchSubmit={() => {
          if (activeTab !== "listings") setActiveTab("listings");
          void executeLiveSearch();
        }}
      />

      {/* 3. Filter Chips Row */}
      <FilterChipsRow
        filters={filters}
        onFilterChange={handleFilterChange}
        onClearFilters={handleClearFilters}
        activeFilterCount={activeFilterCount}
      />

      {/* Active Live Filter Summary Bar */}
      {hasSearched && !isLoading && filterResult.activeFilterLabels.length > 0 && (
        <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 flex flex-wrap items-center justify-between gap-2.5 text-xs text-indigo-800 dark:text-indigo-200">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span>
              Showing <strong>{sortedJobs.length}</strong> of <strong>{filterResult.totalCount}</strong> live jobs matching{" "}
              <span className="font-semibold">{filterResult.activeFilterLabels.join(" • ")}</span>
              {filterResult.excludedMissingCount > 0 && !includeUnspecified
                ? ` (${filterResult.excludedMissingCount} omitted without provider metadata)`
                : ""}
            </span>
          </div>
          {(filterResult.excludedMissingCount > 0 || includeUnspecified) && (
            <button
              type="button"
              onClick={() => setIncludeUnspecified((prev) => !prev)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition cursor-pointer"
            >
              {includeUnspecified ? "Strict filter only" : "Include listings missing details"}
            </button>
          )}
        </div>
      )}

      {/* 4. Main Tabs & Sort Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800 pb-3">
        {/* Tabs */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab("listings")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition cursor-pointer ${
              activeTab === "listings"
                ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/80 shadow-2xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Briefcase className="w-4 h-4 text-indigo-500 shrink-0" />
            <span>Job Listings</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {sortedJobs.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("ai-matched")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition cursor-pointer ${
              activeTab === "ai-matched"
                ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/80 shadow-2xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
            <span>AI Matched Jobs</span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-600 text-white">
              New
            </span>
          </button>
        </div>

        {/* Nearby Cities Toggle + Sort Control */}
        {activeTab === "listings" && (
          <div className="flex flex-wrap items-center gap-4 self-end sm:self-center">
            <label htmlFor="include-nearby-cities" className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                id="include-nearby-cities"
                name="allowNearbyCities"
                type="checkbox"
                checked={Boolean(filters.allowNearbyCities)}
                onChange={(e) => handleFilterChange({ allowNearbyCities: e.target.checked })}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Include nearby cities</span>
            </label>

            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <label htmlFor="job-sort-by">Sort by:</label>
              <select
                id="job-sort-by"
                name="sortBy"
                value={filters.sortBy}
                onChange={(e) => handleFilterChange({ sortBy: e.target.value as SortOption })}
                className="bg-transparent text-slate-900 dark:text-white font-bold border-none focus:outline-none cursor-pointer"
              >
                <option value="relevance" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                  Relevance
                </option>
                <option value="match" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                  Highest Match %
                </option>
                <option value="date" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                  Date Posted
                </option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* 5. Main Workspace */}
      {activeTab === "listings" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Live Job Cards List (8 Cols) */}
          <div className="lg:col-span-8 space-y-4">
            {/* Partial Results Banner */}
            {!isLoading && partialProvidersSummary && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <p className="font-semibold">{partialProvidersSummary}</p>
                    {searchLatencyMs !== null && (
                      <p className="text-[11px] opacity-80 mt-0.5">
                        Completed in {(searchLatencyMs / 1000).toFixed(2)}s
                      </p>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => void executeLiveSearch()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Loading State */}
            {isLoading ? (
              <div className="p-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <Loader2 className="w-8 h-8 text-indigo-600 dark:text-indigo-400 animate-spin mx-auto" />
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                  Searching live job providers...
                </h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Querying JSearch, Indeed, and Glassdoor concurrently and ranking matches for your criteria.
                </p>
              </div>
            ) : searchError ? (
              /* Error State (No demo fallback!) */
              <div className="p-10 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 text-center space-y-3">
                <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                  Unable to load live job listings
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  {searchError}
                </p>
                <button
                  onClick={() => void executeLiveSearch()}
                  className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition shadow-sm cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Search</span>
                </button>
              </div>
            ) : !hasSearched ? (
              /* Ready-to-Search Initial State */
              <div className="p-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-4">
                <Search className="w-10 h-10 text-indigo-500 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                    Search real-time openings across JSearch, Indeed &amp; Glassdoor
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Enter a role and city above, or launch one of these quick searches to fetch live, deduplicated job listings.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {QUICK_SEARCH_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      onClick={() => {
                        const next = {
                          ...filters,
                          searchQuery: preset.query,
                          location: preset.location,
                        };
                        setFilters(next);
                        void executeLiveSearch(next);
                      }}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/80 transition cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : sortedJobs.length === 0 ? (
              /* Empty State */
              <div className="p-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <SearchX className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                  {listings.length > 0
                    ? "No fetched listings match the selected filters"
                    : "No jobs found matching criteria"}
                </h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  {listings.length > 0 && filterResult.excludedMissingCount > 0
                    ? `${filterResult.excludedMissingCount} live listings omitted details for the active filter. You can include them or reset filters.`
                    : "Try broadening your keywords, enabling nearby cities, or clearing active filters."}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {listings.length > 0 && filterResult.excludedMissingCount > 0 && !includeUnspecified && (
                    <button
                      onClick={() => setIncludeUnspecified(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition shadow-sm cursor-pointer"
                    >
                      Include Listings Missing Details ({filterResult.excludedMissingCount})
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (listings.length > 0) {
                        setFilters((prev) => ({
                          ...INITIAL_FILTERS,
                          searchQuery: prev.searchQuery,
                          location: prev.location,
                        }));
                        setIncludeUnspecified(false);
                      } else {
                        handleClearFilters();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition cursor-pointer"
                  >
                    {listings.length > 0 ? "Reset Filter Chips" : "Clear All Filters"}
                  </button>
                  <button
                    onClick={() => void executeLiveSearch()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Re-run Live Search</span>
                  </button>
                </div>
              </div>
            ) : (
              sortedJobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  isSaved={savedJobIds.includes(job.id)}
                  onToggleSave={handleToggleSave}
                  onApplyClick={handleApplyClick}
                  applicationStatus={applicationStatusByJobId.get(job.id)}
                  onConfirmApplied={handleConfirmApplied}
                />
              ))
            )}
          </div>

          {/* Right Rail: Saved Jobs + Application Tracker + AI Matching Promo (4 Cols) */}
          <div className="lg:col-span-4 space-y-4">
            {/* 1. Saved Jobs Card */}
            <SavedJobsCard
              savedJobs={savedJobs}
              onRemoveSaved={handleToggleSave}
              onJobClick={(job) => {
                if (job.applyUrl) {
                  window.open(job.applyUrl, "_blank", "noopener,noreferrer");
                }
              }}
            />

            {/* 2. Application Tracker Card */}
            <ApplicationTrackerCard
              applications={applications}
              onOpenTrackerDrawer={() => setIsTrackerOpen(true)}
            />

            {/* 3. AI Job Matching Promo Card */}
            <AIMatchingPromoCard
              onActivateAIMatching={() => setActiveTab("ai-matched")}
            />
          </div>
        </div>
      ) : (
        /* AI Matched Jobs: Preserves JDMatcherPanel */
        <div className="space-y-6 animate-in fade-in duration-300">
          <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-indigo-900 dark:text-indigo-200">
                AI Target Role Alignment &amp; JD Matcher
              </h3>
              <p className="text-xs text-indigo-700 dark:text-indigo-300 mt-0.5">
                Paste any target job description below to calculate exact ATS keyword alignment against your active resume and receive deep AI tailoring insights.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <JDMatcherPanel resume={resume} />
          </div>
        </div>
      )}

      {/* Slide-over Application Tracker Drawer */}
      <TrackApplicationsDrawer
        isOpen={isTrackerOpen}
        onClose={() => setIsTrackerOpen(false)}
        applications={applications}
        onAddApplication={handleAddApplication}
        onUpdateStatus={handleUpdateStatus}
        onDeleteApplication={handleDeleteApplication}
      />
    </div>
  );
}
