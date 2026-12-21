"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
    InterviewTrainerSession,
    Artifact,
    QuestionAskedRecord,
    TrainerInterviewReportArtifactData,
} from "@/types/agent";
import type { AptitudeStructuredPayload } from "@/components/interview-trainer/AptitudeAnswerInput";
import { useInterviewAudioPlayer } from "@/hooks/useInterviewAudioPlayer";
import { useInterviewMicrophone } from "@/hooks/useInterviewMicrophone";
import { useInterviewCamera } from "@/hooks/useInterviewCamera";
import { computeSpeechSignals } from "@/lib/speech/computeSpeechSignals";
import {
    submitInterviewAnswer,
    completeInterviewSession,
    patchInterviewStatus,
} from "@/lib/interviewSessionClient";
import { MicrophoneControl } from "@/components/interview-trainer/MicrophoneControl";
import { VoiceOutputControl } from "@/components/interview-trainer/VoiceOutputControl";
import { CameraPreview } from "@/components/interview-trainer/CameraPreview";
import { InterviewProgressPanel, TurnPhase } from "@/components/interview-trainer/InterviewProgressPanel";
import { ArtifactRenderer } from "@/components/agent/ArtifactRenderer";
import { auth } from "@/lib/firebase";
import { AlertCircle, History } from "lucide-react";

interface InterviewRoomProps {
    initialSession: InterviewTrainerSession;
    onSessionUpdated?: (session: InterviewTrainerSession) => void;
    onDeleteSession?: () => void;
}

function makeClientRequestId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const InterviewRoom: React.FC<InterviewRoomProps> = ({
    initialSession,
    onSessionUpdated,
    onDeleteSession,
}) => {
    const [session, setSession] = useState<InterviewTrainerSession>(initialSession);
    const [turnPhase, setTurnPhase] = useState<TurnPhase>(
        initialSession.status === "completed"
            ? "COMPLETED"
            : initialSession.status === "paused"
            ? "PAUSED"
            : "SETUP"
    );
    const [currentArtifact, setCurrentArtifact] = useState<Artifact | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [turnError, setTurnError] = useState<string | null>(null);
    const [draftAnswer, setDraftAnswer] = useState<string>("");
    const [retryingQuestionId, setRetryingQuestionId] = useState<string | null>(null);

    const audioPlayer = useInterviewAudioPlayer();
    const mic = useInterviewMicrophone({
        authGetter: async () => {
            return (await auth.currentUser?.getIdToken()) || null;
        },
    });
    const camera = useInterviewCamera();

    const isReportGeneratedRef = useRef(initialSession.status === "completed");
    const [reportFailed, setReportFailed] = useState(false);
    const pendingNextRef = useRef<{ type: "question" | "complete"; question?: QuestionAskedRecord } | null>(null);
    const lastSubmittedQuestionRef = useRef<QuestionAskedRecord | null>(null);
    const retryingQuestionRef = useRef<QuestionAskedRecord | null>(null);
    const clientRequestIdRef = useRef<string | null>(null);
    const questionShownAtRef = useRef<number>(Date.now());

    const isLegacyV1 = (session.schema_version ?? 2) === 1;
    const isReadOnlyLegacy = isLegacyV1 && session.status === "completed";

    // Server-authoritative active question resolution
    const activeQuestion: QuestionAskedRecord | undefined =
        session.questions_asked.find((q) => q.id === session.active_question_id) ||
        session.questions_asked[session.question_index] ||
        session.questions_asked[session.questions_asked.length - 1];

    const plannedTotal =
        session.planned_question_count ||
        Math.max(1, session.questions_asked.length);

    const baseQuestions = session.questions_asked.filter(
        (q) => q.kind !== "follow_up" && !String(q.id).includes("_followup")
    );
    const retryingBaseIndex = retryingQuestionId
        ? baseQuestions.findIndex((q) => q.id === retryingQuestionId)
        : -1;

    const presentQuestion = useCallback(
        (
            q: QuestionAskedRecord,
            overrideSession?: InterviewTrainerSession,
            isFollowUp = false,
            overrideQuestionIndex?: number
        ) => {
            const s = overrideSession || session;
            clientRequestIdRef.current = makeClientRequestId();
            questionShownAtRef.current = Date.now();
            setTurnError(null);
            setDraftAnswer("");
            const isPausedState = s.status === "paused" || s.phase === "paused";
            setTurnPhase(isPausedState ? "PAUSED" : "AI_SPEAKING");

            const rawBaseIdx = s.base_completed ?? s.question_index;
            const resolvedCardIndex =
                typeof overrideQuestionIndex === "number"
                    ? Math.max(0, overrideQuestionIndex)
                    : isFollowUp || q.kind === "follow_up" || String(q.id).includes("_followup")
                    ? Math.max(0, rawBaseIdx - 1)
                    : rawBaseIdx;

            const qArtifact: Artifact = {
                type: "trainer_question_card",
                data: {
                    session_id: s.session_id,
                    target_role: s.target_role,
                    question_index: resolvedCardIndex,
                    active_question: q,
                    is_follow_up: isFollowUp,
                    difficulty: s.difficulty,
                    training_mode: s.training_mode,
                    time_per_question_seconds: s.time_per_question_seconds,
                },
            };
            setCurrentArtifact(qArtifact);

            if (isPausedState) {
                setTurnPhase("PAUSED");
            } else if (s.voice_enabled && !audioPlayer.isMuted) {
                audioPlayer.speak(q.question, {
                    onEnd: () => setTurnPhase("LISTENING"),
                    onError: () => setTurnPhase("LISTENING"),
                });
            } else {
                setTurnPhase("LISTENING");
            }
        },
        [session, audioPlayer]
    );

    const handleCompleteInterview = useCallback(async () => {
        setTurnError(null);
        if (isReportGeneratedRef.current && session.final_report) {
            setTurnPhase("COMPLETED");
            setCurrentArtifact({
                type: "trainer_interview_report",
                data: session.final_report as unknown as TrainerInterviewReportArtifactData,
            });
            return;
        }
        isReportGeneratedRef.current = true;

        setTurnPhase("COMPLETED");
        audioPlayer.stopSpeaking();
        mic.stopRecording();
        camera.stopCamera();

        try {
            setReportFailed(false);
            const { session: completedSession, report } = await completeInterviewSession(session.session_id);
            setSession(completedSession);
            onSessionUpdated?.(completedSession);
            setCurrentArtifact({
                type: "trainer_interview_report",
                data: report as unknown as TrainerInterviewReportArtifactData,
            });
        } catch (err: unknown) {
            isReportGeneratedRef.current = false;
            setReportFailed(true);
            setTurnError(err instanceof Error ? err.message : "Failed to finalize session report. Please retry.");
        }
    }, [session.session_id, session.final_report, audioPlayer, mic, camera, onSessionUpdated]);

    const handleSubmitAnswer = useCallback(
        async (
            answerText: string,
            structured?: AptitudeStructuredPayload,
            elapsedMs?: number
        ) => {
            const targetQuestion = retryingQuestionRef.current || activeQuestion;
            const isRetrySubmission = Boolean(
                retryingQuestionRef.current && targetQuestion && retryingQuestionRef.current.id === targetQuestion.id
            );
            const cleanAnswer = answerText.trim();
            if (!cleanAnswer || isSubmitting || !targetQuestion || isReadOnlyLegacy) return;

            setIsSubmitting(true);
            setTurnError(null);
            setDraftAnswer(cleanAnswer);
            setTurnPhase("PROCESSING");
            audioPlayer.stopSpeaking();

            const isAptitude = session.interview_mode === "aptitude";
            const rawVisual = !isAptitude && session.camera_enabled ? camera.stopSamplingAndGetSignals() : null;
            const visualSignals = rawVisual && rawVisual.camera_enabled ? rawVisual : null;
            const speechSignals =
                !isAptitude && mic.recordingDuration > 0
                    ? computeSpeechSignals(cleanAnswer, mic.recordingDuration)
                    : null;
            const timeTakenMs =
                typeof elapsedMs === "number" && Number.isFinite(elapsedMs)
                    ? Math.max(0, Math.round(elapsedMs))
                    : Math.max(0, Date.now() - questionShownAtRef.current);
            const clientRequestId = clientRequestIdRef.current || makeClientRequestId();
            clientRequestIdRef.current = clientRequestId;

            try {
                const resp = await submitInterviewAnswer(session.session_id, {
                    questionId: targetQuestion.id,
                    answerText: cleanAnswer,
                    selectedOption: structured?.selectedOption ?? null,
                    numericValue: structured?.numericValue ?? null,
                    clientRequestId,
                    timeTakenMs,
                    isRetry: isRetrySubmission,
                    speechSignals: speechSignals as unknown as Record<string, unknown> | null,
                    visualSignals: visualSignals as unknown as Record<string, unknown> | null,
                });

                retryingQuestionRef.current = null;
                setRetryingQuestionId(null);
                lastSubmittedQuestionRef.current = targetQuestion;
                clientRequestIdRef.current = null;
                setDraftAnswer("");
                pendingNextRef.current = resp.next;
                setSession(resp.session);
                onSessionUpdated?.(resp.session);

                if (resp.evaluation || resp.aptitude_result) {
                    const isFollowUpTurn =
                        targetQuestion.kind === "follow_up" ||
                        String(targetQuestion.id).includes("_followup");
                    const feedbackArtifact: Artifact = {
                        type: "trainer_answer_feedback",
                        data: {
                            session_id: resp.session.session_id,
                            feedback: resp.evaluation
                                ? {
                                      strengths: resp.evaluation.strengths,
                                      improvements: resp.evaluation.improvements,
                                      suggested_answer_direction: resp.evaluation.suggested_direction,
                                      dimensions: resp.evaluation.dimensions,
                                      star_applicable: resp.evaluation.star_applicable ?? null,
                                  }
                                : {},
                            aptitude_result: resp.aptitude_result || null,
                            speech_signals: speechSignals || null,
                            visual_signals: visualSignals || null,
                            retry_offered: Boolean(resp.retry_offered),
                            is_follow_up: isFollowUpTurn,
                            next_question: resp.next.question || null,
                            difficulty: resp.session.difficulty,
                            training_mode: resp.session.training_mode,
                        },
                    };
                    setCurrentArtifact(feedbackArtifact);
                    setTurnPhase("FEEDBACK");
                } else {
                    // Realistic mock: do not reveal intermediate feedback
                    if (resp.next.type === "complete") {
                        await handleCompleteInterview();
                    } else if (resp.next.question) {
                        const isFu =
                            resp.next.question.kind === "follow_up" ||
                            String(resp.next.question.id).includes("_followup");
                        presentQuestion(resp.next.question, resp.session, isFu);
                    }
                }
            } catch (err: unknown) {
                console.error("[InterviewRoom] Authoritative answer submission failed:", err);
                setTurnError(
                    err instanceof Error
                        ? err.message
                        : "Failed to evaluate or save answer. Your response has been kept — click Retry."
                );
                setTurnPhase("LISTENING");
            } finally {
                setIsSubmitting(false);
                mic.reset();
            }
        },
        [
            activeQuestion,
            isSubmitting,
            isReadOnlyLegacy,
            audioPlayer,
            camera,
            mic,
            session.session_id,
            session.interview_mode,
            session.camera_enabled,
            onSessionUpdated,
            handleCompleteInterview,
            presentQuestion,
        ]
    );

    const handleRetryQuestion = useCallback(() => {
        const qToRetry = lastSubmittedQuestionRef.current || activeQuestion;
        if (!qToRetry || session.training_mode !== "coaching") return;
        const baseIdx = baseQuestions.findIndex((q) => q.id === qToRetry.id);
        retryingQuestionRef.current = qToRetry;
        setRetryingQuestionId(qToRetry.id);
        pendingNextRef.current = null;
        presentQuestion(qToRetry, session, false, baseIdx >= 0 ? baseIdx : 0);
    }, [activeQuestion, baseQuestions, presentQuestion, session]);

    const handleContinueInterview = useCallback(async () => {
        retryingQuestionRef.current = null;
        setRetryingQuestionId(null);
        const nextAction = pendingNextRef.current;
        pendingNextRef.current = null;

        if (nextAction?.type === "complete") {
            await handleCompleteInterview();
            return;
        }
        if (nextAction?.question) {
            const isFu =
                nextAction.question.kind === "follow_up" ||
                String(nextAction.question.id).includes("_followup");
            presentQuestion(nextAction.question, undefined, isFu);
            return;
        }
        if (session.phase === "reporting") {
            await handleCompleteInterview();
            return;
        }
        if (activeQuestion) {
            const isFu =
                activeQuestion.kind === "follow_up" ||
                String(activeQuestion.id).includes("_followup");
            presentQuestion(activeQuestion, undefined, isFu);
        }
    }, [handleCompleteInterview, presentQuestion, session.phase, activeQuestion]);

    const handleTogglePause = useCallback(async () => {
        const nextPaused = turnPhase !== "PAUSED";
        try {
            const updated = await patchInterviewStatus(
                session.session_id,
                nextPaused ? "paused" : "in_progress"
            );
            setSession(updated);
            onSessionUpdated?.(updated);
            if (nextPaused) {
                setTurnPhase("PAUSED");
                audioPlayer.stopSpeaking();
                mic.stopRecording();
            } else {
                setTurnPhase("LISTENING");
            }
        } catch (err: unknown) {
            setTurnError(err instanceof Error ? err.message : "Could not update pause state.");
        }
    }, [turnPhase, session.session_id, audioPlayer, mic, onSessionUpdated]);

    useEffect(() => {
        if (session.status === "completed" && session.final_report) {
            setTurnPhase("COMPLETED");
            setCurrentArtifact({
                type: "trainer_interview_report",
                data: session.final_report as unknown as TrainerInterviewReportArtifactData,
            });
            return;
        }

        if (session.phase === "reporting") {
            handleCompleteInterview();
            return;
        }

        if (activeQuestion) {
            presentQuestion(activeQuestion, session);
        } else {
            setTurnError("This session has no planned questions available.");
        }

        if (session.camera_enabled) {
            camera.startCamera();
        }
        return () => {
            audioPlayer.stopSpeaking();
            mic.stopRecording();
            camera.stopCamera();
        };
    }, []);

    useEffect(() => {
        if (turnPhase === "LISTENING" && camera.isCameraActive) {
            camera.startSampling();
        }
    }, [turnPhase, camera.isCameraActive]);

    return (
        <div className="w-full max-w-6xl mx-auto space-y-6 pb-12">
            {isLegacyV1 && (
                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                    <History className="w-4 h-4 shrink-0 text-amber-400" />
                    <span>
                        Legacy Session ({session.legacy_label || "Generated before Sprint 12"}). Existing answers are preserved read-only.
                    </span>
                </div>
            )}

            {session.interview_mode === "company_specific" && (
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-[11px] text-indigo-200">
                    <span className="font-semibold text-indigo-300">Practice Notice:</span>
                    <span>Questions are AI-generated practice questions, not actual company questions.</span>
                </div>
            )}

            {Array.isArray(session.plan_notes) && session.plan_notes.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] text-slate-300">
                    {session.plan_notes
                        .filter(
                            (note) =>
                                !(
                                    session.interview_mode === "company_specific" &&
                                    note.toLowerCase().includes("not actual company questions")
                                )
                        )
                        .map((note, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">
                                {note}
                            </span>
                        ))}
                </div>
            )}

            {turnError && (
                <div
                    role="alert"
                    className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200"
                >
                    <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{turnError}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        {reportFailed && (
                            <button
                                type="button"
                                onClick={handleCompleteInterview}
                                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                            >
                                Generate Report
                            </button>
                        )}
                        {draftAnswer &&
                            !isSubmitting &&
                            !reportFailed &&
                            !turnError.includes("INVALID_ANSWER") &&
                            !turnError.toLowerCase().includes("fewer than 8 words") && (
                                <button
                                    type="button"
                                    onClick={() => handleSubmitAnswer(draftAnswer)}
                                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                                >
                                    Retry Answer
                                </button>
                            )}
                        <button
                            type="button"
                            onClick={() => setTurnError(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
                        >
                            {turnError.includes("INVALID_ANSWER") || turnError.toLowerCase().includes("fewer than 8 words")
                                ? "Edit Answer"
                                : "Dismiss"}
                        </button>
                    </div>
                </div>
            )}

            <InterviewProgressPanel
                targetRole={session.target_role}
                currentIndex={
                    retryingBaseIndex >= 0
                        ? retryingBaseIndex
                        : turnPhase === "FEEDBACK" ||
                          activeQuestion?.kind === "follow_up" ||
                          String(activeQuestion?.id || "").includes("_followup")
                        ? Math.max(0, Math.min((session.base_completed ?? session.question_index) - 1, plannedTotal - 1))
                        : Math.min(session.base_completed ?? session.question_index, plannedTotal - 1)
                }
                totalQuestions={plannedTotal}
                answeredCount={session.base_completed ?? session.answers_given.length}
                difficulty={session.difficulty}
                trainingMode={session.training_mode}
                turnPhase={turnPhase}
                onTogglePause={handleTogglePause}
                onEndInterview={handleCompleteInterview}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className={turnPhase === "COMPLETED" ? "lg:col-span-12 space-y-4" : "lg:col-span-8 space-y-4"}>
                    <div className="w-full">
                        {currentArtifact && (
                            <ArtifactRenderer
                                artifact={currentArtifact}
                                onSubmitInterviewAnswer={handleSubmitAnswer}
                                onRetryQuestion={handleRetryQuestion}
                                onContinueInterview={handleContinueInterview}
                                onStartNewSession={() => (window.location.href = "/dashboard/interview-trainer")}
                                onDeleteSession={onDeleteSession}
                                isSubmittingAnswer={isSubmitting}
                                draftAnswer={draftAnswer}
                                onDraftChange={(val) => {
                                    setDraftAnswer(val);
                                    if (turnError) setTurnError(null);
                                }}
                            />
                        )}
                    </div>

                    {turnPhase === "LISTENING" && !isReadOnlyLegacy && (
                        <div className="w-full">
                            <MicrophoneControl
                                state={mic.state}
                                audioLevel={mic.audioLevel}
                                recordingDuration={mic.recordingDuration}
                                isSubmitting={mic.isSubmitting || isSubmitting}
                                error={mic.error}
                                maxDurationSeconds={180}
                                onStartRecording={mic.startRecording}
                                onDoneSpeaking={async () => {
                                    const transcript = await mic.submitRecording();
                                    if (transcript) {
                                        handleSubmitAnswer(transcript);
                                    }
                                }}
                                onCancelRecording={mic.cancelRecording}
                                onSwitchToTyping={() => {}}
                                onRequestPermission={mic.requestPermission}
                            />
                        </div>
                    )}
                </div>

                {turnPhase !== "COMPLETED" && (
                    <div className="lg:col-span-4 space-y-4">
                        <VoiceOutputControl
                            playbackState={audioPlayer.playbackState}
                            isMuted={audioPlayer.isMuted}
                            currentCaption={audioPlayer.currentCaption}
                            isAutoplayBlocked={audioPlayer.isAutoplayBlocked}
                            ttsUnavailable={audioPlayer.ttsUnavailable}
                            onToggleMute={audioPlayer.toggleMute}
                            onInterrupt={audioPlayer.stopSpeaking}
                            onRetryAutoplay={audioPlayer.retryAutoplay}
                        />

                        <CameraPreview
                            cameraState={camera.cameraState}
                            errorMessage={camera.errorMessage}
                            onStartCamera={camera.startCamera}
                            onStopCamera={camera.stopCamera}
                            videoRefCallback={camera.setVideoElement}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};
