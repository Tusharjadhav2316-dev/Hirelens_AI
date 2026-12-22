"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import {
  fetchSubscriptionStatus,
  SUBSCRIPTION_UPDATED_EVENT,
  type SubscriptionStatusResponse,
} from "@/lib/razorpayClient";

const CACHE_TTL_MS = 15_000;

let cachedUid: string | null = null;
let cachedAt = 0;
let cachedResponse: SubscriptionStatusResponse | null = null;
let inflightPromise: Promise<SubscriptionStatusResponse> | null = null;

async function getCachedSubscription(
  uid: string,
  getToken: () => Promise<string>,
  forceRefresh = false
): Promise<SubscriptionStatusResponse> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedUid === uid &&
    cachedResponse &&
    now - cachedAt < CACHE_TTL_MS
  ) {
    return cachedResponse;
  }

  if (!forceRefresh && cachedUid === uid && inflightPromise) {
    return inflightPromise;
  }

  cachedUid = uid;
  inflightPromise = getToken()
    .then((token) => fetchSubscriptionStatus(token))
    .then((res) => {
      cachedResponse = res;
      cachedAt = Date.now();
      return res;
    })
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

export function useSubscriptionPlan() {
  const { user, loading: authLoading } = useAuth();
  const [status, setStatus] = useState<SubscriptionStatusResponse | null>(
    user?.uid && cachedUid === user.uid ? cachedResponse : null
  );
  const [loading, setLoading] = useState<boolean>(Boolean(user && !status));

  const refresh = useCallback(
    async (forceRefresh = true) => {
      if (!user?.uid) {
        setStatus(null);
        setLoading(false);
        return;
      }
      try {
        const res = await getCachedSubscription(
          user.uid,
          () => user.getIdToken(),
          forceRefresh
        );
        setStatus(res);
      } catch {
        // Keep safe Free defaults if background probe fails
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user?.uid) {
      cachedUid = null;
      cachedResponse = null;
      setStatus(null);
      setLoading(false);
      return;
    }

    refresh(false);

    const handleUpdated = () => {
      refresh(true);
    };
    window.addEventListener(SUBSCRIPTION_UPDATED_EVENT, handleUpdated);
    return () => {
      window.removeEventListener(SUBSCRIPTION_UPDATED_EVENT, handleUpdated);
    };
  }, [authLoading, refresh, user]);

  const entitlement = status?.entitlement ?? null;
  const isPro = entitlement?.plan === "pro";

  return {
    loading: authLoading || loading,
    isPro,
    plan: entitlement?.plan ?? "free",
    currentPeriodEnd: entitlement?.currentPeriodEnd,
    entitlement,
    status,
    refresh,
  };
}
