/**
 * Per-Provider Quota Manager, Header Reconciliation & Circuit Breaker
 * Sprint 12 - Workstream A (Day 6)
 *
 * Enforces verified conservative monthly budgets independently per provider:
 * - JSearch:   200/mo plan -> 175/mo internal budget (no upstream headers; internal ledger authoritative)
 * - Indeed12:   25/mo plan ->  20/mo internal budget (reconciled conservatively with RapidAPI headers)
 * - Glassdoor: 200/mo plan -> 180/mo internal budget (reconciled conservatively with RapidAPI headers)
 */

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "../firebaseAdmin";
import { sanitizeLogString } from "./config";
import { JobSearchCache } from "./cache";
import {
  AdminQuotaTelemetry,
  CircuitState,
  ProviderBudgetConfig,
  ProviderId,
  ProviderQuotaSnapshot,
} from "./types";

const ALL_PROVIDERS: ProviderId[] = ["jsearch", "indeed", "glassdoor"];
const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_CIRCUIT_COOLDOWN_MS = 60_000;

export const VERIFIED_PROVIDER_BUDGETS: Record<ProviderId, ProviderBudgetConfig> = {
  jsearch: {
    provider: "jsearch",
    verifiedPlanLimit: 200,
    internalMonthlyBudget: 175,
    supportsRateLimitHeaders: false,
    lowQuotaRetryThreshold: 15,
  },
  indeed: {
    provider: "indeed",
    verifiedPlanLimit: 25,
    internalMonthlyBudget: 20,
    supportsRateLimitHeaders: true,
    lowQuotaRetryThreshold: 5,
  },
  glassdoor: {
    provider: "glassdoor",
    verifiedPlanLimit: 200,
    internalMonthlyBudget: 180,
    supportsRateLimitHeaders: true,
    lowQuotaRetryThreshold: 15,
  },
};

export function getCurrentMonthKey(now: number = Date.now()): string {
  const d = new Date(now);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function resolveBudgetForProvider(provider: ProviderId): number {
  const cfg = VERIFIED_PROVIDER_BUDGETS[provider];
  const envMap: Record<ProviderId, string | undefined> = {
    jsearch: process.env.JOB_QUOTA_BUDGET_JSEARCH,
    indeed: process.env.JOB_QUOTA_BUDGET_INDEED,
    glassdoor: process.env.JOB_QUOTA_BUDGET_GLASSDOOR,
  };
  const raw = envMap[provider]?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.min(Math.floor(parsed), cfg.verifiedPlanLimit);
    }
  }
  return cfg.internalMonthlyBudget;
}

export interface QuotaStoreRecord {
  monthKey: string;
  used: number;
  upstreamLimit: number | null;
  upstreamRemaining: number | null;
  resetAt: string | null;
  manualExhausted: boolean;
}

export interface QuotaReservationResult {
  reserved: boolean;
  reason?: "quota_exhausted" | "circuit_open" | "probe_in_flight" | "ledger_unavailable";
  remaining: number;
  monthKey: string;
  isRecoveryProbe: boolean;
}

export interface QuotaLedgerStore {
  getRecord(provider: ProviderId, monthKey: string): Promise<QuotaStoreRecord>;
  reserveUnit(
    provider: ProviderId,
    monthKey: string,
    budget: number,
    planLimit: number
  ): Promise<{ reserved: boolean; remaining: number; record: QuotaStoreRecord }>;
  releaseUnit(provider: ProviderId, monthKey: string): Promise<void>;
  updateUpstreamHeaders(
    provider: ProviderId,
    monthKey: string,
    upstreamRemaining?: number,
    upstreamLimit?: number,
    resetAt?: string
  ): Promise<QuotaStoreRecord>;
  setManualExhausted(provider: ProviderId, monthKey: string, exhausted: boolean): Promise<void>;
  reset(): Promise<void>;
}

function computeEffectiveRemaining(
  record: QuotaStoreRecord,
  budget: number,
  planLimit: number
): number {
  if (record.manualExhausted) return 0;
  const internalRemaining = Math.max(0, budget - record.used);
  if (record.upstreamRemaining === null) {
    return internalRemaining;
  }
  // Preserve the safety buffer (planLimit - budget) below verified upstream limit
  const safetyBuffer = Math.max(0, planLimit - budget);
  const bufferedUpstreamRemaining = Math.max(0, record.upstreamRemaining - safetyBuffer);
  return Math.min(internalRemaining, bufferedUpstreamRemaining);
}

/**
 * Concurrency-safe In-Memory Quota Ledger Store
 * Uses single-threaded atomic check-and-increment before yielding.
 */
export class InMemoryQuotaLedgerStore implements QuotaLedgerStore {
  private records = new Map<string, QuotaStoreRecord>();

  private key(provider: ProviderId, monthKey: string): string {
    return `${provider}_${monthKey}`;
  }

  private getOrCreate(provider: ProviderId, monthKey: string): QuotaStoreRecord {
    const k = this.key(provider, monthKey);
    let rec = this.records.get(k);
    if (!rec) {
      rec = {
        monthKey,
        used: 0,
        upstreamLimit: null,
        upstreamRemaining: null,
        resetAt: null,
        manualExhausted: false,
      };
      this.records.set(k, rec);
    }
    return rec;
  }

  async getRecord(provider: ProviderId, monthKey: string): Promise<QuotaStoreRecord> {
    return { ...this.getOrCreate(provider, monthKey) };
  }

  async reserveUnit(
    provider: ProviderId,
    monthKey: string,
    budget: number,
    planLimit: number
  ): Promise<{ reserved: boolean; remaining: number; record: QuotaStoreRecord }> {
    const rec = this.getOrCreate(provider, monthKey);
    const effectiveRemaining = computeEffectiveRemaining(rec, budget, planLimit);
    if (effectiveRemaining <= 0) {
      return { reserved: false, remaining: 0, record: { ...rec } };
    }
    rec.used += 1;
    if (rec.upstreamRemaining !== null) {
      rec.upstreamRemaining = Math.max(0, rec.upstreamRemaining - 1);
    }
    const nextRemaining = computeEffectiveRemaining(rec, budget, planLimit);
    return { reserved: true, remaining: nextRemaining, record: { ...rec } };
  }

  async releaseUnit(provider: ProviderId, monthKey: string): Promise<void> {
    const rec = this.getOrCreate(provider, monthKey);
    if (rec.used > 0) {
      rec.used -= 1;
    }
  }

  async updateUpstreamHeaders(
    provider: ProviderId,
    monthKey: string,
    upstreamRemaining?: number,
    upstreamLimit?: number,
    resetAt?: string
  ): Promise<QuotaStoreRecord> {
    const rec = this.getOrCreate(provider, monthKey);
    if (typeof upstreamRemaining === "number" && !Number.isNaN(upstreamRemaining)) {
      rec.upstreamRemaining = Math.max(0, upstreamRemaining);
      if (upstreamRemaining <= 0) {
        rec.manualExhausted = true;
      }
    }
    if (typeof upstreamLimit === "number" && !Number.isNaN(upstreamLimit)) {
      rec.upstreamLimit = upstreamLimit;
    }
    if (resetAt !== undefined) {
      rec.resetAt = resetAt;
    }
    return { ...rec };
  }

  async setManualExhausted(provider: ProviderId, monthKey: string, exhausted: boolean): Promise<void> {
    const rec = this.getOrCreate(provider, monthKey);
    rec.manualExhausted = exhausted;
    if (!exhausted && rec.upstreamRemaining === 0) {
      rec.upstreamRemaining = null;
    }
  }

  async reset(): Promise<void> {
    this.records.clear();
  }
}

/**
 * Atomic Firestore Quota Ledger (`jobSearchQuota/{provider}_{yyyy_mm}`)
 * Fail-closed on Firestore transaction errors to protect RapidAPI billing caps.
 */
export class FirestoreQuotaLedgerStore implements QuotaLedgerStore {
  private cacheMirror = new InMemoryQuotaLedgerStore();

  private docPath(provider: ProviderId, monthKey: string): string {
    return `jobSearchQuota/${provider}_${monthKey.replace("-", "_")}`;
  }

  async getRecord(provider: ProviderId, monthKey: string): Promise<QuotaStoreRecord> {
    try {
      const db = getAdminDb();
      const snap = await db.doc(this.docPath(provider, monthKey)).get();
      if (!snap.exists) {
        return {
          monthKey,
          used: 0,
          upstreamLimit: null,
          upstreamRemaining: null,
          resetAt: null,
          manualExhausted: false,
        };
      }
      const d = snap.data() || {};
      return {
        monthKey,
        used: typeof d.used === "number" ? d.used : 0,
        upstreamLimit: typeof d.upstreamLimit === "number" ? d.upstreamLimit : null,
        upstreamRemaining: typeof d.upstreamRemaining === "number" ? d.upstreamRemaining : null,
        resetAt: typeof d.resetAt === "string" ? d.resetAt : null,
        manualExhausted: Boolean(d.manualExhausted),
      };
    } catch {
      return this.cacheMirror.getRecord(provider, monthKey);
    }
  }

  async reserveUnit(
    provider: ProviderId,
    monthKey: string,
    budget: number,
    planLimit: number
  ): Promise<{ reserved: boolean; remaining: number; record: QuotaStoreRecord }> {
    const db = getAdminDb();
    const docRef = db.doc(this.docPath(provider, monthKey));

    return db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const d = snap.exists ? snap.data() || {} : {};
      const rec: QuotaStoreRecord = {
        monthKey,
        used: typeof d.used === "number" ? d.used : 0,
        upstreamLimit: typeof d.upstreamLimit === "number" ? d.upstreamLimit : null,
        upstreamRemaining: typeof d.upstreamRemaining === "number" ? d.upstreamRemaining : null,
        resetAt: typeof d.resetAt === "string" ? d.resetAt : null,
        manualExhausted: Boolean(d.manualExhausted),
      };

      const remainingBefore = computeEffectiveRemaining(rec, budget, planLimit);
      if (remainingBefore <= 0) {
        return { reserved: false, remaining: 0, record: rec };
      }

      const nextUsed = rec.used + 1;
      const nextUpstreamRem =
        rec.upstreamRemaining !== null ? Math.max(0, rec.upstreamRemaining - 1) : null;
      const updatedRec: QuotaStoreRecord = {
        ...rec,
        used: nextUsed,
        upstreamRemaining: nextUpstreamRem,
      };

      tx.set(
        docRef,
        {
          provider,
          monthKey,
          budget,
          planLimit,
          used: nextUsed,
          upstreamLimit: updatedRec.upstreamLimit,
          upstreamRemaining: updatedRec.upstreamRemaining,
          resetAt: updatedRec.resetAt,
          manualExhausted: updatedRec.manualExhausted,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      const remainingAfter = computeEffectiveRemaining(updatedRec, budget, planLimit);
      return { reserved: true, remaining: remainingAfter, record: updatedRec };
    });
  }

  async releaseUnit(provider: ProviderId, monthKey: string): Promise<void> {
    const db = getAdminDb();
    const docRef = db.doc(this.docPath(provider, monthKey));
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists) return;
      const currentUsed = typeof snap.data()?.used === "number" ? snap.data()!.used : 0;
      if (currentUsed > 0) {
        tx.set(
          docRef,
          {
            used: currentUsed - 1,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    });
  }

  async updateUpstreamHeaders(
    provider: ProviderId,
    monthKey: string,
    upstreamRemaining?: number,
    upstreamLimit?: number,
    resetAt?: string
  ): Promise<QuotaStoreRecord> {
    const db = getAdminDb();
    const docRef = db.doc(this.docPath(provider, monthKey));
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const d = snap.exists ? snap.data() || {} : {};
      const nextUpstreamRemaining =
        typeof upstreamRemaining === "number" && !Number.isNaN(upstreamRemaining)
          ? Math.max(0, upstreamRemaining)
          : typeof d.upstreamRemaining === "number"
          ? d.upstreamRemaining
          : null;
      const nextUpstreamLimit =
        typeof upstreamLimit === "number" && !Number.isNaN(upstreamLimit)
          ? upstreamLimit
          : typeof d.upstreamLimit === "number"
          ? d.upstreamLimit
          : null;
      const nextResetAt =
        resetAt !== undefined ? resetAt : typeof d.resetAt === "string" ? d.resetAt : null;
      const nextManualExhausted =
        nextUpstreamRemaining !== null && nextUpstreamRemaining <= 0
          ? true
          : Boolean(d.manualExhausted);

      tx.set(
        docRef,
        {
          provider,
          monthKey,
          upstreamRemaining: nextUpstreamRemaining,
          upstreamLimit: nextUpstreamLimit,
          resetAt: nextResetAt,
          manualExhausted: nextManualExhausted,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return {
        monthKey,
        used: typeof d.used === "number" ? d.used : 0,
        upstreamLimit: nextUpstreamLimit,
        upstreamRemaining: nextUpstreamRemaining,
        resetAt: nextResetAt,
        manualExhausted: nextManualExhausted,
      };
    });
  }

  async setManualExhausted(provider: ProviderId, monthKey: string, exhausted: boolean): Promise<void> {
    const db = getAdminDb();
    await db.doc(this.docPath(provider, monthKey)).set(
      {
        provider,
        monthKey,
        manualExhausted: exhausted,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  async reset(): Promise<void> {
    await this.cacheMirror.reset();
  }
}

interface ProviderRuntimeHealth {
  circuitState: CircuitState;
  consecutiveFailures: number;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  openedAt: number | null;
  probeInFlight: boolean;
  lastErrorCode: string | null;
  // Sync mirror of latest known ledger state for fast synchronous Day 5 compatibility helpers
  syncRemaining: number | null;
  syncLimit: number | null;
  syncResetAt: string | null;
  syncExhausted: boolean;
  syncUsed: number;
}

function createInitialHealth(): ProviderRuntimeHealth {
  return {
    circuitState: "closed",
    consecutiveFailures: 0,
    lastFailureAt: null,
    lastSuccessAt: null,
    openedAt: null,
    probeInFlight: false,
    lastErrorCode: null,
    syncRemaining: null,
    syncLimit: null,
    syncResetAt: null,
    syncExhausted: false,
    syncUsed: 0,
  };
}

function hasFirebaseAdminCredentials(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() &&
      process.env.FIREBASE_CLIENT_EMAIL?.trim() &&
      process.env.FIREBASE_PRIVATE_KEY?.trim()
  );
}

export class ProviderQuotaManager {
  private static store: QuotaLedgerStore = hasFirebaseAdminCredentials()
    ? new FirestoreQuotaLedgerStore()
    : new InMemoryQuotaLedgerStore();

  private static failureThreshold: number = DEFAULT_FAILURE_THRESHOLD;
  private static circuitCooldownMs: number = DEFAULT_CIRCUIT_COOLDOWN_MS;

  private static health: Record<ProviderId, ProviderRuntimeHealth> = {
    jsearch: createInitialHealth(),
    indeed: createInitialHealth(),
    glassdoor: createInitialHealth(),
  };

  static setStore(store: QuotaLedgerStore): void {
    this.store = store;
  }

  static enableInMemoryStore(): void {
    this.store = new InMemoryQuotaLedgerStore();
  }

  static configureCircuitBreaker(opts: {
    failureThreshold?: number;
    cooldownMs?: number;
  }): void {
    if (opts.failureThreshold !== undefined && opts.failureThreshold >= 1) {
      this.failureThreshold = opts.failureThreshold;
    }
    if (opts.cooldownMs !== undefined && opts.cooldownMs >= 0) {
      this.circuitCooldownMs = opts.cooldownMs;
    }
  }

  static getBudgetConfig(provider: ProviderId): ProviderBudgetConfig {
    const base = VERIFIED_PROVIDER_BUDGETS[provider];
    return {
      ...base,
      internalMonthlyBudget: resolveBudgetForProvider(provider),
    };
  }

  /**
   * Checks circuit breaker state synchronously (closed / open / half_open ready)
   */
  static getCircuitState(provider: ProviderId, now: number = Date.now()): CircuitState {
    const h = this.health[provider];
    if (!h) return "closed";
    if (h.circuitState === "open" && h.openedAt !== null) {
      if (now - h.openedAt >= this.circuitCooldownMs) {
        return "half_open";
      }
    }
    return h.circuitState;
  }

  /**
   * Atomically reserves 1 quota unit before sending an outbound API request.
   * Also gates circuit breaker open/half-open recovery probes.
   */
  static async reserveQuota(
    provider: ProviderId,
    now: number = Date.now()
  ): Promise<QuotaReservationResult> {
    const monthKey = getCurrentMonthKey(now);
    const h = this.health[provider];
    const cfg = this.getBudgetConfig(provider);

    // 1. Circuit breaker gate
    let isRecoveryProbe = false;
    if (h.circuitState === "open") {
      if (h.openedAt !== null && now - h.openedAt < this.circuitCooldownMs) {
        return {
          reserved: false,
          reason: "circuit_open",
          remaining: Math.max(0, cfg.internalMonthlyBudget - h.syncUsed),
          monthKey,
          isRecoveryProbe: false,
        };
      }
      // Cooldown elapsed: transition to half_open if no probe is running
      if (h.probeInFlight) {
        return {
          reserved: false,
          reason: "probe_in_flight",
          remaining: Math.max(0, cfg.internalMonthlyBudget - h.syncUsed),
          monthKey,
          isRecoveryProbe: false,
        };
      }
      h.circuitState = "half_open";
      h.probeInFlight = true;
      isRecoveryProbe = true;
    } else if (h.circuitState === "half_open") {
      if (h.probeInFlight) {
        return {
          reserved: false,
          reason: "probe_in_flight",
          remaining: Math.max(0, cfg.internalMonthlyBudget - h.syncUsed),
          monthKey,
          isRecoveryProbe: false,
        };
      }
      h.probeInFlight = true;
      isRecoveryProbe = true;
    }

    // 2. Atomic ledger reservation
    try {
      const res = await this.store.reserveUnit(
        provider,
        monthKey,
        cfg.internalMonthlyBudget,
        cfg.verifiedPlanLimit
      );

      h.syncUsed = res.record.used;
      h.syncRemaining = res.remaining;
      h.syncExhausted = res.remaining <= 0;

      if (!res.reserved) {
        if (isRecoveryProbe) {
          h.probeInFlight = false;
        }
        return {
          reserved: false,
          reason: "quota_exhausted",
          remaining: 0,
          monthKey,
          isRecoveryProbe: false,
        };
      }

      return {
        reserved: true,
        remaining: res.remaining,
        monthKey,
        isRecoveryProbe,
      };
    } catch {
      if (isRecoveryProbe) {
        h.probeInFlight = false;
      }
      // Fail-closed on ledger error to protect RapidAPI quotas
      return {
        reserved: false,
        reason: "ledger_unavailable",
        remaining: 0,
        monthKey,
        isRecoveryProbe: false,
      };
    }
  }

  /**
   * Releases a previously reserved unit ONLY if the outbound HTTP request was never sent
   */
  static async releaseReservation(
    provider: ProviderId,
    monthKey: string = getCurrentMonthKey()
  ): Promise<void> {
    const h = this.health[provider];
    if (h?.probeInFlight) {
      h.probeInFlight = false;
    }
    try {
      await this.store.releaseUnit(provider, monthKey);
      if (h && h.syncUsed > 0) {
        h.syncUsed -= 1;
        h.syncExhausted = false;
      }
    } catch {
      // Best-effort release
    }
  }

  /**
   * Records successful provider response and reconciles upstream rate-limit headers
   */
  static recordResponse(
    provider: ProviderId,
    remaining?: number,
    limit?: number,
    resetAt?: string,
    now: number = Date.now()
  ): void {
    const h = this.health[provider];
    if (!h) return;

    if (remaining !== undefined && !Number.isNaN(remaining)) {
      h.syncRemaining = remaining;
      h.syncExhausted = remaining <= 0;
    }
    if (limit !== undefined && !Number.isNaN(limit)) {
      h.syncLimit = limit;
    }
    if (resetAt !== undefined) {
      h.syncResetAt = resetAt;
    }

    h.consecutiveFailures = 0;
    h.circuitState = "closed";
    h.openedAt = null;
    h.probeInFlight = false;
    h.lastSuccessAt = now;
    h.lastErrorCode = null;

    // Persist reconciled headers asynchronously without blocking response
    const monthKey = getCurrentMonthKey(now);
    void this.store
      .updateUpstreamHeaders(provider, monthKey, remaining, limit, resetAt)
      .catch(() => {});
  }

  /**
   * Records a provider failure and updates circuit breaker state machine
   */
  static recordFailure(
    provider: ProviderId,
    errorCode?: string,
    now: number = Date.now()
  ): void {
    const h = this.health[provider];
    if (!h) return;

    h.consecutiveFailures += 1;
    h.lastFailureAt = now;
    if (errorCode) {
      h.lastErrorCode = sanitizeLogString(errorCode).slice(0, 120);
    }

    if (h.circuitState === "half_open" || h.consecutiveFailures >= this.failureThreshold) {
      h.circuitState = "open";
      h.openedAt = now;
      h.probeInFlight = false;
    }
  }

  /**
   * Checks whether retry is safe given remaining quota budget and error type
   */
  static canRetryTransientError(
    provider: ProviderId,
    errorCode?: string
  ): boolean {
    if (!errorCode) return false;
    // Never retry auth, rate limit, invalid params, or timeout/abort
    const retryable =
      errorCode === "FETCH_EXCEPTION" ||
      errorCode === "UPSTREAM_HTTP_500" ||
      errorCode === "UPSTREAM_HTTP_502" ||
      errorCode === "UPSTREAM_HTTP_503" ||
      errorCode === "UPSTREAM_HTTP_504";

    if (!retryable) return false;

    const cfg = this.getBudgetConfig(provider);
    const h = this.health[provider];
    const estimatedRemaining =
      h.syncRemaining !== null
        ? h.syncRemaining
        : cfg.internalMonthlyBudget - h.syncUsed;

    return estimatedRemaining > cfg.lowQuotaRetryThreshold;
  }

  /**
   * Synchronous quota exhaustion check (Day 5 compatibility + fast pre-flight)
   */
  static isQuotaExhausted(provider: ProviderId): boolean {
    const h = this.health[provider];
    if (!h) return false;
    const cfg = this.getBudgetConfig(provider);
    if (h.syncExhausted) return true;
    if (h.syncRemaining !== null && h.syncRemaining <= 0) return true;
    return h.syncUsed >= cfg.internalMonthlyBudget;
  }

  static setQuotaExhausted(provider: ProviderId, isExhausted: boolean): void {
    const h = this.health[provider];
    if (!h) return;
    h.syncExhausted = isExhausted;
    if (isExhausted) {
      h.syncRemaining = 0;
    } else {
      h.syncRemaining = null;
    }
    const monthKey = getCurrentMonthKey();
    void this.store.setManualExhausted(provider, monthKey, isExhausted).catch(() => {});
  }

  /**
   * Day 5 compatibility synchronous snapshot
   */
  static getQuotaState(provider: ProviderId): Readonly<{
    remaining: number | null;
    limit: number | null;
    resetAt: string | null;
    isExhausted: boolean;
    consecutiveFailures: number;
    lastFailureAt: number | null;
    circuitState: CircuitState;
  }> {
    const h = this.health[provider];
    const cfg = this.getBudgetConfig(provider);
    return {
      remaining: h.syncRemaining,
      limit: h.syncLimit ?? cfg.internalMonthlyBudget,
      resetAt: h.syncResetAt,
      isExhausted: this.isQuotaExhausted(provider),
      consecutiveFailures: h.consecutiveFailures,
      lastFailureAt: h.lastFailureAt,
      circuitState: this.getCircuitState(provider),
    };
  }

  /**
   * Admin-safe server-side telemetry (zero secrets, zero user PII)
   */
  static async getAdminTelemetry(now: number = Date.now()): Promise<AdminQuotaTelemetry> {
    const monthKey = getCurrentMonthKey(now);
    const entries = await Promise.all(
      ALL_PROVIDERS.map(async (provider) => {
        const cfg = this.getBudgetConfig(provider);
        const rec = await this.store.getRecord(provider, monthKey);
        const h = this.health[provider];
        const cacheMetrics = JobSearchCache.getMetrics(provider);
        const remaining = computeEffectiveRemaining(
          rec,
          cfg.internalMonthlyBudget,
          cfg.verifiedPlanLimit
        );

        const snapshot: ProviderQuotaSnapshot & {
          cacheHits: number;
          cacheMisses: number;
          staleFallbacks: number;
        } = {
          provider,
          monthKey,
          budget: cfg.internalMonthlyBudget,
          used: rec.used,
          reserved: 0,
          remaining,
          upstreamLimit: rec.upstreamLimit,
          upstreamRemaining: rec.upstreamRemaining,
          resetAt: rec.resetAt,
          isExhausted: remaining <= 0 || h.syncExhausted,
          circuitState: this.getCircuitState(provider, now),
          consecutiveFailures: h.consecutiveFailures,
          lastFailureAt: h.lastFailureAt,
          lastSuccessAt: h.lastSuccessAt,
          lastErrorCode: h.lastErrorCode,
          cacheHits: cacheMetrics.cacheHits,
          cacheMisses: cacheMetrics.cacheMisses,
          staleFallbacks: cacheMetrics.staleFallbacks,
        };
        return [provider, snapshot] as const;
      })
    );

    return {
      generatedAt: new Date(now).toISOString(),
      providers: {
        jsearch: entries[0][1],
        indeed: entries[1][1],
        glassdoor: entries[2][1],
      },
    };
  }

  static resetAll(): void {
    this.failureThreshold = DEFAULT_FAILURE_THRESHOLD;
    this.circuitCooldownMs = DEFAULT_CIRCUIT_COOLDOWN_MS;
    for (const p of ALL_PROVIDERS) {
      this.health[p] = createInitialHealth();
    }
    void this.store.reset().catch(() => {});
  }
}
