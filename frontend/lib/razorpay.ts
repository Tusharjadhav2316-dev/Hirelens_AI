import crypto from "crypto";
import Razorpay from "razorpay";

export type BillingInterval = "monthly" | "yearly";
export type BillingMode = "pass" | "subscription";

export interface RazorpayPlanOption {
  id: string;
  interval: BillingInterval;
  label: string;
  tagline: string;
  amountPaise: number;
  amountInr: number;
  currency: "INR";
  durationDays: number;
  periodLabel: string;
  savingsBadge?: string;
  envPlanKey: "RAZORPAY_PLAN_PRO_MONTHLY" | "RAZORPAY_PLAN_PRO_YEARLY";
}

export const RAZORPAY_PLANS: Record<BillingInterval, RazorpayPlanOption> = {
  monthly: {
    id: "pro_monthly",
    interval: "monthly",
    label: "Pro Career Pass (Monthly)",
    tagline: "Full AI Career Agent, Interview Trainer Voice & Live Job Discovery",
    amountPaise: 29900,
    amountInr: 299,
    currency: "INR",
    durationDays: 30,
    periodLabel: "/month",
    envPlanKey: "RAZORPAY_PLAN_PRO_MONTHLY",
  },
  yearly: {
    id: "pro_yearly",
    interval: "yearly",
    label: "Pro Career Pass (Yearly)",
    tagline: "Best value — 12 months of unlimited Pro access",
    amountPaise: 249900,
    amountInr: 2499,
    currency: "INR",
    durationDays: 365,
    periodLabel: "/year",
    savingsBadge: "Save 30%",
    envPlanKey: "RAZORPAY_PLAN_PRO_YEARLY",
  },
};

export function getRazorpayKeyId(): string {
  return (
    process.env.RAZORPAY_KEY_ID ||
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
    ""
  ).trim();
}

export function getRazorpayKeySecret(): string {
  return (process.env.RAZORPAY_KEY_SECRET || "").trim();
}

export function getRazorpayWebhookSecret(): string {
  return (
    process.env.RAZORPAY_WEBHOOK_SECRET ||
    process.env.razorpay_webhook_secret ||
    ""
  ).trim();
}

export function isRazorpayConfigured(): boolean {
  return Boolean(getRazorpayKeyId() && getRazorpayKeySecret());
}

export function getConfiguredSubscriptionPlanId(interval: BillingInterval): string | null {
  const key = RAZORPAY_PLANS[interval].envPlanKey;
  const val = process.env[key]?.trim();
  return val || null;
}

let cachedClient: Razorpay | null = null;
let cachedKeySignature = "";

/**
 * Returns a server-side Razorpay SDK instance configured from environment secrets.
 */
export function getRazorpayClient(): Razorpay {
  const keyId = getRazorpayKeyId();
  const keySecret = getRazorpayKeySecret();
  if (!keyId || !keySecret) {
    throw new Error("Razorpay API credentials are not configured on the server.");
  }

  const sig = `${keyId}:${keySecret.length}`;
  if (!cachedClient || cachedKeySignature !== sig) {
    cachedClient = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });
    cachedKeySignature = sig;
  }
  return cachedClient;
}

/**
 * Constant-time hex string comparison to prevent timing side-channel leaks.
 */
export function timingSafeHexEqual(expectedHex: string, actualHex: string): boolean {
  if (!expectedHex || !actualHex) return false;
  const a = Buffer.from(expectedHex.trim().toLowerCase(), "utf8");
  const b = Buffer.from(actualHex.trim().toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verifies Razorpay Standard Checkout signature for one-time Order Pass payments:
 * HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET).
 */
export function verifyOrderPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret?: string;
}): boolean {
  const secret = (params.secret ?? getRazorpayKeySecret()).trim();
  if (!secret || !params.orderId || !params.paymentId || !params.signature) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");
  return timingSafeHexEqual(expected, params.signature);
}

/**
 * Verifies Razorpay Checkout signature for recurring Subscription payments:
 * HMAC-SHA256(razorpay_payment_id + "|" + razorpay_subscription_id, RAZORPAY_KEY_SECRET).
 */
export function verifySubscriptionPaymentSignature(params: {
  paymentId: string;
  subscriptionId: string;
  signature: string;
  secret?: string;
}): boolean {
  const secret = (params.secret ?? getRazorpayKeySecret()).trim();
  if (!secret || !params.paymentId || !params.subscriptionId || !params.signature) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${params.paymentId}|${params.subscriptionId}`)
    .digest("hex");
  return timingSafeHexEqual(expected, params.signature);
}

/**
 * Verifies Razorpay Webhook `x-razorpay-signature` against raw request payload.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  secret?: string
): boolean {
  const webhookSecret = (secret ?? getRazorpayWebhookSecret()).trim();
  if (!webhookSecret || !rawBody || !signature) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");
  return timingSafeHexEqual(expected, signature);
}
