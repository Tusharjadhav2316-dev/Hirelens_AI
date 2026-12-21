"use client";

import React, { useState } from "react";
import { TrainerInterviewReportArtifactData } from "@/types/agent";
import { Award, CheckCircle2, AlertCircle, Sparkles, Mic, Video, Trash2, RotateCcw, ShieldCheck } from "lucide-react";

interface TrainerInterviewReportProps {
    data: TrainerInterviewReportArtifactData;
    onStartNewSession?: () => void;
    onDeleteSession?: () => void;
}

export default function TrainerInterviewReport({
    data,
    onStartNewSession,
    onDeleteSession,
}: TrainerInterviewReportProps) {
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

    if (!data) {
        return (
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-400">
                Interview report data is unavailable.
            </div>
        );
    }

    const {
        target_role,
        training_mode,
        questions_asked,
        readiness_by_category = {},
        strengths = [],
        improvement_areas = [],
        priority_topics = [],
        communication_summary,
        visual_summary,
        note,
    } = data;

    const getReadinessBadge = (level: string) => {
        switch (level?.toLowerCase()) {
            case "strong":
                return "bg-emerald-500/10 text-emerald-400 border-emerald-500/30";
            case "moderate":
                return "bg-indigo-500/10 text-indigo-400 border-indigo-500/30";
            case "needs improvement":
            default:
                return "bg-amber-500/10 text-amber-400 border-amber-500/30";
        }
    };

    return (
        <div className="w-full bg-slate-900/95 border border-slate-800 rounded-xl p-6 shadow-2xl text-slate-100 backdrop-blur-md space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                    <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                        <Award className="w-6 h-6" />
                    </div>
                    <div>
                        <h2 className="text-lg font-bold text-slate-100">{target_role} Interview Report</h2>
                        <p className="text-xs text-slate-400">
                            {training_mode === "coaching" ? "Interactive Coaching Session" : "Realistic Mock Interview"} • {questions_asked} Questions Completed
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <span
                        className={`px-3 py-1 text-xs font-semibold rounded-full border capitalize ${
                            data.report_status === "unavailable"
                                ? "bg-rose-500/10 border-rose-500/20 text-rose-300"
                                : data.report_status === "partial"
                                ? "bg-amber-500/10 border-amber-500/20 text-amber-300"
                                : "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                        }`}
                    >
                        {data.report_status === "partial"
                            ? "Partial Report"
                            : data.report_status === "unavailable"
                            ? "Report Unavailable"
                            : "Session Complete"}
                    </span>
                </div>
            </div>

            {/* Partial / Unavailable Status Banner & Missing Evaluations */}
            {(data.status_reason || (Array.isArray(data.missing_evaluations) && data.missing_evaluations.length > 0)) &&
                data.report_status !== "complete" && (
                    <div className="p-3 bg-amber-950/25 border border-amber-500/30 rounded-xl text-xs text-amber-200 space-y-1">
                        {data.status_reason && <p className="font-medium">{data.status_reason}</p>}
                        {Array.isArray(data.missing_evaluations) && data.missing_evaluations.length > 0 && (
                            <p className="text-[11px] text-amber-300/90">
                                Missing/Unanswered: {data.missing_evaluations.join(", ")}
                            </p>
                        )}
                    </div>
                )}

            {data.narrative && (
                <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl text-xs text-slate-200 leading-relaxed">
                    {data.narrative}
                </div>
            )}

            {/* Category Readiness Breakdown (Strictly Qualitative) */}
            <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-400" />
                    Readiness by Competency Area
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {Object.entries(readiness_by_category).map(([category, level], idx) => (
                        <div key={idx} className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-300 capitalize">{category}</span>
                            <span className={`px-2 py-0.5 text-[11px] font-semibold border rounded-full ${getReadinessBadge(level)}`}>
                                {level}
                            </span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Strengths & Improvement Areas */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {/* Key Strengths */}
                <div className="p-4 bg-emerald-950/20 border border-emerald-500/30 rounded-xl space-y-2">
                    <span className="font-bold text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        Demonstrated Strengths
                    </span>
                    <ul className="space-y-2 text-slate-300">
                        {strengths.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                                <span className="text-emerald-400 font-bold">•</span>
                                <span>{item}</span>
                            </li>
                        ))}
                    </ul>
                </div>

                {/* Growth Opportunities */}
                <div className="p-4 bg-amber-950/20 border border-amber-500/30 rounded-xl space-y-2">
                    <span className="font-bold text-amber-400 flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4" />
                        Priority Improvement Areas
                    </span>
                    <ul className="space-y-2 text-slate-300">
                        {improvement_areas.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                                <span className="text-amber-400 font-bold">•</span>
                                <span>{item}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>

            {/* Communication & Speech Delivery Observations (Measured from Persisted Signals Only) */}
            {(data.delivery || communication_summary) && (
                <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-200 flex items-center gap-1.5">
                            <Mic className="w-4 h-4 text-indigo-400" />
                            Speech & Delivery Summary
                        </span>
                        {data.delivery && (
                            <span className="text-[10px] text-slate-400">
                                Measured across {data.delivery.answers_measured} of {data.delivery.total_answers} answer(s)
                            </span>
                        )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                        <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                            <span className="text-[10px] text-slate-400 block">Average Pace</span>
                            <span className="text-xs font-semibold text-slate-200">
                                {data.delivery?.avg_words_per_minute !== undefined && data.delivery?.avg_words_per_minute !== null
                                    ? `${data.delivery.avg_words_per_minute} WPM`
                                    : communication_summary?.avg_words_per_minute
                                    ? `${communication_summary.avg_words_per_minute} WPM`
                                    : "Not measured"}
                            </span>
                        </div>
                        <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                            <span className="text-[10px] text-slate-400 block">Total Filler Words</span>
                            <span className="text-xs font-semibold text-slate-200">
                                {data.delivery ? data.delivery.total_fillers : (communication_summary?.total_fillers ?? 0)}
                            </span>
                        </div>
                        <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800 col-span-2 sm:col-span-1">
                            <span className="text-[10px] text-slate-400 block">
                                {data.delivery ? "Long Pauses (>2.5s)" : "Pace Assessment"}
                            </span>
                            <span className="text-xs font-semibold text-slate-200">
                                {data.delivery
                                    ? data.delivery.total_long_pauses
                                    : (communication_summary?.pace_assessment || "Not measured")}
                            </span>
                        </div>
                    </div>
                    {communication_summary?.actionable_tip && (
                        <p className="text-slate-300 pt-1 leading-relaxed">
                            💡 <strong>Delivery Tip:</strong> {communication_summary.actionable_tip}
                        </p>
                    )}
                </div>
            )}

            {/* Visual Framing Summary (ONLY IF CAMERA WAS ENABLED AND MEASURED) */}
            {((data.visual?.camera_enabled) || visual_summary?.camera_enabled) && (
                <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-2 text-xs">
                    <span className="font-bold text-slate-200 flex items-center gap-1.5">
                        <Video className="w-4 h-4 text-indigo-400" />
                        Visual Presence & On-Screen Framing
                    </span>
                    <div className="flex items-center justify-between p-2.5 bg-slate-900 rounded-lg border border-slate-800 text-slate-300">
                        <span>{data.visual?.framing_note || visual_summary?.framing_note || "Observed framing telemetry"}</span>
                        <span className="text-slate-400">
                            In-frame ratio:{" "}
                            {data.visual?.avg_face_detected_ratio !== undefined && data.visual?.avg_face_detected_ratio !== null
                                ? `${Math.round(data.visual.avg_face_detected_ratio * 100)}%`
                                : visual_summary?.face_detected_ratio !== undefined
                                ? `${Math.round(visual_summary.face_detected_ratio * 100)}%`
                                : "Not measured"}
                        </span>
                    </div>
                </div>
            )}

            {/* Dimension Counts Matrix & Next Practice Suggestions */}
            {Array.isArray(data.dimension_counts) && data.dimension_counts.length > 0 && (
                <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-2.5 text-xs">
                    <span className="font-bold text-slate-200 block">Rubric Dimension Summary</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {data.dimension_counts.map((row) => (
                            <div key={row.name} className="p-2.5 bg-slate-900 rounded-lg border border-slate-800 flex items-center justify-between gap-2">
                                <span className="font-medium text-slate-200 capitalize">{row.name.replace(/_/g, " ")}</span>
                                <span className="text-[11px] text-slate-400">
                                    S:{row.strong} • A:{row.adequate} • W:{row.weak}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {Array.isArray(data.next_practice_suggestions) && data.next_practice_suggestions.length > 0 && (
                <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-2 text-xs">
                    <span className="font-bold text-slate-200 block">Next Practice Focus</span>
                    <ul className="space-y-1 text-slate-300">
                        {data.next_practice_suggestions.map((sug, i) => (
                            <li key={i}>• {sug}</li>
                        ))}
                    </ul>
                </div>
            )}

            {Array.isArray(data.question_review) && data.question_review.length > 0 && (
                <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-2.5 text-xs">
                    <span className="font-bold text-slate-200 block">Question-by-Question Review</span>
                    <div className="space-y-2">
                        {data.question_review.map((qr) => (
                            <div key={qr.question_id} className="p-2.5 bg-slate-900 rounded-lg border border-slate-800 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-200">
                                        {qr.question_id.toUpperCase()} • {qr.category}
                                    </span>
                                    <div className="flex items-center gap-1.5 text-[10px]">
                                        {qr.kind === "follow_up" && (
                                            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                                Follow-up
                                            </span>
                                        )}
                                        {qr.attempts_count > 1 && (
                                            <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                                {qr.attempts_count} attempts
                                            </span>
                                        )}
                                    </div>
                                </div>
                                {qr.question && <p className="text-slate-300">{qr.question}</p>}
                                {qr.answer_excerpt && (
                                    <p className="text-[11px] text-slate-400 italic">&ldquo;{qr.answer_excerpt}&rdquo;</p>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Deterministic Aptitude Accuracy & Item Review Summary (when aptitude_summary present) */}
            {Boolean(data.aptitude_summary) && (() => {
                const summary = data.aptitude_summary!;
                return (
                    <div className="space-y-4">
                        <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-3 text-xs">
                            <span className="font-bold text-slate-200 block">
                                Objective Aptitude Results ({summary.correct_count}/{summary.total_answered} Correct • {summary.accuracy_pct}%)
                            </span>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                                    <span className="text-[10px] text-slate-400 block">Overall Accuracy</span>
                                    <span className="text-sm font-bold text-emerald-400">
                                        {summary.correct_count}/{summary.total_answered} ({summary.accuracy_pct}%)
                                    </span>
                                </div>
                                <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                                    <span className="text-[10px] text-slate-400 block">Average Time / Question</span>
                                    <span className="text-sm font-bold text-slate-200">
                                        {(summary.avg_time_ms / 1000).toFixed(1)}s
                                    </span>
                                </div>
                                <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                                    <span className="text-[10px] text-slate-400 block">Within Target Time</span>
                                    <span className="text-sm font-bold text-indigo-300">
                                        {summary.within_time_count}/{summary.total_answered}
                                    </span>
                                </div>
                            </div>

                            {summary.by_category && (
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                                    {Object.entries(summary.by_category).map(([cat, m]) => (
                                        <div key={cat} className="p-2.5 bg-slate-900/70 border border-slate-800 rounded-lg">
                                            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">{cat}</span>
                                            <span className="text-xs font-semibold text-slate-200">
                                                {m.correct}/{m.total} correct ({m.accuracy_pct}%) • avg {(m.avg_time_ms / 1000).toFixed(1)}s
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {Array.isArray(summary.item_review) && summary.item_review.length > 0 && (
                            <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-2.5 text-xs">
                                <span className="font-bold text-slate-200 block">Question-by-Question Solver Key & Review</span>
                                <div className="space-y-2.5">
                                    {summary.item_review.map((item, i) => (
                                        <div
                                            key={item.question_id || i}
                                            className={`p-3 rounded-lg border space-y-1.5 ${
                                                item.correct
                                                    ? "bg-emerald-950/20 border-emerald-800/50"
                                                    : "bg-rose-950/20 border-rose-800/50"
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="font-semibold text-slate-200">
                                                    {item.question_id.toUpperCase()} • {item.category} ({item.subtopic})
                                                </span>
                                                <span
                                                    className={`px-2 py-0.5 rounded font-semibold ${
                                                        item.correct
                                                            ? "bg-emerald-500/20 text-emerald-300"
                                                            : "bg-rose-500/20 text-rose-300"
                                                    }`}
                                                >
                                                    {item.correct ? "Correct" : "Incorrect"} • {(item.time_taken_ms / 1000).toFixed(1)}s
                                                </span>
                                            </div>
                                            {item.question && <p className="text-slate-300">{item.question}</p>}
                                            <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                                                <span>Your answer: <strong className="text-slate-200">{item.selected}</strong></span>
                                                <span>Correct key: <strong className="text-emerald-300">{item.correct_option}</strong></span>
                                            </div>
                                            {item.explanation && (
                                                <p className="text-slate-300 leading-relaxed pt-0.5">{item.explanation}</p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                );
            })()}

            {/* Company-Specific Provenance & Requirement Coverage (Day 12) */}
            {data.provenance_notice && (
                <div className="p-3 bg-indigo-950/30 border border-indigo-500/30 rounded-xl text-xs text-indigo-200">
                    <strong className="text-indigo-300">Practice Provenance:</strong> {data.provenance_notice}
                </div>
            )}

            {Array.isArray(data.requirement_coverage) && data.requirement_coverage.length > 0 && (
                <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-2.5 text-xs">
                    <span className="font-bold text-slate-200 block">JD Requirement Coverage</span>
                    <div className="space-y-2">
                        {data.requirement_coverage.map((row) => (
                            <div key={row.question_id} className="p-2.5 bg-slate-900 rounded-lg border border-slate-800 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-200">
                                        {row.question_id.toUpperCase()} • {row.requirement}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] capitalize text-slate-300">
                                        {row.band.replace(/_/g, " ")}
                                    </span>
                                </div>
                                {row.evidence && <p className="text-slate-400 text-[11px]">{row.evidence}</p>}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Custom Mode Focus-Topic Performance (Day 12) */}
            {data.focus_topic_performance && Object.keys(data.focus_topic_performance).length > 0 && (
                <div className="p-4 bg-slate-950/50 border border-slate-800 rounded-xl space-y-2.5 text-xs">
                    <span className="font-bold text-slate-200 block">Focus Topic Performance</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {Object.entries(data.focus_topic_performance).map(([topic, info]) => (
                            <div key={topic} className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                                <span className="font-semibold text-slate-200 capitalize block">{topic}</span>
                                <span className="text-[11px] text-slate-400">
                                    Assessed {info.count}x • Bands: {info.bands.join(", ")}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Disclaimer & Privacy Guarantee Note */}
            <div className="flex items-start gap-2 p-3 bg-slate-950/40 border border-slate-800/80 rounded-lg text-[11px] text-slate-400">
                <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                <p>
                    {note || "This report provides qualitative coaching observations for personal preparation. It does not calculate arbitrary numeric confidence scores or predict employer hiring decisions."}
                </p>
            </div>

            {/* Bottom Action Affordances */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-800 text-xs">
                {showDeleteConfirm ? (
                    <div className="flex items-center gap-2">
                        <span className="text-red-400 font-medium">Delete this session permanently?</span>
                        <button
                            type="button"
                            onClick={onDeleteSession}
                            className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white font-semibold rounded"
                        >
                            Yes, Delete
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowDeleteConfirm(false)}
                            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded"
                        >
                            Cancel
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(true)}
                        className="flex items-center gap-1.5 text-slate-500 hover:text-red-400 transition-colors"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Session</span>
                    </button>
                )}

                {onStartNewSession && (
                    <button
                        type="button"
                        onClick={onStartNewSession}
                        className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-lg shadow-md transition-colors"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Start New Session</span>
                    </button>
                )}
            </div>
        </div>
    );
}
