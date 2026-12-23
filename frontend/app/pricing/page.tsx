"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Crown, HelpCircle, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  fetchSubscriptionStatus,
  type SubscriptionStatusResponse,
} from "@/lib/razorpayClient";
import PricingCards from "@/components/billing/PricingCards";
import PublicNav from "@/components/public/PublicNav";
import PublicFooter from "@/components/public/PublicFooter";

export default function PricingPage() {
  const { user, loading: authLoading } = useAuth();
  const [subState, setSubState] = useState<SubscriptionStatusResponse | null>(null);
  const [isLoadingSub, setIsLoadingSub] = useState(false);

  const loadSubscription = useCallback(async () => {
    if (!user) {
      setSubState(null);
      return;
    }
    setIsLoadingSub(true);
    try {
      const token = await user.getIdToken();
      const status = await fetchSubscriptionStatus(token);
      setSubState(status);
    } catch {
      // Fail quietly to Free defaults if subscription probe errors
    } finally {
      setIsLoadingSub(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) {
      loadSubscription();
    }
  }, [authLoading, loadSubscription]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950">
      <PublicNav />

      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-20 sm:pt-28 pb-12 sm:pb-16 space-y-8 sm:space-y-12">
        {user && (
          <div>
            <Link
              href="/dashboard/agent"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </Link>
          </div>
        )}

        <div className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
            <Crown className="w-3.5 h-3.5" />
            <span>Simple, Transparent Indian Pricing</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Invest in Your Next Career Leap
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Start free with deterministic ATS scoring & Resume Builder. Upgrade cleanly with UPI, GPay, PhonePe, or Card via Razorpay whenever you need full AI velocity.
          </p>
        </div>

        {isLoadingSub ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          </div>
        ) : (
          <PricingCards
            entitlement={subState?.entitlement}
            razorpayConfigured={subState?.razorpayConfigured ?? true}
            onUpgradeSuccess={loadSubscription}
          />
        )}

        {/* Short FAQ */}
        <div className="max-w-3xl mx-auto grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-indigo-500" />
              <span>Which payment methods work?</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              UPI (GPay, PhonePe, Paytm, BHIM), Debit & Credit Cards, Netbanking, and Wallets powered securely by Razorpay.
            </p>
          </div>
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5 text-indigo-500" />
              <span>When does Pro unlock?</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Immediately after Razorpay payment verification — your quotas upgrade to 100 Agent turns/day, 50 live job searches/day, and Voice Interviews right away.
            </p>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
