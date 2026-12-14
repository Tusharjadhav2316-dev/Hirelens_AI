# HireLens 2.0 — API Keys & Setup

> Every external service the project actually depends on, confirmed via Sprint 1 discovery. Add a new entry the first day a service is confirmed in use — not in anticipation of it being added later. This file previously listed Gemini, PostgreSQL, and CrewAI as settled facts; per design review, those become entries only once `PROJECT_DISCOVERY.md` confirms them.

## Status: Pending Sprint 1 Verification
Sprint 1, Day 1 searches the codebase for SDK imports and API-key-shaped environment variables. Whatever is actually found gets a full entry below, using this template:

```
## <Service Name>
- **Purpose:** what it's used for in this project specifically
- **Pricing:** current pricing model
- **Free tier:** yes/no, with current limits (verify at time of writing — limits change)
- **How to get a key:** exact steps
- **Env variable name:** exact name as used in this codebase
- **Rate limits:** current limits relevant to this project's usage
- **Security:** never commit; storage location confirmed for this codebase
- **Alternatives:** if relevant
- **How to test the key in isolation:** a minimal standalone check before wiring it into a service
```

## Confirmed Services

### OpenRouter (Gemini API Proxy)
- **Purpose:** Used for all resume improvements, job matching insights, and cover letter generation backend calls.
- **Pricing:** Variable pay-per-token pricing based on the model (using `google/gemini-2.0-flash-lite-001`).
- **Free tier:** No.
- **How to get a key:** Create an account at https://openrouter.ai, add credits, and generate an API key.
- **Env variable name:** `OPENROUTER_API_KEY`
- **Rate limits:** Dependent on OpenRouter tier / credits.
- **Security:** Stored in local `.env`, never committed to the repository.
- **Alternatives:** Direct connection to Google Gemini API (via Google AI Studio).
- **How to test the key in isolation:**
  ```bash
  curl https://openrouter.ai/api/v1/chat/completions \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer YOUR_OPENROUTER_API_KEY" \
    -d '{
      "model": "google/gemini-2.0-flash-lite-001",
      "messages": [{"role": "user", "content": "Hello"}]
    }'
  ```

### Firebase Admin SDK
- **Purpose:** Used server-side in API routes to verify client-side Firebase Auth ID tokens.
- **Pricing:** Free.
- **Free tier:** Yes, subject to standard Spark/Blaze plan free tiers.
- **How to get a key:** Navigate to Firebase Console -> Project Settings -> Service Accounts, click "Generate new private key", and extract `project_id`, `client_email`, and `private_key` from the downloaded JSON file.
- **Env variable name:** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` (ensure private key retains newline structure or is formatted properly).
- **Rate limits:** Standard Firebase Authentication limits.
- **Security:** Stored only in local `.env` file, never committed.
- **Alternatives:** None.
- **How to test the key in isolation:** Run the typescript compiler build checks to verify imports, and check that a request returns `401 Unauthorized` without a valid token.

### Internal Agent Service Auth (Sprint 8)
- **Purpose:** Signs/verifies the short-lived internal JWT the Next.js proxy uses to authenticate itself to `agent-service` on behalf of a verified user — see `20_Decision_Log.md`.
- **Pricing:** N/A (self-generated secret, not a third-party service).
- **Free tier:** N/A.
- **How to get a key:** Generate a random 256-bit secret (e.g. `openssl rand -hex 32`); set the same value in both the Next.js and `agent-service` environments.
- **Env variable name:** `INTERNAL_AGENT_JWT_SECRET` (both services).
- **Rate limits:** N/A.
- **Security:** Never committed; never exposed to the client; rotate independently of Firebase/OpenRouter credentials if compromised.
- **Alternatives:** mTLS between the two services (deferred — adds certificate management overhead not justified until the agent-service handles higher-sensitivity traffic than it does today).
- **How to test the key in isolation:** Call `/api/agent/chat` without a valid Firebase token and confirm `401`; call `agent-service`'s `/chat` directly without the internal JWT header and confirm it rejects the request even with a well-formed body.

### Job Search Provider (Sprint 8 — Not Yet Provisioned)
- **Purpose:** Backs the `JobSearchTool`'s `JobProviderAdapter` for live job listings.
- **Status:** **No key provisioned as of Sprint 8 planning.** `JobSearchTool` ships against a `NullJobProvider` that returns a clear "not configured" result rather than fabricated listings (see `20_Decision_Log.md`, "Job Search ships behind a provider abstraction"). This entry gets filled in with the full template above the day a real provider (e.g. JSearch/RapidAPI, Adzuna) is actually selected and a key is provisioned — not before, per this file's own "no speculative entries" rule.

## Adding a New API to This Doc
Every entry must include all fields in the template above. No exceptions — half-documented APIs cause the most painful debugging sessions. Do not add a speculative entry for a service the project doesn't use yet just because a future sprint might need one — add it when that sprint actually confirms the need.

### Speech Provider — STT & TTS (Sprint 10)
- **Purpose:** Backs the AI Interview Trainer's speech-to-text (candidate answers) and text-to-speech (AI interviewer voice) via the `SpeechProviderAdapter`.
- **Status:** **Not yet provisioned as of Sprint 10 planning.** The Trainer ships with a `NullSpeechProvider` that returns an explicit "voice not configured" state and falls back to text mode — it never fabricates audio or transcripts. The reference provider identified during the JARVIS audit is Sarvam AI (`api.sarvam.ai`, `saaras:v3` for STT / `bulbul:v3` for TTS), which JARVIS uses successfully in production.
- **Env variable names:** `SPEECH_PROVIDER` (e.g. `sarvam` | `null`), `SPEECH_PROVIDER_API_KEY`.
- **Security:** Server-side only — the key must never reach the browser. Both voice routes call `verifyAuth(req)` before any provider call; an unauthenticated voice endpoint would be an unmetered path to a paid API (the exact flaw found in JARVIS's routes — see `16_JARVIS_Reuse_Analysis.md` §5).
- **Cost control:** Per-request audio size/duration caps and TTS text-length caps, plus per-session call ceilings and the existing per-user daily `agentUsage` counter.
- **Alternatives:** Browser Web Speech API (no key, no cost, but unreliable cross-browser `SpeechRecognition` support) — documented as a future fallback in `25_Backlog.md`.
- **How to test in isolation:** call `/api/interview/tts` without a Firebase token and confirm `401`; with a valid token and `SPEECH_PROVIDER=null`, confirm a clean "not configured" response rather than an error.

### Adzuna Job Search API (Sprint 12 — Not Yet Provisioned)
- **Purpose:** Backs the Job Search page's live listings through `frontend/lib/jobs/AdzunaAdapter.ts` *(proposed)*.
- **Status:** **No credentials exist; no real API call has been made.** Plan, quota and terms facts are in `Sprint_12/02_Provider_Research_and_Decision.md` with per-fact verification labels.
- **Verified from official docs at audit time (re-verify Day 1):** default limits 25 requests/min, 250/day, 1,000/week, 2,500/month; listing display requires Adzuna attribution; descriptions are snippets; `redirect_url` is an Adzuna redirect page. **Not verified:** credit-card requirement, India coverage, caching/storage limits, commercial-use applicability.
- **Env variables (server-only — never `NEXT_PUBLIC_*`; placeholders only):** `JOB_PROVIDER=adzuna`, `ADZUNA_APP_ID=your_app_id_here`, `ADZUNA_APP_KEY=your_app_key_here`, `ADZUNA_COUNTRY=in`, `ADZUNA_DAILY_BUDGET=225`, `JOB_CACHE_TTL_SECONDS=21600`, `JOB_SEARCH_USER_DAILY_LIMIT=30`.
- **Security note:** Adzuna passes credentials in the **query string**; any logged URL leaks them — logging must go through the redacting logger.
- **Interview engine variables (proposed):** `TRAINER_DAILY_CALL_LIMIT=120`, `INTERVIEW_ENGINE_V2`, `INTERVIEW_STRATEGIES_ENABLED`, `INTERVIEW_FOLLOWUPS_ENABLED`.
- **How to test in isolation:** request `/api/jobs/search` without a token → 401; with a token and no env → `503 PROVIDER_NOT_CONFIGURED` and a body that names no variable or value.
