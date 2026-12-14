/**
 * Terms-Aware Job Search Cache
 * Sprint 12 - Workstream A (Day 6)
 *
 * Enforces per-provider caching rules based on Day 2 terms review:
 * - Fresh window: 6 hours (conserves developer quota without serving stale inventory)
 * - Emergency stale fallback window: 24 hours (only used when live upstream fails)
 * - Disabled providers never write or read cache
 */

import crypto from "node:crypto";
import {
  CachedProviderEntry,
  NormalizedJobSearchRequest,
  ProviderCachePolicy,
  ProviderId,
} from "./types";
import { getAdminDb } from "../firebaseAdmin";

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const MAX_MEMORY_CACHE_ENTRIES = 250;

export const DEFAULT_CACHE_POLICIES: Record<ProviderId, ProviderCachePolicy> = {
  jsearch: {
    enabled: true,
    freshTtlMs: SIX_HOURS_MS,
    staleTtlMs: TWENTY_FOUR_HOURS_MS,
    reason: "Day 2 terms review permits short-lived 6h response caching to conserve quota (no permanent bulk storage).",
  },
  indeed: {
    enabled: true,
    freshTtlMs: SIX_HOURS_MS,
    staleTtlMs: TWENTY_FOUR_HOURS_MS,
    reason: "Day 2 compliance rule permits 6h fresh / 24h emergency stale cache for quota conservation (25/mo Basic cap).",
  },
  glassdoor: {
    enabled: true,
    freshTtlMs: SIX_HOURS_MS,
    staleTtlMs: TWENTY_FOUR_HOURS_MS,
    reason: "Day 2 compliance rule permits 6h fresh / 24h emergency stale cache with explicit Glassdoor attribution.",
  },
};

export interface JobCacheStore {
  get(key: string): Promise<CachedProviderEntry | null>;
  set(key: string, entry: CachedProviderEntry): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Bounded In-Memory LRU-like Cache Store
 */
export class InMemoryCacheStore implements JobCacheStore {
  private store = new Map<string, CachedProviderEntry>();

  async get(key: string): Promise<CachedProviderEntry | null> {
    const item = this.store.get(key);
    if (!item) return null;
    if (Date.now() > item.staleUntil) {
      this.store.delete(key);
      return null;
    }
    return item;
  }

  async set(key: string, entry: CachedProviderEntry): Promise<void> {
    if (this.store.size >= MAX_MEMORY_CACHE_ENTRIES && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, entry);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}

/**
 * Firestore Cache Store (`jobSearchCache/{cacheKey}`)
 * Falls back gracefully to in-memory cache if Firestore is unavailable.
 */
export class FirestoreCacheStore implements JobCacheStore {
  private fallback = new InMemoryCacheStore();

  async get(key: string): Promise<CachedProviderEntry | null> {
    const memHit = await this.fallback.get(key);
    if (memHit) return memHit;

    try {
      const db = getAdminDb();
      const snap = await db.doc(`jobSearchCache/${key}`).get();
      if (!snap.exists) return null;
      const data = snap.data() as CachedProviderEntry | undefined;
      if (!data || Date.now() > data.staleUntil) {
        return null;
      }
      await this.fallback.set(key, data);
      return data;
    } catch {
      return null;
    }
  }

  async set(key: string, entry: CachedProviderEntry): Promise<void> {
    await this.fallback.set(key, entry);
    try {
      const db = getAdminDb();
      await db.doc(`jobSearchCache/${key}`).set(entry);
    } catch {
      // Non-fatal: in-memory cache still holds entry
    }
  }

  async clear(): Promise<void> {
    await this.fallback.clear();
  }
}

function hasFirebaseAdminCredentials(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() &&
      process.env.FIREBASE_CLIENT_EMAIL?.trim() &&
      process.env.FIREBASE_PRIVATE_KEY?.trim()
  );
}

export function buildJobCacheKey(
  provider: ProviderId,
  request: NormalizedJobSearchRequest
): string {
  const canonical = {
    provider,
    keywords: request.keywords.trim().toLowerCase(),
    location: (request.location || "").trim().toLowerCase(),
    countryCode: (request.countryCode || "in").trim().toLowerCase(),
    remote: Boolean(request.remote),
    employmentType: (request.employmentType || "").trim().toLowerCase(),
    experienceLevel: (request.experienceLevel || "").trim().toLowerCase(),
    postedWithinDays: request.postedWithinDays ?? null,
    page: request.page ?? 1,
  };
  const hash = crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex").slice(0, 24);
  return `${provider}_${hash}`;
}

export class JobSearchCache {
  private static policies: Record<ProviderId, ProviderCachePolicy> = {
    jsearch: { ...DEFAULT_CACHE_POLICIES.jsearch },
    indeed: { ...DEFAULT_CACHE_POLICIES.indeed },
    glassdoor: { ...DEFAULT_CACHE_POLICIES.glassdoor },
  };

  private static store: JobCacheStore = hasFirebaseAdminCredentials()
    ? new FirestoreCacheStore()
    : new InMemoryCacheStore();

  private static metrics: Record<
    ProviderId,
    { cacheHits: number; cacheMisses: number; staleFallbacks: number }
  > = {
    jsearch: { cacheHits: 0, cacheMisses: 0, staleFallbacks: 0 },
    indeed: { cacheHits: 0, cacheMisses: 0, staleFallbacks: 0 },
    glassdoor: { cacheHits: 0, cacheMisses: 0, staleFallbacks: 0 },
  };

  static setStore(store: JobCacheStore): void {
    this.store = store;
  }

  static enableInMemoryStore(): void {
    this.store = new InMemoryCacheStore();
  }

  static setPolicy(provider: ProviderId, policy: Partial<ProviderCachePolicy>): void {
    this.policies[provider] = {
      ...this.policies[provider],
      ...policy,
    };
  }

  static getPolicy(provider: ProviderId): Readonly<ProviderCachePolicy> {
    return { ...this.policies[provider] };
  }

  static isCachingPermitted(provider: ProviderId): boolean {
    return Boolean(this.policies[provider]?.enabled);
  }

  static async getFresh(
    provider: ProviderId,
    request: NormalizedJobSearchRequest,
    now: number = Date.now()
  ): Promise<CachedProviderEntry | null> {
    if (!this.isCachingPermitted(provider)) {
      return null;
    }

    const key = buildJobCacheKey(provider, request);
    const entry = await this.store.get(key);
    if (entry && now <= entry.freshUntil) {
      this.metrics[provider].cacheHits++;
      return entry;
    }
    this.metrics[provider].cacheMisses++;
    return null;
  }

  static async getStale(
    provider: ProviderId,
    request: NormalizedJobSearchRequest,
    now: number = Date.now()
  ): Promise<CachedProviderEntry | null> {
    if (!this.isCachingPermitted(provider)) {
      return null;
    }

    const key = buildJobCacheKey(provider, request);
    const entry = await this.store.get(key);
    if (entry && now <= entry.staleUntil) {
      this.metrics[provider].staleFallbacks++;
      return entry;
    }
    return null;
  }

  static async set(
    provider: ProviderId,
    request: NormalizedJobSearchRequest,
    payload: {
      jobs: CachedProviderEntry["jobs"];
      appliedFilters: string[];
      unsupportedFilters: string[];
    },
    now: number = Date.now()
  ): Promise<void> {
    const policy = this.policies[provider];
    if (!policy?.enabled || policy.freshTtlMs <= 0) {
      return;
    }

    const key = buildJobCacheKey(provider, request);
    const entry: CachedProviderEntry = {
      cacheKey: key,
      provider,
      jobs: payload.jobs,
      appliedFilters: payload.appliedFilters,
      unsupportedFilters: payload.unsupportedFilters,
      cachedAt: now,
      freshUntil: now + policy.freshTtlMs,
      staleUntil: now + Math.max(policy.freshTtlMs, policy.staleTtlMs),
    };
    await this.store.set(key, entry);
  }

  static getMetrics(provider: ProviderId): {
    cacheHits: number;
    cacheMisses: number;
    staleFallbacks: number;
  } {
    return { ...this.metrics[provider] };
  }

  static async resetAll(): Promise<void> {
    this.policies = {
      jsearch: { ...DEFAULT_CACHE_POLICIES.jsearch },
      indeed: { ...DEFAULT_CACHE_POLICIES.indeed },
      glassdoor: { ...DEFAULT_CACHE_POLICIES.glassdoor },
    };
    this.metrics = {
      jsearch: { cacheHits: 0, cacheMisses: 0, staleFallbacks: 0 },
      indeed: { cacheHits: 0, cacheMisses: 0, staleFallbacks: 0 },
      glassdoor: { cacheHits: 0, cacheMisses: 0, staleFallbacks: 0 },
    };
    await this.store.clear();
  }
}
