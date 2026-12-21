import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildCandidateContext } from "../lib/interviewContext.ts";
import {
  CreateInterviewSessionSchema,
  SubmitAnswerSchema,
} from "../lib/interviewServerEngine.ts";

console.log("=== Day 9 Interview Config Validation, Context & Template Removal Tests ===\n");

let passCount = 0;
let failCount = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    passCount++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    failCount++;
    console.error(`  ✗ FAIL: ${name} ->`, err.message);
  }
}

runTest("IT-01: CreateInterviewSessionSchema rejects unknown keys (.strict()) and empty role", () => {
  const emptyRole = CreateInterviewSessionSchema.safeParse({
    target_role: "   ",
    interview_mode: "technical",
    planned_question_count: 5,
  });
  assert.equal(emptyRole.success, false);

  const extraField = CreateInterviewSessionSchema.safeParse({
    target_role: "Backend Engineer",
    interview_mode: "technical",
    planned_question_count: 5,
    rogue_client_score: 100,
  });
  assert.equal(extraField.success, false);
});

runTest("IT-02: Planned question count supports 3, 5, 8, 10, 15 and rejects 0 or 16", () => {
  for (const count of [3, 5, 8, 10, 15]) {
    const parsed = CreateInterviewSessionSchema.safeParse({
      target_role: "Software Engineer",
      interview_mode: "technical",
      planned_question_count: count,
    });
    assert.equal(parsed.success, true, `Count ${count} should succeed`);
  }

  for (const badCount of [0, 16, -1]) {
    const bad = CreateInterviewSessionSchema.safeParse({
      target_role: "Software Engineer",
      interview_mode: "technical",
      planned_question_count: badCount,
    });
    assert.equal(bad.success, false, `Count ${badCount} should fail`);
  }
});

runTest("IT-03: company_specific mode requires non-empty company_name", () => {
  const missingCo = CreateInterviewSessionSchema.safeParse({
    target_role: "Backend Engineer",
    interview_mode: "company_specific",
    planned_question_count: 5,
  });
  assert.equal(missingCo.success, false);

  const withCo = CreateInterviewSessionSchema.safeParse({
    target_role: "Backend Engineer",
    interview_mode: "company_specific",
    company_name: "Stripe",
    planned_question_count: 5,
  });
  assert.equal(withCo.success, true);
});

runTest("IT-04: SubmitAnswerSchema enforces bounds (1..8000) and rejects forbidden media keys", () => {
  const ok = SubmitAnswerSchema.safeParse({
    questionId: "q1",
    answerText: "We scaled Postgres using read replicas.",
    clientRequestId: "req-1",
    timeTakenMs: 12000,
  });
  assert.equal(ok.success, true);

  const tooLong = SubmitAnswerSchema.safeParse({
    questionId: "q1",
    answerText: "x".repeat(8001),
    clientRequestId: "req-2",
    timeTakenMs: 12000,
  });
  assert.equal(tooLong.success, false);

  const mediaLeak = SubmitAnswerSchema.safeParse({
    questionId: "q1",
    answerText: "hello",
    clientRequestId: "req-3",
    timeTakenMs: 1000,
    audio_url: "https://example.com/a.wav",
  });
  assert.equal(mediaLeak.success, false);
});

runTest("IT-05: buildCandidateContext strips contact PII, bounds to <=3000 chars, computes deterministic hash", () => {
  const sampleResume = {
    id: "r1",
    title: "Backend Engineer",
    template: "modern",
    personalInfo: {
      fullName: "Secret Name",
      email: "private@secret.example.com",
      phone: "+1-555-999-0000",
      location: "123 Secret Street",
      linkedinUrl: "https://linkedin.com/in/secret",
      githubUrl: "https://github.com/secret",
      summary: "Built distributed APIs",
    },
    skills: [{ id: "s1", name: "TypeScript", level: "Expert" as const }, { id: "s2", name: "PostgreSQL", level: "Expert" as const }],
    projects: [{ id: "p1", name: "Order Engine", description: "High-throughput idempotent billing pipeline", technologies: ["Go", "Kafka"] }],
    experience: [{ id: "e1", company: "Acme Corp", position: "Senior Engineer", startDate: "2022", endDate: "2025", current: true, description: "Led API reliability improvements." }],
    education: [{ id: "ed1", institution: "State University", degree: "B.S.", fieldOfStudy: "Computer Science", startDate: "2018", endDate: "2022" }],
    achievements: [],
    certifications: [],
  };

  const ctx1 = buildCandidateContext(sampleResume);
  const ctx2 = buildCandidateContext(sampleResume);

  assert.equal(ctx1.source, "resume");
  assert.ok(ctx1.summary_text.length <= 3000);
  assert.equal(ctx1.content_hash, ctx2.content_hash);
  assert.equal(ctx1.summary_text.includes("private@secret.example.com"), false);
  assert.equal(ctx1.summary_text.includes("+1-555-999-0000"), false);
  assert.equal(ctx1.summary_text.includes("Secret Name"), false);
  assert.equal(ctx1.summary_text.includes("123 Secret Street"), false);

  const emptyCtx = buildCandidateContext(null);
  assert.equal(emptyCtx.source, "none");
  assert.equal(emptyCtx.projects.length, 0);
});

runTest("IT-06: No hardcoded question-text templates remain in frontend/app/dashboard/interview-trainer/**", () => {
  const trainerDir = path.join(process.cwd(), "app", "dashboard", "interview-trainer");
  const files = [
    path.join(trainerDir, "page.tsx"),
    path.join(trainerDir, "setup", "page.tsx"),
    path.join(trainerDir, "room", "page.tsx"),
  ];
  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    assert.equal(content.includes("Tell me about your technical background and what motivates you"), false, `Template left in ${file}`);
    assert.equal(content.includes("Tell me about your background and what excites you"), false, `Template left in ${file}`);
    assert.equal(content.includes("avg_words_per_minute: 145"), false, `Literal report left in ${file}`);
  }
});

console.log(`\nResults: ${passCount} passed, ${failCount} failed.`);
if (failCount > 0) process.exit(1);
