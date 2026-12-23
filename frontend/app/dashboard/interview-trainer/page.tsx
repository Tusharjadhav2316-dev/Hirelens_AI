"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useResume } from "@/contexts/ResumeContext";
import InterviewTrainerHeader from "@/components/interview-trainer/InterviewTrainerHeader";
import PracticeModesRow, { PracticeMode } from "@/components/interview-trainer/PracticeModesRow";
import InterviewTypeGrid, { InterviewTypeOption } from "@/components/interview-trainer/InterviewTypeGrid";
import InterviewSettingsCard, {
  DifficultyLevel,
  QuestionCountOption,
  TimePerQuestionOption,
} from "@/components/interview-trainer/InterviewSettingsCard";
import StartInterviewBar from "@/components/interview-trainer/StartInterviewBar";
import RecentSessionsList from "@/components/interview-trainer/RecentSessionsList";
import YourProgressCard from "@/components/interview-trainer/YourProgressCard";
import CompanyNameField from "@/components/interview-trainer/CompanyNameField";
import {
  listTrainerSessions,
  deleteTrainerSession,
  createInterviewSession,
} from "@/lib/interviewTrainerSessionService";
import { InterviewTrainerSession, InterviewMode } from "@/types/agent";
import { toast } from "sonner";

export default function InterviewTrainerPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { resume } = useResume();

  // Sessions History State
  const [sessions, setSessions] = useState<InterviewTrainerSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Form State
  const [selectedMode, setSelectedMode] = useState<PracticeMode>("mock");
  const [selectedType, setSelectedType] = useState<InterviewTypeOption>("technical");
  const resolvedDefaultRole =
    [resume.title, resume.experience?.[0]?.position]
      .find((v) => v && v.trim() && v.trim().toLowerCase() !== "untitled resume")
      ?.trim() || "";
  const [targetRole, setTargetRole] = useState(resolvedDefaultRole);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("intermediate");
  const [questionCount, setQuestionCount] = useState<QuestionCountOption>(5);
  const [timePerQuestion, setTimePerQuestion] = useState<TimePerQuestionOption>(3);
  const [focusTopics, setFocusTopics] = useState<string[]>([
    "React",
    "System Design",
    "Web Performance",
    "Behavioral & STAR",
  ]);
  const [companyName, setCompanyName] = useState("");
  const [isStarting, setIsStarting] = useState(false);

  const historyRef = useRef<HTMLDivElement>(null);

  // Load Real Sessions
  const fetchSessions = async () => {
    if (!user) {
      setLoadingSessions(false);
      return;
    }
    try {
      setLoadingSessions(true);
      const data = await listTrainerSessions(20);
      setSessions(data);
    } catch (err) {
      console.error("Failed to load past sessions", err);
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, [user]);

  // Focus Topics Handler
  const handleAddFocusTopic = (topic: string) => {
    if (!focusTopics.includes(topic)) {
      setFocusTopics((prev) => [...prev, topic]);
      toast.success(`Added focus topic: ${topic}`);
    }
  };

  const handleRemoveFocusTopic = (topic: string) => {
    setFocusTopics((prev) => prev.filter((t) => t !== topic));
    toast.info(`Removed topic: ${topic}`);
  };

  // Delete Session
  const handleDeleteSession = async (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this training session? Transcripts will be removed.")) {
      return;
    }
    try {
      setDeletingId(sessionId);
      await deleteTrainerSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.session_id !== sessionId));
      toast.success("Session deleted");
    } catch {
      toast.error("Failed to delete session. Please try again.");
    } finally {
      setDeletingId(null);
    }
  };

  // Scroll to History
  const handleScrollToHistory = () => {
    historyRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // Start Server-Authoritative Interview Session (canonical createInterviewSession)
  const handleStartInterview = async () => {
    if (!targetRole.trim()) {
      toast.error("Please enter a target role before starting.");
      return;
    }

    if (selectedType === "company_specific" && !companyName.trim()) {
      toast.error("Please enter a target company name for Company Specific mode.");
      return;
    }
    if (selectedType === "custom" && focusTopics.length === 0) {
      toast.error("Please add at least one focus topic for Custom / Role-Specific mode.");
      return;
    }

    setIsStarting(true);
    try {
      const modeMap: Record<InterviewTypeOption, InterviewMode> = {
        technical: "technical",
        behavioral: "hr_behavioral",
        aptitude: "aptitude",
        company_specific: "company_specific",
        custom: "custom",
      };

      const { session: createdSession } = await createInterviewSession({
        target_role: targetRole.trim(),
        interview_mode: modeMap[selectedType],
        difficulty,
        training_mode: selectedMode === "mock" ? "realistic_mock" : "coaching",
        planned_question_count: questionCount,
        time_per_question_seconds: timePerQuestion * 60,
        focus_topics: focusTopics,
        company_name: selectedType === "company_specific" ? companyName.trim() : null,
        resume,
        voice_enabled: true,
        camera_enabled: false,
      });

      toast.success("Interview session initialized!");
      router.push(`/dashboard/interview-trainer/room?sessionId=${encodeURIComponent(createdSession.session_id)}`);
    } catch (err: unknown) {
      console.error("Start interview error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to start interview session.");
      setIsStarting(false);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-3 py-3.5 sm:px-0 sm:py-0 space-y-4 sm:space-y-6 pb-10">
      {/* 1. Header matching PDF Page 6 */}
      <InterviewTrainerHeader
        onViewHistoryClick={handleScrollToHistory}
        sessionCount={sessions.length}
      />

      {/* 2. Row 1: 3 Practice Modes + Why AI Card */}
      <PracticeModesRow
        selectedMode={selectedMode}
        onSelectMode={setSelectedMode}
      />

      {/* 3. Interview Type Grid (5 Cards) */}
      <InterviewTypeGrid
        selectedType={selectedType}
        onSelectType={setSelectedType}
      />

      {selectedType === "company_specific" && (
        <CompanyNameField companyName={companyName} onCompanyNameChange={setCompanyName} />
      )}

      {/* 4. Settings & Focus Areas */}
      <InterviewSettingsCard
        targetRole={targetRole}
        onTargetRoleChange={setTargetRole}
        difficulty={difficulty}
        onDifficultyChange={setDifficulty}
        questionCount={questionCount}
        onQuestionCountChange={setQuestionCount}
        timePerQuestion={timePerQuestion}
        onTimePerQuestionChange={setTimePerQuestion}
        focusTopics={focusTopics}
        onAddFocusTopic={handleAddFocusTopic}
        onRemoveFocusTopic={handleRemoveFocusTopic}
      />

      {/* 5. Start Interview Full-Width Gradient Bar */}
      <StartInterviewBar
        targetRole={targetRole}
        interviewType={selectedType}
        difficulty={difficulty}
        questionCount={questionCount}
        isLoading={isStarting}
        onStartInterview={handleStartInterview}
      />

      {/* 6. Bottom Analytics Section */}
      <div ref={historyRef} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Recent Practice Sessions (7 Cols) */}
        <div className="lg:col-span-7">
          <RecentSessionsList
            sessions={sessions}
            loading={loadingSessions}
            deletingId={deletingId}
            onDeleteSession={handleDeleteSession}
            onStartNew={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          />
        </div>

        {/* Your Progress Donut & Breakdown (5 Cols) */}
        <div className="lg:col-span-5">
          <YourProgressCard sessions={sessions} />
        </div>
      </div>
    </div>
  );
}
