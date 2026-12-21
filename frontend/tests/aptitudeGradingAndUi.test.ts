import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  executeCreateSession,
  executeGetSession,
  executeSubmitAnswer,
  executeCompleteSession,
  type InterviewSessionStore,
  type PythonInterviewClient,
  type ServerAnswerKeyRecord,
} from "../lib/interviewServerEngine.ts";
import AptitudeAnswerInput from "../components/interview-trainer/AptitudeAnswerInput.tsx";

console.log("=== Day 11 Deterministic Aptitude Grading, Security & UI Tests ===\n");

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

function createAptitudeMemoryStore(): {
  store: InterviewSessionStore;
  keysMap: Map<string, Record<string, ServerAnswerKeyRecord>>;
} {
  const docs = new Map<string, Record<string, unknown>>();
  const keysMap = new Map<string, Record<string, ServerAnswerKeyRecord>>();
  const store: InterviewSessionStore = {
    async createSessionWithPrivateKeys(uid, sessionId, session, keys) {
      docs.set(`${uid}/${sessionId}`, structuredClone(session) as unknown as Record<string, unknown>);
      keysMap.set(`${uid}/${sessionId}`, structuredClone(keys) as Record<string, ServerAnswerKeyRecord>);
    },
    async getSession(uid, sessionId) {
      const s = docs.get(`${uid}/${sessionId}`);
      return s ? (structuredClone(s) as never) : null;
    },
    async getPrivateAnswerKeys(uid, sessionId) {
      const k = keysMap.get(`${uid}/${sessionId}`);
      return k ? structuredClone(k) : null;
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
      const existed = docs.has(`${uid}/${sessionId}`);
      docs.delete(`${uid}/${sessionId}`);
      keysMap.delete(`${uid}/${sessionId}`);
      return existed;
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
  return { store, keysMap };
}

function createAptitudePythonMock(tracker: { evaluateCalls: number }): PythonInterviewClient {
  return {
    async planInterview(_uid, req) {
      return {
        role_intelligence: {
          target_role: req.target_role,
          role_summary: "Objective aptitude reasoning assessment",
          likely_competencies: ["Quantitative", "Logical", "Verbal"],
          interview_categories: [
            { category: "quantitative", weight: 0.4 },
            { category: "logical", weight: 0.4 },
            { category: "verbal", weight: 0.2 },
          ],
          technical_balance: "mixed",
          suggested_topics: ["Percentages", "Syllogisms", "Grammar"],
          evidence_basis: "role_inference",
          assumptions: ["Ignores JD/company"],
        },
        question_plan: [
          {
            id: "q_1",
            question: "What is 15% of 200?",
            category: "quantitative",
            subtopic: "percentages",
            difficulty: "intermediate",
            format: "mcq",
            options: ["20", "30", "40", "45"],
            tolerance: 0,
            verification: "deterministic",
            provenance: "deterministic_generator",
            source_basis: "role_intelligence",
          },
          {
            id: "q_2",
            question: "Compute 15 / 115 * 100 rounded to 2 decimal places.",
            category: "quantitative",
            subtopic: "percentages",
            difficulty: "intermediate",
            format: "numeric",
            tolerance: 0.01,
            verification: "deterministic",
            provenance: "deterministic_generator",
            source_basis: "role_intelligence",
          },
          {
            id: "q_3",
            question: "Choose the synonym of 'ephemeral'.",
            category: "verbal",
            subtopic: "vocabulary",
            difficulty: "intermediate",
            format: "mcq",
            options: ["Transient", "Permanent", "Heavy", "Static"],
            tolerance: 0,
            verification: "model_asserted",
            provenance: "generated_practice",
            source_basis: "role_intelligence",
          },
        ],
        answer_keys: {
          q_1: {
            question_id: "q_1",
            category: "quantitative",
            subtopic: "percentages",
            format: "mcq",
            correct_answer: "30",
            correct_option_index: 1,
            tolerance: 0,
            explanation: "15% of 200 = 0.15 * 200 = 30.",
            verification: "deterministic",
          },
          q_2: {
            question_id: "q_2",
            category: "quantitative",
            subtopic: "percentages",
            format: "numeric",
            correct_answer: "13.04",
            tolerance: 0.01,
            explanation: "15 / 115 * 100 = 13.0434 -> 13.04.",
            verification: "deterministic",
          },
          q_3: {
            question_id: "q_3",
            category: "verbal",
            subtopic: "vocabulary",
            format: "mcq",
            correct_answer: "Transient",
            correct_option_index: 0,
            tolerance: 0,
            explanation: "'Ephemeral' means short-lived or transient.",
            verification: "model_asserted",
          },
        },
        plan_notes: ["Aptitude mode intentionally ignores resume, company, and job description."],
      };
    },
    async evaluateAnswer() {
      tracker.evaluateCalls += 1;
      throw new Error("Python LLM evaluator MUST NOT be called for aptitude grading!");
    },
  };
}

async function main() {
  await runTest("IT-13: Private answerKeys stored server-only and NEVER leaked in POST/GET /session", async () => {
    const { store, keysMap } = createAptitudeMemoryStore();
    const tracker = { evaluateCalls: 0 };
    const python = createAptitudePythonMock(tracker);

    const created = await executeCreateSession(
      "user-1",
      {
        target_role: "Software Engineer",
        interview_mode: "aptitude",
        training_mode: "coaching",
        planned_question_count: 3,
        time_per_question_seconds: 120,
      },
      { store, python }
    );
    assert.equal(created.status, 201);
    const sid = created.body.session.session_id;
    const rawJson = JSON.stringify(created.body);
    assert.equal(rawJson.includes("0.15 * 200 = 30"), false);
    assert.equal(rawJson.includes("correct_answer"), false);
    assert.equal(keysMap.get(`user-1/${sid}`)?.q_1?.correct_answer, "30");

    const fetched = await executeGetSession("user-1", sid, { store });
    assert.equal(fetched.status, 200);
    const getJson = JSON.stringify(fetched.body);
    assert.equal(getJson.includes("correct_answer"), false);
    assert.equal(getJson.includes("0.15 * 200 = 30"), false);
  });

  await runTest("IT-12 & AC-B21: Deterministic MCQ & decimal numeric (±0.01) grade with ZERO Python calls & late soft-timer support", async () => {
    const { store } = createAptitudeMemoryStore();
    const tracker = { evaluateCalls: 0 };
    const python = createAptitudePythonMock(tracker);

    const created = await executeCreateSession(
      "user-2",
      {
        target_role: "Data Analyst",
        interview_mode: "aptitude",
        training_mode: "coaching",
        planned_question_count: 3,
        time_per_question_seconds: 60,
      },
      { store, python }
    );
    const sid = created.body.session.session_id;

    // Q1: MCQ exact match
    const r1 = await executeSubmitAnswer(
      "user-2",
      sid,
      {
        questionId: "q_1",
        selectedOption: "30",
        answerText: "30",
        clientRequestId: "req-1",
        timeTakenMs: 12000,
      },
      { store, python }
    );
    assert.equal(r1.status, 200);
    assert.equal(r1.body.evaluation, null);
    assert.equal(r1.body.aptitude_result.correct, true);
    assert.equal(r1.body.aptitude_result.within_time, true);
    assert.equal(r1.body.aptitude_result.explanation, "15% of 200 = 0.15 * 200 = 30.");

    // Q2: Numeric within ±0.01 tolerance (13.05 accepted for 13.04) AND late (90s > 60s -> within_time: false, still graded!)
    const r2 = await executeSubmitAnswer(
      "user-2",
      sid,
      {
        questionId: "q_2",
        numericValue: 13.05,
        answerText: "13.05",
        clientRequestId: "req-2",
        timeTakenMs: 90000,
      },
      { store, python }
    );
    assert.equal(r2.status, 200);
    assert.equal(r2.body.aptitude_result.correct, true);
    assert.equal(r2.body.aptitude_result.within_time, false);

    // Q3: Wrong MCQ answer cleanly graded false
    const r3 = await executeSubmitAnswer(
      "user-2",
      sid,
      {
        questionId: "q_3",
        selectedOption: "Permanent",
        answerText: "Permanent",
        clientRequestId: "req-3",
        timeTakenMs: 15000,
      },
      { store, python }
    );
    assert.equal(r3.status, 200);
    assert.equal(r3.body.aptitude_result.correct, false);
    assert.equal(r3.body.aptitude_result.correct_option, "Transient");
    assert.equal(r3.body.aptitude_result.verification, "model_asserted");
    assert.equal(r3.body.next.type, "complete");

    // Zero LLM / Python evaluation calls across the entire test!
    assert.equal(tracker.evaluateCalls, 0);

    // Complete -> verify IT-14 category aggregation & avg time
    const comp = await executeCompleteSession("user-2", sid, { store });
    assert.equal(comp.status, 200);
    assert.equal(comp.body.report.report_status, "complete");
    assert.equal(comp.body.report.aptitude_summary.correct_count, 2);
    assert.equal(comp.body.report.aptitude_summary.total_answered, 3);
    assert.equal(comp.body.report.aptitude_summary.by_category.quantitative.correct, 2);
    assert.equal(comp.body.report.aptitude_summary.by_category.quantitative.total, 2);
    assert.equal(comp.body.report.aptitude_summary.by_category.quantitative.avg_time_ms, 51000);
    assert.equal(comp.body.report.aptitude_summary.by_category.verbal.correct, 0);
    assert.equal(comp.body.report.aptitude_summary.item_review.length, 3);
  });

  await runTest("AC-B23: Realistic Mock hides aptitude_result during turns and reveals all keys at /complete", async () => {
    const { store } = createAptitudeMemoryStore();
    const tracker = { evaluateCalls: 0 };
    const python = createAptitudePythonMock(tracker);

    const created = await executeCreateSession(
      "user-3",
      {
        target_role: "Analyst",
        interview_mode: "aptitude",
        training_mode: "realistic_mock",
        planned_question_count: 3,
      },
      { store, python }
    );
    const sid = created.body.session.session_id;

    const r1 = await executeSubmitAnswer(
      "user-3",
      sid,
      { questionId: "q_1", selectedOption: "30", clientRequestId: "m-1", timeTakenMs: 5000 },
      { store, python }
    );
    assert.equal(r1.status, 200);
    assert.equal(r1.body.aptitude_result, null);
    assert.equal(r1.body.session.answers_given[0].aptitude_result, undefined);

    const midGet = await executeGetSession("user-3", sid, { store });
    assert.equal(midGet.body.session.answers_given[0].aptitude_result, undefined);

    const comp = await executeCompleteSession("user-3", sid, { store });
    assert.equal(comp.status, 200);
    assert.equal(comp.body.report.report_status, "partial");
    assert.equal(comp.body.report.aptitude_summary.item_review[0].correct_option, "30");
  });

  await runTest("AC-B21 Invalid Input: Non-numeric input on numeric item returns 400 INVALID_ANSWER and unlocks phase", async () => {
    const { store } = createAptitudeMemoryStore();
    const tracker = { evaluateCalls: 0 };
    const python = createAptitudePythonMock(tracker);

    const created = await executeCreateSession(
      "user-4",
      {
        target_role: "Analyst",
        interview_mode: "aptitude",
        training_mode: "coaching",
        planned_question_count: 3,
      },
      { store, python }
    );
    const sid = created.body.session.session_id;

    await executeSubmitAnswer(
      "user-4",
      sid,
      { questionId: "q_1", selectedOption: "30", clientRequestId: "v-1", timeTakenMs: 5000 },
      { store, python }
    );

    const bad = await executeSubmitAnswer(
      "user-4",
      sid,
      { questionId: "q_2", answerText: "not-a-number", clientRequestId: "v-bad", timeTakenMs: 5000 },
      { store, python }
    );
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, "INVALID_ANSWER");

    const afterGet = await executeGetSession("user-4", sid, { store });
    assert.equal(afterGet.body.session.phase, "awaiting_answer");
  });

  await runTest("UI Component Render: AptitudeAnswerInput renders MCQ radio options & AI-assisted badge cleanly", () => {
    const htmlMcq = renderToStaticMarkup(
      React.createElement(AptitudeAnswerInput, {
        questionId: "q_test",
        format: "mcq",
        options: ["20", "30", "40", "45"],
        verification: "model_asserted",
        timePerQuestionSeconds: 120,
        onSubmit: () => {},
      })
    );
    assert.equal(htmlMcq.includes('role="radiogroup"'), true);
    assert.equal(htmlMcq.includes("AI-assisted verification"), true);
    assert.equal(htmlMcq.includes("02:00"), true);

    const htmlNum = renderToStaticMarkup(
      React.createElement(AptitudeAnswerInput, {
        questionId: "q_num",
        format: "numeric",
        tolerance: 0.01,
        verification: "deterministic",
        timePerQuestionSeconds: 90,
        onSubmit: () => {},
      })
    );
    assert.equal(htmlNum.includes("Numeric Answer"), true);
    assert.equal(htmlNum.includes("Solver-verified item"), true);
  });

  console.log(`\nResults: ${passCount} passed, ${failCount} failed.`);
  if (failCount > 0) process.exit(1);
}

main();
