import assert from "node:assert/strict";
import {
  executeCreateSession,
  executeGetSession,
  executeDeleteSession,
  migrateV1SessionOnRead,
  type InterviewSessionStore,
  type PythonInterviewClient,
} from "../lib/interviewServerEngine.ts";

console.log("=== Day 9 Interview Session API (Create / Ownership / Migration / Delete) Tests ===\n");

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
  const answerKeys = new Map<string, any>();
  return {
    async createSessionWithPrivateKeys(uid, sessionId, session, keys) {
      docs.set(`${uid}/${sessionId}`, structuredClone(session));
      answerKeys.set(`${uid}/${sessionId}`, structuredClone(keys));
    },
    async getSession(uid, sessionId) {
      const s = docs.get(`${uid}/${sessionId}`);
      return s ? structuredClone(s) : null;
    },
    async getPrivateAnswerKeys(uid, sessionId) {
      const k = answerKeys.get(`${uid}/${sessionId}`);
      return k ? structuredClone(k) : null;
    },
    async listSessions(uid, limit) {
      return [...docs.entries()]
        .filter(([k]) => k.startsWith(`${uid}/`))
        .map(([, v]) => structuredClone(v))
        .slice(0, limit);
    },
    async updateSessionFields(uid, sessionId, patch) {
      const existing = docs.get(`${uid}/${sessionId}`);
      if (!existing) throw new Error("Not found");
      const updated = { ...existing, ...patch };
      docs.set(`${uid}/${sessionId}`, updated);
      return structuredClone(updated);
    },
    async deleteSessionAndPrivate(uid, sessionId) {
      const existed = docs.has(`${uid}/${sessionId}`);
      docs.delete(`${uid}/${sessionId}`);
      answerKeys.delete(`${uid}/${sessionId}`);
      return existed;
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

function createMockPython(countToReturn?: number): PythonInterviewClient {
  return {
    async planInterview(_uid, req) {
      const count = countToReturn ?? req.planned_question_count;
      return {
        role_intelligence: {
          target_role: req.target_role,
          role_summary: `Focus on ${req.target_role}`,
          likely_competencies: ["Architecture", "Execution"],
          interview_categories: [{ category: "Core", weight: 1.0 }],
          technical_balance: "mostly_technical",
          suggested_topics: req.focus_topics || [],
          evidence_basis: "role_inference",
          assumptions: ["Standard industry scope"],
        },
        question_plan: Array.from({ length: count }, (_, idx) => ({
          id: `q_${idx + 1}`,
          question: `Server question ${idx + 1} for ${req.target_role}`,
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
        dimensions: [{ name: "Correctness", band: "adequate" as const, evidence: req.answer_text.slice(0, 60) }],
        strengths: ["Addressed prompt"],
        improvements: ["Add concrete metric"],
        suggested_direction: "Cite measurable outcome",
        follow_up_recommended: false,
        evaluator_version: "day9-v1",
      };
    },
  };
}

async function main() {
  await runTest("AC-B6: Counts 3, 5, 8, 10, 15 are honoured and persisted, while client receives firstQuestion only", async () => {
    const store = createMemoryStore();
    const python = createMockPython();

    for (const count of [3, 5, 8, 10, 15]) {
      const res = await executeCreateSession(
        "user-a",
        {
          target_role: "Backend Engineer",
          interview_mode: "technical",
          planned_question_count: count,
          time_per_question_seconds: 180,
          difficulty: "intermediate",
          training_mode: "coaching",
        },
        { store, python }
      );
      assert.equal(res.status, 201);
      assert.equal(res.body.session.planned_question_count, count);
      assert.equal(res.body.session.questions_asked.length, 1);
      assert.equal(res.body.firstQuestion.id, "q_1");
      // Future unasked plan items must not be leaked in sanitized session response
      assert.equal((res.body.session as any).question_plan, undefined);

      const stored = await store.getSession("user-a", res.body.session.session_id);
      assert.equal(stored.question_plan.length, count);
      assert.equal(stored.phase, "awaiting_answer");
      assert.equal(stored.status, "in_progress");
    }
  });

  await runTest("PLANNING_FAILED leaves zero partial in_progress session in store", async () => {
    const store = createMemoryStore();
    const failingPython: PythonInterviewClient = {
      async planInterview() {
        throw new Error("Upstream Python planning failed");
      },
      async evaluateAnswer() {
        throw new Error("Unused");
      },
    };

    const res = await executeCreateSession(
      "user-a",
      {
        target_role: "Staff Engineer",
        interview_mode: "technical",
        planned_question_count: 5,
      },
      { store, python: failingPython }
    );
    assert.equal(res.status, 502);
    assert.equal(res.body.code, "PLANNING_FAILED");
    const list = await store.listSessions("user-a", 10);
    assert.equal(list.length, 0);
  });

  await runTest("IT-29: Foreign user gets 404 Not Found and cannot delete another user's session", async () => {
    const store = createMemoryStore();
    const python = createMockPython();

    const created = await executeCreateSession(
      "owner-uid",
      { target_role: "PM", interview_mode: "hr_behavioral", planned_question_count: 3 },
      { store, python }
    );
    const sid = created.body.session.session_id;

    const getOther = await executeGetSession("attacker-uid", sid, { store });
    assert.equal(getOther.status, 404);

    const delOther = await executeDeleteSession("attacker-uid", sid, { store });
    assert.equal(delOther.status, 404);

    const delOwner = await executeDeleteSession("owner-uid", sid, { store });
    assert.equal(delOwner.status, 200);
    assert.equal(await store.getSession("owner-uid", sid), null);
  });

  await runTest("AC-B11: Legacy v1 session migrates cleanly on read without data loss", () => {
    const legacyV1 = {
      session_id: "legacy-1",
      target_role: "Software Engineer",
      interview_type: "behavioral",
      difficulty: "intermediate",
      training_mode: "coaching",
      question_index: 1,
      questions_asked: [
        { id: "q_1", question: "Old template 1", category: "Domain", difficulty: "intermediate" },
        { id: "q_2", question: "Old template 2", category: "Behavioral", difficulty: "intermediate" },
      ],
      answers_given: [{ question_id: "q_1", answer: "My old answer", feedback: { strengths: ["Clear"] } }],
      voice_enabled: true,
      camera_enabled: false,
      status: "completed",
    };

    const migrated = migrateV1SessionOnRead(legacyV1 as any);
    assert.equal(migrated.schema_version, 1);
    assert.equal(migrated.interview_mode, "hr_behavioral");
    assert.equal(migrated.planned_question_count, 2);
    assert.equal(migrated.base_completed, 1);
    assert.equal(migrated.legacy_label, "Generated before Sprint 12");
    assert.equal(migrated.answers_given.length, 1);
  });

  console.log(`\nResults: ${passCount} passed, ${failCount} failed.`);
  if (failCount > 0) process.exit(1);
}

main();
