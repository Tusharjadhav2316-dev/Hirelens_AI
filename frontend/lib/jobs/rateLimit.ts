/**
 * Per-User Job Search Rate Limiter & Abuse Controls
 * Sprint 12 - Workstream A (Day 6)
 *
 * Mirrors existing repo transaction pattern (`agentUsageService.ts`),
 * enforcing both daily and short-window burst caps per authenticated user.
 */

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "../firebaseAdmin";

export const DAILY_JOB_SEARCH_LIMIT = 30;
export const BURST_WINDOW_MS = 60_000;
export const BURST_JOB_SEARCH_LIMIT = 6;

export interface JobSearchRateLimitResult {
  allowed: boolean;
  reason?: "DAILY_LIMIT_REACHED" | "BURST_LIMIT_REACHED" | "INVALID_USER";
  dailyCount: number;
  dailyLimit: number;
  burstCount: number;
  burstLimit: number;
  retryAfterSeconds?: number;
}

export interface UserRateLimitStore {
  checkAndConsume(
    uid: string,
    now: number,
    dailyLimit: number,
    burstLimit: number,
    burstWindowMs: number
  ): Promise<JobSearchRateLimitResult>;
  reset(): Promise<void>;
}

export class InMemoryUserRateLimitStore implements UserRateLimitStore {
  private dailyMap = new Map<string, number>();
  private burstMap = new Map<string, number[]>();

  async checkAndConsume(
    uid: string,
    now: number,
    dailyLimit: number,
    burstLimit: number,
    burstWindowMs: number
  ): Promise<JobSearchRateLimitResult> {
    const dayKey = new Date(now).toISOString().split("T")[0];
    const dailyComposite = `${uid}:${dayKey}`;
    const currentDaily = this.dailyMap.get(dailyComposite) ?? 0;

    if (currentDaily >= dailyLimit) {
      return {
        allowed: false,
        reason: "DAILY_LIMIT_REACHED",
        dailyCount: currentDaily,
        dailyLimit,
        burstCount: 0,
        burstLimit,
      };
    }

    const recentTimestamps = (this.burstMap.get(uid) ?? []).filter(
      (ts) => now - ts < burstWindowMs
    );
    if (recentTimestamps.length >= burstLimit) {
      const oldest = recentTimestamps[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((burstWindowMs - (now - oldest)) / 1000));
      return {
        allowed: false,
        reason: "BURST_LIMIT_REACHED",
        dailyCount: currentDaily,
        dailyLimit,
        burstCount: recentTimestamps.length,
        burstLimit,
        retryAfterSeconds,
      };
    }

    const nextDaily = currentDaily + 1;
    this.dailyMap.set(dailyComposite, nextDaily);
    recentTimestamps.push(now);
    this.burstMap.set(uid, recentTimestamps);

    return {
      allowed: true,
      dailyCount: nextDaily,
      dailyLimit,
      burstCount: recentTimestamps.length,
      burstLimit,
    };
  }

  async reset(): Promise<void> {
    this.dailyMap.clear();
    this.burstMap.clear();
  }
}

export class FirestoreUserRateLimitStore implements UserRateLimitStore {
  private fallback = new InMemoryUserRateLimitStore();

  async checkAndConsume(
    uid: string,
    now: number,
    dailyLimit: number,
    burstLimit: number,
    burstWindowMs: number
  ): Promise<JobSearchRateLimitResult> {
    try {
      const db = getAdminDb();
      const todayKey = new Date(now).toISOString().split("T")[0];
      const docRef = db.doc(`users/${uid}/jobSearchUsage/${todayKey}`);

      return await db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        const data = snap.exists ? snap.data() : undefined;
        const currentDaily: number = typeof data?.count === "number" ? data.count : 0;
        const rawBurst: number[] = Array.isArray(data?.recentTimestamps)
          ? data.recentTimestamps.filter((ts: unknown): ts is number => typeof ts === "number")
          : [];
        const recent = rawBurst.filter((ts) => now - ts < burstWindowMs);

        if (currentDaily >= dailyLimit) {
          return {
            allowed: false,
            reason: "DAILY_LIMIT_REACHED" as const,
            dailyCount: currentDaily,
            dailyLimit,
            burstCount: recent.length,
            burstLimit,
          };
        }

        if (recent.length >= burstLimit) {
          const oldest = recent[0];
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((burstWindowMs - (now - oldest)) / 1000)
          );
          return {
            allowed: false,
            reason: "BURST_LIMIT_REACHED" as const,
            dailyCount: currentDaily,
            dailyLimit,
            burstCount: recent.length,
            burstLimit,
            retryAfterSeconds,
          };
        }

        const nextDaily = currentDaily + 1;
        recent.push(now);

        tx.set(
          docRef,
          {
            count: nextDaily,
            recentTimestamps: recent,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

        return {
          allowed: true,
          dailyCount: nextDaily,
          dailyLimit,
          burstCount: recent.length,
          burstLimit,
        };
      });
    } catch {
      // Conservative fallback to in-memory limiter if Firestore fails transiently
      return this.fallback.checkAndConsume(uid, now, dailyLimit, burstLimit, burstWindowMs);
    }
  }

  async reset(): Promise<void> {
    await this.fallback.reset();
  }
}

function hasFirebaseAdminCredentials(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() &&
      process.env.FIREBASE_CLIENT_EMAIL?.trim() &&
      process.env.FIREBASE_PRIVATE_KEY?.trim()
  );
}

let activeRateLimitStore: UserRateLimitStore = hasFirebaseAdminCredentials()
  ? new FirestoreUserRateLimitStore()
  : new InMemoryUserRateLimitStore();

export function setUserRateLimitStore(store: UserRateLimitStore): void {
  activeRateLimitStore = store;
}

export async function checkAndIncrementJobSearchUsage(
  uid: string,
  options?: {
    now?: number;
    dailyLimit?: number;
    burstLimit?: number;
    burstWindowMs?: number;
  }
): Promise<JobSearchRateLimitResult> {
  if (!uid || typeof uid !== "string" || !uid.trim()) {
    return {
      allowed: false,
      reason: "INVALID_USER",
      dailyCount: 0,
      dailyLimit: options?.dailyLimit ?? DAILY_JOB_SEARCH_LIMIT,
      burstCount: 0,
      burstLimit: options?.burstLimit ?? BURST_JOB_SEARCH_LIMIT,
    };
  }

  return activeRateLimitStore.checkAndConsume(
    uid.trim(),
    options?.now ?? Date.now(),
    options?.dailyLimit ?? DAILY_JOB_SEARCH_LIMIT,
    options?.burstLimit ?? BURST_JOB_SEARCH_LIMIT,
    options?.burstWindowMs ?? BURST_WINDOW_MS
  );
}

export async function resetUserRateLimits(): Promise<void> {
  await activeRateLimitStore.reset();
}
