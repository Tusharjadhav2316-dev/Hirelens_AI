import React from "react";
import Link from "next/link";

export default function TermsPage() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12 space-y-4">
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Terms of Service</h1>
      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        HireLens AI provides AI-assisted resume optimization, job discovery aggregation, and
        interview preparation tools for educational and personal career practice. Interview prompts
        and coaching notes are generated practice aids and do not represent official employer assessments.
      </p>
      <Link href="/signup" className="text-sm text-indigo-600 hover:underline font-medium inline-block">
        Back to Sign Up
      </Link>
    </main>
  );
}
