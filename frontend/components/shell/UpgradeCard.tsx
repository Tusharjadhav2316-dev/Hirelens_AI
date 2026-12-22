"use client";

import Link from "next/link";
import { Crown, Sparkles } from "lucide-react";
import { useSubscriptionPlan } from "@/hooks/useSubscriptionPlan";

export default function UpgradeCard() {
  const { isPro, currentPeriodEnd } = useSubscriptionPlan();

  if (isPro) {
    const expiryLabel = currentPeriodEnd
      ? new Date(currentPeriodEnd).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;

    return (
      <div className="mx-3 my-3 p-4 rounded-2xl bg-gradient-to-br from-emerald-50/90 via-indigo-50/50 to-violet-50/70 dark:from-emerald-950/35 dark:via-indigo-950/30 dark:to-violet-950/35 border border-emerald-200/80 dark:border-emerald-800/60 shadow-xs">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-emerald-600/15 dark:bg-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <Crown className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Pro Career Pass
            </span>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300">
            Active
          </span>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400 mb-3">
          {expiryLabel
            ? `All Pro limits & Voice Trainer unlocked through ${expiryLabel}.`
            : "All Pro limits & Voice Interview Trainer are active."}
        </p>
        <Link
          href="/dashboard/settings?tab=subscription"
          className="w-full py-2 px-3 rounded-xl bg-white dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-semibold shadow-2xs transition-all flex items-center justify-center gap-1.5"
        >
          <span>View Plan & Usage</span>
          <span className="text-xs">→</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-3 my-3 p-4 rounded-2xl bg-gradient-to-br from-indigo-50/80 via-violet-50/50 to-purple-50/80 dark:from-indigo-950/40 dark:via-violet-950/20 dark:to-purple-950/40 border border-indigo-100/80 dark:border-indigo-900/50 shadow-xs">
      <div className="flex items-center gap-2 mb-2">
        <div className="w-6 h-6 rounded-lg bg-indigo-600/10 dark:bg-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
          <Sparkles className="w-3.5 h-3.5" />
        </div>
        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          Upgrade to Pro
        </span>
      </div>
      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400 mb-3">
        Get 100 AI Agent runs/day, Voice Interview Trainer & 50 live job searches/day.
      </p>
      <Link
        href="/pricing"
        className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-medium shadow-xs shadow-indigo-500/20 transition-all flex items-center justify-center gap-1.5 active:scale-[0.99]"
      >
        <span>Upgrade Now</span>
        <span className="text-xs">→</span>
      </Link>
    </div>
  );
}
