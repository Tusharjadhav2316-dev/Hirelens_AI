import assert from "node:assert/strict";
import crypto from "crypto";
import {
  verifyOrderPaymentSignature,
  verifySubscriptionPaymentSignature,
  verifyWebhookSignature,
  RAZORPAY_PLANS,
} from "../lib/razorpay.ts";
import {
  checkAndConsumePlanQuota,
  getUserEntitlement,
  InMemoryEntitlementStore,
  isSubscriptionActive,
  markWebhookEventIfNew,
  planLimitExceededResponse,
  saveUserSubscription,
} from "../lib/entitlements.ts";

console.log("=== Sprint 12b Razorpay Cryptographic & Quota Entitlement Tests ===\n");

async function runTests() {
  const testSecret = "rzp_test_secret_123456";
  const webhookSecret = "whsec_test_987654";

  // 1. Order signature verification
  const orderId = "order_P001";
  const paymentId = "pay_P001";
  const validOrderSig = crypto
    .createHmac("sha256", testSecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  assert.equal(
    verifyOrderPaymentSignature({ orderId, paymentId, signature: validOrderSig, secret: testSecret }),
    true,
    "Valid Razorpay order signature should pass"
  );
  assert.equal(
    verifyOrderPaymentSignature({ orderId, paymentId, signature: "0".repeat(64), secret: testSecret }),
    false,
    "Tampered Razorpay order signature must fail"
  );

  // 2. Subscription signature verification (paymentId|subscriptionId)
  const subId = "sub_S001";
  const validSubSig = crypto
    .createHmac("sha256", testSecret)
    .update(`${paymentId}|${subId}`)
    .digest("hex");

  assert.equal(
    verifySubscriptionPaymentSignature({ paymentId, subscriptionId: subId, signature: validSubSig, secret: testSecret }),
    true,
    "Valid Razorpay subscription signature should pass"
  );
  assert.equal(
    verifySubscriptionPaymentSignature({ paymentId, subscriptionId: "sub_OTHER", signature: validSubSig, secret: testSecret }),
    false,
    "Mismatched subscriptionId signature must fail"
  );

  // 3. Webhook signature verification
  const rawPayload = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId } } } });
  const validWhSig = crypto.createHmac("sha256", webhookSecret).update(rawPayload).digest("hex");
  assert.equal(verifyWebhookSignature(rawPayload, validWhSig, webhookSecret), true);
  assert.equal(verifyWebhookSignature(rawPayload + " ", validWhSig, webhookSecret), false);

  // 4. Pricing catalog check
  assert.equal(RAZORPAY_PLANS.monthly.amountPaise, 29900);
  assert.equal(RAZORPAY_PLANS.yearly.amountPaise, 249900);

  // 5. Subscription active lifecycle states
  const now = Date.now();
  assert.equal(isSubscriptionActive(null, now), false);
  assert.equal(isSubscriptionActive({ plan: "pro", status: "active", currentPeriodEnd: now + 60_000 }, now), true);
  assert.equal(isSubscriptionActive({ plan: "pro", status: "active", currentPeriodEnd: now - 1000 }, now), false);
  assert.equal(
    isSubscriptionActive({ plan: "pro", status: "cancelled", cancelAtPeriodEnd: true, currentPeriodEnd: now + 60_000 }, now),
    true
  );

  // 6. Tiered Quota Enforcement (Free -> Pro Upgrade)
  const store = new InMemoryEntitlementStore();
  const uid = "user_test_free_to_pro";

  const initial = await getUserEntitlement(uid, now, store);
  assert.equal(initial.plan, "free");
  assert.equal(initial.quotas.agentDaily, 5);
  assert.equal(initial.quotas.jobSearchDaily, 3);

  // Voice & Company modes blocked on Free
  const freeVoice = await checkAndConsumePlanQuota(uid, "interview_voice", { nowMs: now, store });
  assert.equal(freeVoice.allowed, false);
  assert.equal(planLimitExceededResponse(freeVoice).status, 402);

  const freeCompany = await checkAndConsumePlanQuota(uid, "interview_company", { nowMs: now, store });
  assert.equal(freeCompany.allowed, false);

  // 5 agent turns allowed, 6th returns 402 PLAN_LIMIT_REACHED
  for (let i = 1; i <= 5; i++) {
    const res = await checkAndConsumePlanQuota(uid, "agent", { nowMs: now, store });
    assert.equal(res.allowed, true, `Agent turn ${i}/5 should succeed`);
  }
  const sixthAgent = await checkAndConsumePlanQuota(uid, "agent", { nowMs: now, store });
  assert.equal(sixthAgent.allowed, false, "6th Free agent turn must be blocked");
  const limitResp = planLimitExceededResponse(sixthAgent);
  assert.equal(limitResp.status, 402);
  const limitBody = await limitResp.json();
  assert.equal(limitBody.code, "PLAN_LIMIT_REACHED");

  // 2 weekly interviews allowed, 3rd blocked on Free
  assert.equal((await checkAndConsumePlanQuota(uid, "interview_session", { nowMs: now, store })).allowed, true);
  assert.equal((await checkAndConsumePlanQuota(uid, "interview_session", { nowMs: now, store })).allowed, true);
  assert.equal((await checkAndConsumePlanQuota(uid, "interview_session", { nowMs: now, store })).allowed, false);

  // Simulate Razorpay payment verification upgrading user to Pro
  await saveUserSubscription(
    uid,
    {
      plan: "pro",
      status: "active",
      billingMode: "pass",
      interval: "monthly",
      currentPeriodStart: now,
      currentPeriodEnd: now + 30 * 86_400_000,
      cancelAtPeriodEnd: true,
    },
    store
  );

  const proEnt = await getUserEntitlement(uid, now, store);
  assert.equal(proEnt.plan, "pro");
  assert.equal(proEnt.quotas.agentDaily, 100);
  assert.equal(proEnt.quotas.jobSearchDaily, 50);

  // Voice, Company, Agent & Interviews all unlock immediately
  assert.equal((await checkAndConsumePlanQuota(uid, "interview_voice", { nowMs: now, store })).allowed, true);
  assert.equal((await checkAndConsumePlanQuota(uid, "interview_company", { nowMs: now, store })).allowed, true);
  assert.equal((await checkAndConsumePlanQuota(uid, "agent", { nowMs: now, store })).allowed, true);
  assert.equal((await checkAndConsumePlanQuota(uid, "interview_session", { nowMs: now, store })).allowed, true);

  // 7. Webhook idempotency
  assert.equal(await markWebhookEventIfNew("evt_001", "payment.captured", store), true);
  assert.equal(await markWebhookEventIfNew("evt_001", "payment.captured", store), false);

  console.log("ALL 7 RAZORPAY & ENTITLEMENT ASSERTION GROUPS PASSED!");
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
