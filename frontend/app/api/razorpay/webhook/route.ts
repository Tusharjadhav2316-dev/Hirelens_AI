import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  markWebhookEventIfNew,
  saveUserSubscription,
} from "@/lib/entitlements";
import {
  getRazorpayWebhookSecret,
  RAZORPAY_PLANS,
  verifyWebhookSignature,
  type BillingInterval,
} from "@/lib/razorpay";

export const runtime = "nodejs";

interface WebhookPayload {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        notes?: Record<string, unknown>;
      };
    };
    order?: {
      entity?: {
        id?: string;
        amount?: number;
        notes?: Record<string, unknown>;
      };
    };
    subscription?: {
      entity?: {
        id?: string;
        plan_id?: string;
        current_start?: number;
        current_end?: number;
        notes?: Record<string, unknown>;
      };
    };
  };
}

function extractUidAndInterval(body: WebhookPayload): {
  uid: string;
  interval: BillingInterval;
} {
  const paymentNotes = body.payload?.payment?.entity?.notes;
  const subNotes = body.payload?.subscription?.entity?.notes;
  const orderNotes = body.payload?.order?.entity?.notes;

  const rawUid =
    subNotes?.firebaseUid ||
    orderNotes?.firebaseUid ||
    paymentNotes?.firebaseUid ||
    "";
  const rawInterval =
    subNotes?.interval || orderNotes?.interval || paymentNotes?.interval;

  return {
    uid: typeof rawUid === "string" ? rawUid.trim() : "",
    interval: rawInterval === "yearly" ? "yearly" : "monthly",
  };
}

export async function POST(req: Request) {
  const webhookSecret = getRazorpayWebhookSecret();
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "Razorpay webhook secret is not configured." },
      { status: 503 }
    );
  }

  const signature = req.headers.get("x-razorpay-signature") || "";
  const rawBody = await req.text();

  if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let parsed: WebhookPayload;
  try {
    parsed = JSON.parse(rawBody) as WebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const eventType = parsed.event || "unknown";
  const headerEventId = req.headers.get("x-razorpay-event-id")?.trim();
  const eventId =
    headerEventId ||
    crypto.createHash("sha256").update(rawBody).digest("hex").slice(0, 32);

  try {
    const isNew = await markWebhookEventIfNew(eventId, eventType);
    if (!isNew) {
      return NextResponse.json({ received: true, duplicate: true });
    }
  } catch (err) {
    console.error("[Razorpay Webhook] Deduplication error:", err);
  }

  const { uid, interval } = extractUidAndInterval(parsed);
  if (!uid) {
    return NextResponse.json({ received: true, ignored: "missing_firebase_uid" });
  }

  const nowMs = Date.now();
  const plan = RAZORPAY_PLANS[interval];
  const subEntity = parsed.payload?.subscription?.entity;
  const paymentEntity = parsed.payload?.payment?.entity;
  const orderEntity = parsed.payload?.order?.entity;

  if (eventType === "subscription.activated" || eventType === "subscription.charged") {
    const periodEndMs =
      typeof subEntity?.current_end === "number" && subEntity.current_end > 0
        ? subEntity.current_end * 1000
        : nowMs + plan.durationDays * 86_400_000;

    await saveUserSubscription(uid, {
      plan: "pro",
      status: "active",
      billingMode: "subscription",
      interval,
      razorpaySubscriptionId: subEntity?.id,
      razorpayPaymentId: paymentEntity?.id,
      planId: plan.id,
      amountPaise: plan.amountPaise,
      currency: plan.currency,
      currentPeriodStart:
        typeof subEntity?.current_start === "number" && subEntity.current_start > 0
          ? subEntity.current_start * 1000
          : nowMs,
      currentPeriodEnd: periodEndMs,
      cancelAtPeriodEnd: false,
      updatedAt: nowMs,
    });
  } else if (eventType === "payment.captured" || eventType === "order.paid") {
    // Only credit Pro Pass orders here if this wasn't an un-scoped payment
    const orderId = orderEntity?.id || paymentEntity?.order_id;
    const paidAmount = paymentEntity?.amount ?? orderEntity?.amount;
    if (orderId && paidAmount === plan.amountPaise && !subEntity?.id) {
      await saveUserSubscription(uid, {
        plan: "pro",
        status: "active",
        billingMode: "pass",
        interval,
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentEntity?.id,
        planId: plan.id,
        amountPaise: plan.amountPaise,
        currency: plan.currency,
        currentPeriodStart: nowMs,
        currentPeriodEnd: nowMs + plan.durationDays * 86_400_000,
        cancelAtPeriodEnd: true,
        updatedAt: nowMs,
      });
    }
  } else if (eventType === "subscription.cancelled") {
    const periodEndMs =
      typeof subEntity?.current_end === "number" && subEntity.current_end > 0
        ? subEntity.current_end * 1000
        : nowMs;
    await saveUserSubscription(uid, {
      plan: periodEndMs > nowMs ? "pro" : "free",
      status: "cancelled",
      razorpaySubscriptionId: subEntity?.id,
      currentPeriodEnd: periodEndMs,
      cancelAtPeriodEnd: true,
      updatedAt: nowMs,
    });
  } else if (eventType === "subscription.halted" || eventType === "subscription.completed") {
    await saveUserSubscription(uid, {
      plan: "free",
      status: eventType === "subscription.halted" ? "halted" : "expired",
      razorpaySubscriptionId: subEntity?.id,
      cancelAtPeriodEnd: true,
      updatedAt: nowMs,
    });
  }

  return NextResponse.json({ received: true, event: eventType });
}
