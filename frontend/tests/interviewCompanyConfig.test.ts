import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CreateInterviewSessionSchema,
  executeCreateSession,
  executeCompleteSession,
  executeSubmitAnswer,
  type InterviewSessionStore,
  type PythonInterviewClient,
} from "../lib/interviewServerEngine.ts";
import CompanyNameField from "../components/interview-trainer/CompanyNameField.tsx";
import InterviewTypeGrid from "../components/interview-trainer/InterviewTypeGrid.tsx";

console.log("=== Day 12 Company-Specific & Custom Config, Validation & UI Tests ===\n");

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

function createCompanyCustomPython(): PythonInterviewClient {
  return {
    async planInterview(_uid, req) {
      return {
        role_intelligence: {
          target_role: req.target_role,
          role_summary: `Tailored assessment for ${req.target_role}`,
          likely_competencies: ["Domain Execution", "Communication"],
          interview_categories: [{ category: "JD Requirement Coverage", weight: 1.0 }],
          technical_balance: "balanced",
          suggested_topics: req.focus_topics || [],
          evidence_basis: "job_description",
          assumptions: [],
        },
        question_plan: [
          {
            id: "q_1",
            question: "How do you align stakeholder requirements across quarterly KPI cycles?",
            category: req.interview_mode === "custom" ? (req.focus_topics[0] || "Custom Topic") : "JD Requirement Coverage",
            difficulty: req.difficulty,
            format: "open_ended",
            provenance: "generated_practice",
            source_basis: req.job_description ? "job_description" : "role_intelligence",
            competency: req.interview_mode === "company_specific" ? "req_1: KPI alignment" : (req.focus_topics[0] || "Custom Topic"),
          },
        ],
        answer_keys: {},
        plan_notes: [
          ...(req.interview_mode === "company_specific"
            ? ["Questions are AI-generated practice questions, not actual company questions."]
            : []),
        ],
      };
    },
    async evaluateAnswer(_uid, req) {
      if (req.interview_mode === "company_specific") {
        return {
          question_id: req.question_id,
          mode: "company_specific",
          dimensions: [
            { name: "role_relevance", band: "strong", evidence: req.answer_text.slice(0, 60) },
            { name: "jd_requirement_coverage", band: "strong", evidence: "Covers req_1 KPI alignment cleanly." },
            { name: "clarity", band: "adequate", evidence: req.answer_text.slice(0, 50) },
            { name: "depth", band: "adequate", evidence: "Explained review workflow steps." },
          ],
          strengths: ["Grounded in req_1 KPI alignment."],
          improvements: ["Share baseline metrics."],
          suggested_direction: "Cite quarterly impact.",
          follow_up_recommended: false,
          evaluator_version: "day12-v1",
        };
      }
      return {
        question_id: req.question_id,
        mode: "custom",
        dimensions: [
          { name: `topic:${(req.focus_topics?.[0] || "general").toLowerCase()}`, band: "strong", evidence: req.answer_text.slice(0, 60) },
          { name: "clarity", band: "strong", evidence: "Clear museum conservation workflow." },
        ],
        strengths: ["Addressed focus topic thoroughly."],
        improvements: ["Note emergency handling steps."],
        suggested_direction: "Include preventative checklist.",
        follow_up_recommended: false,
        evaluator_version: "day12-v1",
      };
    },
  };
}

async function main() {
  await runTest("AC-B25 & Sec: Company name rejects missing, URLs-only, and unsupported chars, while accepting valid org names", () => {
    assert.equal(
      CreateInterviewSessionSchema.safeParse({
        target_role: "Business Analyst",
        interview_mode: "company_specific",
        planned_question_count: 5,
      }).success,
      false
    );
    assert.equal(
      CreateInterviewSessionSchema.safeParse({
        target_role: "Business Analyst",
        interview_mode: "company_specific",
        company_name: "https://acme.com",
        planned_question_count: 5,
      }).success,
      false
    );
    assert.equal(
      CreateInterviewSessionSchema.safeParse({
        target_role: "Business Analyst",
        interview_mode: "company_specific",
        company_name: "www.google.com",
        planned_question_count: 5,
      }).success,
      false
    );
    assert.equal(
      CreateInterviewSessionSchema.safeParse({
        target_role: "Business Analyst",
        interview_mode: "company_specific",
        company_name: "<script>alert(1)</script>",
        planned_question_count: 5,
      }).success,
      false
    );
    assert.equal(
      CreateInterviewSessionSchema.safeParse({
        target_role: "Business Analyst",
        interview_mode: "company_specific",
        company_name: "Acme Corp (India)",
        planned_question_count: 5,
      }).success,
      true
    );
  });

  await runTest("Custom mode validation: requires >= 1 focus_topic OR job_description", () => {
    assert.equal(
      CreateInterviewSessionSchema.safeParse({
        target_role: "Museum Curator",
        interview_mode: "custom",
        focus_topics: [],
        job_description: null,
        planned_question_count: 5,
      }).success,
      false
    );
    assert.equal(
      CreateInterviewSessionSchema.safeParse({
        target_role: "Museum Curator",
        interview_mode: "custom",
        focus_topics: ["collection care", "donor relations"],
        planned_question_count: 5,
      }).success,
      true
    );
    assert.equal(
      CreateInterviewSessionSchema.safeParse({
        target_role: "Museum Curator",
        interview_mode: "custom",
        focus_topics: [],
        job_description: "Manage archival conservation and endowment stewardship programs.",
        planned_question_count: 5,
      }).success,
      true
    );
  });

  await runTest("Company-Specific E2E: preserves generated_practice provenance & requirement_coverage report", async () => {
    const store = createMemoryStore();
    const python = createCompanyCustomPython();

    const created = await executeCreateSession(
      "u-co",
      {
        target_role: "Business Analyst",
        interview_mode: "company_specific",
        company_name: "Acme Corp",
        job_description: "Build KPI alignment workflows.",
        planned_question_count: 1,
      },
      { store, python }
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.firstQuestion.provenance, "generated_practice");
    assert.equal(created.body.session.company_name, "Acme Corp");

    const sid = created.body.session.session_id;
    const ans = await executeSubmitAnswer(
      "u-co",
      sid,
      {
        questionId: "q_1",
        answerText: "I align stakeholder KPI definitions during quarterly planning cycles.",
        clientRequestId: "c-1",
        timeTakenMs: 12000,
      },
      { store, python }
    );
    assert.equal(ans.status, 200);

    const comp = await executeCompleteSession("u-co", sid, { store });
    assert.equal(comp.status, 200);
    assert.equal(
      comp.body.report.provenance_notice,
      "Questions are AI-generated practice questions, not actual company questions."
    );
    assert.equal(comp.body.report.requirement_coverage.length, 1);
    assert.equal(comp.body.report.requirement_coverage[0].requirement, "req_1: KPI alignment");
  });

  await runTest("Custom E2E: aggregates per-topic performance breakdown in final report", async () => {
    const store = createMemoryStore();
    const python = createCompanyCustomPython();

    const created = await executeCreateSession(
      "u-cust",
      {
        target_role: "Museum Curator",
        interview_mode: "custom",
        focus_topics: ["collection care", "donor relations"],
        planned_question_count: 1,
      },
      { store, python }
    );
    assert.equal(created.status, 201);
    const sid = created.body.session.session_id;

    await executeSubmitAnswer(
      "u-cust",
      sid,
      {
        questionId: "q_1",
        answerText: "We maintain strict conservation humidity logs for textile archives.",
        clientRequestId: "cu-1",
        timeTakenMs: 9000,
      },
      { store, python }
    );
    const comp = await executeCompleteSession("u-cust", sid, { store });
    assert.equal(comp.status, 200);
    assert.equal(comp.body.report.focus_topic_performance["collection care"].count, 1);
    assert.equal(comp.body.report.focus_topic_performance["collection care"].bands[0], "strong");
  });

  await runTest("UI Conditional Field & Rollback Toggle Render Check", () => {
    const companyHtml = renderToStaticMarkup(
      React.createElement(CompanyNameField, {
        companyName: "Acme Corp",
        onCompanyNameChange: () => {},
      })
    );
    assert.equal(companyHtml.includes("Company name *"), true);
    assert.equal(
      companyHtml.includes("Questions are AI-generated practice questions, not actual company questions."),
      true
    );

    const prev = process.env.NEXT_PUBLIC_INTERVIEW_MODE_COMPANY_ENABLED;
    process.env.NEXT_PUBLIC_INTERVIEW_MODE_COMPANY_ENABLED = "false";
    const gridHtml = renderToStaticMarkup(
      React.createElement(InterviewTypeGrid, {
        selectedType: "technical",
        onSelectType: () => {},
      })
    );
    assert.equal(gridHtml.includes("Coming soon"), true);
    if (prev === undefined) delete process.env.NEXT_PUBLIC_INTERVIEW_MODE_COMPANY_ENABLED;
    else process.env.NEXT_PUBLIC_INTERVIEW_MODE_COMPANY_ENABLED = prev;
  });

  console.log(`\nResults: ${passCount} passed, ${failCount} failed.`);
  if (failCount > 0) process.exit(1);
}

main();
