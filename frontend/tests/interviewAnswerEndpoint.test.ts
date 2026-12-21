import assert from "node:assert/strict";
import {
  executeCreateSession,
  executeSubmitAnswer,
  executeCompleteSession,
  PythonClientHttpError,
  type InterviewSessionStore,
  type PythonInterviewClient,
} from "../lib/interviewServerEngine.ts";

console.log("=== Day 9 Answer Submission, Active Question, Idempotency & Complete Tests ===\n");

let passCount = 0;
let failCount = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passCount++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    failCount++;
    console.error(`  ✗ FAIL: ${name} ->`, err.message);
  }
}

function createMemoryStore(): InterviewSessionStore {
  const docs = new Map<string, any>();
  return {
    async createSessionWithPrivateKeys(uid, sessionId, session) {
      docs.set(`${uid}/${sessionId}`, structuredClone(session));
    },
    async getSession(uid, sessionId) {
      const s = docs.get(`${uid}/${sessionId}`);
      return s ? structuredClone(s) : null;
    },
    async getPrivateAnswerKeys() {
      return null;
    },
    async listSessions(uid, limit) {
      return [...docs.entries()].filter(([k]) => k.startsWith(`${uid}/`)).map(([, v]) => v).slice(0, limit);
    },
    async updateSessionFields(uid, sessionId, patch) {
      const existing = docs.get(`${uid}/${sessionId}`);
      const updated = { ...existing, ...patch };
      docs.set(`${uid}/${sessionId}`, updated);
      return structuredClone(updated);
    },
    async deleteSessionAndPrivate(uid, sessionId) {
      return docs.delete(`${uid}/${sessionId}`);
    },
    async runTurnTransaction(uid, sessionId, fn) {
      const existing = docs.get(`${uid}/${sessionId}`);
      if (!existing) throw new Error("Session not found");
      const { nextSession, result } = fn(structuredClone(existing));
      docs.set(`${uid}/${sessionId}`, structuredClone(nextSession));
      return { session: structuredClone(nextSession), result };
    },
    async checkAndIncrementTrainerUsage() {
      return { allowed: true, count: 1 };
    },
  };
}

function createTrackingPython(evaluatedQuestions: string[]): PythonInterviewClient {
  return {
    async planInterview(_uid, req) {
      return {
        role_intelligence: {
          target_role: req.target_role,
          role_summary: "Role summary",
          likely_competencies: ["A"],
          interview_categories: [{ category: "Core", weight: 1 }],
          technical_balance: "mostly_technical",
          suggested_topics: [],
          evidence_basis: "role_inference",
          assumptions: [],
        },
        question_plan: Array.from({ length: req.planned_question_count }, (_, idx) => ({
          id: `q_${idx + 1}`,
          question: `Targeted question ${idx + 1}`,
          category: "Core",
          difficulty: "intermediate",
          format: "open_ended",
          provenance: "generated_practice" as const,
          source_basis: "role_intelligence" as const,
        })),
        answer_keys: {},
        plan_notes: [],
      };
    },
    async evaluateAnswer(_uid, req) {
      evaluatedQuestions.push(req.question);
      return {
        question_id: req.question_id,
        mode: req.interview_mode,
        dimensions: [{ name: "Depth", band: "adequate" as const, evidence: req.answer_text.slice(0, 50) }],
        strengths: ["Good"],
        improvements: ["Add detail"],
        suggested_direction: "Add detail",
        follow_up_recommended: false,
        evaluator_version: "day9-v1",
      };
    },
  };
}

async function main() {
  await runTest("IT-19 & AC-B9: Server evaluates active question only and rejects wrong questionId with 409", async () => {
    const store = createMemoryStore();
    const evals: string[] = [];
    const python = createTrackingPython(evals);

    const created = await executeCreateSession(
      "u1",
      { target_role: "Backend Engineer", interview_mode: "technical", planned_question_count: 3, training_mode: "coaching" },
      { store, python }
    );
    const sid = created.body.session.session_id;

    // Submit wrong question ID (q_3 instead of active q_1) -> 409 conflict
    const wrongQ = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_3", answerText: "Wrong slot", clientRequestId: "r-wrong", timeTakenMs: 5000 },
      { store, python }
    );
    assert.equal(wrongQ.status, 409);

    // Submit Q1 -> evaluates Targeted question 1, advances next to q_2
    const r1 = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_1", answerText: "Answer 1", clientRequestId: "r-1", timeTakenMs: 5000 },
      { store, python }
    );
    assert.equal(r1.status, 200);
    assert.equal(evals[0], "Targeted question 1");
    assert.equal(r1.body.next.type, "question");
    assert.equal(r1.body.next.question.id, "q_2");
    assert.equal(r1.body.progress.base_completed, 1);

    // Submit Q2 -> evaluates Targeted question 2, advances next to q_3
    const r2 = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_2", answerText: "Answer 2", clientRequestId: "r-2", timeTakenMs: 5000 },
      { store, python }
    );
    assert.equal(r2.status, 200);
    assert.equal(evals[1], "Targeted question 2");
    assert.equal(r2.body.next.question.id, "q_3");

    // Submit Q3 -> evaluates Targeted question 3, returns complete
    const r3 = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_3", answerText: "Answer 3", clientRequestId: "r-3", timeTakenMs: 5000 },
      { store, python }
    );
    assert.equal(r3.status, 200);
    assert.equal(evals[2], "Targeted question 3");
    assert.equal(r3.body.next.type, "complete");
  });

  await runTest("IT-22 & AC-B10: Duplicate clientRequestId returns stored response without second evaluation", async () => {
    const store = createMemoryStore();
    const evals: string[] = [];
    const python = createTrackingPython(evals);

    const created = await executeCreateSession(
      "u1",
      { target_role: "Backend Engineer", interview_mode: "technical", planned_question_count: 3, training_mode: "coaching" },
      { store, python }
    );
    const sid = created.body.session.session_id;

    const first = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_1", answerText: "Same answer", clientRequestId: "dup-req-1", timeTakenMs: 4000 },
      { store, python }
    );
    const second = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_1", answerText: "Same answer", clientRequestId: "dup-req-1", timeTakenMs: 4000 },
      { store, python }
    );
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(evals.length, 1); // Evaluated once only!
    assert.equal(second.body.progress.base_completed, 1);
  });

  await runTest("Realistic Mock mode strips per-turn evaluation before returning to client", async () => {
    const store = createMemoryStore();
    const evals: string[] = [];
    const python = createTrackingPython(evals);

    const created = await executeCreateSession(
      "u1",
      { target_role: "Backend Engineer", interview_mode: "technical", planned_question_count: 3, training_mode: "realistic_mock" },
      { store, python }
    );
    const sid = created.body.session.session_id;

    const r1 = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_1", answerText: "Mock answer 1", clientRequestId: "mock-req-1", timeTakenMs: 4000 },
      { store, python }
    );
    assert.equal(r1.status, 200);
    assert.equal(r1.body.evaluation, null);
    assert.equal(r1.body.next.type, "question");

    // Stored evaluation MUST still exist in server store for Day 13 report generation
    const stored = await store.getSession("u1", sid);
    assert.ok(stored.answers_given[0].evaluation);
  });

  await runTest("Recoverable evaluator failure persists raw answer first and sets phase=failed_recoverable", async () => {
    const store = createMemoryStore();
    const flakyPython: PythonInterviewClient = {
      ...createTrackingPython([]),
      async evaluateAnswer() {
        throw new Error("Python evaluator unreachable");
      },
    };

    const created = await executeCreateSession(
      "u1",
      { target_role: "Backend Engineer", interview_mode: "technical", planned_question_count: 3 },
      { store, python: flakyPython }
    );
    const sid = created.body.session.session_id;

    const failed = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_1", answerText: "Important candidate answer text", clientRequestId: "fail-1", timeTakenMs: 3000 },
      { store, python: flakyPython }
    );
    assert.equal(failed.status, 502);
    assert.equal(failed.body.code, "EVALUATION_FAILED");

    const stored = await store.getSession("u1", sid);
    assert.equal(stored.phase, "failed_recoverable");
    assert.equal(stored.answers_given.length, 1);
    assert.equal(stored.answers_given[0].answer, "Important candidate answer text");
  });

  await runTest("AC-B13: Complete endpoint is idempotent and returns unavailable placeholder without hardcoded metrics", async () => {
    const store = createMemoryStore();
    const python = createTrackingPython([]);

    const created = await executeCreateSession(
      "u1",
      { target_role: "Backend Engineer", interview_mode: "technical", planned_question_count: 3 },
      { store, python }
    );
    const sid = created.body.session.session_id;

    const c1 = await executeCompleteSession("u1", sid, { store });
    const c2 = await executeCompleteSession("u1", sid, { store });
    assert.equal(c1.status, 200);
    assert.equal(c2.status, 200);
    assert.equal(c1.body.report.report_status, "unavailable");
    assert.equal(c1.body.report.communication_summary, undefined);
    assert.equal(c1.body.report.visual_summary, undefined);
    assert.equal(c1.body.session.status, "completed");
  });

  await runTest("INVALID_ANSWER (400) returns 400 and unlocks session phase back to awaiting_answer", async () => {
    const store = createMemoryStore();
    const shortRejectPython: PythonInterviewClient = {
      ...createTrackingPython([]),
      async evaluateAnswer() {
        throw new PythonClientHttpError(400, "INVALID_ANSWER: fewer than 8 words");
      },
    };

    const created = await executeCreateSession(
      "u1",
      { target_role: "Backend Engineer", interview_mode: "technical", planned_question_count: 3 },
      { store, python: shortRejectPython }
    );
    const sid = created.body.session.session_id;

    const shortRes = await executeSubmitAnswer(
      "u1",
      sid,
      { questionId: "q_1", answerText: "Too short", clientRequestId: "short-1", timeTakenMs: 1000 },
      { store, python: shortRejectPython }
    );
    assert.equal(shortRes.status, 400);
    assert.equal(shortRes.body.code, "INVALID_ANSWER");

    const stored = await store.getSession("u1", sid);
    assert.equal(stored.phase, "awaiting_answer");
    assert.equal(stored.answers_given.length, 0);
  });

  console.log(`\nResults: ${passCount} passed, ${failCount} failed.`);
  if (failCount > 0) process.exit(1);
}

main();
