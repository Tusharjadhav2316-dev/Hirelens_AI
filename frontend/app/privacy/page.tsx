import React from "react";
import Link from "next/link";

export default function PrivacyPage() {
  return (
    <main className="max-w-3xl mx-auto px-6 py-12 space-y-4">
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Privacy Policy</h1>
      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        User sessions, resumes, and interview trainer transcripts are scoped strictly to your
        authenticated Firebase user account and can be permanently deleted at any time from your
        session history. Camera frames remain strictly client-side in browser memory and are never uploaded.
      </p>
      <Link href="/signup" className="text-sm text-indigo-600 hover:underline font-medium inline-block">
        Back to Sign Up
      </Link>
    </main>
  );
}
