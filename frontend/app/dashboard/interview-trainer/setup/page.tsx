"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Sparkles,
  ArrowRight,
  Shield,
  Loader2,
} from "lucide-react";
import CompanyNameField from "@/components/interview-trainer/CompanyNameField";
import RoleInput from "@/components/interview-trainer/RoleInput";
import InterviewTypeGrid, { InterviewTypeOption } from "@/components/interview-trainer/InterviewTypeGrid";
import InterviewSettingsCard, {
  DifficultyLevel,
  QuestionCountOption,
  TimePerQuestionOption,
} from "@/components/interview-trainer/InterviewSettingsCard";
import MediaConsentPanel from "@/components/interview-trainer/MediaConsentPanel";
import { useResume } from "@/contexts/ResumeContext";
import { createInterviewSession } from "@/lib/interviewSessionClient";
import type { InterviewMode } from "@/types/agent";

const MODE_MAP: Record<InterviewTypeOption, InterviewMode> = {
  technical: "technical",
  behavioral: "hr_behavioral",
  aptitude: "aptitude",
  company_specific: "company_specific",
  custom: "custom",
};

export default function InterviewTrainerSetupPage() {
  const router = useRouter();
  const { resume } = useResume();

  const rawTitle = (resume.title || "").trim();
  const resolvedDefaultRole =
    rawTitle && rawTitle.toLowerCase() !== "untitled resume"
      ? rawTitle
      : (resume.experience?.[0]?.position || "");

  const [role, setRole] = useState(resolvedDefaultRole);
  const [jobDescription, setJobDescription] = useState("");
  const [selectedType, setSelectedType] = useState<InterviewTypeOption>("technical");
  const [companyName, setCompanyName] = useState("");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("intermediate");
  const [trainingMode, setTrainingMode] = useState<"coaching" | "realistic_mock">("coaching");
  const [questionCount, setQuestionCount] = useState<QuestionCountOption>(5);
  const [timePerQuestion, setTimePerQuestion] = useState<TimePerQuestionOption>(3);
  const [focusTopics, setFocusTopics] = useState<string[]>([]);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);

  const handleStartConfiguredInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!role.trim()) {
      setFormError("Target role is required. Please enter your desired role.");
      return;
    }
    if (selectedType === "company_specific" && !companyName.trim()) {
      setFormError("Company name is required for Company Specific mode.");
      return;
    }
    if (selectedType === "custom" && focusTopics.length === 0 && !jobDescription.trim()) {
      setFormError("Custom mode requires at least one focus topic or a job description.");
      return;
    }

    setFormError(null);
    setIsPlanning(true);
    try {
      const { session } = await createInterviewSession({
        target_role: role.trim(),
        interview_mode: MODE_MAP[selectedType],
        difficulty,
        training_mode: trainingMode,
        planned_question_count: questionCount,
        time_per_question_seconds: timePerQuestion * 60,
        focus_topics: focusTopics,
        company_name: selectedType === "company_specific" ? companyName.trim() : null,
        job_description: jobDescription.trim() || null,
        resume,
        voice_enabled: micEnabled,
        camera_enabled: cameraEnabled,
      });

      router.push(`/dashboard/interview-trainer/room?sessionId=${encodeURIComponent(session.session_id)}`);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Failed to initialize server interview plan.");
      setIsPlanning(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-3 py-4 sm:px-0 sm:py-0 space-y-6 sm:space-y-8 pb-10">
      <div>
        <Link
          href="/dashboard/interview-trainer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 transition-colors mb-4"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Interview Trainer</span>
        </Link>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
          Interview Setup & Role Strategy
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Configure your target role, interview mode, question count, and privacy controls.
        </p>
      </div>

      <form onSubmit={handleStartConfiguredInterview} className="space-y-8">
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 text-xs font-bold flex items-center justify-center">
              1
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Role & Job Description
            </h2>
          </div>
          <RoleInput
            role={role}
            onRoleChange={(val) => {
              setRole(val);
              if (val.trim()) setFormError(null);
            }}
            jobDescription={jobDescription}
            onJobDescriptionChange={(val) => {
              setJobDescription(val);
              if (formError) setFormError(null);
            }}
            error={formError && formError.toLowerCase().includes("target role") ? formError : undefined}
          />
        </div>

        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 text-xs font-bold flex items-center justify-center">
              2
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Canonical Mode & Question Settings
            </h2>
          </div>

          <InterviewTypeGrid
            selectedType={selectedType}
            onSelectType={(nextType) => {
              setSelectedType(nextType);
              setFormError(null);
            }}
          />

          {selectedType === "company_specific" && (
            <CompanyNameField
              companyName={companyName}
              onCompanyNameChange={(val) => {
                setCompanyName(val);
                if (formError) setFormError(null);
              }}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setTrainingMode("coaching")}
              className={`p-3.5 rounded-xl border text-left transition-all ${
                trainingMode === "coaching"
                  ? "border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30"
                  : "border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-white">Interactive Coaching</div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live structured feedback after each answer.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setTrainingMode("realistic_mock")}
              className={`p-3.5 rounded-xl border text-left transition-all ${
                trainingMode === "realistic_mock"
                  ? "border-purple-500 bg-purple-50/50 dark:bg-purple-950/30"
                  : "border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-white">Realistic Mock Exam</div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Feedback withheld until completion.
              </p>
            </button>
          </div>

          <InterviewSettingsCard
            targetRole={role}
            onTargetRoleChange={(val) => {
              setRole(val);
              if (val.trim()) setFormError(null);
            }}
            difficulty={difficulty}
            onDifficultyChange={setDifficulty}
            questionCount={questionCount}
            onQuestionCountChange={setQuestionCount}
            timePerQuestion={timePerQuestion}
            onTimePerQuestionChange={setTimePerQuestion}
            focusTopics={focusTopics}
            onAddFocusTopic={(t) => {
              if (!focusTopics.includes(t) && focusTopics.length < 8) {
                setFocusTopics((prev) => [...prev, t]);
                setFormError(null);
              }
            }}
            onRemoveFocusTopic={(t) => setFocusTopics((prev) => prev.filter((x) => x !== t))}
            hideTargetRole
          />
        </div>

        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 text-xs font-bold flex items-center justify-center">
              3
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Media & Privacy Controls
            </h2>
          </div>
          <MediaConsentPanel
            micEnabled={micEnabled}
            onMicToggle={setMicEnabled}
            cameraEnabled={cameraEnabled}
            onCameraToggle={setCameraEnabled}
          />
        </div>

        {formError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 text-xs sm:text-sm font-medium text-rose-700 dark:text-rose-300"
          >
            {formError}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Shield className="w-4 h-4 text-emerald-500" />
            <span>Questions are planned server-side and persisted safely to Firestore.</span>
          </div>
          <button
            type="submit"
            disabled={isPlanning}
            className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm shadow-md shadow-blue-600/20 transition-all disabled:opacity-50"
          >
            {isPlanning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Planning Interview Questions...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Start Server-Planned Session</span>
                <ArrowRight className="w-4 h-4 ml-1" />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
