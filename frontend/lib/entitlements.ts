import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "./firebaseAdmin";
import type { BillingInterval, BillingMode } from "./razorpay";

export type PlanTier = "free" | "pro";

export type SubscriptionStatus =
  | "free"
  | "created"
  | "authenticated"
  | "active"
  | "past_due"
  | "halted"
  | "cancelled"
  | "expired";

export type QuotaScope =
  | "agent"
  | "job_search"
  | "ai_combined"
  | "interview_session"
  | "interview_voice"
  | "interview_company";

export interface TierQuotas {
  agentDaily: number;
  jobSearchDaily: number;
  aiCombinedDaily: number;
  interviewWeekly: number;
  voiceInterviewAllowed: boolean;
  companyInterviewAllowed: boolean;
}

export const PLAN_QUOTAS: Record<PlanTier, TierQuotas> = {
  free: {
    agentDaily: 5,
    jobSearchDaily: 3,
    aiCombinedDaily: 5,
    interviewWeekly: 2,
    voiceInterviewAllowed: false,
    companyInterviewAllowed: false,
  },
  pro: {
    agentDaily: 100,
    jobSearchDaily: 50,
    aiCombinedDaily: 250,
    interviewWeekly: 50,
    voiceInterviewAllowed: true,
    companyInterviewAllowed: true,
  },
};

export interface SubscriptionRecord {
  plan: PlanTier;
  status: SubscriptionStatus;
  billingMode?: BillingMode;
  interval?: BillingInterval;
  razorpayCustomerId?: string;
  razorpaySubscriptionId?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  planId?: string;
  amountPaise?: number;
  currency?: string;
  currentPeriodStart?: number;
  currentPeriodEnd?: number;
  cancelAtPeriodEnd?: boolean;
  updatedAt?: number;
}

export interface UsageCounters {
  dayKey: string;
  weekKey: string;
  agent: number;
  jobSearch: number;
  aiCombined: number;
  interviewSession: number;
}

export interface EntitlementSnapshot {
  plan: PlanTier;
  status: SubscriptionStatus;
  billingMode?: BillingMode;
  interval?: BillingInterval;
  currentPeriodEnd?: number;
  cancelAtPeriodEnd: boolean;
  quotas: TierQuotas;
  usage: UsageCounters;
}

export interface QuotaCheckResult {
  allowed: boolean;
  plan: PlanTier;
  scope: QuotaScope;
  used: number;
  limit: number;
  remaining: number;
  reason?: string;
  upgradeUrl: "/pricing";
}

export interface EntitlementStore {
  getSubscription(uid: string): Promise<SubscriptionRecord | null>;
  saveSubscription(uid: string, record: SubscriptionRecord): Promise<void>;
  getUsage(uid: string, dayKey: string, weekKey: string): Promise<UsageCounters>;
  consumeCounter(
    uid: string,
    counterType: "daily" | "weekly",
    bucketKey: string,
    field: "count" | "aiCombinedCount" | "interviewCount",
    limit: number
  ): Promise<{ allowed: boolean; used: number }>;
  markWebhookEventIfNew(eventId: string, eventType: string): Promise<boolean>;
}

export function getDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().split("T")[0];
}

export function getIsoWeekKey(nowMs = Date.now()): string {
  const date = new Date(Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate()
  ));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function isSubscriptionActive(
  record: SubscriptionRecord | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!record || record.plan !== "pro") return false;
  const activeStatuses: SubscriptionStatus[] = ["active", "authenticated"];
  if (activeStatuses.includes(record.status)) {
    return !record.currentPeriodEnd || record.currentPeriodEnd > nowMs;
  }
  if (record.status === "cancelled" && record.cancelAtPeriodEnd) {
    return Boolean(record.currentPeriodEnd && record.currentPeriodEnd > nowMs);
  }
  return false;
}

class FirestoreEntitlementStore implements EntitlementStore {
  async getSubscription(uid: string): Promise<SubscriptionRecord | null> {
    const db = getAdminDb();
    const snap = await db.doc(`users/${uid}/subscription/current`).get();
    if (!snap.exists) return null;
    return snap.data() as SubscriptionRecord;
  }

  async saveSubscription(uid: string, record: SubscriptionRecord): Promise<void> {
    const db = getAdminDb();
    await db.doc(`users/${uid}/subscription/current`).set(
      {
        ...record,
        serverUpdatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  async getUsage(uid: string, dayKey: string, weekKey: string): Promise<UsageCounters> {
    const db = getAdminDb();
    const [agentSnap, jobSnap, weekSnap] = await Promise.all([
      db.doc(`users/${uid}/agentUsage/${dayKey}`).get(),
      db.doc(`users/${uid}/jobSearchUsage/${dayKey}`).get(),
      db.doc(`users/${uid}/agentUsage/week_${weekKey}`).get(),
    ]);

    const agentData = agentSnap.exists ? agentSnap.data() : undefined;
    const jobData = jobSnap.exists ? jobSnap.data() : undefined;
    const weekData = weekSnap.exists ? weekSnap.data() : undefined;

    return {
      dayKey,
      weekKey,
      agent: typeof agentData?.count === "number" ? agentData.count : 0,
      jobSearch: typeof jobData?.count === "number" ? jobData.count : 0,
      aiCombined: typeof agentData?.aiCombinedCount === "number" ? agentData.aiCombinedCount : 0,
      interviewSession: typeof weekData?.interviewCount === "number" ? weekData.interviewCount : 0,
    };
  }

  async consumeCounter(
    uid: string,
    counterType: "daily" | "weekly",
    bucketKey: string,
    field: "count" | "aiCombinedCount" | "interviewCount",
    limit: number
  ): Promise<{ allowed: boolean; used: number }> {
    const db = getAdminDb();
    const docId = counterType === "weekly" ? `week_${bucketKey}` : bucketKey;
    const docRef = db.doc(`users/${uid}/agentUsage/${docId}`);

    return db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const data = snap.exists ? snap.data() : undefined;
      const current = typeof data?.[field] === "number" ? data[field] : 0;
      if (current >= limit) {
        return { allowed: false, used: current };
      }
      const next = current + 1;
      tx.set(
        docRef,
        {
          [field]: next,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return { allowed: true, used: next };
    });
  }

  async markWebhookEventIfNew(eventId: string, eventType: string): Promise<boolean> {
    const db = getAdminDb();
    const docRef = db.doc(`razorpay_events/${eventId}`);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (snap.exists) return false;
      tx.set(docRef, {
        eventId,
        eventType,
        processedAt: FieldValue.serverTimestamp(),
      });
      return true;
    });
  }
}

export class InMemoryEntitlementStore implements EntitlementStore {
  private subs = new Map<string, SubscriptionRecord>();
  private counters = new Map<string, number>();
  private events = new Set<string>();

  async getSubscription(uid: string): Promise<SubscriptionRecord | null> {
    return this.subs.get(uid) ?? null;
  }

  async saveSubscription(uid: string, record: SubscriptionRecord): Promise<void> {
    const prev = this.subs.get(uid);
    this.subs.set(uid, { ...(prev || {}), ...record });
  }

  async getUsage(uid: string, dayKey: string, weekKey: string): Promise<UsageCounters> {
    return {
      dayKey,
      weekKey,
      agent: this.counters.get(`${uid}:daily:${dayKey}:count`) ?? 0,
      jobSearch: this.counters.get(`${uid}:job:${dayKey}`) ?? 0,
      aiCombined: this.counters.get(`${uid}:daily:${dayKey}:aiCombinedCount`) ?? 0,
      interviewSession: this.counters.get(`${uid}:weekly:${weekKey}:interviewCount`) ?? 0,
    };
  }

  async consumeCounter(
    uid: string,
    counterType: "daily" | "weekly",
    bucketKey: string,
    field: "count" | "aiCombinedCount" | "interviewCount",
    limit: number
  ): Promise<{ allowed: boolean; used: number }> {
    const key = `${uid}:${counterType}:${bucketKey}:${field}`;
    const current = this.counters.get(key) ?? 0;
    if (current >= limit) {
      return { allowed: false, used: current };
    }
    const next = current + 1;
    this.counters.set(key, next);
    return { allowed: true, used: next };
  }

  async markWebhookEventIfNew(eventId: string): Promise<boolean> {
    if (this.events.has(eventId)) return false;
    this.events.add(eventId);
    return true;
  }
}

const defaultStore = new FirestoreEntitlementStore();
let activeStore: EntitlementStore = defaultStore;

export function setEntitlementStore(store: EntitlementStore | null): void {
  activeStore = store ?? defaultStore;
}

export async function getUserEntitlement(
  uid: string,
  nowMs = Date.now(),
  store: EntitlementStore = activeStore
): Promise<EntitlementSnapshot> {
  const dayKey = getDayKey(nowMs);
  const weekKey = getIsoWeekKey(nowMs);

  let record: SubscriptionRecord | null = null;
  let usage: UsageCounters = {
    dayKey,
    weekKey,
    agent: 0,
    jobSearch: 0,
    aiCombined: 0,
    interviewSession: 0,
  };

  try {
    [record, usage] = await Promise.all([
      store.getSubscription(uid),
      store.getUsage(uid, dayKey, weekKey),
    ]);
  } catch (err) {
    console.error("[entitlements] Failed reading Firestore entitlement (falling back to free defaults):", err);
  }

  const proActive = isSubscriptionActive(record, nowMs);
  const plan: PlanTier = proActive ? "pro" : "free";
  const status: SubscriptionStatus = record?.status || (proActive ? "active" : "free");

  return {
    plan,
    status,
    billingMode: record?.billingMode,
    interval: record?.interval,
    currentPeriodEnd: record?.currentPeriodEnd,
    cancelAtPeriodEnd: Boolean(record?.cancelAtPeriodEnd),
    quotas: PLAN_QUOTAS[plan],
    usage,
  };
}

export async function saveUserSubscription(
  uid: string,
  record: SubscriptionRecord,
  store: EntitlementStore = activeStore
): Promise<void> {
  await store.saveSubscription(uid, record);
}

export async function markWebhookEventIfNew(
  eventId: string,
  eventType: string,
  store: EntitlementStore = activeStore
): Promise<boolean> {
  return store.markWebhookEventIfNew(eventId, eventType);
}

const FEATURE_LABELS: Record<QuotaScope, string> = {
  agent: "AI Career Agent daily turns",
  job_search: "daily live Job Searches",
  ai_combined: "daily AI Rewrites, Cover Letters & Coach messages",
  interview_session: "weekly Interview Trainer sessions",
  interview_voice: "Voice STT/TTS Interview mode",
  interview_company: "Company-Specific & Custom Interview modes",
};

/**
 * Checks plan feature access and atomically increments quota where applicable.
 */
export async function checkAndConsumePlanQuota(
  uid: string,
  scope: QuotaScope,
  options?: { nowMs?: number; store?: EntitlementStore }
): Promise<QuotaCheckResult> {
  const store = options?.store ?? activeStore;
  const nowMs = options?.nowMs ?? Date.now();
  const entitlement = await getUserEntitlement(uid, nowMs, store);
  const { plan, quotas } = entitlement;

  if (scope === "interview_voice") {
    return {
      allowed: quotas.voiceInterviewAllowed,
      plan,
      scope,
      used: quotas.voiceInterviewAllowed ? 0 : 1,
      limit: quotas.voiceInterviewAllowed ? 1 : 0,
      remaining: quotas.voiceInterviewAllowed ? 1 : 0,
      reason: quotas.voiceInterviewAllowed
        ? undefined
        : "Voice Interview Training (STT/TTS) is a HireLens Pro feature. Upgrade to Pro Career Pass to unlock.",
      upgradeUrl: "/pricing",
    };
  }

  if (scope === "interview_company") {
    return {
      allowed: quotas.companyInterviewAllowed,
      plan,
      scope,
      used: quotas.companyInterviewAllowed ? 0 : 1,
      limit: quotas.companyInterviewAllowed ? 1 : 0,
      remaining: quotas.companyInterviewAllowed ? 1 : 0,
      reason: quotas.companyInterviewAllowed
        ? undefined
        : "Company-Specific & Custom Interview modes require HireLens Pro Career Pass.",
      upgradeUrl: "/pricing",
    };
  }

  if (scope === "job_search") {
    const used = entitlement.usage.jobSearch;
    const limit = quotas.jobSearchDaily;
    const allowed = used < limit;
    return {
      allowed,
      plan,
      scope,
      used,
      limit,
      remaining: Math.max(0, limit - used),
      reason: allowed
        ? undefined
        : `You have reached your ${plan === "free" ? "Free Tier" : "Pro"} limit of ${limit} ${FEATURE_LABELS[scope]}.`,
      upgradeUrl: "/pricing",
    };
  }

  const dayKey = getDayKey(nowMs);
  const weekKey = getIsoWeekKey(nowMs);

  const scopeConfig: Record<
    "agent" | "ai_combined" | "interview_session",
    {
      counterType: "daily" | "weekly";
      bucketKey: string;
      field: "count" | "aiCombinedCount" | "interviewCount";
      limit: number;
    }
  > = {
    agent: {
      counterType: "daily",
      bucketKey: dayKey,
      field: "count",
      limit: quotas.agentDaily,
    },
    ai_combined: {
      counterType: "daily",
      bucketKey: dayKey,
      field: "aiCombinedCount",
      limit: quotas.aiCombinedDaily,
    },
    interview_session: {
      counterType: "weekly",
      bucketKey: weekKey,
      field: "interviewCount",
      limit: quotas.interviewWeekly,
    },
  };

  const cfg = scopeConfig[scope];
  try {
    const res = await store.consumeCounter(
      uid,
      cfg.counterType,
      cfg.bucketKey,
      cfg.field,
      cfg.limit
    );
    return {
      allowed: res.allowed,
      plan,
      scope,
      used: res.used,
      limit: cfg.limit,
      remaining: Math.max(0, cfg.limit - res.used),
      reason: res.allowed
        ? undefined
        : `You have reached your ${plan === "free" ? "Free Tier" : "Pro"} limit of ${cfg.limit} ${FEATURE_LABELS[scope]}.`,
      upgradeUrl: "/pricing",
    };
  } catch (err) {
    console.error(`[entitlements] Quota transaction error for ${scope} (failing open):`, err);
    return {
      allowed: true,
      plan,
      scope,
      used: 0,
      limit: cfg.limit,
      remaining: cfg.limit,
      upgradeUrl: "/pricing",
    };
  }
}

export function planLimitExceededResponse(result: QuotaCheckResult): NextResponse {
  return NextResponse.json(
    {
      error:
        result.reason ||
        `Plan limit reached (${result.used}/${result.limit}). Upgrade to HireLens Pro Career Pass to continue.`,
      code: "PLAN_LIMIT_REACHED",
      plan: result.plan,
      scope: result.scope,
      used: result.used,
      limit: result.limit,
      upgradeUrl: result.upgradeUrl,
    },
    { status: 402 }
  );
}
