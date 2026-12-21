import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  executeCreateSession,
  executeSubmitAnswer,
  executeCompleteSession,
  type InterviewSessionStore,
  type PythonInterviewClient,
} from "../lib/interviewServerEngine.ts";
import TrainerInterviewReport from "../components/agent/artifacts/TrainerInterviewReport.tsx";

console.log("=== Day 13 Follow-Ups, Coaching/Mock, Signals & Measured Reporting Tests ===\n");

let passCount = 0;
let failCount = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passCount++;
    console.log(`  ✓ ${name}`);
  } catch (err: unknown) {
    failCount++;
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  ✗ FAIL: ${name} ->`, msg);
  }
}

function createMemoryStore(): InterviewSessionStore {
  const docs = new Map<string, Record<string, unknown>>();
  return {
    async createSessionWithPrivateKeys(uid, sessionId, session) {
      docs.set(`${uid}/${sessionId}`, structuredClone(session) as unknown as Record<string, unknown>);
    },
    async getSession(uid, sessionId) {
      const s = docs.get(`${uid}/${sessionId}`);
      return s ? (structuredClone(s) as never) : null;
    },
    async getPrivateAnswerKeys() {
      return null;
    },
    async listSessions(uid, limit) {
      return [...docs.entries()]
        .filter(([k]) => k.startsWith(`${uid}/`))
        .map(([, v]) => structuredClone(v) as never)
        .slice(0, limit);
    },
    async updateSessionFields(uid, sessionId, patch) {
      const existing = docs.get(`${uid}/${sessionId}`);
      if (!existing) throw new Error("Not found");
      const updated = { ...existing, ...patch };
      docs.set(`${uid}/${sessionId}`, updated);
      return structuredClone(updated) as never;
    },
    async deleteSessionAndPrivate(uid, sessionId) {
      return docs.delete(`${uid}/${sessionId}`);
    },
    async runTurnTransaction(uid, sessionId, fn) {
      const existing = docs.get(`${uid}/${sessionId}`);
      if (!existing) throw new Error("Session not found");
      const { nextSession, result } = fn(structuredClone(existing) as never);
      docs.set(`${uid}/${sessionId}`, structuredClone(nextSession) as unknown as Record<string, unknown>);
      return { session: structuredClone(nextSession), result };
    },
    async checkAndIncrementTrainerUsage() {
      return { allowed: true, count: 1 };
    },
  };
}

function createAdversarialFollowUpPython(shouldThrowFollowUp = false): PythonInterviewClient {
  return {
    async planInterview(_uid, req) {
      return {
        role_intelligence: {
          target_role: req.target_role,
          role_summary: "Backend scaling & operations",
          likely_competencies: ["Databases"],
          interview_categories: [{ category: "Core", weight: 1.0 }],
          technical_balance: "mostly_technical",
          suggested_topics: [],
          evidence_basis: "role_inference",
          assumptions: [],
        },
        question_plan: Array.from({ length: req.planned_question_count }, (_, idx) => ({
          id: `q_${idx + 1}`,
          question: `Base question ${idx + 1} about system design?`,
          category: "Core",
          difficulty: req.difficulty,
          format: "open_ended",
          provenance: "generated_practice" as const,
          source_basis: "role_intelligence" as const,
        })),
        answer_keys: {},
        plan_notes: [],
      };
    },
    async evaluateAnswer(_uid, req) {
      return {
        question_id: req.question_id,
        mode: req.interview_mode,
        dimensions: [
          { name: "correctness", band: "adequate" as const, evidence: req.answer_text.slice(0, 60) },
          { name: "depth", band: "weak" as const, evidence: "Missing failure recovery metrics." },
        ],
        strengths: ["Clear architectural framing."],
        improvements: ["Specify tail latency metrics.", "Add rollback safeguards."],
        suggested_direction: "Cite p99 latency targets.",
        follow_up_recommended: true, // Always true adversarially! (IT-32)
        follow_up_reason: "Probe failure recovery specifics.",
        evaluator_version: "day13-v1",
      };
    },
    async generateFollowUp(_uid, req) {
      if (shouldThrowFollowUp) {
        throw new Error("Follow-up service unavailable");
      }
      return {
        parent_question_id: req.parent_question_id,
        question: `Follow-up on ${req.parent_question_id}: what p99 failure target would you enforce?`,
        rationale: "Probes concrete SLOs.",
        category: req.category,
        difficulty: req.difficulty,
        provenance: "generated_practice" as const,
      };
    },
  };
}

async function main() {
  await runTest("IT-20 & IT-32: Adversarial always-follow-up respects floor(N/2) cap and never nests", async () => {
    const store = createMemoryStore();
    const python = createAdversarialFollowUpPython(false);

    const created = await executeCreateSession(
      "u-fu",
      {
        target_role: "Backend Engineer",
        interview_mode: "technical",
        planned_question_count: 5,
        time_per_question_seconds: 180,
      },
      { store, python }
    );
    const sid = created.body.session.session_id;

    let currentQ = created.body.firstQuestion;
    let turns = 0;
    let completed = false;
    while (!completed && turns < 12) {
      turns++;
      const res = await executeSubmitAnswer(
        "u-fu",
        sid,
        {
          questionId: currentQ.id,
          answerText: `Detailed answer for ${currentQ.id} covering replicas and caching.`,
          clientRequestId: `fu-${turns}`,
          timeTakenMs: 10_000,
        },
        { store, python }
      );
      assert.equal(res.status, 200);
      if (res.body.next.type === "complete") {
        completed = true;
      } else {
        currentQ = res.body.next.question;
      }
    }

    assert.equal(completed, true);
    assert.equal(turns, 7); // 5 base + floor(5/2)=2 follow-ups = exact 7 turns max!
    const stored = await store.getSession("u-fu", sid);
    assert.equal(stored.base_completed, 5);
    assert.equal(stored.follow_ups_used, 2);
    // Verify no nested follow-ups
    assert.equal(
      stored.questions_asked.some((q) => String(q.id).includes("_followup_followup")),
      false
    );
  });

  await runTest("Day 13 §10: Failed follow-up generation safely skips follow-up and advances", async () => {
    const store = createMemoryStore();
    const python = createAdversarialFollowUpPython(true);

    const created = await executeCreateSession(
      "u-fu-fail",
      { target_role: "Backend Engineer", interview_mode: "technical", planned_question_count: 3 },
      { store, python }
    );
    const sid = created.body.session.session_id;

    const r1 = await executeSubmitAnswer(
      "u-fu-fail",
      sid,
      { questionId: "q_1", answerText: "Read replicas and Redis caching handles burst traffic.", clientRequestId: "f1", timeTakenMs: 5000 },
      { store, python }
    );
    assert.equal(r1.status, 200);
    assert.equal(r1.body.next.question.id, "q_2"); // Skipped follow-up cleanly!
  });

  await runTest("IT-21: Coaching retry stores both attempts with max 1 retry; Mock offers no retry & hides eval", async () => {
    const store = createMemoryStore();
    const python = createAdversarialFollowUpPython(true);

    const coach = await executeCreateSession(
      "u-coach",
      { target_role: "Backend Engineer", interview_mode: "technical", training_mode: "coaching", planned_question_count: 3 },
      { store, python }
    );
    const cSid = coach.body.session.session_id;

    const firstAttempt = await executeSubmitAnswer(
      "u-coach",
      cSid,
      { questionId: "q_1", answerText: "First initial short draft response for question one.", clientRequestId: "c-1", timeTakenMs: 4000 },
      { store, python }
    );
    assert.equal(firstAttempt.status, 200);
    assert.ok(firstAttempt.body.evaluation);
    assert.equal(firstAttempt.body.retry_offered, true);

    const retryAttempt = await executeSubmitAnswer(
      "u-coach",
      cSid,
      { questionId: "q_1", answerText: "Second refined detailed answer citing p99 latency under 40ms.", clientRequestId: "c-1-retry", timeTakenMs: 6000, isRetry: true },
      { store, python }
    );
    assert.equal(retryAttempt.status, 200);
    assert.equal(retryAttempt.body.retry_offered, false); // Capped after 1 retry!

    const stored = await store.getSession("u-coach", cSid);
    assert.equal(stored.base_completed, 1); // Did NOT double count base_completed!
    assert.equal(stored.answers_given[0].attempts.length, 2);
    assert.equal(stored.answers_given[0].retry_count, 1);

    // Realistic Mock hides evaluation and sets retry_offered = false
    const mock = await executeCreateSession(
      "u-mock",
      { target_role: "Backend Engineer", interview_mode: "technical", training_mode: "realistic_mock", planned_question_count: 3 },
      { store, python }
    );
    const mockRes = await executeSubmitAnswer(
      "u-mock",
      mock.body.session.session_id,
      { questionId: "q_1", answerText: "Mock answer response covering system partitions.", clientRequestId: "m-1", timeTakenMs: 4000 },
      { store, python }
    );
    assert.equal(mockRes.body.evaluation, null);
    assert.equal(mockRes.body.retry_offered, false);
  });

  await runTest("IT-31 & IT-26: Bounded Speech/Visual signals persisted and reflected accurately in report", async () => {
    const store = createMemoryStore();
    const python = createAdversarialFollowUpPython(true);

    const created = await executeCreateSession(
      "u-sig",
      { target_role: "Engineer", interview_mode: "technical", camera_enabled: false, planned_question_count: 3 },
      { store, python }
    );
    const sid = created.body.session.session_id;

    // Invalid extra field on speechSignals must fail 400 (IT-04 / forbidden emotion inference)
    const badSig = await executeSubmitAnswer(
      "u-sig",
      sid,
      {
        questionId: "q_1",
        answerText: "Valid length spoken transcript describing cache architecture cleanly.",
        clientRequestId: "sig-bad",
        timeTakenMs: 5000,
        speechSignals: { word_count: 10, emotion_confidence: 0.99 },
      },
      { store, python }
    );
    assert.equal(badSig.status, 400);

    // Voice turn q_1 with 120 WPM & 2 fillers
    const r1 = await executeSubmitAnswer(
      "u-sig",
      sid,
      {
        questionId: "q_1",
        answerText: "Voice answer explaining stateless workers and horizontal scaling patterns.",
        clientRequestId: "sig-1",
        timeTakenMs: 8000,
        speechSignals: {
          word_count: 100,
          duration_seconds: 50,
          words_per_minute: 120,
          filler_word_counts: { um: 2 },
          total_fillers: 2,
          repeated_phrases: [],
          long_pause_count: 1,
          answer_length_band: "optimal",
        },
        visualSignals: null,
      },
      { store, python }
    );
    assert.equal(r1.status, 200);

    // Typed turn q_2 with null signals
    const r2 = await executeSubmitAnswer(
      "u-sig",
      sid,
      {
        questionId: "q_2",
        answerText: "Typed answer explaining primary key sharding without audio recording.",
        clientRequestId: "sig-2",
        timeTakenMs: 7000,
        speechSignals: null,
        visualSignals: null,
      },
      { store, python }
    );
    assert.equal(r2.status, 200);

    const comp = await executeCompleteSession("u-sig", sid, { store });
    assert.equal(comp.status, 200);
    assert.equal(comp.body.report.report_status, "partial"); // 2 of 3 completed
    assert.equal(comp.body.report.delivery.answers_measured, 1);
    assert.equal(comp.body.report.delivery.avg_words_per_minute, 120);
    assert.equal(comp.body.report.delivery.total_fillers, 2);
    assert.equal(comp.body.report.visual, null); // camera off -> omitted!
  });

  await runTest("Day 13 §10: Report generation failure keeps answers intact cleanly; UI renders partial state", async () => {
    const store = createMemoryStore();
    const failingReportPython: PythonInterviewClient = {
      ...createAdversarialFollowUpPython(true),
      async generateReport() {
        throw new Error("Python report generator timed out");
      },
    };
    const created = await executeCreateSession(
      "u-rep-fail",
      { target_role: "Engineer", interview_mode: "technical", planned_question_count: 3 },
      { store, python: failingReportPython }
    );
    const sid = created.body.session.session_id;
    await executeSubmitAnswer(
      "u-rep-fail",
      sid,
      { questionId: "q_1", answerText: "Preserved answer payload during report failure.", clientRequestId: "rf-1", timeTakenMs: 3000 },
      { store, python: failingReportPython }
    );

    const compFail = await executeCompleteSession("u-rep-fail", sid, {
      store,
      python: failingReportPython,
    });
    assert.equal(compFail.status, 502);
    assert.equal(compFail.body.code, "REPORT_FAILED");
    const afterFail = await store.getSession("u-rep-fail", sid);
    assert.equal(afterFail.phase, "failed_recoverable");
    assert.equal(afterFail.answers_given.length, 1);

    // UI Render check for Partial Report with Delivery metrics & omitted visual
    const html = renderToStaticMarkup(
      React.createElement(TrainerInterviewReport, {
        data: {
          session_id: sid,
          target_role: "Backend Engineer",
          training_mode: "coaching",
          questions_asked: 1,
          report_status: "partial",
          status_reason: "Completed 1 of 3 planned base questions.",
          missing_evaluations: ["q_2 (unanswered)", "q_3 (unanswered)"],
          readiness_by_category: { Core: "Moderate" },
          strengths: ["Clear mechanism"],
          improvement_areas: ["Need metrics"],
          priority_topics: [],
          delivery: {
            answers_measured: 1,
            total_answers: 1,
            avg_words_per_minute: 120,
            total_fillers: 2,
            total_long_pauses: 1,
          },
          visual: null,
        },
      })
    );
    assert.equal(html.includes("Partial Report"), true);
    assert.equal(html.includes("120 WPM"), true);
    assert.equal(html.includes("Measured across 1 of 1"), true);
    assert.equal(html.includes("Visual Presence"), false);
  });

  console.log(`\nResults: ${passCount} passed, ${failCount} failed.`);
  if (failCount > 0) process.exit(1);
}

main();
