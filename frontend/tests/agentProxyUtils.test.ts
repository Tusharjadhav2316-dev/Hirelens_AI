import assert from "node:assert/strict";
import {
  computeRetryDelayMs,
  fetchWithUpstreamRetry,
  formatUpstreamErrorLog,
  sanitizeUpstreamBodySnippet,
} from "../lib/agentProxyUtils";

async function runTests() {
  // 1. Retry-After parsing and cap at 3000ms
  assert.equal(computeRetryDelayMs("2", 0), 2000);
  assert.equal(computeRetryDelayMs("60", 0), 3000);
  const expDelay = computeRetryDelayMs(null, 0, 200);
  assert.ok(expDelay >= 200 && expDelay < 400);

  // 2. Sanitization strips HTML tags and secrets
  const sanitized = sanitizeUpstreamBodySnippet(
    "<html><body>Error Bearer abc.def.ghi key gsk_1234567890</body></html>"
  );
  assert.ok(!sanitized.includes("<html>"));
  assert.ok(!sanitized.includes("abc.def.ghi"));
  assert.ok(!sanitized.includes("gsk_1234567890"));
  assert.ok(sanitized.includes("[REDACTED]"));
  assert.ok(sanitized.includes("[REDACTED_KEY]"));

  // 3. Log formatter captures status, host, server header, and Retry-After
  const sampleResp = new Response("Too Many Requests from upstream", {
    status: 429,
    headers: { server: "cloudflare", "retry-after": "5" },
  });
  const formatted = formatUpstreamErrorLog("https://agent.example.com/chat", sampleResp, "Too Many Requests from upstream");
  assert.ok(formatted.includes("status=429"));
  assert.ok(formatted.includes("host=agent.example.com"));
  assert.ok(formatted.includes("server=cloudflare"));
  assert.ok(formatted.includes("retryAfter=5"));

  // 4. Recovers when upstream returns transient 429 then 200
  let calls = 0;
  const recovered = await fetchWithUpstreamRetry(
    "https://agent.example.com/chat",
    { method: "POST", body: "{}" },
    {
      maxAttempts: 3,
      baseDelayMs: 5,
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response("busy", { status: 429, headers: { "retry-after": "0" } });
        }
        return new Response('{"type":"done"}\n', { status: 200 });
      },
    }
  );
  assert.equal(calls, 2);
  assert.equal(recovered.status, 200);

  // 5. Does not retry non-retryable 401
  let authCalls = 0;
  const unauth = await fetchWithUpstreamRetry(
    "https://agent.example.com/chat",
    { method: "POST", body: "{}" },
    {
      maxAttempts: 3,
      baseDelayMs: 5,
      fetchImpl: async () => {
        authCalls += 1;
        return new Response("unauthorized", { status: 401 });
      },
    }
  );
  assert.equal(authCalls, 1);
  assert.equal(unauth.status, 401);

  console.log("ALL_AGENT_PROXY_UTILS_TESTS_PASSED");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
