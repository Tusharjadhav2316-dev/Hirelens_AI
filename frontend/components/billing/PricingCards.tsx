"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Crown, Loader2, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { startRazorpayCheckout } from "@/lib/razorpayClient";
import type { BillingInterval } from "@/lib/razorpay";
import type { EntitlementSnapshot } from "@/lib/entitlements";
import { toast } from "sonner";

interface PricingCardsProps {
  entitlement?: EntitlementSnapshot | null;
  razorpayConfigured?: boolean;
  onUpgradeSuccess?: () => void;
}

const FREE_FEATURES = [
  "Unlimited Resume Builder & PDF Exports",
  "Deterministic ATS Score & Section Breakdown",
  "5 AI Career Agent turns per day",
  "3 Live Job Searches per day",
  "2 Text Interview Trainer sessions per week",
  "5 AI Rewrites, Cover Letters & Coach messages / day",
];

const PRO_FEATURES = [
  "100 AI Career Agent turns per day",
  "50 Live Multi-Provider Job Searches per day",
  "Unlimited AI Resume Rewrites, Cover Letters & Career Coach",
  "Voice Interview Trainer (Speech-to-Text & AI Voice)",
  "Company-Specific & Custom Interview Modes unlocked",
  "Priority Groq + Gemini multi-provider fast inference",
];

export default function PricingCards({
  entitlement,
  razorpayConfigured = true,
  onUpgradeSuccess,
}: PricingCardsProps) {
  const { user } = useAuth();
  const router = useRouter();
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const isProActive = entitlement?.plan === "pro";
  const priceDisplay = interval === "monthly" ? "₹299" : "₹2,499";
  const periodLabel = interval === "monthly" ? "/month" : "/year";

  const handleCheckout = async () => {
    if (!user) {
      toast.info("Please sign in to upgrade to HireLens Pro.");
      router.push("/login");
      return;
    }

    if (isProActive) {
      toast.info("You already have an active HireLens Pro Career Pass.");
      return;
    }

    if (!razorpayConfigured) {
      toast.error("Razorpay payment keys are not configured on this environment yet.");
      return;
    }

    setIsCheckingOut(true);
    try {
      const token = await user.getIdToken();
      await startRazorpayCheckout({
        token,
        interval,
        onSuccess: () => {
          setIsCheckingOut(false);
          toast.success("Welcome to HireLens Pro! All Pro features are now unlocked.");
          onUpgradeSuccess?.();
        },
        onError: (msg) => {
          setIsCheckingOut(false);
          toast.error(msg);
        },
        onDismiss: () => {
          setIsCheckingOut(false);
          toast.info("Payment cancelled. No charge was made.");
        },
      });
    } catch (err) {
      setIsCheckingOut(false);
      toast.error(err instanceof Error ? err.message : "Could not launch payment checkout.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Billing Interval Toggle */}
      <div className="flex justify-center">
        <div className="inline-flex items-center p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setInterval("monthly")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              interval === "monthly"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            Monthly (30 Days)
          </button>
          <button
            type="button"
            onClick={() => setInterval("yearly")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              interval === "yearly"
                ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <span>Yearly (365 Days)</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
              Save 30%
            </span>
          </button>
        </div>
      </div>

      {/* Plan Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
        {/* Free Plan */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-between shadow-xs">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Free Tier
              </span>
              {!isProActive && user && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  Current Plan
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white">
                ₹0
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">/forever</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Build your resume, check deterministic ATS scores, and explore HireLens AI daily.
            </p>

            <ul className="space-y-2.5 pt-2">
              {FREE_FEATURES.map((feat) => (
                <li
                  key={feat}
                  className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300"
                >
                  <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-6">
            <button
              type="button"
              onClick={() => router.push(user ? "/dashboard/agent" : "/signup")}
              className="w-full py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              {user ? "Continue on Free Plan" : "Get Started Free"}
            </button>
          </div>
        </div>

        {/* Pro Career Pass */}
        <div className="relative rounded-3xl bg-gradient-to-b from-indigo-50/80 via-white to-white dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900 border-2 border-indigo-500 dark:border-indigo-500/80 p-6 sm:p-8 flex flex-col justify-between shadow-lg shadow-indigo-500/10">
          <div className="absolute -top-3 right-6 px-3 py-1 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 text-white text-[11px] font-bold flex items-center gap-1 shadow-sm">
            <Sparkles className="w-3 h-3" />
            <span>Most Popular</span>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                <Crown className="w-3.5 h-3.5" />
                Pro Career Pass
              </span>
              {isProActive && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                  Active
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white">
                {priceDisplay}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">{periodLabel}</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Full power for active job seekers — voice interviews, live job boards, and unlimited AI.
            </p>

            <ul className="space-y-2.5 pt-2">
              {PRO_FEATURES.map((feat) => (
                <li
                  key={feat}
                  className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-medium"
                >
                  <Zap className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-6 space-y-2.5">
            <button
              type="button"
              disabled={isCheckingOut || isProActive}
              onClick={handleCheckout}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-md shadow-indigo-500/25 transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {isCheckingOut ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Opening Razorpay Checkout...</span>
                </>
              ) : isProActive ? (
                <span>Pro Career Pass Active</span>
              ) : (
                <span>Upgrade with UPI / Card — {priceDisplay}</span>
              )}
            </button>

            <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>Secured by Razorpay • UPI, GPay, PhonePe, Cards & Netbanking</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
