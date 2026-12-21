import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyInternalJwt } from "@/lib/verifyInternalJwt";
import {
  checkAndIncrementJobSearchUsage,
  normalizeIndeedJobUrl,
  searchMultiProviderJobs,
  toPublicSearchResponse,
} from "@/lib/jobs";

export const runtime = "nodejs";

const InternalJobSearchSchema = z
  .object({
    keywords: z.string().trim().min(1).max(120),
    location: z.string().trim().max(100).optional().default("India"),
    countryCode: z.string().trim().min(2).max(2).optional().default("in"),
    remote: z.boolean().optional(),
    employmentType: z
      .enum(["full_time", "part_time", "contract", "internship"])
      .optional(),
    postedWithinDays: z.number().int().positive().max(365).optional(),
    resumeText: z.string().max(8000).optional(),
    limit: z.number().int().min(1).max(15).optional().default(8),
  })
  .strict();

export async function POST(req: Request) {
  let authUser: { uid: string };
  try {
    authUser = verifyInternalJwt(req);
  } catch (authError: unknown) {
    const msg = authError instanceof Error ? authError.message : "Unauthorized";
    return NextResponse.json({ error: msg }, { status: 401 });
  }

  const rateCheck = await checkAndIncrementJobSearchUsage(authUser.uid);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      {
        status: "provider_error",
        listings: [],
        message: "Daily or burst job search limit reached. Please wait a moment and retry.",
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = InternalJobSearchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid internal job search request.",
        details: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      },
      { status: 400 }
    );
  }

  const { limit, resumeText, ...searchRequest } = parsed.data;

  try {
    const raw = await searchMultiProviderJobs(searchRequest, {
      allowNearbyCities: true,
      resumeText,
    });
    const pub = toPublicSearchResponse(raw);
    const allNotConfigured =
      pub.providerStatus.length > 0 &&
      pub.providerStatus.every((p) => p.status === "not_configured");

    if (allNotConfigured) {
      return NextResponse.json({
        status: "not_configured",
        listings: [],
        message: "No external job provider API key is configured in this environment.",
      });
    }

    const listings = (pub.jobs || []).slice(0, limit).map((job) => ({
      id: job.id,
      title: job.title,
      company: job.company || "Company Confidential",
      location: job.location || (job.remote === true ? "Remote" : searchRequest.location || "India"),
      source: job.sourceProviders?.[0] || "job_board",
      url: normalizeIndeedJobUrl(job.jobUrl),
      relevant_skills: (job.skills || []).slice(0, 6),
      employment_type: job.employmentType || null,
      posted_at: job.postedAt || null,
      remote: job.remote === true,
    }));

    return NextResponse.json({
      status: listings.length > 0 || pub.overallStatus !== "failed" ? "ok" : "provider_error",
      listings,
      message:
        listings.length > 0
          ? `Found ${listings.length} live opening(s) across connected job providers.`
          : "No active openings matched those exact filters right now. Try broader keywords or location.",
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Live job search failed unexpectedly.";
    return NextResponse.json({
      status: "provider_error",
      listings: [],
      message: msg,
    });
  }
}
