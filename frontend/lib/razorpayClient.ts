"use client";

import type { BillingInterval, BillingMode } from "./razorpay";
import type { EntitlementSnapshot } from "./entitlements";

export const SUBSCRIPTION_UPDATED_EVENT = "hirelens:subscription-updated";

function notifySubscriptionUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SUBSCRIPTION_UPDATED_EVENT));
  }
}

export interface PublicPlanSummary {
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
}

export interface SubscriptionStatusResponse {
  razorpayConfigured: boolean;
  subscriptionPlansConfigured: boolean;
  entitlement: EntitlementSnapshot;
  plans: PublicPlanSummary[];
}

interface RazorpayHandlerResponse {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_subscription_id?: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutOptions {
  key: string;
  amount?: number;
  currency?: string;
  name: string;
  description: string;
  order_id?: string;
  subscription_id?: string;
  prefill?: {
    name?: string;
    email?: string;
  };
  theme?: {
    color?: string;
  };
  modal?: {
    ondismiss?: () => void;
  };
  handler: (res: RazorpayHandlerResponse) => void;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (err: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayInstance;
  }
}

let scriptPromise: Promise<boolean> | null = null;

export function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      scriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return scriptPromise;
}

export async function fetchSubscriptionStatus(
  token: string
): Promise<SubscriptionStatusResponse> {
  const res = await fetch("/api/razorpay/subscription", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || "Failed to fetch subscription status.");
  }
  return data as SubscriptionStatusResponse;
}

export async function cancelProSubscription(
  token: string
): Promise<{ success: boolean; message: string; currentPeriodEnd: number }> {
  const res = await fetch("/api/razorpay/cancel", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || "Unable to cancel subscription.");
  }
  notifySubscriptionUpdated();
  return data as { success: boolean; message: string; currentPeriodEnd: number };
}

export async function startRazorpayCheckout(params: {
  token: string;
  interval: BillingInterval;
  billingMode?: BillingMode;
  onSuccess: (result: { currentPeriodEnd: number; billingMode: BillingMode }) => void;
  onError: (message: string) => void;
  onDismiss?: () => void;
}): Promise<void> {
  const scriptLoaded = await loadRazorpayCheckoutScript();
  if (!scriptLoaded || !window.Razorpay) {
    params.onError("Unable to load Razorpay Checkout script. Please check your connection.");
    return;
  }

  const createRes = await fetch("/api/razorpay/create-checkout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      interval: params.interval,
      ...(params.billingMode ? { billingMode: params.billingMode } : {}),
    }),
  });

  const checkoutData = await createRes.json();
  if (!createRes.ok) {
    params.onError(checkoutData?.error || "Could not start Razorpay checkout.");
    return;
  }

  const rzp = new window.Razorpay({
    key: checkoutData.keyId,
    amount: checkoutData.billingMode === "pass" ? checkoutData.amountPaise : undefined,
    currency: checkoutData.currency || "INR",
    name: checkoutData.name || "HireLens AI",
    description: checkoutData.description || "HireLens Pro Career Pass",
    order_id: checkoutData.billingMode === "pass" ? checkoutData.orderId : undefined,
    subscription_id:
      checkoutData.billingMode === "subscription" ? checkoutData.subscriptionId : undefined,
    prefill: checkoutData.prefill,
    theme: { color: "#4f46e5" },
    modal: {
      ondismiss: () => params.onDismiss?.(),
    },
    handler: async (paymentResponse: RazorpayHandlerResponse) => {
      try {
        const verifyRes = await fetch("/api/razorpay/verify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${params.token}`,
          },
          body: JSON.stringify({
            billingMode: checkoutData.billingMode,
            interval: checkoutData.interval,
            ...paymentResponse,
          }),
        });
        const verifyJson = await verifyRes.json();
        if (!verifyRes.ok) {
          params.onError(verifyJson?.error || "Payment verification failed.");
          return;
        }
        params.onSuccess({
          currentPeriodEnd: verifyJson.currentPeriodEnd,
          billingMode: verifyJson.billingMode,
        });
        notifySubscriptionUpdated();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Payment verification failed.";
        params.onError(msg);
      }
    },
  });

  rzp.on("payment.failed", (failureEvent) => {
    const desc =
      failureEvent?.error?.description ||
      "Payment failed or was declined. Please try another method.";
    params.onError(desc);
  });

  rzp.open();
}
