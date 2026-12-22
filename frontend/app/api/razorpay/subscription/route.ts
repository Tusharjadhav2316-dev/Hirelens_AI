import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import { getUserEntitlement } from "@/lib/entitlements";
import {
  getConfiguredSubscriptionPlanId,
  isRazorpayConfigured,
  RAZORPAY_PLANS,
} from "@/lib/razorpay";

export const runtime = "nodejs";

export async function GET(req: Request) {
  let uid = "";
  try {
    const decoded = await verifyAuth(req);
    uid = decoded.uid;
  } catch {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const entitlement = await getUserEntitlement(uid);

  return NextResponse.json({
    razorpayConfigured: isRazorpayConfigured(),
    subscriptionPlansConfigured: Boolean(
      getConfiguredSubscriptionPlanId("monthly") && getConfiguredSubscriptionPlanId("yearly")
    ),
    entitlement,
    plans: Object.values(RAZORPAY_PLANS).map((p) => ({
      id: p.id,
      interval: p.interval,
      label: p.label,
      tagline: p.tagline,
      amountPaise: p.amountPaise,
      amountInr: p.amountInr,
      currency: p.currency,
      durationDays: p.durationDays,
      periodLabel: p.periodLabel,
      savingsBadge: p.savingsBadge,
    })),
  });
}
