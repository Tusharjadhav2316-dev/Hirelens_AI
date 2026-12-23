import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/verifyAuth";
import { checkEndpointRateLimit, rateLimitExceededResponse } from "@/lib/apiRateLimit";
import { getUserEntitlement, isSubscriptionActive } from "@/lib/entitlements";
import {
  getConfiguredSubscriptionPlanId,
  getRazorpayClient,
  getRazorpayKeyId,
  isRazorpayConfigured,
  RAZORPAY_PLANS,
  type BillingInterval,
  type BillingMode,
} from "@/lib/razorpay";

export const runtime = "nodejs";

const CheckoutRequestSchema = z
  .object({
    interval: z.enum(["monthly", "yearly"]).default("monthly"),
    billingMode: z.enum(["pass", "subscription"]).optional(),
  })
  .strict();

export async function POST(req: Request) {
  let uid = "";
  let email = "";
  let name = "";
  try {
    const decoded = await verifyAuth(req, { checkRevoked: true });
    uid = decoded.uid;
    email = typeof decoded.email === "string" ? decoded.email : "";
    name = typeof decoded.name === "string" ? decoded.name : "";
  } catch {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const burst = checkEndpointRateLimit(uid, "razorpay_checkout", 10);
  if (!burst.allowed) {
    return rateLimitExceededResponse(burst.retryAfterSeconds);
  }

  if (!isRazorpayConfigured()) {
    return NextResponse.json(
      { error: "Razorpay billing keys are not configured on the server." },
      { status: 503 }
    );
  }

  let parsedBody: z.infer<typeof CheckoutRequestSchema>;
  try {
    const raw = await req.json();
    parsedBody = CheckoutRequestSchema.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid checkout parameters." }, { status: 400 });
  }

  const entitlement = await getUserEntitlement(uid);
  if (
    isSubscriptionActive({
      plan: entitlement.plan,
      status: entitlement.status,
      currentPeriodEnd: entitlement.currentPeriodEnd,
      cancelAtPeriodEnd: entitlement.cancelAtPeriodEnd,
    })
  ) {
    return NextResponse.json(
      { error: "You already have an active HireLens Pro Career Pass." },
      { status: 409 }
    );
  }

  const interval: BillingInterval = parsedBody.interval;
  const plan = RAZORPAY_PLANS[interval];
  if (!Number.isFinite(plan.amountPaise) || plan.amountPaise < 100) {
    return NextResponse.json(
      { error: "Minimum payable amount is 100 paise (₹1)." },
      { status: 400 }
    );
  }
  const configuredPlanId = getConfiguredSubscriptionPlanId(interval);
  const mode: BillingMode =
    parsedBody.billingMode === "subscription" || (!parsedBody.billingMode && configuredPlanId)
      ? "subscription"
      : "pass";

  try {
    const razorpay = getRazorpayClient();
    const keyId = getRazorpayKeyId();

    if (mode === "subscription") {
      if (!configuredPlanId) {
        return NextResponse.json(
          {
            error: `Auto-renew subscription Plan ID (${plan.envPlanKey}) is not configured. Use Pro Pass checkout instead.`,
          },
          { status: 400 }
        );
      }

      const sub = await razorpay.subscriptions.create({
        plan_id: configuredPlanId,
        total_count: interval === "yearly" ? 5 : 24,
        customer_notify: 1,
        notes: {
          firebaseUid: uid,
          interval,
          planId: plan.id,
          email,
        },
      });

      return NextResponse.json({
        billingMode: "subscription",
        subscriptionId: sub.id,
        keyId,
        amountPaise: plan.amountPaise,
        currency: plan.currency,
        name: "HireLens AI",
        description: `${plan.label} — Recurring Subscription`,
        interval,
        prefill: { name, email },
      });
    }

    const receipt = `hl_${uid.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}_${Date.now().toString(36)}`;
    const order = await razorpay.orders.create({
      amount: plan.amountPaise,
      currency: plan.currency,
      receipt: receipt.slice(0, 40),
      notes: {
        firebaseUid: uid,
        interval,
        planId: plan.id,
        email,
      },
    });

    return NextResponse.json({
      billingMode: "pass",
      orderId: order.id,
      order_id: order.id,
      keyId,
      amount: order.amount,
      amountPaise: order.amount,
      currency: order.currency,
      name: "HireLens AI",
      description: `${plan.label} (${plan.durationDays} days)`,
      interval,
      prefill: { name, email },
    });
  } catch (err) {
    console.error("[Razorpay CreateCheckout] Error:", err);
    const rzpErr = err as { statusCode?: number };
    const status = rzpErr?.statusCode === 401 ? 401 : 500;
    return NextResponse.json(
      {
        error:
          status === 401
            ? "Razorpay API authentication failed."
            : "Unable to initialize Razorpay checkout. Please try again.",
      },
      { status }
    );
  }
}
