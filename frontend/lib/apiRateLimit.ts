import { NextResponse } from "next/server";

interface BucketState {
  timestamps: number[];
}

const MAX_BUCKET_ENTRIES = 2000;
const buckets = new Map<string, BucketState>();

export interface EndpointRateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

/**
 * Lightweight bounded per-user sliding-window burst limiter for AI & session endpoints.
 */
export function checkEndpointRateLimit(
  uid: string,
  scope: string,
  maxRequests: number,
  windowMs = 60_000
): EndpointRateLimitResult {
  const cleanUid = (uid || "").trim();
  if (!cleanUid) {
    return { allowed: true };
  }

  const now = Date.now();
  const key = `${scope}:${cleanUid}`;
  const existing = buckets.get(key);
  const recent = (existing?.timestamps || []).filter((ts) => now - ts < windowMs);

  if (recent.length >= maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    buckets.set(key, { timestamps: recent });
    return { allowed: false, retryAfterSeconds };
  }

  recent.push(now);
  if (buckets.size >= MAX_BUCKET_ENTRIES && !buckets.has(key)) {
    const firstKey = buckets.keys().next().value;
    if (firstKey) buckets.delete(firstKey);
  }
  buckets.set(key, { timestamps: recent });
  return { allowed: true };
}

export function rateLimitExceededResponse(retryAfterSeconds = 30): NextResponse {
  return NextResponse.json(
    {
      error: "Too many requests in a short window. Please wait a moment and try again.",
      code: "RATE_LIMIT_EXCEEDED",
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSeconds) },
    }
  );
}
