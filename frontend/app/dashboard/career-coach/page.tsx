"use client";

import React, { useState, useRef } from "react";
import CareerCoachHeader from "@/components/career-coach/CareerCoachHeader";
import CoachingTopicRail from "@/components/career-coach/CoachingTopicRail";
import CareerCoachConversation from "@/components/career-coach/CareerCoachConversation";
import CareerCoachComposer from "@/components/career-coach/CareerCoachComposer";
import RoadmapDetailsModal from "@/components/career-coach/RoadmapDetailsModal";
import {
  CAREER_COACH_TOPICS,
  CareerCoachTopicConfig,
} from "@/components/career-coach/CareerCoachConfig";
import {
  CoachMessage,
  CareerRoadmap,
} from "@/components/career-coach/CareerCoachTypes";
import { useAuth } from "@/contexts/AuthContext";
import { useResume } from "@/contexts/ResumeContext";
import { buildResumeContextBlock } from "@/lib/careerCoachService";
import { toast } from "sonner";

export default function CareerCoachPage() {
  const { user } = useAuth();
  const { resume } = useResume();

  const [selectedTopicId, setSelectedTopicId] = useState<string>("career-planning");
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [attachedFileName, setAttachedFileName] = useState<string | null>(null);
  const [attachedFileText, setAttachedFileText] = useState<string | null>(null);
  const [isRoadmapModalOpen, setIsRoadmapModalOpen] = useState(false);
  const [mobileView, setMobileView] = useState<"chat" | "topics">("chat");

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Active Topic Configuration
  const activeTopic: CareerCoachTopicConfig =
    CAREER_COACH_TOPICS[selectedTopicId] || CAREER_COACH_TOPICS["career-planning"];

  // Active Roadmap Object derived from activeTopic (Always initialized starting at Step 1)
  const activeRoadmap: CareerRoadmap = {
    id: activeTopic.id,
    roleTitle: activeTopic.roadmapTitle,
    industry: "Strategic Career Planning",
    level: activeTopic.roadmapLevel,
    totalSteps: activeTopic.roadmapSteps.length,
    currentStepIndex: 0, // Step 1 is active (index 0)
    steps: activeTopic.roadmapSteps,
  };

  // Handle Coaching Topic Selection (resets state cleanly to Step 1)
  const handleSelectTopic = (topic: CareerCoachTopicConfig) => {
    if (topic.id === selectedTopicId) {
      setMobileView("chat");
      return;
    }
    setSelectedTopicId(topic.id);
    setMessages([]); // Reset conversation context for the newly selected topic
    setMobileView("chat");
    toast.info(`Coaching focus set to ${topic.name}`);
  };

  // Handle Send Message / Query -> streams real AI response from /api/career-coach
  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || inputValue).trim();
    if (!text || isStreaming) return;

    const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const userMsg: CoachMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
      timestamp,
    };

    const assistantId = `coach-${Date.now() + 1}`;
    const assistantPlaceholder: CoachMessage = {
      id: assistantId,
      role: "assistant",
      content: "Thinking...",
      timestamp,
      topicId: selectedTopicId,
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, assistantPlaceholder]);
    setInputValue("");
    setIsStreaming(true);

    const updateAssistantMessage = (content: string) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content } : m))
      );
    };

    try {
      const token = (await user?.getIdToken()) || "";
      if (!token) {
        throw new Error("Please sign in to use Career Coach.");
      }

      let resumeContext = buildResumeContextBlock(resume);
      if (attachedFileText && attachedFileName) {
        const attachmentBlock = `\n\n=== ATTACHED DOCUMENT (${attachedFileName}) ===\n${attachedFileText.slice(0, 2500)}`;
        resumeContext = resumeContext ? `${resumeContext}${attachmentBlock}` : attachmentBlock.trim();
      }

      const apiMessages = nextHistory.map((m, idx) => {
        const isLatestUser = idx === nextHistory.length - 1 && m.role === "user";
        return {
          role: m.role,
          content: isLatestUser
            ? `[Coaching Topic: ${activeTopic.name}]\n${m.content}`
            : m.content,
        };
      });

      const res = await fetch("/api/career-coach", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: apiMessages,
          resumeContext: resumeContext || undefined,
        }),
      });

      if (!res.ok) {
        let errMessage = `Career Coach request failed (HTTP ${res.status}).`;
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson?.error) errMessage = errJson.error;
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(errMessage);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        const fallbackText = (await res.text()).trim();
        if (!fallbackText) {
          throw new Error("Career Coach returned an empty response.");
        }
        updateAssistantMessage(fallbackText);
        return;
      }

      const decoder = new TextDecoder();
      let accumulated = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (chunk) {
          accumulated += chunk;
          updateAssistantMessage(accumulated);
        }
      }
      const tail = decoder.decode();
      if (tail) {
        accumulated += tail;
        updateAssistantMessage(accumulated);
      }

      if (!accumulated.trim()) {
        throw new Error("Career Coach returned an empty response.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reach Career Coach.";
      toast.error(msg);
      updateAssistantMessage(`Unable to generate coaching response: ${msg}`);
    } finally {
      setIsStreaming(false);
    }
  };

  // Handle Attachment selection
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("File exceeds 5MB size limit.");
      return;
    }
    setAttachedFileName(file.name);
    if (/\.(txt|md|json|csv)$/i.test(file.name)) {
      try {
        setAttachedFileText(await file.text());
      } catch {
        setAttachedFileText(null);
      }
    } else {
      setAttachedFileText(null);
    }
    toast.success(`Attached ${file.name} to coaching context`);
    e.target.value = "";
  };

  return (
    <div className="w-full max-w-[1520px] mx-auto px-0 sm:px-0 py-0 flex flex-col h-[calc(100dvh-3.5rem)] lg:h-auto space-y-0 lg:space-y-6">
      {/* Hidden File Input for Attachment */}
      <input
        type="file"
        ref={fileInputRef}
        accept=".pdf,.txt,.md,.doc,.docx"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Header (Desktop/Tablet full banner) */}
      <div className="hidden lg:block">
        <CareerCoachHeader
          activeTopicName={activeTopic.name}
          onOpenRoadmap={() => setIsRoadmapModalOpen(true)}
        />
      </div>

      {/* Mobile App Bar Switcher (Chat vs Topics) */}
      <div className="flex lg:hidden items-center gap-1 p-1.5 bg-slate-100/90 dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => setMobileView("chat")}
          className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
            mobileView === "chat"
              ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
              : "text-slate-600 dark:text-slate-400"
          }`}
        >
          Coach ({activeTopic.name})
        </button>
        <button
          type="button"
          onClick={() => setMobileView("topics")}
          className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
            mobileView === "topics"
              ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
              : "text-slate-600 dark:text-slate-400"
          }`}
        >
          Topics & Roadmap
        </button>
      </div>

      {/* Clean, Wide 2-Column Workspace (Left Topics 28%, Right Hero Workspace 72%) */}
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
        {/* Left Column: Coaching Topics */}
        <div
          className={`lg:col-span-4 xl:col-span-3.5 lg:h-[760px] ${
            mobileView === "topics"
              ? "flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-0"
              : "hidden lg:block"
          }`}
        >
          <CoachingTopicRail
            selectedTopicId={selectedTopicId}
            onSelectTopic={handleSelectTopic}
          />
        </div>

        {/* Right Column: Hero Career Coach Workspace */}
        <div
          className={`lg:col-span-8 xl:col-span-8.5 flex-col lg:h-[760px] bg-white dark:bg-slate-900 sm:rounded-2xl border-0 sm:border sm:border-slate-200/80 dark:sm:border-slate-800 shadow-none sm:shadow-xs overflow-hidden ${
            mobileView === "chat" ? "flex-1 min-h-0 flex" : "hidden lg:flex"
          }`}
        >
          {/* Conversation & Hero Roadmap Area */}
          <CareerCoachConversation
            topicName={activeTopic.name}
            greetingText={activeTopic.greeting}
            suggestedPrompts={activeTopic.suggestedPrompts}
            roadmap={activeRoadmap}
            messages={messages}
            onSuggestionClick={(prompt) => handleSend(prompt)}
            onViewRoadmapDetails={() => setIsRoadmapModalOpen(true)}
          />

          {/* Integrated Composer with Topic Tools */}
          <CareerCoachComposer
            inputValue={inputValue}
            onInputChange={setInputValue}
            onSend={handleSend}
            isStreaming={isStreaming}
            quickTools={activeTopic.quickTools}
            onAttachFile={() => fileInputRef.current?.click()}
            attachedFileName={attachedFileName}
            onRemoveAttachment={() => setAttachedFileName(null)}
            onQuickPrompt={(prompt) => handleSend(prompt)}
          />
        </div>
      </div>

      {/* Roadmap Details Modal */}
      <RoadmapDetailsModal
        isOpen={isRoadmapModalOpen}
        onClose={() => setIsRoadmapModalOpen(false)}
        roadmap={activeRoadmap}
      />
    </div>
  );
}
