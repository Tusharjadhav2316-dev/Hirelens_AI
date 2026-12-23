import crypto from "crypto";
import { NextResponse } from "next/server";
import { verifyAuth } from "@/lib/verifyAuth";
import { checkAndConsumePlanQuota, planLimitExceededResponse } from "@/lib/entitlements";
import { fetchWithUpstreamRetry, formatUpstreamErrorLog } from "@/lib/agentProxyUtils";

/**
 * Generates a signed HS256 JWT for internal service-to-service authentication.
 * Payload contains only { uid, sub, iat, exp } and expires in 60 seconds.
 */
function signInternalJwt(uid: string, secret: string): string {
    const header = { alg: "HS256", typ: "JWT" };
    const now = Math.floor(Date.now() / 1000);
    const payload = {
        uid,
        sub: uid,
        iat: now,
        exp: now + 60,
    };

    const base64UrlEncode = (obj: object) =>
        Buffer.from(JSON.stringify(obj)).toString("base64url");

    const encodedHeader = base64UrlEncode(header);
    const encodedPayload = base64UrlEncode(payload);
    const dataToSign = `${encodedHeader}.${encodedPayload}`;

    const signature = crypto
        .createHmac("sha256", secret)
        .update(dataToSign)
        .digest("base64url");

    return `${dataToSign}.${signature}`;
}

export async function POST(req: Request) {
    // 1. Verify caller's Firebase ID token
    let decodedUser: { uid: string };
    try {
        decodedUser = await verifyAuth(req);
    } catch {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!decodedUser || !decodedUser.uid) {
        return NextResponse.json({ error: "Unauthorized: Invalid identity claim" }, { status: 401 });
    }

    // 2. Atomic tier-aware daily rate-limit check (Free: 5/day, Pro: 100/day)
    const quota = await checkAndConsumePlanQuota(decodedUser.uid, "agent");
    if (!quota.allowed) {
        return planLimitExceededResponse(quota);
    }

    // 3. Validate internal service secret configuration
    const secret = process.env.INTERNAL_AGENT_JWT_SECRET;
    if (!secret || !secret.trim()) {
        console.error("Internal Auth Error: INTERNAL_AGENT_JWT_SECRET is not configured server-side.");
        return NextResponse.json(
            { error: "Server configuration error: missing internal authentication secret." },
            { status: 500 }
        );
    }

    // 4. Resolve target Python agent service URL
    const agentServiceUrl = process.env.AGENT_SERVICE_URL || "http://127.0.0.1:8000";

    // 5. Mint 60-second HS256 JWT carrying the verified Firebase UID
    const internalJwt = signInternalJwt(decodedUser.uid, secret.trim());

    // 5. Read incoming request body safely to forward
    let requestBodyText = "";
    try {
        requestBodyText = await req.text();
    } catch (readErr) {
        console.error("Failed to read request body:", readErr);
        return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    // 6. Upstream proxy request with bounded retry on transient 429/503 & 120s timeout
    const targetUrl = `${agentServiceUrl.replace(/\/$/, "")}/chat`;
    let upstreamResponse: Response;
    try {
        upstreamResponse = await fetchWithUpstreamRetry(
            targetUrl,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Accept": "application/x-ndjson, application/json",
                    "User-Agent": "HireLens-Frontend/1.0",
                    "X-Internal-Auth": internalJwt,
                },
                body: requestBodyText || "{}",
            },
            { maxAttempts: 3, timeoutMs: 120000 }
        );
    } catch (networkError: unknown) {
        const err = networkError as { name?: string; message?: string };
        const isAbort = err?.name === "AbortError";
        console.error(
            "Agent Service Proxy Connection Error:",
            isAbort ? "Request timed out after 120s" : err?.message || "Unknown network error"
        );
        return NextResponse.json(
            { error: "Agent service is currently unavailable." },
            { status: 502 }
        );
    }

    // 7. Check for upstream HTTP error responses with safe diagnostic details
    if (!upstreamResponse.ok) {
        const rawErrBody = await upstreamResponse.text().catch(() => "");
        console.error(formatUpstreamErrorLog(targetUrl, upstreamResponse, rawErrBody));

        const status =
            upstreamResponse.status >= 400 && upstreamResponse.status < 600
                ? upstreamResponse.status
                : 502;
        const retryAfter = upstreamResponse.headers.get("retry-after");
        const headers: Record<string, string> = {};
        if (retryAfter) {
            headers["Retry-After"] = retryAfter;
        }

        const errorMessage =
            status === 429
                ? "AI Agent service is temporarily busy (upstream rate limit 429). Please wait a few seconds and try again."
                : "Agent service returned an error response.";

        return NextResponse.json({ error: errorMessage }, { status, headers });
    }

    if (!upstreamResponse.body) {
        console.error("Agent service returned an empty response body.");
        return NextResponse.json(
            { error: "Agent service returned an empty stream." },
            { status: 502 }
        );
    }

    // 8. Stream NDJSON response back to client unmodified
    return new Response(upstreamResponse.body, {
        headers: {
            "Content-Type": "application/x-ndjson",
            "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff",
        },
    });
}
