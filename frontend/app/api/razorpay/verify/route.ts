import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/verifyAuth";
import { saveUserSubscription } from "@/lib/entitlements";
import {
  getRazorpayClient,
  isRazorpayConfigured,
  RAZORPAY_PLANS,
  verifyOrderPaymentSignature,
  verifySubscriptionPaymentSignature,
} from "@/lib/razorpay";

export const runtime = "nodejs";

const VerifyPaymentSchema = z
  .object({
    billingMode: z.enum(["pass", "subscription"]).default("pass"),
    interval: z.enum(["monthly", "yearly"]).default("monthly"),
    razorpay_payment_id: z.string().trim().min(5),
    razorpay_order_id: z.string().trim().optional(),
    razorpay_subscription_id: z.string().trim().optional(),
    razorpay_signature: z.string().trim().min(10),
  })
  .strict();

export async function POST(req: Request) {
  let uid = "";
  try {
    const decoded = await verifyAuth(req, { checkRevoked: true });
    uid = decoded.uid;
  } catch {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  if (!isRazorpayConfigured()) {
    return NextResponse.json(
      { error: "Razorpay credentials are not configured." },
      { status: 503 }
    );
  }

  let body: z.infer<typeof VerifyPaymentSchema>;
  try {
    body = VerifyPaymentSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid payment verification payload." }, { status: 400 });
  }

  const plan = RAZORPAY_PLANS[body.interval];
  const nowMs = Date.now();
  const periodEndMs = nowMs + plan.durationDays * 86_400_000;

  try {
    const razorpay = getRazorpayClient();

    if (body.billingMode === "subscription") {
      const subId = body.razorpay_subscription_id || "";
      if (!subId) {
        return NextResponse.json({ error: "Missing razorpay_subscription_id." }, { status: 400 });
      }

      const validSig = verifySubscriptionPaymentSignature({
        paymentId: body.razorpay_payment_id,
        subscriptionId: subId,
        signature: body.razorpay_signature,
      });
      if (!validSig) {
        return NextResponse.json({ error: "Invalid payment signature." }, { status: 400 });
      }

      const [sub, payment] = await Promise.all([
        razorpay.subscriptions.fetch(subId),
        razorpay.payments.fetch(body.razorpay_payment_id),
      ]);

      const ownerUid = (sub.notes as Record<string, unknown> | undefined)?.firebaseUid;
      if (ownerUid && ownerUid !== uid) {
        return NextResponse.json({ error: "Subscription ownership mismatch." }, { status: 403 });
      }
      if (!["captured", "authorized"].includes(String(payment.status || ""))) {
        return NextResponse.json(
          { error: `Payment is not completed (status: ${payment.status}).` },
          { status: 400 }
        );
      }

      const subCurrentEnd =
        typeof sub.current_end === "number" && sub.current_end > 0
          ? sub.current_end * 1000
          : periodEndMs;

      await saveUserSubscription(uid, {
        plan: "pro",
        status: "active",
        billingMode: "subscription",
        interval: body.interval,
        razorpaySubscriptionId: subId,
        razorpayPaymentId: body.razorpay_payment_id,
        planId: plan.id,
        amountPaise: plan.amountPaise,
        currency: plan.currency,
        currentPeriodStart: nowMs,
        currentPeriodEnd: subCurrentEnd,
        cancelAtPeriodEnd: false,
        updatedAt: nowMs,
      });

      return NextResponse.json({
        success: true,
        plan: "pro",
        billingMode: "subscription",
        currentPeriodEnd: subCurrentEnd,
      });
    }

    const orderId = body.razorpay_order_id || "";
    if (!orderId) {
      return NextResponse.json({ error: "Missing razorpay_order_id." }, { status: 400 });
    }

    const validSig = verifyOrderPaymentSignature({
      orderId,
      paymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature,
    });
    if (!validSig) {
      return NextResponse.json({ error: "Invalid payment signature." }, { status: 400 });
    }

    const [order, payment] = await Promise.all([
      razorpay.orders.fetch(orderId),
      razorpay.payments.fetch(body.razorpay_payment_id),
    ]);

    const ownerUid = (order.notes as Record<string, unknown> | undefined)?.firebaseUid;
    if (ownerUid && ownerUid !== uid) {
      return NextResponse.json({ error: "Order ownership mismatch." }, { status: 403 });
    }
    if (Number(order.amount) !== plan.amountPaise) {
      return NextResponse.json({ error: "Order amount mismatch." }, { status: 400 });
    }
    if (!["captured", "authorized"].includes(String(payment.status || ""))) {
      return NextResponse.json(
        { error: `Payment is not completed (status: ${payment.status}).` },
        { status: 400 }
      );
    }

    await saveUserSubscription(uid, {
      plan: "pro",
      status: "active",
      billingMode: "pass",
      interval: body.interval,
      razorpayOrderId: orderId,
      razorpayPaymentId: body.razorpay_payment_id,
      planId: plan.id,
      amountPaise: plan.amountPaise,
      currency: plan.currency,
      currentPeriodStart: nowMs,
      currentPeriodEnd: periodEndMs,
      cancelAtPeriodEnd: true,
      updatedAt: nowMs,
    });

    return NextResponse.json({
      success: true,
      plan: "pro",
      billingMode: "pass",
      currentPeriodEnd: periodEndMs,
    });
  } catch (err) {
    console.error("[Razorpay Verify] Verification error:", err);
    return NextResponse.json(
      { error: "Could not verify payment with Razorpay." },
      { status: 502 }
    );
  }
}
