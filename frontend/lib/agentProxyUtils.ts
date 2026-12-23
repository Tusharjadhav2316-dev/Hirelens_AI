/**
 * Shared upstream proxy helpers for Next.js -> Python agent-service calls.
 * Handles transient 429/503 retries with bounded backoff and safe non-secret diagnostics.
 */

const MAX_BODY_SNIPPET_LEN = 240;
const MAX_RETRY_AFTER_MS = 3000;

export interface AgentFetchRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Computes bounded retry delay in milliseconds from an optional Retry-After header.
 */
export function computeRetryDelayMs(
  retryAfterHeader: string | null | undefined,
  attemptIndex: number,
  baseDelayMs = 450
): number {
  const raw = (retryAfterHeader || "").trim();
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(Math.round(seconds * 1000), MAX_RETRY_AFTER_MS);
    }
    const parsedDateMs = Date.parse(raw);
    if (Number.isFinite(parsedDateMs)) {
      const deltaMs = parsedDateMs - Date.now();
      if (deltaMs > 0) {
        return Math.min(deltaMs, MAX_RETRY_AFTER_MS);
      }
    }
  }
  const exp = baseDelayMs * Math.pow(2, attemptIndex);
  const jitter = Math.floor(Math.random() * 200);
  return Math.min(exp + jitter, MAX_RETRY_AFTER_MS);
}

/**
 * Sanitizes upstream HTTP error text for server logs without exposing tokens or HTML noise.
 */
export function sanitizeUpstreamBodySnippet(rawText: string): string {
  if (!rawText) return "";
  const stripped = rawText
    .replace(/<[^>]+>/g, " ")
    .replace(/(bearer\s+)[a-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/(gsk_|sk-or-|AIza|rzp_(?:test|live)_)[a-z0-9_-]+/gi, "[REDACTED_KEY]")
    .replace(/\s+/g, " ")
    .trim();
  if (stripped.length <= MAX_BODY_SNIPPET_LEN) return stripped;
  return `${stripped.slice(0, MAX_BODY_SNIPPET_LEN)}...`;
}

/**
 * Formats safe upstream response metadata and body snippet for Vercel function logs.
 */
export function formatUpstreamErrorLog(
  targetUrl: string,
  response: Response,
  rawBodyText: string
): string {
  let host = "unknown-host";
  let path = "";
  try {
    const parsed = new URL(targetUrl);
    host = parsed.host;
    path = parsed.pathname;
  } catch {
    host = "invalid-url";
  }

  const serverHeader = response.headers.get("server") || "";
  const retryAfter = response.headers.get("retry-after") || "";
  const snippet = sanitizeUpstreamBodySnippet(rawBodyText);

  const parts = [`status=${response.status}`, `host=${host}`, `path=${path}`];
  if (serverHeader) parts.push(`server=${serverHeader}`);
  if (retryAfter) parts.push(`retryAfter=${retryAfter}`);
  if (snippet) parts.push(`body="${snippet}"`);
  return `Agent service upstream error (${parts.join(" ")})`;
}

/**
 * Performs fetch against agent-service, retrying briefly on transient 429 or 503 responses.
 */
export async function fetchWithUpstreamRetry(
  url: string,
  init: Omit<RequestInit, "signal">,
  options: AgentFetchRetryOptions = {}
): Promise<Response> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = options.baseDelayMs ?? 450;
  const timeoutMs = options.timeoutMs ?? 90000;
  const fetchFn = options.fetchImpl ?? fetch;

  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: Response;
    try {
      resp = await fetchFn(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }

    if (resp.ok) {
      return resp;
    }

    lastResponse = resp;
    const isRetryable = resp.status === 429 || resp.status === 503;
    if (!isRetryable || attempt === maxAttempts - 1) {
      return resp;
    }

    // Drain failed response body cleanly before retrying to free sockets.
    try {
      await resp.body?.cancel();
    } catch {
      // ignore stream cancel errors
    }

    const waitMs = computeRetryDelayMs(resp.headers.get("retry-after"), attempt, baseDelayMs);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }

  return lastResponse as Response;
}
