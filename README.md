<p align="center">
  <img src="assets/banner.svg" alt="HireLens AI Banner" width="100%" />
</p>

<h1 align="center">HireLens AI</h1>

<p align="center">
  <strong>Full-stack AI career platform combining an interactive A4 resume builder, deterministic ATS scoring, job-description matching, and a multi-agent CrewAI career & interview microservice.</strong>
</p>

<p align="center">
  <a href="https://hirelens-ai-three.vercel.app/"><img src="https://img.shields.io/badge/Live_Demo-hirelens--ai--three.vercel.app-6366F1?style=flat-square&logo=vercel&logoColor=white" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-0F172A?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/React-19-0F172A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/FastAPI-Python_3.11-0F172A?style=flat-square&logo=fastapi&logoColor=009688" alt="FastAPI Python 3.11" />
  <img src="https://img.shields.io/badge/Firebase-Auth_%26_Firestore-0F172A?style=flat-square&logo=firebase&logoColor=FFCA28" alt="Firebase" />
</p>

---

## Live Demo

- **Web Application:** [https://hirelens-ai-three.vercel.app/](https://hirelens-ai-three.vercel.app/)
- **Repository:** [https://github.com/Tusharjadhav2316-dev/Hirelens_AI](https://github.com/Tusharjadhav2316-dev/Hirelens_AI)

---

## Application Screenshots

Authenticated dashboard screenshots are queued in [`assets/screenshots/`](assets/screenshots/README.md) for manual capture from a live signed-in session (no synthetic mockups are included):

| View | Planned File | Route | Status |
| :--- | :--- | :--- | :--- |
| **Resume Builder & Workspace** | `assets/screenshots/dashboard.png` | `/dashboard/builder` | Pending capture |
| **Deterministic ATS Analyzer** | `assets/screenshots/ats-analyzer.png` | `/dashboard/resume-analyzer` | Pending capture |
| **Multimodal Interview Trainer** | `assets/screenshots/interview-trainer.png` | `/dashboard/interview-trainer` | Pending capture |

---

## Key Features

1. **Dual-Pane A4 Resume Builder & Export**  
   Side-by-side form editor and live A4 preview supporting multiple templates, single-page overflow awareness, client-side PDF parsing (`pdf-parse`, `react-pdf`, `pdf-lib`), print export (`react-to-print`), and Word generation (`docx`, `file-saver`).

2. **Deterministic ATS Scoring & Job-Description Matching**  
   Rule-based evaluation engine (`frontend/lib/atsEngine.ts`, `atsAnalyzer.ts`, `jdMatcher.ts`, `keywordExtractor.ts`) that calculates transparent quality scores, flags weak verbs and missing quantification, and compares resumes against target job descriptions without LLM guesswork.

3. **AI Resume Insights, Bullet Rewriting & Cover Letters**  
   OpenRouter-backed routes (`/api/ai-insights`, `/api/ai-improve`, `/api/cover-letter`, `/api/career-coach`) generate targeted resume feedback, impact-focused bullet rewrites, and tone-aware cover letters grounded in the user's actual resume and JD context.

4. **FastAPI + CrewAI Agent Copilot Microservice**  
   Dedicated Python service (`agent-service/`) orchestrating specialized CrewAI agents (`ats_agent`, `resume_agent`, `optimizer_agent`, `career_agent`, `interview_coach_agent`, `job_search_agent`) over Server-Sent Events (SSE), secured by short-lived HS256 internal JWTs (`{ uid, sub, iat, exp }`) signed by the Next.js proxy.

5. **Multimodal Interview Trainer & Cloud History**  
   Structured interview setup, live session room, and evaluation artifacts (`/dashboard/interview-trainer/*`) with Sarvam AI speech-to-text/text-to-speech adapters (`frontend/lib/speech/SarvamSpeechProvider.ts`), Firebase Authentication, SMTP OTP password reset, and Firestore activity history.

---

## Architecture

HireLens AI separates **deterministic scoring** from **LLM reasoning** across a Next.js App Router frontend and an isolated Python FastAPI + CrewAI microservice:

```mermaid
flowchart LR
    User["User Browser"] -->|Firebase ID Token| NextUI["Next.js 16 + React 19 Frontend<br/>(Builder, ATS UI, Interview Trainer)"]
    NextUI -->|HTTPS| NextAPI["Next.js App Router API<br/>(/api/ai-insights, /api/cover-letter, /api/interview/*)"]
    NextAPI --> ATS["Deterministic ATS & JD Engine<br/>(atsEngine.ts, jdMatcher.ts)"]
    NextAPI -->|OpenRouter / Sarvam| ExtAI["OpenRouter LLM & Sarvam Speech APIs"]
    NextAPI -->|Firebase Admin SDK| FB["Firebase Auth & Firestore"]

    NextAPI -->|"/api/agent/chat<br/>60s HS256 Internal JWT + SSE"| AgentSvc["Python 3.11 FastAPI Agent Service<br/>(agent-service/main.py)"]
    AgentSvc --> Crew["CrewAI Agents & EventBus<br/>(ATS, Resume, Optimizer, Career, Interview Coach)"]
    Crew -->|Internal JWT Callback| InternalAPI["/api/internal/ats-score<br/>/api/internal/jd-match"]
    InternalAPI --> ATS
```

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js 16.1.6 (App Router), React 19.2.3, TypeScript, Tailwind CSS v4, Radix UI, Framer Motion, React Hook Form, Zod |
| **Document & PDF Tooling** | `docx`, `file-saver`, `pdf-lib`, `pdf-parse`, `react-pdf`, `react-to-print` |
| **Agent Microservice** | Python 3.11 (`3.11.9`), FastAPI, Uvicorn, CrewAI, Pydantic, PyJWT, HTTPX |
| **AI & Speech Integrations** | OpenRouter API, Sarvam AI (`SPEECH_PROVIDER=sarvam` with `null` fallback) |
| **Auth, Data & Email** | Firebase Authentication, Cloud Firestore (`firebase`, `firebase-admin`), Nodemailer (SMTP OTP) |
| **Testing** | Pytest (`agent-service/tests/`), `tsx` TypeScript test suites (`frontend/tests/`), ESLint |

---

## Local Installation & Setup

### Prerequisites

- **Node.js** 18+ (20+ recommended) and `npm`
- **Python** 3.11 (`3.11.9` pinned in `.python-version`)
- A Firebase project (Authentication + Firestore) and an OpenRouter API key

### 1. Clone the Repository

```bash
git clone https://github.com/Tusharjadhav2316-dev/Hirelens_AI.git
cd Hirelens_AI
```

### 2. Frontend Setup (`frontend/`)

```bash
cd frontend
npm ci
cp .env.example .env.local
# Fill in Firebase, OpenRouter, INTERNAL_AGENT_JWT_SECRET, and optional SMTP/Speech values
npm run dev
```

The frontend runs at `http://localhost:3000`.

### 3. Agent Microservice Setup (`agent-service/`)

Open a second terminal from the repository root:

```bash
cd agent-service
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux:       source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Ensure INTERNAL_AGENT_JWT_SECRET matches frontend/.env.local
uvicorn main:app --reload --port 8000
```

Health check endpoint: `http://localhost:8000/health` (if configured in `agent-service/routes/health.py`).

---

## Environment Variables

Use the tracked templates [`frontend/.env.example`](frontend/.env.example) and [`agent-service/.env.example`](agent-service/.env.example). Never commit real credentials.

### Frontend (`frontend/.env.local`)

| Variable | Purpose | Example / Placeholder |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase web client config | `your_firebase_api_key` |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Firebase Auth domain | `your-project.firebaseapp.com` |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Firebase project ID | `your-project-id` |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Firebase storage bucket | `your-project.appspot.com` |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Firebase sender ID | `your_sender_id` |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase web app ID | `your_app_id` |
| `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | Optional Analytics ID | `G-XXXXXXXXXX` |
| `FIREBASE_PROJECT_ID` | Firebase Admin SDK project ID | `your-project-id` |
| `FIREBASE_CLIENT_EMAIL` | Firebase Admin service account email | `firebase-adminsdk@...` |
| `FIREBASE_PRIVATE_KEY` | Firebase Admin private key | `your_service_account_private_key` |
| `OPENROUTER_API_KEY` | LLM insights & cover-letter generation | `your_openrouter_api_key` |
| `INTERNAL_AGENT_JWT_SECRET` | HS256 secret shared with `agent-service` | `openssl rand -hex 32` |
| `AGENT_SERVICE_URL` | Agent microservice base URL | `http://localhost:8000` |
| `SPEECH_PROVIDER` | Speech adapter (`sarvam` or `null`) | `null` |
| `SPEECH_PROVIDER_API_KEY` | Sarvam Speech API key (if `sarvam`) | `your_sarvam_api_key` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | Password-reset OTP email delivery | `smtp.example.com`, `587` |

### Agent Microservice (`agent-service/.env`)

| Variable | Purpose | Example / Placeholder |
| :--- | :--- | :--- |
| `INTERNAL_AGENT_JWT_SECRET` | Verifies internal HS256 JWTs from Next.js | `your-internal-jwt-secret-at-least-32-chars-long` |
| `OPENROUTER_API_KEY` | LLM provider for CrewAI agents | `your-openrouter-api-key` |
| `NEXT_INTERNAL_URL` | Next.js callback URL for internal tools | `http://localhost:3000` |
| `PORT` / `HOST` | Server bind address | `8000` / `0.0.0.0` |

---

## Testing & Verification

### Agent Service (`agent-service/tests/`)

```bash
cd agent-service
pytest
```

Includes 29 test modules covering internal JWT verification, tool allowlisting, ATS tool parity with `/api/internal/ats-score`, grounded resume generation, interview session bounds, and anti-fabrication guardrails.

### Frontend (`frontend/`)

```bash
cd frontend
npm run lint
npx tsc --noEmit
npm run build
```

Individual TypeScript safety and benchmark suites under `frontend/tests/` (such as `atsBenchmark.test.ts`, `optimizerSafety.test.ts`, `careerCoachSafety.test.ts`, and `agentSafety.test.ts`) can be executed with `npx tsx`:

```bash
cd frontend
npx tsx tests/atsBenchmark.test.ts
npx tsx tests/optimizerSafety.test.ts
npx tsx tests/careerCoachSafety.test.ts
```

---

## Project Structure

```text
Hirelens_AI/
├── assets/
│   ├── banner.svg                 # Portfolio-consistent project banner
│   └── screenshots/               # Application screenshot directory & capture guide
├── frontend/
│   ├── app/                       # Next.js 16 App Router pages & API routes
│   ├── components/                # Builder, ATS, Career Coach, Interview Trainer UI
│   ├── lib/                       # Deterministic ATS engine, JD matcher, PDF/DOCX export, auth
│   ├── tests/                     # TypeScript unit & safety suites
│   └── .env.example
├── agent-service/
│   ├── crew/                      # CrewAI agents, tasks, workflows, EventBus
│   ├── routes/                    # Health & service endpoints
│   ├── schemas/                   # Pydantic request/event/artifact models
│   ├── tests/                     # Pytest regression & guardrail suites
│   ├── main.py                    # FastAPI SSE entrypoint
│   └── .env.example
└── docs/                          # Architecture & sprint specifications
```

---

## Future Improvements

- Wire all `frontend/tests/*.test.ts` suites into a single `npm test` script and run them alongside `agent-service` `pytest` in GitHub Actions CI.
- Add live job-provider integrations on top of the existing `job_search_agent` orchestration layer.
- Capture and commit authenticated desktop screenshots in `assets/screenshots/`.
