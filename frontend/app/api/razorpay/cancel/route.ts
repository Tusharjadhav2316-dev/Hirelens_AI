import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { saveUserSubscription, type SubscriptionRecord } from "@/lib/entitlements";
import { getRazorpayClient, isRazorpayConfigured } from "@/lib/razorpay";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let uid = "";
  try {
    const decoded = await verifyAuth(req, { checkRevoked: true });
    uid = decoded.uid;
  } catch {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const db = getAdminDb();
    const snap = await db.doc(`users/${uid}/subscription/current`).get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "No active Pro subscription found." },
        { status: 404 }
      );
    }

    const current = snap.data() as SubscriptionRecord;
    if (current.plan !== "pro") {
      return NextResponse.json(
        { error: "Your account is already on the Free tier." },
        { status: 400 }
      );
    }

    const nowMs = Date.now();
    if (current.billingMode === "subscription" && current.razorpaySubscriptionId) {
      if (!isRazorpayConfigured()) {
        return NextResponse.json(
          { error: "Razorpay credentials not configured on server." },
          { status: 503 }
        );
      }
      const razorpay = getRazorpayClient();
      await razorpay.subscriptions.cancel(current.razorpaySubscriptionId, true);
    }

    await saveUserSubscription(uid, {
      ...current,
      status: current.billingMode === "subscription" ? "cancelled" : current.status,
      cancelAtPeriodEnd: true,
      updatedAt: nowMs,
    });

    return NextResponse.json({
      success: true,
      cancelAtPeriodEnd: true,
      currentPeriodEnd: current.currentPeriodEnd || nowMs,
      message:
        current.billingMode === "subscription"
          ? "Auto-renewal cancelled. Your Pro access continues until the end of your current billing period."
          : "Your Pro Career Pass is non-renewing and will remain active until expiry.",
    });
  } catch (err) {
    console.error("[Razorpay Cancel] Error cancelling subscription:", err);
    return NextResponse.json(
      { error: "Unable to cancel subscription right now." },
      { status: 502 }
    );
  }
}
