"use client";

import React from "react";
import { Building2, Sparkles } from "lucide-react";

interface CompanyNameFieldProps {
  companyName: string;
  onCompanyNameChange: (val: string) => void;
  error?: string | null;
}

export default function CompanyNameField({
  companyName,
  onCompanyNameChange,
  error,
}: CompanyNameFieldProps) {
  return (
    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-800/60 shadow-xs space-y-2">
      <label
        htmlFor="company-name-input"
        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200"
      >
        <Building2 className="w-3.5 h-3.5 text-emerald-500" />
        <span>Company name *</span>
      </label>

      <input
        id="company-name-input"
        type="text"
        required
        value={companyName}
        onChange={(e) => onCompanyNameChange(e.target.value)}
        placeholder="e.g., Stripe, Razorpay, Google"
        maxLength={80}
        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
      />

      <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
        <span>Questions are AI-generated practice questions, not actual company questions.</span>
      </p>

      {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}
    </div>
  );
}
