import crypto from "crypto";
import { z } from "zod";
import { getApps, getApp, initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { buildCandidateContext } from "@/lib/interviewContext";
import { checkAndIncrementTrainerUsage } from "@/lib/agentUsageService";
import type {
  InterviewTrainerSession,
  InterviewMode,
  SessionPhase,
  PlannedQuestion,
  QuestionAskedRecord,
  TrainerAnswerRecord,
  AnswerEvaluation,
  AptitudeResult,
  CandidateContext,
  RoleIntelligenceData,
} from "@/types/agent";

export const FORBIDDEN_MEDIA_KEYS = [
  "audio_url",
  "video_url",
  "raw_frames",
  "audio_blob",
  "video_blob",
  "frame_data",
];

export function containsForbiddenMedia(obj: unknown): boolean {
  if (!obj || typeof obj !== "object") return false;
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    if (FORBIDDEN_MEDIA_KEYS.includes(key.toLowerCase())) {
      return true;
    }
    const val = (obj as Record<string, unknown>)[key];
    if (typeof val === "object" && containsForbiddenMedia(val)) {
      return true;
    }
  }
  return false;
}

const MODE_TO_LEGACY_TYPE: Record<InterviewMode, InterviewTrainerSession["interview_type"]> = {
  technical: "technical",
  hr_behavioral: "behavioral",
  company_specific: "role_specific",
  custom: "role_specific",
  aptitude: "mixed",
};

const LEGACY_TYPE_TO_MODE: Record<string, InterviewMode> = {
  technical: "technical",
  behavioral: "hr_behavioral",
  hr: "hr_behavioral",
  mixed: "custom",
  role_specific: "custom",
};

export function legacyInterviewType(mode: InterviewMode): InterviewTrainerSession["interview_type"] {
  return MODE_TO_LEGACY_TYPE[mode] || "mixed";
}

// -----------------------------------------------------------------------------
// Zod Validation Schemas (.strict())
// -----------------------------------------------------------------------------

export const CreateInterviewSessionSchema = z
  .object({
    target_role: z.string().trim().min(1, "target_role is required").max(120),
    interview_mode: z
      .enum(["technical", "hr_behavioral", "aptitude", "company_specific", "custom"])
      .default("technical"),
    difficulty: z.enum(["beginner", "intermediate", "advanced"]).default("intermediate"),
    training_mode: z.enum(["coaching", "realistic_mock"]).default("coaching"),
    planned_question_count: z.number().int().min(1).max(15).default(5),
    time_per_question_seconds: z.number().int().min(30).max(900).default(180),
    focus_topics: z.array(z.string().trim().min(1).max(60)).max(8).default([]),
    company_name: z.string().trim().max(80).nullable().optional(),
    job_description: z.string().trim().max(6000).nullable().optional(),
    resume: z.record(z.string(), z.any()).nullable().optional(),
    voice_enabled: z.boolean().default(true),
    camera_enabled: z.boolean().default(false),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.interview_mode === "company_specific") {
      const co = (data.company_name || "").trim();
      if (!co) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["company_name"],
          message: "company_name is required for company_specific mode",
        });
      } else if (/^(https?:\/\/|ftp:\/\/|www\.)\S+$/i.test(co) || /^[\w-]+\.[a-z]{2,}(\/\S*)?$/i.test(co)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["company_name"],
          message: "company_name cannot be a URL; enter the organization name.",
        });
      } else if (!/[\p{L}\p{N}]/u.test(co) || !/^[\p{L}\p{N}\s.&,'\-\/()]+$/u.test(co)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["company_name"],
          message: "company_name contains unsupported characters.",
        });
      }
    }

    if (data.interview_mode === "custom") {
      const hasTopics = Array.isArray(data.focus_topics) && data.focus_topics.length >= 1;
      const hasJd = Boolean(data.job_description && data.job_description.trim().length > 0);
      if (!hasTopics && !hasJd) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["focus_topics"],
          message: "custom mode requires at least 1 focus topic or a job description",
        });
      }
    }
  });

export interface ServerAnswerKeyRecord {
  question_id: string;
  category: "quantitative" | "logical" | "verbal" | string;
  subtopic: string;
  format: "mcq" | "numeric";
  correct_answer: string;
  correct_option_index?: number | null;
  tolerance?: number | null;
  explanation: string;
  verification: "deterministic" | "model_asserted";
}

export const SpeechSignalsSchema = z
  .object({
    word_count: z.number().int().min(0).max(5000),
    duration_seconds: z.number().min(0).max(3600).nullable().optional(),
    words_per_minute: z.number().int().min(0).max(600).nullable().optional(),
    filler_word_counts: z
      .record(z.string().max(40), z.number().int().min(0).max(1000))
      .default({}),
    total_fillers: z.number().int().min(0).max(2000).default(0),
    repeated_phrases: z.array(z.string().max(120)).max(50).default([]),
    long_pause_count: z.number().int().min(0).max(500).default(0),
    answer_length_band: z
      .enum(["too_brief", "concise", "optimal", "lengthy", "overlong"])
      .default("optimal"),
  })
  .strict();

export const VisualSignalsSchema = z
  .object({
    camera_enabled: z.boolean().default(false),
    face_detected_ratio: z.number().min(0).max(1).nullable().optional(),
    out_of_frame_events: z.number().int().min(0).max(1000).default(0),
    out_of_frame_total_seconds: z.number().min(0).max(3600).default(0),
    framing_note: z.string().max(300).nullable().optional(),
  })
  .strict();

export const SubmitAnswerSchema = z
  .object({
    questionId: z.string().trim().min(1, "questionId is required"),
    answerText: z.string().trim().max(8000).optional().default(""),
    selectedOption: z.string().trim().max(500).nullable().optional(),
    numericValue: z.number().finite().nullable().optional(),
    clientRequestId: z.string().trim().min(1, "clientRequestId is required").max(120),
    timeTakenMs: z.number().int().min(0).default(0),
    isRetry: z.boolean().default(false),
    speechSignals: SpeechSignalsSchema.nullable().optional(),
    visualSignals: VisualSignalsSchema.nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const hasText = Boolean(val.answerText && val.answerText.trim().length > 0);
    const hasOpt = Boolean(val.selectedOption && val.selectedOption.trim().length > 0);
    const hasNum = typeof val.numericValue === "number" && Number.isFinite(val.numericValue);
    if (!hasText && !hasOpt && !hasNum) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["answerText"],
        message: "answerText, selectedOption, or numericValue is required",
      });
    }
  });

export const PatchSessionLifecycleSchema = z
  .object({
    status: z.enum(["in_progress", "paused", "abandoned"]),
  })
  .strict();

// -----------------------------------------------------------------------------
// Interfaces for Store & Python Service (Dependency Injection Ready)
// -----------------------------------------------------------------------------

export interface PythonPlanResponse {
  role_intelligence: RoleIntelligenceData;
  question_plan: PlannedQuestion[];
  answer_keys?: Record<string, unknown>;
  plan_notes?: string[];
}

export interface PythonPlanRequestPayload {
  target_role: string;
  interview_mode: InterviewMode;
  difficulty: "beginner" | "intermediate" | "advanced";
  training_mode: "coaching" | "realistic_mock";
  planned_question_count: number;
  time_per_question_seconds: number;
  focus_topics: string[];
  company_name?: string | null;
  job_description?: string | null;
  candidate_context?: CandidateContext | null;
}

export interface PythonEvaluateRequestPayload {
  session_id: string;
  question_id: string;
  question: string;
  category: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  interview_mode: InterviewMode;
  training_mode: "coaching" | "realistic_mock";
  target_role: string;
  answer_text: string;
  job_description?: string | null;
  candidate_context?: CandidateContext | null;
  speech_signals?: Record<string, unknown> | null;
  visual_signals?: Record<string, unknown> | null;
  is_retry?: boolean;
  question_format?: string | null;
  question_competency?: string | null;
  company_name?: string | null;
  focus_topics?: string[];
}

export interface PythonFollowUpRequestPayload {
  session_id: string;
  parent_question_id: string;
  parent_question: string;
  answer_text: string;
  follow_up_reason?: string | null;
  category: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  interview_mode: InterviewMode;
  target_role: string;
  job_description?: string | null;
  candidate_context?: CandidateContext | null;
  prior_questions: string[];
}

export interface PythonFollowUpResponse {
  parent_question_id: string;
  question: string;
  rationale: string;
  category: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  provenance: "generated_practice";
}

export interface PythonInterviewClient {
  planInterview(uid: string, req: PythonPlanRequestPayload): Promise<PythonPlanResponse>;
  evaluateAnswer(uid: string, req: PythonEvaluateRequestPayload): Promise<AnswerEvaluation>;
  generateFollowUp?(uid: string, req: PythonFollowUpRequestPayload): Promise<PythonFollowUpResponse>;
  generateReport?(
    uid: string,
    req: { session: InterviewTrainerSession; include_narrative?: boolean }
  ): Promise<Record<string, unknown>>;
}

export interface InterviewSessionStore {
  createSessionWithPrivateKeys(
    uid: string,
    sessionId: string,
    session: InterviewTrainerSession,
    answerKeys: Record<string, unknown>
  ): Promise<void>;
  getSession(uid: string, sessionId: string): Promise<InterviewTrainerSession | null>;
  getPrivateAnswerKeys(
    uid: string,
    sessionId: string
  ): Promise<Record<string, ServerAnswerKeyRecord> | null>;
  listSessions(uid: string, limit: number): Promise<InterviewTrainerSession[]>;
  updateSessionFields(
    uid: string,
    sessionId: string,
    patch: Partial<InterviewTrainerSession>
  ): Promise<InterviewTrainerSession>;
  deleteSessionAndPrivate(uid: string, sessionId: string): Promise<boolean>;
  runTurnTransaction<T>(
    uid: string,
    sessionId: string,
    fn: (current: InterviewTrainerSession) => { nextSession: InterviewTrainerSession; result: T }
  ): Promise<{ session: InterviewTrainerSession; result: T }>;
  checkAndIncrementTrainerUsage(uid: string): Promise<{ allowed: boolean; count: number }>;
}

// -----------------------------------------------------------------------------
// Default Production Firestore Store & HTTP Python Client
// -----------------------------------------------------------------------------

export function getAdminDb() {
  const serviceAccount = {
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  };

  const app =
    getApps().length === 0
      ? initializeApp({ credential: cert(serviceAccount) })
      : getApp();

  return getFirestore(app);
}

function signInternalJwt(uid: string, secret: string): string {
  const header = { alg: "HS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1000);
  const payload = { uid, sub: uid, iat: now, exp: now + 60 };
  const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const dataToSign = `${encode(header)}.${encode(payload)}`;
  const signature = crypto.createHmac("sha256", secret).update(dataToSign).digest("base64url");
  return `${dataToSign}.${signature}`;
}

export class PythonClientHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createHttpPythonClient(): PythonInterviewClient {
  const getHeaders = (uid: string) => {
    const secret = process.env.INTERNAL_AGENT_JWT_SECRET?.trim();
    if (!secret) {
      throw new Error("INTERNAL_AGENT_JWT_SECRET is missing");
    }
    return {
      "Content-Type": "application/json",
      "X-Internal-Auth": signInternalJwt(uid, secret),
    };
  };

  const baseUrl = () => (process.env.AGENT_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

  const postWithTimeout = async <T>(uid: string, path: string, body: unknown): Promise<T> => {
    const { fetchWithUpstreamRetry, formatUpstreamErrorLog } = await import("./agentProxyUtils");
    const targetUrl = `${baseUrl()}${path}`;
    const res = await fetchWithUpstreamRetry(
      targetUrl,
      {
        method: "POST",
        headers: {
          ...getHeaders(uid),
          "User-Agent": "HireLens-Frontend/1.0",
        },
        body: JSON.stringify(body),
      },
      { maxAttempts: 3, timeoutMs: 90000 }
    );
    if (!res.ok) {
      const rawText = await res.text().catch(() => "");
      console.error(formatUpstreamErrorLog(targetUrl, res, rawText));
      let errData: { detail?: string; error?: string } = {};
      try {
        errData = JSON.parse(rawText);
      } catch {
        errData = {};
      }
      throw new PythonClientHttpError(
        res.status,
        errData?.detail || errData?.error || `Python ${path} HTTP ${res.status}`
      );
    }
    return (await res.json()) as T;
  };

  return {
    planInterview: (uid, req) => postWithTimeout<PythonPlanResponse>(uid, "/interview/plan", req),
    evaluateAnswer: (uid, req) => postWithTimeout<AnswerEvaluation>(uid, "/interview/evaluate", req),
    generateFollowUp: (uid, req) => postWithTimeout<PythonFollowUpResponse>(uid, "/interview/follow-up", req),
    generateReport: (uid, req) =>
      postWithTimeout<Record<string, unknown>>(uid, "/interview/report", req),
  };
}

export function createFirestoreSessionStore(): InterviewSessionStore {
  return {
    async createSessionWithPrivateKeys(uid, sessionId, session, answerKeys) {
      const db = getAdminDb();
      const sessionRef = db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}`);
      const keysRef = db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}/private/answerKeys`);
      const batch = db.batch();
      batch.set(sessionRef, session);
      batch.set(keysRef, { keys: answerKeys || {}, created_at: new Date().toISOString() });
      await batch.commit();
    },
    async getSession(uid, sessionId) {
      const db = getAdminDb();
      const snap = await db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}`).get();
      return snap.exists ? (snap.data() as InterviewTrainerSession) : null;
    },
    async getPrivateAnswerKeys(uid, sessionId) {
      const db = getAdminDb();
      const snap = await db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}/private/answerKeys`).get();
      if (!snap.exists) return null;
      const data = snap.data() as { keys?: Record<string, ServerAnswerKeyRecord> } | undefined;
      return data?.keys || null;
    },
    async listSessions(uid, limit) {
      const db = getAdminDb();
      const snapshot = await db.collection(`users/${uid}/interviewTrainerSessions`).get();
      const rows: InterviewTrainerSession[] = [];
      snapshot.forEach((doc) => rows.push(doc.data() as InterviewTrainerSession));
      rows.sort((a, b) => {
        const ta = new Date(a.created_at || a.started_at || 0).getTime();
        const tb = new Date(b.created_at || b.started_at || 0).getTime();
        return tb - ta;
      });
      return rows.slice(0, limit);
    },
    async updateSessionFields(uid, sessionId, patch) {
      const db = getAdminDb();
      const docRef = db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}`);
      await docRef.update(patch as Record<string, unknown>);
      const updated = await docRef.get();
      return updated.data() as InterviewTrainerSession;
    },
    async deleteSessionAndPrivate(uid, sessionId) {
      const db = getAdminDb();
      const docRef = db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}`);
      const snap = await docRef.get();
      if (!snap.exists) return false;
      const keysRef = db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}/private/answerKeys`);
      const batch = db.batch();
      batch.delete(keysRef);
      batch.delete(docRef);
      await batch.commit();
      return true;
    },
    async runTurnTransaction(uid, sessionId, fn) {
      const db = getAdminDb();
      const docRef = db.doc(`users/${uid}/interviewTrainerSessions/${sessionId}`);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(docRef);
        if (!snap.exists) {
          throw new Error("SESSION_NOT_FOUND");
        }
        const current = snap.data() as InterviewTrainerSession;
        const { nextSession, result } = fn(current);
        tx.set(docRef, nextSession);
        return { session: nextSession, result };
      });
    },
    checkAndIncrementTrainerUsage,
  };
}

// -----------------------------------------------------------------------------
// Session Migration & Response Sanitization
// -----------------------------------------------------------------------------

export function migrateV1SessionOnRead(session: InterviewTrainerSession): InterviewTrainerSession {
  const version = session.schema_version ?? 1;
  if (version >= 2 && session.interview_mode) {
    return session;
  }

  const questions = Array.isArray(session.questions_asked) ? session.questions_asked : [];
  const answers = Array.isArray(session.answers_given) ? session.answers_given : [];
  const derivedMode =
    session.interview_mode || LEGACY_TYPE_TO_MODE[session.interview_type || "mixed"] || "custom";
  const plannedCount = Math.min(15, Math.max(1, questions.length || 5));
  const baseCompleted = answers.filter((a) => !String(a.question_id).includes("_followup")).length;

  const derivedPlan: PlannedQuestion[] = questions.slice(0, 15).map((q, idx) => ({
    id: String(q.id || `q_${idx + 1}`),
    question: q.question,
    category: q.category || "General",
    difficulty:
      q.difficulty === "beginner" || q.difficulty === "advanced" ? q.difficulty : "intermediate",
    format: "open_ended",
    provenance: "legacy_client_template",
    source_basis: "legacy",
  }));

  const derivedPhase: SessionPhase =
    session.phase ||
    (session.status === "completed"
      ? "completed"
      : session.status === "abandoned"
      ? "abandoned"
      : session.status === "paused"
      ? "paused"
      : "awaiting_answer");

  return {
    ...session,
    schema_version: 1,
    interview_mode: derivedMode,
    planned_question_count: session.planned_question_count || plannedCount,
    time_per_question_seconds: session.time_per_question_seconds || 180,
    base_completed: session.base_completed ?? baseCompleted,
    follow_ups_used: session.follow_ups_used ?? Math.max(0, answers.length - baseCompleted),
    question_plan: session.question_plan?.length ? session.question_plan : derivedPlan,
    phase: derivedPhase,
    legacy_label: "Generated before Sprint 12",
  };
}

export function sanitizeSessionForClient(rawSession: InterviewTrainerSession): InterviewTrainerSession {
  const migrated = migrateV1SessionOnRead(rawSession);
  const copy: InterviewTrainerSession = { ...migrated };
  delete copy.question_plan;
  delete copy.last_answer_response;

  // Never send hidden per-answer evaluations before session completion in realistic_mock
  const answers =
    migrated.training_mode === "realistic_mock" && migrated.status !== "completed"
      ? (migrated.answers_given || []).map((a) => {
          const { feedback, evaluation, aptitude_result, ...rest } = a;
          void feedback;
          void evaluation;
          void aptitude_result;
          return rest;
        })
      : migrated.answers_given;

  return {
    ...copy,
    answers_given: answers,
  };
}

function plannedToQuestionRecord(q: PlannedQuestion): QuestionAskedRecord {
  return {
    id: q.id,
    question: q.question,
    category: q.category,
    difficulty: q.difficulty,
    kind: "base",
    ...(q.format ? { format: q.format } : {}),
    ...(Array.isArray(q.options) ? { options: q.options } : {}),
    ...(q.subtopic ? { subtopic: q.subtopic } : {}),
    ...(q.tolerance !== undefined && q.tolerance !== null ? { tolerance: q.tolerance } : {}),
    ...(q.verification ? { verification: q.verification } : {}),
    ...(q.provenance ? { provenance: q.provenance } : {}),
    ...(q.competency ? { competency: q.competency } : {}),
  };
}

function normalizeAptitudeOption(val: string): string {
  return val.trim().replace(/\s+/g, " ").toLowerCase();
}

function gradeAptitudeSubmission(
  activeQ: QuestionAskedRecord,
  key: ServerAnswerKeyRecord,
  input: { answerText: string; selectedOption?: string | null; numericValue?: number | null; timeTakenMs: number },
  timeLimitSeconds: number
): AptitudeResult {
  const withinTime = input.timeTakenMs <= (timeLimitSeconds || 180) * 1000;

  if (key.format === "mcq") {
    const chosen = (input.selectedOption ?? input.answerText ?? "").trim();
    if (!chosen) {
      throw new Error("INVALID_APTITUDE_ANSWER: Please select one of the answer options.");
    }
    const isCorrect = normalizeAptitudeOption(chosen) === normalizeAptitudeOption(key.correct_answer);
    return {
      question_id: activeQ.id,
      category: key.category,
      subtopic: key.subtopic,
      format: "mcq",
      correct: isCorrect,
      selected: chosen,
      correct_option: key.correct_answer,
      explanation: key.explanation,
      time_taken_ms: input.timeTakenMs,
      within_time: withinTime,
      verification: key.verification,
    };
  }

  // Numeric deterministic check (exact for integer answers, ±tolerance for decimal)
  const rawStr = (input.answerText ?? "").trim().replace(/,/g, "");
  let submittedNum: number;
  let selectedDisplay: string;
  if (typeof input.numericValue === "number" && Number.isFinite(input.numericValue)) {
    submittedNum = input.numericValue;
    selectedDisplay = String(input.numericValue);
  } else if (rawStr.length > 0 && Number.isFinite(Number(rawStr))) {
    submittedNum = Number(rawStr);
    selectedDisplay = rawStr;
  } else {
    throw new Error("INVALID_APTITUDE_ANSWER: Please enter a valid numeric value.");
  }

  const expectedNum = Number(key.correct_answer);
  const tol =
    key.tolerance !== undefined && key.tolerance !== null
      ? Number(key.tolerance)
      : Number.isInteger(expectedNum)
      ? 0
      : 0.01;

  const isCorrect =
    Number.isFinite(expectedNum) && Math.abs(submittedNum - expectedNum) <= tol + 1e-9;

  return {
    question_id: activeQ.id,
    category: key.category,
    subtopic: key.subtopic,
    format: "numeric",
    correct: isCorrect,
    selected: selectedDisplay,
    correct_option: key.correct_answer,
    explanation: key.explanation,
    time_taken_ms: input.timeTakenMs,
    within_time: withinTime,
    verification: key.verification,
  };
}

function stripEvaluationForStyle(
  evaluation: AnswerEvaluation,
  trainingMode: "coaching" | "realistic_mock"
): AnswerEvaluation | null {
  return trainingMode === "realistic_mock" ? null : evaluation;
}

// -----------------------------------------------------------------------------
// Authoritative Route Handlers
// -----------------------------------------------------------------------------

export interface HandlerResult<T = unknown> {
  status: number;
  body: T;
}

export async function executeCreateSession(
  uid: string,
  rawBody: unknown,
  deps: { store: InterviewSessionStore; python: PythonInterviewClient }
): Promise<HandlerResult> {
  if (containsForbiddenMedia(rawBody)) {
    return {
      status: 400,
      body: { error: "Forbidden media keys detected.", code: "FORBIDDEN_MEDIA" },
    };
  }

  const parsed = CreateInterviewSessionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        code: "VALIDATION_ERROR",
      },
    };
  }

  const quota = await deps.store.checkAndIncrementTrainerUsage(uid);
  if (!quota.allowed) {
    return {
      status: 429,
      body: { error: "Daily interview trainer limit reached.", code: "RATE_LIMIT_EXCEEDED" },
    };
  }

  const cfg = parsed.data;
  const candidateContext = buildCandidateContext(cfg.resume);

  let planResp: PythonPlanResponse;
  try {
    planResp = await deps.python.planInterview(uid, {
      target_role: cfg.target_role,
      interview_mode: cfg.interview_mode,
      difficulty: cfg.difficulty,
      training_mode: cfg.training_mode,
      planned_question_count: cfg.planned_question_count,
      time_per_question_seconds: cfg.time_per_question_seconds,
      focus_topics: cfg.focus_topics,
      company_name: cfg.company_name || null,
      job_description: cfg.job_description || null,
      candidate_context: candidateContext,
    });
  } catch (err: unknown) {
    return {
      status: 502,
      body: {
        error: err instanceof Error ? err.message : "Failed to plan interview questions.",
        code: "PLANNING_FAILED",
      },
    };
  }

  if (!planResp?.question_plan || planResp.question_plan.length === 0) {
    return {
      status: 502,
      body: { error: "Planner returned empty question plan.", code: "PLANNING_FAILED" },
    };
  }

  const firstPlanned = planResp.question_plan[0];
  const firstQuestion = plannedToQuestionRecord(firstPlanned);
  const nowIso = new Date().toISOString();
  const sessionId = crypto.randomUUID();

  const fullSession: InterviewTrainerSession = {
    session_id: sessionId,
    target_role: cfg.target_role,
    interview_type: legacyInterviewType(cfg.interview_mode),
    interview_mode: cfg.interview_mode,
    difficulty: cfg.difficulty,
    training_mode: cfg.training_mode,
    planned_question_count: planResp.question_plan.length,
    time_per_question_seconds: cfg.time_per_question_seconds,
    focus_topics: cfg.focus_topics,
    company_name: cfg.company_name || null,
    job_description: cfg.job_description || null,
    candidate_context: candidateContext,
    role_intelligence: planResp.role_intelligence,
    question_plan: planResp.question_plan,
    plan_notes: planResp.plan_notes || [],
    active_question_id: firstQuestion.id,
    question_index: 0,
    base_completed: 0,
    follow_ups_used: 0,
    questions_asked: [firstQuestion],
    answers_given: [],
    voice_enabled: cfg.voice_enabled,
    camera_enabled: cfg.camera_enabled,
    answer_mode: cfg.voice_enabled ? "voice" : "typed",
    status: "in_progress",
    phase: "awaiting_answer",
    schema_version: 2,
    started_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  };

  await deps.store.createSessionWithPrivateKeys(
    uid,
    sessionId,
    fullSession,
    planResp.answer_keys || {}
  );

  return {
    status: 201,
    body: {
      session: sanitizeSessionForClient(fullSession),
      firstQuestion,
    },
  };
}

export async function executeGetSession(
  uid: string,
  sessionId: string,
  deps: { store: InterviewSessionStore }
): Promise<HandlerResult> {
  if (!sessionId || !sessionId.trim()) {
    return { status: 400, body: { error: "sessionId is required" } };
  }
  const session = await deps.store.getSession(uid, sessionId);
  if (!session) {
    return { status: 404, body: { error: "Session not found" } };
  }
  return { status: 200, body: { session: sanitizeSessionForClient(session) } };
}

export async function executeListSessions(
  uid: string,
  limit: number,
  deps: { store: InterviewSessionStore }
): Promise<HandlerResult> {
  const safeLimit = Math.min(50, Math.max(1, limit || 20));
  const raw = await deps.store.listSessions(uid, safeLimit);
  return { status: 200, body: { sessions: raw.map(sanitizeSessionForClient) } };
}

export async function executePatchSessionStatus(
  uid: string,
  sessionId: string,
  rawBody: unknown,
  deps: { store: InterviewSessionStore }
): Promise<HandlerResult> {
  const parsed = PatchSessionLifecycleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { status: 400, body: { error: "Invalid lifecycle status update" } };
  }
  const existing = await deps.store.getSession(uid, sessionId);
  if (!existing) {
    return { status: 404, body: { error: "Session not found" } };
  }

  const migrated = migrateV1SessionOnRead(existing);
  const nextStatus = parsed.data.status;
  if (migrated.status === "completed" || migrated.status === "abandoned") {
    return {
      status: 409,
      body: { error: `Cannot change status from terminal state '${migrated.status}'.`, phase: migrated.phase },
    };
  }

  const nextPhase: SessionPhase =
    nextStatus === "paused"
      ? "paused"
      : nextStatus === "abandoned"
      ? "abandoned"
      : "awaiting_answer";

  const updated = await deps.store.updateSessionFields(uid, sessionId, {
    status: nextStatus,
    phase: nextPhase,
    updated_at: new Date().toISOString(),
  });
  return { status: 200, body: { session: sanitizeSessionForClient(updated) } };
}

export async function executeDeleteSession(
  uid: string,
  sessionId: string,
  deps: { store: InterviewSessionStore }
): Promise<HandlerResult> {
  if (!sessionId || !sessionId.trim()) {
    return { status: 400, body: { error: "sessionId is required" } };
  }
  const deleted = await deps.store.deleteSessionAndPrivate(uid, sessionId);
  if (!deleted) {
    return { status: 404, body: { error: "Session not found" } };
  }
  return { status: 200, body: { success: true, deletedSessionId: sessionId } };
}

/**
 * Removes or rolls back an unaccepted/invalid answer attempt (HTTP 400 INVALID_ANSWER)
 * so rejected drafts (e.g., < 8 words) never pollute answers_given or Session Reports.
 */
function rollbackRejectedAnswerAttempt(
  answersGiven: TrainerAnswerRecord[] | undefined,
  questionId: string,
  clientRequestId: string
): TrainerAnswerRecord[] {
  const result: TrainerAnswerRecord[] = [];
  for (const rec of answersGiven || []) {
    if (rec.question_id !== questionId || rec.request_id !== clientRequestId) {
      result.push(rec);
      continue;
    }
    if (!rec.evaluation && !rec.aptitude_result) {
      continue;
    }
    if (Array.isArray(rec.attempts) && rec.attempts.length > 1) {
      const priorAttempts = rec.attempts.slice(0, -1);
      const prevAttempt = priorAttempts[priorAttempts.length - 1];
      result.push({
        ...rec,
        answer: prevAttempt.answer,
        retry_count: prevAttempt.retry_count ?? 0,
        submitted_at: prevAttempt.submitted_at ?? rec.submitted_at,
        attempts: priorAttempts,
        request_id: undefined,
      });
      continue;
    }
    result.push(rec);
  }
  return result;
}

export async function executeSubmitAnswer(
  uid: string,
  sessionId: string,
  rawBody: unknown,
  deps: { store: InterviewSessionStore; python: PythonInterviewClient }
): Promise<HandlerResult> {
  if (containsForbiddenMedia(rawBody)) {
    return {
      status: 400,
      body: { error: "Forbidden media keys detected.", code: "FORBIDDEN_MEDIA" },
    };
  }

  const parsed = SubmitAnswerSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        code: "VALIDATION_ERROR",
      },
    };
  }
  const input = parsed.data;

  // Step 1: Transaction lock — validate idempotency, phase, active question, and persist raw answer first
  type LockOutcome =
    | { kind: "duplicate"; cached: Record<string, unknown> }
    | { kind: "conflict"; error: string; phase: string; code: string }
    | { kind: "locked"; activeQuestion: QuestionAskedRecord; sessionSnapshot: InterviewTrainerSession };

  let lockRes: LockOutcome;
  try {
    const txOut = await deps.store.runTurnTransaction<LockOutcome>(uid, sessionId, (rawCurrent) => {
      const current = migrateV1SessionOnRead(rawCurrent);

      if (current.last_request_id === input.clientRequestId && current.last_answer_response) {
        return {
          nextSession: current,
          result: { kind: "duplicate", cached: current.last_answer_response },
        };
      }

      if (current.status !== "in_progress") {
        return {
          nextSession: current,
          result: {
            kind: "conflict",
            error: `Session is '${current.status}', not 'in_progress'.`,
            phase: current.phase || current.status,
            code: "INVALID_TRANSITION",
          },
        };
      }

      const phase = current.phase || "awaiting_answer";
      if (!["awaiting_answer", "awaiting_followup", "failed_recoverable"].includes(phase)) {
        return {
          nextSession: current,
          result: {
            kind: "conflict",
            error: `Cannot submit answer while phase is '${phase}'.`,
            phase,
            code: "INVALID_TRANSITION",
          },
        };
      }

      const directActiveQ =
        current.questions_asked.find((q) => q.id === current.active_question_id) ||
        current.questions_asked[current.question_index];

      let targetQuestion = directActiveQ;
      const canRetryCoaching =
        input.isRetry &&
        current.training_mode === "coaching" &&
        current.interview_mode !== "aptitude";

      if (canRetryCoaching && targetQuestion && targetQuestion.id !== input.questionId) {
        const candidateQ = current.questions_asked.find((q) => q.id === input.questionId);
        const existingAns = candidateQ
          ? (current.answers_given || []).find((a) => a.question_id === candidateQ.id)
          : undefined;
        const hasLaterAnswers = (current.answers_given || []).some(
          (a) =>
            a.question_id !== input.questionId &&
            current.questions_asked.findIndex((q) => q.id === a.question_id) >
              current.questions_asked.findIndex((q) => q.id === input.questionId)
        );
        if (
          candidateQ &&
          candidateQ.kind !== "follow_up" &&
          !String(candidateQ.id).includes("_followup") &&
          existingAns &&
          (existingAns.retry_count || 0) < 1 &&
          !hasLaterAnswers
        ) {
          targetQuestion = candidateQ;
        }
      }

      const activeQ = targetQuestion;
      if (!activeQ || activeQ.id !== input.questionId) {
        return {
          nextSession: current,
          result: {
            kind: "conflict",
            error: `Submitted questionId '${input.questionId}' does not match active question '${activeQ?.id || "none"}'.`,
            phase,
            code: "WRONG_QUESTION",
          },
        };
      }

      const nowIso = new Date().toISOString();
      const answers = [...(current.answers_given || [])];
      const existingIdx = answers.findIndex((a) => a.question_id === activeQ.id);
      const nextRetryCount = input.isRetry
        ? 1
        : existingIdx >= 0
        ? answers[existingIdx].retry_count || 0
        : 0;

      let nextAttempts: Array<{ answer: string; submitted_at?: string; retry_count: number }> = [];
      if (existingIdx >= 0) {
        const prev = answers[existingIdx];
        const baseAttempts =
          Array.isArray(prev.attempts) && prev.attempts.length > 0
            ? [...prev.attempts]
            : [{ answer: prev.answer, submitted_at: prev.submitted_at, retry_count: prev.retry_count || 0 }];
        if (prev.request_id !== input.clientRequestId) {
          baseAttempts.push({ answer: input.answerText, submitted_at: nowIso, retry_count: nextRetryCount });
        }
        nextAttempts = baseAttempts;
      } else {
        nextAttempts = [{ answer: input.answerText, submitted_at: nowIso, retry_count: nextRetryCount }];
      }

      const rawRecord: TrainerAnswerRecord = {
        question_id: activeQ.id,
        answer: input.answerText,
        ...(input.speechSignals ? { speech_signals: input.speechSignals as Record<string, unknown> } : {}),
        ...(input.visualSignals ? { visual_signals: input.visualSignals as Record<string, unknown> } : {}),
        retry_count: nextRetryCount,
        attempts: nextAttempts,
        request_id: input.clientRequestId,
        time_taken_ms: input.timeTakenMs,
        submitted_at: nowIso,
      };
      if (existingIdx >= 0) {
        answers[existingIdx] = { ...answers[existingIdx], ...rawRecord };
      } else {
        answers.push(rawRecord);
      }

      const nextSession: InterviewTrainerSession = {
        ...current,
        answers_given: answers,
        phase: "evaluating",
        updated_at: nowIso,
      };

      return {
        nextSession,
        result: { kind: "locked", activeQuestion: activeQ, sessionSnapshot: nextSession },
      };
    });
    lockRes = txOut.result;
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "";
    if (errMsg === "SESSION_NOT_FOUND") {
      return { status: 404, body: { error: "Session not found" } };
    }
    return { status: 500, body: { error: errMsg || "Failed to lock interview turn" } };
  }

  if (lockRes.kind === "duplicate") {
    return { status: 200, body: lockRes.cached };
  }
  if (lockRes.kind === "conflict") {
    return {
      status: 409,
      body: { error: lockRes.error, phase: lockRes.phase, code: lockRes.code },
    };
  }

  const quota = await deps.store.checkAndIncrementTrainerUsage(uid);
  if (!quota.allowed) {
    await deps.store.runTurnTransaction(uid, sessionId, (curr) => ({
      nextSession: { ...curr, phase: "failed_recoverable", updated_at: new Date().toISOString() },
      result: null,
    }));
    return {
      status: 429,
      body: { error: "Daily interview trainer limit reached.", code: "RATE_LIMIT_EXCEEDED" },
    };
  }

  // Step 2: Evaluate ONLY the active question server-side
  const snap = lockRes.sessionSnapshot;
  const activeQ = lockRes.activeQuestion;
  let evaluation: AnswerEvaluation | null = null;
  let aptitudeResult: AptitudeResult | null = null;

  if (snap.interview_mode === "aptitude") {
    const keys = await deps.store.getPrivateAnswerKeys(uid, sessionId);
    const key = keys?.[activeQ.id];
    if (!key) {
      await deps.store.runTurnTransaction(uid, sessionId, (curr) => ({
        nextSession: {
          ...curr,
          phase: "failed_recoverable",
          updated_at: new Date().toISOString(),
        },
        result: null,
      }));
      return {
        status: 502,
        body: {
          error: "Answer key unavailable for active aptitude question.",
          code: "EVALUATION_FAILED",
        },
      };
    }

    try {
      aptitudeResult = gradeAptitudeSubmission(
        activeQ,
        key,
        {
          answerText: input.answerText,
          selectedOption: input.selectedOption,
          numericValue: input.numericValue,
          timeTakenMs: input.timeTakenMs,
        },
        snap.time_per_question_seconds || 180
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Invalid aptitude submission.";
      await deps.store.runTurnTransaction(uid, sessionId, (curr) => ({
        nextSession: {
          ...curr,
          answers_given: rollbackRejectedAnswerAttempt(curr.answers_given, activeQ.id, input.clientRequestId),
          phase: "awaiting_answer",
          updated_at: new Date().toISOString(),
        },
        result: null,
      }));
      return {
        status: 400,
        body: {
          error: msg,
          code: "INVALID_ANSWER",
        },
      };
    }
  } else {
    if (!input.answerText.trim()) {
      await deps.store.runTurnTransaction(uid, sessionId, (curr) => ({
        nextSession: {
          ...curr,
          phase: "awaiting_answer",
          updated_at: new Date().toISOString(),
        },
        result: null,
      }));
      return {
        status: 400,
        body: {
          error: "answerText is required for non-aptitude questions.",
          code: "INVALID_ANSWER",
        },
      };
    }

    try {
      evaluation = await deps.python.evaluateAnswer(uid, {
        session_id: sessionId,
        question_id: activeQ.id,
        question: activeQ.question,
        category: activeQ.category || "General",
        difficulty:
          activeQ.difficulty === "beginner" || activeQ.difficulty === "advanced"
            ? activeQ.difficulty
            : snap.difficulty,
        interview_mode: snap.interview_mode || "custom",
        training_mode: snap.training_mode,
        target_role: snap.target_role,
        answer_text: input.answerText,
        job_description: snap.job_description || null,
        candidate_context: snap.candidate_context || null,
        speech_signals: input.speechSignals || null,
        visual_signals: input.visualSignals || null,
        is_retry: input.isRetry,
        question_format: activeQ.format || null,
        question_competency: activeQ.competency || null,
        company_name: snap.company_name || null,
        focus_topics: snap.focus_topics || [],
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Evaluation service unavailable.";
      const isInvalidAnswer =
        (err instanceof PythonClientHttpError && err.status === 400) ||
        msg.includes("INVALID_ANSWER");

      if (isInvalidAnswer) {
        // Roll back the rejected draft and unlock cleanly back to awaiting_answer
        await deps.store.runTurnTransaction(uid, sessionId, (curr) => ({
          nextSession: {
            ...curr,
            answers_given: rollbackRejectedAnswerAttempt(curr.answers_given, activeQ.id, input.clientRequestId),
            phase: "awaiting_answer",
            updated_at: new Date().toISOString(),
          },
          result: null,
        }));
        return {
          status: 400,
          body: {
            error: msg,
            code: "INVALID_ANSWER",
          },
        };
      }

      // Raw answer stays persisted safely; mark phase failed_recoverable so retry is safe
      await deps.store.runTurnTransaction(uid, sessionId, (curr) => ({
        nextSession: {
          ...curr,
          phase: "failed_recoverable",
          updated_at: new Date().toISOString(),
        },
        result: null,
      }));
      return {
        status: 502,
        body: {
          error: msg,
          code: "EVALUATION_FAILED",
        },
      };
    }
  }

  // Step 2b: Eligibility check & optional non-blocking follow-up generation (outside DB transaction)
  let pendingFollowUpQuestion: QuestionAskedRecord | null = null;
  const followUpsEnabled = process.env.INTERVIEW_FOLLOWUPS_ENABLED !== "false";
  const plannedTotalForCap = snap.planned_question_count || snap.question_plan?.length || 5;
  const currentFollowUpsUsed = snap.follow_ups_used || 0;
  const isBaseQuestion =
    activeQ.kind !== "follow_up" && !String(activeQ.id).includes("_followup");
  const expectedFollowUpId = `${activeQ.id}_followup`;
  const alreadyFollowedUpThisBase = (snap.questions_asked || []).some(
    (q) => q.id === expectedFollowUpId || q.parent_id === activeQ.id
  );
  const timeRemaining = input.timeTakenMs <= (snap.time_per_question_seconds || 180) * 1000;

  if (
    followUpsEnabled &&
    evaluation?.follow_up_recommended &&
    snap.interview_mode !== "aptitude" &&
    isBaseQuestion &&
    !alreadyFollowedUpThisBase &&
    currentFollowUpsUsed < Math.floor(plannedTotalForCap / 2) &&
    timeRemaining &&
    deps.python.generateFollowUp
  ) {
    try {
      const fuResp = await deps.python.generateFollowUp(uid, {
        session_id: sessionId,
        parent_question_id: activeQ.id,
        parent_question: activeQ.question,
        answer_text: input.answerText,
        follow_up_reason: evaluation.follow_up_reason || null,
        category: activeQ.category || "Follow-up",
        difficulty:
          activeQ.difficulty === "beginner" || activeQ.difficulty === "advanced"
            ? activeQ.difficulty
            : snap.difficulty,
        interview_mode: snap.interview_mode || "custom",
        target_role: snap.target_role,
        job_description: snap.job_description || null,
        candidate_context: snap.candidate_context || null,
        prior_questions: (snap.questions_asked || []).map((q) => q.question),
      });
      if (fuResp?.question) {
        pendingFollowUpQuestion = {
          id: expectedFollowUpId,
          question: fuResp.question,
          category: fuResp.category || activeQ.category || "Follow-up",
          difficulty: fuResp.difficulty || activeQ.difficulty || snap.difficulty,
          format: "follow_up",
          provenance: "generated_practice",
          kind: "follow_up",
          parent_id: activeQ.id,
        };
      }
    } catch (fuErr: unknown) {
      // Day 13 §10: Follow-up generation fails -> skip cleanly and advance
      console.warn("[InterviewEngine] Follow-up skipped after failure:", fuErr);
      pendingFollowUpQuestion = null;
    }
  }

  // Step 3: Commit evaluation or deterministic aptitude result, increment base_completed, decide next action
  let finalTx: { session: InterviewTrainerSession; result: Record<string, unknown> };
  try {
    finalTx = await deps.store.runTurnTransaction<Record<string, unknown>>(uid, sessionId, (curr) => {
    const migrated = migrateV1SessionOnRead(curr);
    const nowIso = new Date().toISOString();
    const answers = [...(migrated.answers_given || [])];
    const idx = answers.findIndex((a) => a.question_id === activeQ.id);

    const compatFeedback = evaluation
      ? evaluation.raw_feedback || {
          strengths: evaluation.strengths,
          improvements: evaluation.improvements,
          suggested_answer_direction: evaluation.suggested_direction,
        }
      : undefined;

    if (idx >= 0) {
      answers[idx] = {
        ...answers[idx],
        ...(aptitudeResult ? { answer: aptitudeResult.selected, aptitude_result: aptitudeResult } : {}),
        ...(evaluation ? { evaluation, feedback: compatFeedback } : {}),
      };
    } else {
      answers.push({
        question_id: activeQ.id,
        answer: aptitudeResult ? aptitudeResult.selected : input.answerText,
        ...(aptitudeResult ? { aptitude_result: aptitudeResult } : {}),
        ...(evaluation ? { evaluation, feedback: compatFeedback } : {}),
        request_id: input.clientRequestId,
        time_taken_ms: input.timeTakenMs,
        submitted_at: nowIso,
      });
    }

    const baseCompleted = answers.filter(
      (a) =>
        !String(a.question_id).includes("_followup") &&
        (a.aptitude_result || a.evaluation || a.feedback)
    ).length;
    const plannedCount = migrated.planned_question_count || migrated.question_plan?.length || 5;
    const planList = migrated.question_plan || [];

    let nextObj: { type: "question" | "complete"; question?: QuestionAskedRecord };
    const activeIsFollowUp = activeQ.kind === "follow_up" || String(activeQ.id).includes("_followup");

    // A coaching retry of a base question must not leave an unanswered follow-up orphaned.
    const retriedBaseQuestion = input.isRetry && !activeIsFollowUp;
    const unansweredFollowUp = retriedBaseQuestion
      ? (migrated.questions_asked || []).find(
          (q) =>
            (q.id === `${activeQ.id}_followup` || q.parent_id === activeQ.id) &&
            !(migrated.answers_given || []).some((a) => a.question_id === q.id)
        )
      : undefined;

    const nextQuestionsAsked = (migrated.questions_asked || []).filter(
      (q) => !unansweredFollowUp || (q.id !== unansweredFollowUp.id && q.parent_id !== activeQ.id)
    );
    let nextActiveId: string | null =
      unansweredFollowUp && migrated.active_question_id === unansweredFollowUp.id
        ? activeQ.id
        : migrated.active_question_id || activeQ.id;
    let nextQuestionIndex = migrated.question_index;
    let nextPhase: SessionPhase;
    let nextFollowUpsUsed = migrated.follow_ups_used || 0;
    if (unansweredFollowUp && nextFollowUpsUsed > 0) {
      nextFollowUpsUsed -= 1;
    }
    const canAskFollowUpInTx =
      Boolean(pendingFollowUpQuestion) &&
      !activeIsFollowUp &&
      nextFollowUpsUsed < Math.floor(plannedCount / 2) &&
      !nextQuestionsAsked.some(
        (q) => q.id === pendingFollowUpQuestion!.id || q.parent_id === activeQ.id
      );

    if (canAskFollowUpInTx && pendingFollowUpQuestion) {
      nextQuestionsAsked.push(pendingFollowUpQuestion);
      nextFollowUpsUsed += 1;
      nextObj = { type: "question", question: pendingFollowUpQuestion };
      nextActiveId = pendingFollowUpQuestion.id;
      nextPhase = "awaiting_followup";
    } else if (baseCompleted < plannedCount && baseCompleted < planList.length) {
      const nextPlanned = planList[baseCompleted];
      const nextQ = plannedToQuestionRecord(nextPlanned);
      if (!nextQuestionsAsked.some((q) => q.id === nextQ.id)) {
        nextQuestionsAsked.push(nextQ);
      }
      nextObj = { type: "question", question: nextQ };
      nextActiveId = nextQ.id;
      nextQuestionIndex = baseCompleted;
      nextPhase = "awaiting_answer";
    } else {
      nextObj = { type: "complete" };
      nextPhase = "reporting";
    }

    const activeAnswerRec = answers.find((a) => a.question_id === activeQ.id);
    const retryOffered =
      migrated.training_mode === "coaching" &&
      migrated.interview_mode !== "aptitude" &&
      !activeIsFollowUp &&
      (activeAnswerRec?.retry_count || 0) < 1;

    const progress = {
      base_completed: baseCompleted,
      planned_question_count: plannedCount,
      follow_ups_used: nextFollowUpsUsed,
    };

    const nextSession: InterviewTrainerSession = {
      ...migrated,
      answers_given: answers,
      questions_asked: nextQuestionsAsked,
      active_question_id: nextActiveId,
      question_index: nextQuestionIndex,
      base_completed: baseCompleted,
      follow_ups_used: nextFollowUpsUsed,
      phase: nextPhase,
      last_request_id: input.clientRequestId,
      updated_at: nowIso,
    };

    const responseBody = {
      evaluation: evaluation ? stripEvaluationForStyle(evaluation, migrated.training_mode) : null,
      aptitude_result:
        aptitudeResult && migrated.training_mode !== "realistic_mock" ? aptitudeResult : null,
      retry_offered: retryOffered,
      next: nextObj,
      progress,
      phase: nextPhase,
      sessionStatus: nextSession.status,
      session: sanitizeSessionForClient(nextSession),
    };

    nextSession.last_answer_response = responseBody;
    return { nextSession, result: responseBody };
    });
  } catch (txErr: unknown) {
    const msg = txErr instanceof Error ? txErr.message : "Failed to persist evaluated answer.";
    try {
      await deps.store.runTurnTransaction(uid, sessionId, (curr) => ({
        nextSession: { ...curr, phase: "failed_recoverable", updated_at: new Date().toISOString() },
        result: null,
      }));
    } catch {
      // Recovery marker is best-effort; keep the original error response.
    }
    return { status: 502, body: { error: msg, code: "EVALUATION_FAILED" } };
  }

  return { status: 200, body: finalTx.result };
}

function buildLocalMeasuredReport(
  migrated: InterviewTrainerSession,
  nowIso: string
): Record<string, unknown> {
  const baseCompleted = migrated.base_completed ?? migrated.answers_given.length;
  const plannedCount = migrated.planned_question_count ?? migrated.questions_asked.length;
  const followUpsUsed =
    migrated.follow_ups_used ??
    (migrated.questions_asked || []).filter(
      (q) => q.kind === "follow_up" || String(q.id).includes("_followup")
    ).length;

  const qLookup = new Map((migrated.questions_asked || []).map((q) => [q.id, q]));
  const ansByQid = new Map((migrated.answers_given || []).map((a) => [a.question_id, a]));
  const missingEvaluations: string[] = [];

  for (const q of migrated.questions_asked || []) {
    const ans = ansByQid.get(q.id);
    if (!ans) {
      missingEvaluations.push(`${q.id} (unanswered)`);
    } else if (!ans.evaluation && !ans.aptitude_result) {
      missingEvaluations.push(`${q.id} (evaluation unavailable)`);
    }
  }

  const gradedAptitude = (migrated.answers_given || []).filter((a) => Boolean(a.aptitude_result));
  const evaluatedAnswers = (migrated.answers_given || []).filter((a) => Boolean(a.evaluation));
  const totalEvaluated = gradedAptitude.length + evaluatedAnswers.length;

  const reportStatus =
    totalEvaluated < 1
      ? "unavailable"
      : migrated.status === "abandoned" ||
        migrated.status === "paused" ||
        baseCompleted < plannedCount ||
        missingEvaluations.length > 0
      ? "partial"
      : "complete";

  const statusReason =
    reportStatus === "unavailable"
      ? "No evaluated answers recorded yet for this session."
      : reportStatus === "partial"
      ? `Completed ${baseCompleted} of ${plannedCount} planned base questions${
          missingEvaluations.length ? ` (${missingEvaluations.length} missing/unanswered).` : "."
        }`
      : `All ${plannedCount} planned base questions answered and evaluated.`;

  // Measured delivery signals (NEVER zero-filled if unmeasured)
  const speechRows = (migrated.answers_given || [])
    .map((a) => a.speech_signals as Record<string, unknown> | undefined)
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"));
  const delivery =
    speechRows.length >= 1
      ? (() => {
          const wpms = speechRows
            .map((s) => s.words_per_minute)
            .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
          const avgWpm =
            wpms.length > 0
              ? Math.round((wpms.reduce((acc, n) => acc + n, 0) / wpms.length) * 10) / 10
              : null;
          const totalFillers = speechRows.reduce(
            (acc, s) => acc + (typeof s.total_fillers === "number" ? s.total_fillers : 0),
            0
          );
          const totalPauses = speechRows.reduce(
            (acc, s) => acc + (typeof s.long_pause_count === "number" ? s.long_pause_count : 0),
            0
          );
          return {
            answers_measured: speechRows.length,
            total_answers: Math.max((migrated.answers_given || []).length, speechRows.length),
            avg_words_per_minute: avgWpm,
            total_fillers: totalFillers,
            total_long_pauses: totalPauses,
          };
        })()
      : null;

  // Measured visual framing signals (ONLY if camera enabled and measured)
  const visualRows = migrated.camera_enabled
    ? (migrated.answers_given || [])
        .map((a) => a.visual_signals as Record<string, unknown> | undefined)
        .filter(
          (v): v is Record<string, unknown> =>
            Boolean(v && typeof v === "object" && v.camera_enabled === true)
        )
    : [];
  const visual =
    migrated.camera_enabled && visualRows.length >= 1
      ? (() => {
          const ratios = visualRows
            .map((v) => v.face_detected_ratio)
            .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
          const avgRatio =
            ratios.length > 0
              ? Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 1000) / 1000
              : null;
          const outEvents = visualRows.reduce(
            (acc, v) => acc + (typeof v.out_of_frame_events === "number" ? v.out_of_frame_events : 0),
            0
          );
          const lastNote =
            [...visualRows]
              .reverse()
              .find((v) => typeof v.framing_note === "string" && v.framing_note)?.framing_note ||
            null;
          return {
            camera_enabled: true,
            answers_measured: visualRows.length,
            avg_face_detected_ratio: avgRatio,
            total_out_of_frame_events: outEvents,
            framing_note: typeof lastNote === "string" ? lastNote : null,
          };
        })()
      : null;

  if (migrated.interview_mode === "aptitude") {
    const categoryAgg: Record<
      string,
      { correct: number; total: number; total_time_ms: number; avg_time_ms: number }
    > = {};
    let totalCorrect = 0;
    let totalTimeMs = 0;
    let withinTimeCount = 0;

    const itemReview = gradedAptitude.map((ans) => {
      const r = ans.aptitude_result!;
      if (r.correct) totalCorrect += 1;
      if (r.within_time) withinTimeCount += 1;
      totalTimeMs += r.time_taken_ms || 0;

      if (!categoryAgg[r.category]) {
        categoryAgg[r.category] = { correct: 0, total: 0, total_time_ms: 0, avg_time_ms: 0 };
      }
      categoryAgg[r.category].total += 1;
      if (r.correct) categoryAgg[r.category].correct += 1;
      categoryAgg[r.category].total_time_ms += r.time_taken_ms || 0;

      const qRec = qLookup.get(r.question_id);
      return {
        question_id: r.question_id,
        question: qRec?.question || "",
        category: r.category,
        subtopic: r.subtopic,
        format: r.format,
        correct: r.correct,
        selected: r.selected,
        correct_option: r.correct_option,
        explanation: r.explanation,
        time_taken_ms: r.time_taken_ms,
        within_time: r.within_time,
        verification: r.verification,
      };
    });

    const readinessByCategory: Record<string, string> = {};
    const categoryMetrics: Record<
      string,
      { correct: number; total: number; accuracy_pct: number; avg_time_ms: number }
    > = {};
    const strengths: string[] = [];
    const improvementAreas: string[] = [];

    for (const [cat, agg] of Object.entries(categoryAgg)) {
      const avgMs = agg.total > 0 ? Math.round(agg.total_time_ms / agg.total) : 0;
      const pct = agg.total > 0 ? Math.round((agg.correct / agg.total) * 100) : 0;
      agg.avg_time_ms = avgMs;
      categoryMetrics[cat] = {
        correct: agg.correct,
        total: agg.total,
        accuracy_pct: pct,
        avg_time_ms: avgMs,
      };
      readinessByCategory[cat] = `${agg.correct}/${agg.total} correct (${pct}%, avg ${(avgMs / 1000).toFixed(1)}s)`;
      if (pct >= 70) {
        strengths.push(`${cat}: ${agg.correct}/${agg.total} solved accurately (avg ${(avgMs / 1000).toFixed(1)}s)`);
      } else {
        improvementAreas.push(`${cat}: ${agg.correct}/${agg.total} solved correctly — review step-by-step explanations below`);
      }
    }

    const totalAnswered = gradedAptitude.length;
    return {
      session_id: migrated.session_id,
      target_role: migrated.target_role,
      interview_type: migrated.interview_type,
      interview_mode: migrated.interview_mode,
      training_mode: migrated.training_mode,
      questions_asked: baseCompleted,
      planned_question_count: plannedCount,
      follow_ups_used: followUpsUsed,
      report_status: reportStatus,
      status_reason: statusReason,
      missing_evaluations: missingEvaluations,
      readiness_by_category: readinessByCategory,
      aptitude_summary: {
        correct_count: totalCorrect,
        total_answered: totalAnswered,
        accuracy_pct: totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0,
        avg_time_ms: totalAnswered > 0 ? Math.round(totalTimeMs / totalAnswered) : 0,
        within_time_count: withinTimeCount,
        by_category: categoryMetrics,
        item_review: itemReview,
      },
      strengths,
      improvement_areas: improvementAreas,
      priority_topics: migrated.focus_topics || [],
      note: "Deterministic objective aptitude report computed strictly from verified session records and server answer keys.",
      completed_at: nowIso,
    };
  }

  const dimBuckets: Record<
    string,
    { strong: number; adequate: number; weak: number; not_assessed: number }
  > = {};
  const catBuckets: Record<string, { strong: number; adequate: number; weak: number }> = {};
  const strengthList: string[] = [];
  const improvementList: string[] = [];

  for (const a of evaluatedAnswers) {
    const ev = a.evaluation as AnswerEvaluation;
    const qRec = qLookup.get(a.question_id);
    const cat = qRec?.category || "General";
    if (!catBuckets[cat]) catBuckets[cat] = { strong: 0, adequate: 0, weak: 0 };

    for (const d of ev.dimensions || []) {
      if (!d.name) continue;
      if (!dimBuckets[d.name]) {
        dimBuckets[d.name] = { strong: 0, adequate: 0, weak: 0, not_assessed: 0 };
      }
      const b = d.band;
      if (b === "strong" || b === "adequate" || b === "weak") {
        dimBuckets[d.name][b] += 1;
        catBuckets[cat][b] += 1;
      } else {
        dimBuckets[d.name].not_assessed += 1;
      }
    }
    for (const s of ev.strengths || []) {
      if (s && !strengthList.includes(s)) strengthList.push(s);
    }
    for (const imp of ev.improvements || []) {
      if (imp && !improvementList.includes(imp)) improvementList.push(imp);
    }
  }

  const dimensionCounts = Object.entries(dimBuckets).map(([name, counts]) => ({
    name,
    ...counts,
  }));

  const readinessByCategory: Record<string, string> = {};
  for (const [cat, b] of Object.entries(catBuckets)) {
    const total = b.strong + b.adequate + b.weak;
    if (total === 0) readinessByCategory[cat] = "Not Assessed";
    else if (b.strong > b.weak && b.strong >= b.adequate) readinessByCategory[cat] = "Strong";
    else if (b.weak > b.strong && b.weak >= b.adequate) readinessByCategory[cat] = "Needs Improvement";
    else readinessByCategory[cat] = "Moderate";
  }

  const nextSuggestions: string[] = [];
  for (const row of dimensionCounts) {
    if (row.weak > 0) {
      nextSuggestions.push(
        `Practice '${row.name.replace(/_/g, " ")}' (${row.weak} weak rating(s) recorded across session).`
      );
    }
  }
  if (missingEvaluations.length > 0) {
    nextSuggestions.push(
      `Complete the ${missingEvaluations.length} remaining/unevaluated prompt(s) for full session coverage.`
    );
  }

  let provenanceNotice: string | undefined;
  let requirementCoverage: Array<{
    question_id: string;
    requirement: string;
    band: string;
    evidence: string;
  }> = [];
  let focusTopicPerformance: Record<string, { bands: string[]; count: number }> | undefined;

  if (migrated.interview_mode === "company_specific") {
    provenanceNotice =
      "Questions are AI-generated practice questions, not actual company questions.";
    requirementCoverage = evaluatedAnswers.map((a) => {
      const q = qLookup.get(a.question_id);
      const ev = a.evaluation as AnswerEvaluation;
      const reqDim = ev.dimensions?.find((d) => d.name === "jd_requirement_coverage");
      return {
        question_id: a.question_id,
        requirement: q?.competency || q?.category || "Role Fit",
        band: reqDim?.band || "adequate",
        evidence: reqDim?.evidence || "",
      };
    });
  } else if (migrated.interview_mode === "custom") {
    const topicAgg: Record<string, { bands: string[]; count: number }> = {};
    for (const a of evaluatedAnswers) {
      const ev = a.evaluation as AnswerEvaluation;
      for (const d of ev.dimensions || []) {
        if (d.name.startsWith("topic:") && d.band !== "not_assessed") {
          const label = d.name.slice("topic:".length);
          if (!topicAgg[label]) topicAgg[label] = { bands: [], count: 0 };
          topicAgg[label].bands.push(d.band);
          topicAgg[label].count += 1;
        }
      }
    }
    focusTopicPerformance = topicAgg;
  }

  const questionReview = (migrated.questions_asked || []).map((q) => {
    const ans = ansByQid.get(q.id);
    const ev = ans?.evaluation as AnswerEvaluation | undefined;
    const rawAns = ans?.answer || "";
    const excerpt = rawAns.length > 180 ? `${rawAns.slice(0, 180)}...` : rawAns;
    return {
      question_id: q.id,
      question: q.question,
      category: q.category || "General",
      kind: q.kind === "follow_up" || String(q.id).includes("_followup") ? "follow_up" : "base",
      parent_id: q.parent_id || null,
      retry_count: ans?.retry_count || 0,
      attempts_count: ans?.attempts?.length || (ans ? 1 : 0),
      answer_excerpt: excerpt,
      evaluation_present: Boolean(ev || ans?.aptitude_result),
      dimensions: (ev?.dimensions || []).map((d) => ({
        name: d.name,
        band: d.band,
        evidence: d.evidence,
      })),
      aptitude_result: ans?.aptitude_result || null,
    };
  });

  return {
    session_id: migrated.session_id,
    target_role: migrated.target_role,
    interview_type: migrated.interview_type,
    interview_mode: migrated.interview_mode,
    training_mode: migrated.training_mode,
    questions_asked: baseCompleted,
    planned_question_count: plannedCount,
    follow_ups_used: followUpsUsed,
    report_status: reportStatus,
    status_reason: statusReason,
    missing_evaluations: missingEvaluations,
    dimension_counts: dimensionCounts,
    readiness_by_category: readinessByCategory,
    strengths: strengthList.slice(0, 6),
    improvement_areas: improvementList.slice(0, 6),
    priority_topics: migrated.focus_topics || [],
    next_practice_suggestions: nextSuggestions.slice(0, 5),
    delivery,
    visual,
    question_review: questionReview,
    ...(provenanceNotice ? { provenance_notice: provenanceNotice } : {}),
    ...(requirementCoverage.length > 0 ? { requirement_coverage: requirementCoverage } : {}),
    ...(focusTopicPerformance ? { focus_topic_performance: focusTopicPerformance } : {}),
    note:
      provenanceNotice ||
      "Generated directly from persisted session records, evaluation bands, and measured delivery signals without arbitrary numeric readiness scores.",
    completed_at: nowIso,
  };
}

export async function executeCompleteSession(
  uid: string,
  sessionId: string,
  deps: { store: InterviewSessionStore; python?: PythonInterviewClient }
): Promise<HandlerResult> {
  const existing = await deps.store.getSession(uid, sessionId);
  if (!existing) {
    return { status: 404, body: { error: "Session not found" } };
  }

  const migrated = migrateV1SessionOnRead(existing);
  if (
    (migrated.status === "completed" || migrated.status === "abandoned") &&
    migrated.final_report
  ) {
    return {
      status: 200,
      body: {
        session: sanitizeSessionForClient(migrated),
        report: migrated.final_report,
      },
    };
  }

  const nowIso = new Date().toISOString();
  let report: Record<string, unknown>;

  if (deps.python?.generateReport) {
    try {
      report = await deps.python.generateReport(uid, { session: migrated });
    } catch (err: unknown) {
      await deps.store.updateSessionFields(uid, sessionId, {
        phase: "failed_recoverable",
        updated_at: nowIso,
      });
      return {
        status: 502,
        body: {
          error:
            err instanceof Error
              ? err.message
              : "Failed to build interview report. Answers remain persisted.",
          code: "REPORT_FAILED",
        },
      };
    }
  } else {
    report = buildLocalMeasuredReport(migrated, nowIso);
  }

  const preserveAbandoned = migrated.status === "abandoned";
  const completedPayload: Record<string, unknown> = {
    status: preserveAbandoned ? "abandoned" : "completed",
    phase: preserveAbandoned ? "abandoned" : "completed",
    completed_at: preserveAbandoned ? undefined : nowIso,
    updated_at: nowIso,
    final_report: report,
  };
  if (preserveAbandoned) {
    delete completedPayload.completed_at;
  }

  const updated = await deps.store.updateSessionFields(uid, sessionId, completedPayload);

  return {
    status: 200,
    body: {
      session: sanitizeSessionForClient(updated),
      report,
    },
  };
}
