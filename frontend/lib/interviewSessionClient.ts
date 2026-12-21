import { auth } from "@/lib/firebase";
import type {
  InterviewTrainerSession,
  InterviewMode,
  QuestionAskedRecord,
  AnswerEvaluation,
  AptitudeResult,
} from "@/types/agent";
import type { Resume } from "@/types/resume";

async function getAuthHeader(explicitToken?: string): Promise<Record<string, string>> {
  let token = explicitToken;
  if (!token && typeof window !== "undefined" && auth.currentUser) {
    token = await auth.currentUser.getIdToken();
  }
  if (!token) {
    throw new Error("User must be authenticated to perform session operations.");
  }
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

export interface CreateInterviewSessionInput {
  target_role: string;
  interview_mode: InterviewMode;
  difficulty?: "beginner" | "intermediate" | "advanced";
  training_mode?: "coaching" | "realistic_mock";
  planned_question_count: number;
  time_per_question_seconds?: number;
  focus_topics?: string[];
  company_name?: string | null;
  job_description?: string | null;
  resume?: Partial<Resume> | Record<string, unknown> | null;
  voice_enabled?: boolean;
  camera_enabled?: boolean;
}

export interface CreateInterviewSessionResult {
  session: InterviewTrainerSession;
  firstQuestion: QuestionAskedRecord;
}

export interface SubmitAnswerInput {
  questionId: string;
  answerText: string;
  selectedOption?: string | null;
  numericValue?: number | null;
  clientRequestId: string;
  timeTakenMs: number;
  isRetry?: boolean;
  speechSignals?: Record<string, unknown> | object | null;
  visualSignals?: Record<string, unknown> | object | null;
}

export interface SubmitAnswerResult {
  evaluation: AnswerEvaluation | null;
  aptitude_result?: AptitudeResult | null;
  retry_offered?: boolean;
  next: {
    type: "question" | "complete";
    question?: QuestionAskedRecord;
  };
  progress: {
    base_completed: number;
    planned_question_count: number;
    follow_ups_used: number;
  };
  phase: string;
  sessionStatus: string;
  session: InterviewTrainerSession;
}

/**
 * Single canonical Interview Trainer creation helper shared across all UI entry points.
 * Calls POST /api/interview/session where server validates config, extracts bounded
 * candidate context, invokes /interview/plan, and persists authoritative state.
 */
export async function createInterviewSession(
  input: CreateInterviewSessionInput,
  explicitToken?: string
): Promise<CreateInterviewSessionResult> {
  const headers = await getAuthHeader(explicitToken);

  const payload = {
    target_role: input.target_role.trim(),
    interview_mode: input.interview_mode,
    difficulty: input.difficulty || "intermediate",
    training_mode: input.training_mode || "coaching",
    planned_question_count: input.planned_question_count,
    time_per_question_seconds: input.time_per_question_seconds ?? 180,
    focus_topics: (input.focus_topics || []).slice(0, 8),
    company_name: input.company_name?.trim() || null,
    job_description: input.job_description?.trim() || null,
    resume: input.resume || null,
    voice_enabled: input.voice_enabled !== false,
    camera_enabled: Boolean(input.camera_enabled),
  };

  const res = await fetch("/api/interview/session", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to create interview session (${res.status})`);
  }

  return data as CreateInterviewSessionResult;
}

export async function getInterviewSession(
  sessionId: string,
  explicitToken?: string
): Promise<InterviewTrainerSession> {
  const headers = await getAuthHeader(explicitToken);
  const res = await fetch(`/api/interview/session/${encodeURIComponent(sessionId)}`, {
    method: "GET",
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to fetch session (${res.status})`);
  }
  return data.session;
}

export async function patchInterviewStatus(
  sessionId: string,
  status: "in_progress" | "paused" | "abandoned",
  explicitToken?: string
): Promise<InterviewTrainerSession> {
  const headers = await getAuthHeader(explicitToken);
  const res = await fetch(`/api/interview/session/${encodeURIComponent(sessionId)}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ status }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to update status (${res.status})`);
  }
  return data.session;
}

export async function submitInterviewAnswer(
  sessionId: string,
  input: SubmitAnswerInput,
  explicitToken?: string
): Promise<SubmitAnswerResult> {
  const headers = await getAuthHeader(explicitToken);
  const res = await fetch(`/api/interview/session/${encodeURIComponent(sessionId)}/answer`, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to evaluate answer (${res.status})`);
  }
  return data as SubmitAnswerResult;
}

export async function completeInterviewSession(
  sessionId: string,
  explicitToken?: string
): Promise<{ session: InterviewTrainerSession; report: Record<string, unknown> }> {
  const headers = await getAuthHeader(explicitToken);
  const res = await fetch(`/api/interview/session/${encodeURIComponent(sessionId)}/complete`, {
    method: "POST",
    headers,
    body: JSON.stringify({}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to complete session (${res.status})`);
  }
  return data;
}
