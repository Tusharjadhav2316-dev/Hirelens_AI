"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  GithubAuthProvider,
  GoogleAuthProvider,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
import { getUserProfile } from "@/lib/profileService";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface SocialAuthButtonsProps {
  className?: string;
  onSuccess?: () => void;
  onError?: (errMessage: string) => void;
}

type OAuthProviderKey = "google" | "github";

function getOAuthErrorMessage(err: unknown, providerLabel: string): string {
  const firebaseErr = err as { code?: string; message?: string };
  switch (firebaseErr?.code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Sign-in cancelled.";
    case "auth/account-exists-with-different-credential":
      return "An account already exists with this email using a different sign-in method (such as Google or Email). Sign in with that method first.";
    case "auth/operation-not-allowed":
      return `${providerLabel} sign-in is not enabled in Firebase Authentication settings.`;
    case "auth/unauthorized-domain":
      return "This domain is not authorized in Firebase Authentication settings.";
    case "auth/network-request-failed":
      return "Network error during sign-in. Please check your connection and try again.";
    default:
      return firebaseErr?.message || `Failed to sign in with ${providerLabel}.`;
  }
}

export default function SocialAuthButtons({
  className = "",
  onSuccess,
  onError,
}: SocialAuthButtonsProps) {
  const router = useRouter();
  const [loadingProvider, setLoadingProvider] = useState<OAuthProviderKey | null>(null);

  // Handle redirect-based OAuth completions (mobile or popup-blocked fallback)
  useEffect(() => {
    let cancelled = false;

    const completeRedirect = async () => {
      try {
        const result = await getRedirectResult(auth);
        if (cancelled || !result?.user) return;
        try {
          await getUserProfile(result.user.uid);
        } catch (profileErr) {
          console.warn("Profile initialization warning after OAuth redirect:", profileErr);
        }
        if (onSuccess) {
          onSuccess();
        } else {
          router.push("/dashboard/agent");
        }
      } catch (err) {
        if (cancelled) return;
        console.error("OAuth redirect sign in error:", err);
        const msg = getOAuthErrorMessage(err, "OAuth");
        if (onError) onError(msg);
        else toast.error(msg);
      }
    };

    completeRedirect();
    return () => {
      cancelled = true;
    };
  }, [onError, onSuccess, router]);

  const handleProviderSignIn = async (providerKey: OAuthProviderKey) => {
    const providerLabel = providerKey === "google" ? "Google" : "GitHub";
    const provider =
      providerKey === "google" ? new GoogleAuthProvider() : new GithubAuthProvider();

    if (provider instanceof GoogleAuthProvider) {
      provider.setCustomParameters({ prompt: "select_account" });
    } else {
      provider.addScope("read:user");
      provider.addScope("user:email");
    }

    try {
      setLoadingProvider(providerKey);
      const cred = await signInWithPopup(auth, provider);
      if (cred.user) {
        try {
          await getUserProfile(cred.user.uid);
        } catch (profileErr) {
          console.warn("Profile initialization warning after OAuth popup:", profileErr);
        }
      }
      if (onSuccess) {
        onSuccess();
      } else {
        router.push("/dashboard/agent");
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "auth/popup-blocked") {
        await signInWithRedirect(auth, provider);
        return;
      }
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        console.warn(`${providerLabel} sign-in popup dismissed:`, code);
      } else {
        console.error(`${providerLabel} sign in error:`, err);
      }
      const msg = getOAuthErrorMessage(err, providerLabel);
      if (onError) onError(msg);
      else toast.error(msg);
    } finally {
      setLoadingProvider(null);
    }
  };

  return (
    <div className={cn("grid grid-cols-2 gap-3", className)}>
      {/* Google Sign In */}
      <button
        type="button"
        onClick={() => handleProviderSignIn("google")}
        disabled={loadingProvider !== null}
        className="flex items-center justify-center gap-2 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
        aria-label="Sign in with Google"
      >
        {loadingProvider === "google" ? (
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
        ) : (
          <Image
            src="/icons/google.svg"
            alt="Google"
            width={16}
            height={16}
            className="w-4 h-4"
          />
        )}
        <span>Google</span>
      </button>

      {/* GitHub Sign In */}
      <button
        type="button"
        onClick={() => handleProviderSignIn("github")}
        disabled={loadingProvider !== null}
        className="flex items-center justify-center gap-2 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
        aria-label="Sign in with GitHub"
      >
        {loadingProvider === "github" ? (
          <Loader2 className="w-4 h-4 animate-spin text-slate-600 dark:text-slate-300" />
        ) : (
          <Image
            src="/icons/github.svg"
            alt="GitHub"
            width={16}
            height={16}
            className="w-4 h-4 dark:invert"
          />
        )}
        <span>GitHub</span>
      </button>
    </div>
  );
}
