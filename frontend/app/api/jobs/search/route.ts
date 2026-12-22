/**
 * Authenticated Multi-Provider Job Search API Route
 * Sprint 12 - Workstream A (Day 7)
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/verifyAuth";
import { getUserEntitlement } from "@/lib/entitlements";
import {
  checkAndIncrementJobSearchUsage,
  searchMultiProviderJobs,
  toPublicSearchResponse,
} from "@/lib/jobs";

export const runtime = "nodejs";

const JobSearchRequestSchema = z
  .object({
    keywords: z.string().trim().min(1, "Search keywords are required").max(120),
    location: z.string().trim().max(100).optional().default("India"),
    countryCode: z.string().trim().min(2).max(2).optional().default("in"),
    remote: z.boolean().optional(),
    employmentType: z
      .enum(["full_time", "part_time", "contract", "internship"])
      .optional(),
    experienceLevel: z.string().trim().max(50).optional(),
    salaryMin: z.number().nonnegative().optional(),
    salaryMax: z.number().nonnegative().optional(),
    postedWithinDays: z.number().int().positive().max(365).optional(),
    page: z.number().int().min(1).max(20).optional(),
    allowNearbyCities: z.boolean().optional().default(false),
    resumeText: z.string().max(8000).optional(),
  })
  .strict();

export async function POST(req: Request) {
  // 1. Mandatory Firebase Authentication
  let decodedUser: { uid: string };
  try {
    decodedUser = await verifyAuth(req);
  } catch {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  if (!decodedUser?.uid) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  // 2. Tier-aware Per-User Daily & Burst Rate Limiting (Free: 3/day, Pro: 50/day)
  const entitlement = await getUserEntitlement(decodedUser.uid);
  const rateCheck = await checkAndIncrementJobSearchUsage(decodedUser.uid, {
    dailyLimit: entitlement.quotas.jobSearchDaily,
  });
  if (!rateCheck.allowed) {
    if (rateCheck.reason === "DAILY_LIMIT_REACHED") {
      return NextResponse.json(
        {
          error: `Daily job search limit reached (${rateCheck.dailyLimit}/day on ${entitlement.plan === "free" ? "Free Tier" : "Pro"}). Upgrade to HireLens Pro Career Pass for 50 live searches/day.`,
          code: "PLAN_LIMIT_REACHED",
          plan: entitlement.plan,
          scope: "job_search",
          used: rateCheck.dailyCount,
          limit: rateCheck.dailyLimit,
          upgradeUrl: "/pricing",
        },
        { status: 402 }
      );
    }
    return NextResponse.json(
      {
        error: "Too many job searches in a short period. Please wait a moment and try again.",
        code: rateCheck.reason,
        retryAfterSeconds: rateCheck.retryAfterSeconds ?? 60,
      },
      { status: 429 }
    );
  }

  // 3. Strict Input Validation
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const parsed = JobSearchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid job search request",
        details: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400 }
    );
  }

  const { allowNearbyCities, resumeText, ...searchRequest } = parsed.data;

  // 4. Execute Multi-Provider Orchestrator (server-side secrets & quota protection)
  try {
    const result = await searchMultiProviderJobs(searchRequest, {
      allowNearbyCities,
      resumeText,
    });

    const publicPayload = toPublicSearchResponse(result);
    const statusCode = result.overallStatus === "failed" ? 502 : 200;

    return NextResponse.json(publicPayload, { status: statusCode });
  } catch {
    return NextResponse.json(
      { error: "Job search failed unexpectedly. Please retry." },
      { status: 500 }
    );
  }
}
