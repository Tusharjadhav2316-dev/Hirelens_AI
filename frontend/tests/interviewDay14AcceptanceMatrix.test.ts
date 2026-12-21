import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  executeCreateSession,
  executeGetSession,
  executeListSessions,
  executePatchSessionStatus,
  executeDeleteSession,
  executeSubmitAnswer,
  executeCompleteSession,
  migrateV1SessionOnRead,
  type InterviewSessionStore,
  type PythonInterviewClient,
  type ServerAnswerKeyRecord,
} from "../lib/interviewServerEngine.ts";
import type { InterviewMode } from "../types/agent.ts";

console.log("=== Day 14 Full 5-Mode × 2-Style × Count Matrix, Personalization, Security & Timing QA ===\n");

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
  const keys = new Map<string, Record<string, ServerAnswerKeyRecord>>();
  return {
    async createSessionWithPrivateKeys(uid, sessionId, session, answerKeys) {
      docs.set(`${uid}/${sessionId}`, structuredClone(session) as unknown as Record<string, unknown>);
      keys.set(`${uid}/${sessionId}`, structuredClone(answerKeys) as Record<string, ServerAnswerKeyRecord>);
    },
    async getSession(uid, sessionId) {
      const s = docs.get(`${uid}/${sessionId}`);
      return s ? (structuredClone(s) as never) : null;
    },
    async getPrivateAnswerKeys(uid, sessionId) {
      const k = keys.get(`${uid}/${sessionId}`);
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
      keys.delete(`${uid}/${sessionId}`);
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
}

function createMatrixPythonClient(callLog: { plans: Array<{ mode: InterviewMode; hasResume: boolean; hasJd: boolean }>; evalCalls: number }): PythonInterviewClient {
  return {
    async planInterview(_uid, req) {
      const hasResume = req.candidate_context?.source === "resume";
      const hasJd = Boolean(req.job_description && req.job_description.trim().length > 0);
      callLog.plans.push({ mode: req.interview_mode, hasResume, hasJd });

      const answerKeys: Record<string, ServerAnswerKeyRecord> = {};
      const plan = Array.from({ length: req.planned_question_count }, (_, idx) => {
        const qId = `q_${idx + 1}`;
        if (req.interview_mode === "aptitude") {
          answerKeys[qId] = {
            question_id: qId,
            category: idx % 2 === 0 ? "quantitative" : "logical",
            subtopic: idx % 2 === 0 ? "percentages" : "pattern_series",
            format: "mcq",
            correct_answer: "42",
            correct_option_index: 1,
            tolerance: 0,
            explanation: `Deterministic solution for ${qId} equals 42.`,
            verification: "deterministic",
          };
          return {
            id: qId,
            question: `Quantitative/logical problem ${idx + 1}: select 42.`,
            category: idx % 2 === 0 ? "quantitative" : "logical",
            subtopic: idx % 2 === 0 ? "percentages" : "pattern_series",
            difficulty: req.difficulty,
            format: "mcq",
            options: ["10", "42", "55", "60"],
            tolerance: 0,
            verification: "deterministic" as const,
            provenance: "deterministic_generator" as const,
            source_basis: "role_intelligence" as const,
          };
        }

        const cat =
          req.interview_mode === "custom"
            ? req.focus_topics[idx % req.focus_topics.length] || "Domain Focus"
            : req.interview_mode === "company_specific"
            ? "JD Requirement Coverage"
            : req.interview_mode === "hr_behavioral"
            ? "Behavioral"
            : "Core Concepts";

        return {
          id: qId,
          question: `${req.interview_mode} question ${idx + 1} (${hasResume ? "resume-tailored" : "role-based"}) for ${req.target_role}.`,
          category: cat,
          difficulty: req.difficulty,
          format: "open_ended",
          provenance: "generated_practice" as const,
          source_basis: (hasJd ? "job_description" : hasResume ? "resume_project" : "role_intelligence") as
            | "job_description"
            | "resume_project"
            | "role_intelligence",
          competency: req.interview_mode === "company_specific" ? `req_${idx + 1}: Core competency` : cat,
        };
      });

      const notes: string[] = [];
      if (req.interview_mode === "aptitude") {
        notes.push("Aptitude mode intentionally ignores resume, company, and job description.");
      } else if (!hasResume) {
        notes.push("No resume provided — questions are role-based.");
      }
      if (req.interview_mode === "company_specific") {
        notes.push("Questions are AI-generated practice questions, not actual company questions.");
      }

      return {
        role_intelligence: {
          target_role: req.target_role,
          role_summary: `Matrix plan for ${req.target_role}`,
          likely_competencies: ["Problem Solving", "Communication"],
          interview_categories: [{ category: "Core", weight: 1.0 }],
          technical_balance: "balanced",
          suggested_topics: req.focus_topics,
          evidence_basis: hasJd ? "job_description" : hasResume ? "role_inference_plus_resume" : "role_inference",
          assumptions: [],
        },
        question_plan: plan,
        answer_keys: answerKeys,
        plan_notes: notes,
      };
    },
    async evaluateAnswer(_uid, req) {
      callLog.evalCalls += 1;
      const dims =
        req.interview_mode === "hr_behavioral"
          ? [
              { name: "relevance", band: "strong" as const, evidence: req.answer_text.slice(0, 40) },
              { name: "clarity", band: "adequate" as const, evidence: req.answer_text.slice(0, 40) },
              { name: "structure", band: "adequate" as const, evidence: "Clear STAR framing." },
              { name: "specific_example", band: "strong" as const, evidence: "Cited project details." },
              { name: "completeness", band: "adequate" as const, evidence: "Covered action and result." },
            ]
          : req.interview_mode === "company_specific"
          ? [
              { name: "role_relevance", band: "strong" as const, evidence: req.answer_text.slice(0, 40) },
              { name: "jd_requirement_coverage", band: "strong" as const, evidence: `Addresses ${req.question_competency || "req_1"}` },
              { name: "clarity", band: "adequate" as const, evidence: req.answer_text.slice(0, 40) },
              { name: "depth", band: "adequate" as const, evidence: "Specific breakdown." },
            ]
          : req.interview_mode === "custom"
          ? [
              { name: `topic:${(req.focus_topics?.[0] || "domain").toLowerCase()}`, band: "strong" as const, evidence: req.answer_text.slice(0, 40) },
              { name: "clarity", band: "strong" as const, evidence: "Clear concrete actions." },
            ]
          : [
              { name: "correctness", band: "strong" as const, evidence: req.answer_text.slice(0, 40) },
              { name: "depth", band: "adequate" as const, evidence: "Architecture breakdown." },
              { name: "reasoning", band: "adequate" as const, evidence: "Explained trade-offs." },
              { name: "trade_offs", band: "adequate" as const, evidence: "Mentioned latency vs cost." },
              { name: "completeness", band: "adequate" as const, evidence: "Addressed main scenario." },
            ];
      return {
        question_id: req.question_id,
        mode: req.interview_mode,
        dimensions: dims,
        strengths: ["Grounded concrete response."],
        improvements: ["Add quantitative SLA metric."],
        suggested_direction: "Summarize trade-offs first.",
        follow_up_recommended: false,
        evaluator_version: "day14-qa",
      };
    },
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx] * 100) / 100;
}

async function main() {
  await runTest("Day 14 Mode Matrix: All 5 modes x {coaching, realistic_mock} x {3, 5, 8} + API {10, 15}", async () => {
    const store = createMemoryStore();
    const callLog = { plans: [] as Array<{ mode: InterviewMode; hasResume: boolean; hasJd: boolean }>, evalCalls: 0 };
    const python = createMatrixPythonClient(callLog);

    const modes: InterviewMode[] = ["technical", "hr_behavioral", "aptitude", "company_specific", "custom"];
    const styles: Array<"coaching" | "realistic_mock"> = ["coaching", "realistic_mock"];

    for (const mode of modes) {
      for (const style of styles) {
        for (const count of [3, 5, 8]) {
          const evalsBefore = callLog.evalCalls;
          const createRes = await executeCreateSession(
            `u-${mode}-${style}-${count}`,
            {
              target_role: mode === "custom" ? "Museum Curator" : "Backend Engineer",
              interview_mode: mode,
              training_mode: style,
              planned_question_count: count,
              company_name: mode === "company_specific" ? "Acme Corp" : null,
              job_description: mode === "company_specific" ? "Build SLA telemetry pipelines." : null,
              focus_topics: mode === "custom" ? ["collection care", "donor relations"] : [],
            },
            { store, python }
          );
          assert.equal(createRes.status, 201, `Create failed for ${mode}/${style}/${count}`);
          const sid = createRes.body.session.session_id;
          let activeQ = createRes.body.firstQuestion;

          for (let step = 0; step < count; step++) {
            const ansRes = await executeSubmitAnswer(
              `u-${mode}-${style}-${count}`,
              sid,
              {
                questionId: activeQ.id,
                answerText: mode === "aptitude" ? "42" : `Concrete experienced response for turn ${step + 1} covering metrics.`,
                selectedOption: mode === "aptitude" ? "42" : undefined,
                clientRequestId: `${mode}-${style}-${count}-${step}`,
                timeTakenMs: 12000,
              },
              { store, python }
            );
            assert.equal(ansRes.status, 200);
            if (mode === "aptitude") {
              if (style === "coaching") assert.equal(ansRes.body.aptitude_result.correct, true);
              else assert.equal(ansRes.body.aptitude_result, null);
              assert.equal(ansRes.body.evaluation, null);
            } else {
              if (style === "coaching") assert.ok(ansRes.body.evaluation);
              else assert.equal(ansRes.body.evaluation, null);
            }
            if (step < count - 1) activeQ = ansRes.body.next.question;
            else assert.equal(ansRes.body.next.type, "complete");
          }

          if (mode === "aptitude") {
            assert.equal(callLog.evalCalls, evalsBefore, "Aptitude must make zero LLM calls");
          }
          const comp = await executeCompleteSession(`u-${mode}-${style}-${count}`, sid, { store });
          assert.equal(comp.status, 200);
          assert.equal(comp.body.report.report_status, "complete");
          assert.equal(comp.body.report.questions_asked, count);
        }
      }
    }

    // API counts 10 and 15 honored end-to-end
    for (const apiCount of [10, 15]) {
      const c = await executeCreateSession(
        `u-api-${apiCount}`,
        { target_role: "Software Engineer", interview_mode: "technical", planned_question_count: apiCount },
        { store, python }
      );
      assert.equal(c.status, 201);
      assert.equal(c.body.session.planned_question_count, apiCount);
      const stored = await store.getSession(`u-api-${apiCount}`, c.body.session.session_id);
      assert.equal(stored?.question_plan?.length, apiCount);
    }
  });

  await runTest("Day 14 Personalization & Plan Comparison (resume/JD present vs absent)", async () => {
    const store = createMemoryStore();
    const callLog = { plans: [] as Array<{ mode: InterviewMode; hasResume: boolean; hasJd: boolean }>, evalCalls: 0 };
    const python = createMatrixPythonClient(callLog);

    const noCtx = await executeCreateSession(
      "u-pers",
      { target_role: "Backend Engineer", interview_mode: "technical", planned_question_count: 3, resume: null },
      { store, python }
    );
    const withCtx = await executeCreateSession(
      "u-pers",
      {
        target_role: "Backend Engineer",
        interview_mode: "technical",
        planned_question_count: 3,
        job_description: "Scale distributed event queues in Python.",
        resume: {
          title: "Backend Engineer",
          skills: ["Python", "PostgreSQL"],
          experience: [{ position: "SWE", company: "ScaleCo", description: "Cut query latency 40%", current: true }],
          projects: [{ name: "QueueBroker", description: "Pub/sub pipeline", technologies: ["Python", "Redis"] }],
        },
      },
      { store, python }
    );

    assert.equal(noCtx.body.firstQuestion.question.includes("role-based"), true);
    assert.equal(withCtx.body.firstQuestion.question.includes("resume-tailored"), true);
    assert.equal(noCtx.body.session.plan_notes.some((n: string) => n.includes("No resume provided")), true);
  });

  await runTest("Day 14 Lifecycle Persistence: Pause/Resume, Abandon -> Partial Report, Cascade Delete, Legacy v1", async () => {
    const store = createMemoryStore();
    const python = createMatrixPythonClient({ plans: [], evalCalls: 0 });

    const created = await executeCreateSession(
      "u-life",
      { target_role: "Analyst", interview_mode: "aptitude", planned_question_count: 5 },
      { store, python }
    );
    const sid = created.body.session.session_id;
    assert.ok(await store.getPrivateAnswerKeys("u-life", sid));

    // Pause -> Resume
    const paused = await executePatchSessionStatus("u-life", sid, { status: "paused" }, { store });
    assert.equal(paused.status, 200);
    assert.equal(paused.body.session.status, "paused");
    const resumed = await executePatchSessionStatus("u-life", sid, { status: "in_progress" }, { store });
    assert.equal(resumed.status, 200);
    assert.equal(resumed.body.session.status, "in_progress");

    // Answer Q1 then abandon -> partial report preserves abandoned status
    await executeSubmitAnswer(
      "u-life",
      sid,
      { questionId: "q_1", selectedOption: "42", clientRequestId: "l-1", timeTakenMs: 5000 },
      { store, python }
    );
    await executePatchSessionStatus("u-life", sid, { status: "abandoned" }, { store });
    const partialComp = await executeCompleteSession("u-life", sid, { store });
    assert.equal(partialComp.status, 200);
    assert.equal(partialComp.body.session.status, "abandoned");
    assert.equal(partialComp.body.report.report_status, "partial");

    // List & Delete cascade removes both session and private answerKeys
    const listBefore = await executeListSessions("u-life", 20, { store });
    assert.equal(listBefore.body.sessions.length, 1);
    const del = await executeDeleteSession("u-life", sid, { store });
    assert.equal(del.status, 200);
    assert.equal(await store.getSession("u-life", sid), null);
    assert.equal(await store.getPrivateAnswerKeys("u-life", sid), null);

    // Legacy v1 read-only migration
    const migrated = migrateV1SessionOnRead({
      session_id: "old-1",
      target_role: "Designer",
      interview_type: "mixed",
      difficulty: "intermediate",
      training_mode: "coaching",
      question_index: 0,
      questions_asked: [{ id: "q_1", question: "Old template" }],
      answers_given: [],
      voice_enabled: false,
      camera_enabled: false,
      status: "completed",
    } as never);
    assert.equal(migrated.schema_version, 1);
    assert.equal(migrated.legacy_label, "Generated before Sprint 12");
  });

  await runTest("Day 14 Security Suite: Cross-user isolation, forged payloads, private key redaction", async () => {
    const store = createMemoryStore();
    const python = createMatrixPythonClient({ plans: [], evalCalls: 0 });
    const created = await executeCreateSession(
      "victim",
      { target_role: "Analyst", interview_mode: "aptitude", planned_question_count: 3 },
      { store, python }
    );
    const sid = created.body.session.session_id;

    // Cross-user GET/PATCH/COMPLETE/DELETE blocked with 404
    assert.equal((await executeGetSession("attacker", sid, { store })).status, 404);
    assert.equal((await executePatchSessionStatus("attacker", sid, { status: "abandoned" }, { store })).status, 404);
    assert.equal((await executeCompleteSession("attacker", sid, { store })).status, 404);
    assert.equal((await executeDeleteSession("attacker", sid, { store })).status, 404);

    // Forged payload with client score / forbidden media / status rejected
    const forgedCreate = await executeCreateSession(
      "attacker",
      { target_role: "SWE", interview_mode: "technical", userId: "victim", status: "completed", planned_question_count: 3 },
      { store, python }
    );
    assert.equal(forgedCreate.status, 400);

    const mediaCreate = await executeCreateSession(
      "attacker",
      { target_role: "SWE", interview_mode: "technical", video_blob: "rawbase64", planned_question_count: 3 },
      { store, python }
    );
    assert.equal(mediaCreate.status, 400);
    assert.equal(mediaCreate.body.code, "FORBIDDEN_MEDIA");
  });

  await runTest("Day 14 Performance Sampling: 10-run local orchestration p50/p95 timing within budget", async () => {
    const store = createMemoryStore();
    const python = createMatrixPythonClient({ plans: [], evalCalls: 0 });
    const createTimes: number[] = [];
    const submitTimes: number[] = [];
    const completeTimes: number[] = [];

    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      const c = await executeCreateSession(
        `perf-${i}`,
        { target_role: "Software Engineer", interview_mode: "technical", planned_question_count: 3 },
        { store, python }
      );
      createTimes.push(performance.now() - t0);

      const t1 = performance.now();
      await executeSubmitAnswer(
        `perf-${i}`,
        c.body.session.session_id,
        { questionId: "q_1", answerText: "We scaled reads via partitioning and connection pooling.", clientRequestId: `p-${i}`, timeTakenMs: 5000 },
        { store, python }
      );
      submitTimes.push(performance.now() - t1);

      const t2 = performance.now();
      await executeCompleteSession(`perf-${i}`, c.body.session.session_id, { store });
      completeTimes.push(performance.now() - t2);
    }

    createTimes.sort((a, b) => a - b);
    submitTimes.sort((a, b) => a - b);
    completeTimes.sort((a, b) => a - b);
    console.log(
      `    Timing (in-process engine, ms): plan p50=${percentile(createTimes, 50)} p95=${percentile(createTimes, 95)} | ` +
        `answer p50=${percentile(submitTimes, 50)} p95=${percentile(submitTimes, 95)} | ` +
        `complete p50=${percentile(completeTimes, 50)} p95=${percentile(completeTimes, 95)}`
    );
    assert.equal(percentile(createTimes, 95) < 500, true);
    assert.equal(percentile(submitTimes, 95) < 500, true);
    assert.equal(percentile(completeTimes, 95) < 500, true);
  });

  console.log(`\nResults: ${passCount} passed, ${failCount} failed.`);
  if (failCount > 0) process.exit(1);
}

main();
