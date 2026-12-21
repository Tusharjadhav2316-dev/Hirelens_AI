import React from "react";
import { TrendingUp, Sparkles } from "lucide-react";
import ScoreRing from "@/components/common/ScoreRing";
import { InterviewTrainerSession } from "@/types/agent";

interface YourProgressCardProps {
  sessions: InterviewTrainerSession[];
}

export default function YourProgressCard({ sessions }: YourProgressCardProps) {
  // Only use measured data from persisted session reports. Never invent scores.
  const completedSessions = sessions.filter(
    (s) => s.status === "completed" && Boolean(s.final_report)
  );
  const scoredSessions = completedSessions.filter(
    (s) => typeof (s.final_report?.overall_score || s.final_report?.score) === "number"
  );

  const averageScore =
    scoredSessions.length > 0
      ? Math.round(
          scoredSessions.reduce(
            (acc, s) => acc + (s.final_report?.overall_score || s.final_report?.score || 0),
            0
          ) / scoredSessions.length
        )
      : null;

  const latestReport = completedSessions[0]?.final_report as
    | Record<string, unknown>
    | undefined;
  const readinessByCategory = (latestReport?.readiness_by_category || {}) as Record<
    string,
    string
  >;
  const readinessEntries = Object.entries(readinessByCategory);
  const aptitudeSummary = latestReport?.aptitude_summary as
    | { accuracy_pct?: number; correct_count?: number; total_answered?: number }
    | undefined;

  const getReadinessStyle = (level: string) => {
    const normalized = (level || "").toLowerCase();
    if (normalized.includes("strong")) {
      return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800";
    }
    if (normalized.includes("moderate") || normalized.includes("adequate")) {
      return "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800";
    }
    if (normalized.includes("needs improvement") || normalized.includes("weak")) {
      return "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800";
    }
    return "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
  };

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-5">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-purple-500" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">
            Your Progress
          </h2>
        </div>
        <span className="text-xs text-slate-400">
          {averageScore !== null ? "Measured Reports" : "Completed Sessions"}
        </span>
      </div>

      {completedSessions.length === 0 ? (
        <div className="py-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            No completed sessions yet
          </p>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Finish an interview session to see measured readiness from your report here.
          </p>
        </div>
      ) : averageScore !== null ? (
        <div className="flex flex-col sm:flex-row items-center gap-6 justify-around py-1">
          <div className="flex flex-col items-center">
            <ScoreRing
              score={averageScore}
              size="lg"
              showPercent={true}
              label={
                averageScore >= 80
                  ? "Excellent Match"
                  : averageScore >= 60
                  ? "Good Progress"
                  : "Starting Out"
              }
            />
          </div>
          <div className="w-full sm:flex-1 space-y-3">
            {readinessEntries.map(([category, level]) => (
              <div
                key={category}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-semibold text-slate-700 dark:text-slate-300 capitalize">
                  {category}
                </span>
                <span
                  className={`px-2 py-0.5 text-[11px] font-semibold border rounded-full ${getReadinessStyle(level)}`}
                >
                  {level}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Completed Sessions</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white">
                {completedSessions.length}
              </p>
            </div>
            {aptitudeSummary && typeof aptitudeSummary.accuracy_pct === "number" && (
              <div className="text-right">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Aptitude Accuracy (measured)
                </p>
                <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  {aptitudeSummary.accuracy_pct}% ({aptitudeSummary.correct_count ?? 0}/
                  {aptitudeSummary.total_answered ?? 0})
                </p>
              </div>
            )}
          </div>

          {readinessEntries.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Latest Report — Readiness by Competency Area
              </p>
              <div className="space-y-1.5">
                {readinessEntries.map(([category, level]) => (
                  <div
                    key={category}
                    className="flex items-center justify-between gap-2 text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-950/40 border border-slate-200/70 dark:border-slate-800"
                  >
                    <span className="font-semibold text-slate-700 dark:text-slate-300 capitalize">
                      {category}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold border rounded-full ${getReadinessStyle(level)}`}
                    >
                      {level}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="p-3 rounded-xl bg-purple-50/60 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/50 flex items-start gap-2.5 text-xs text-purple-900 dark:text-purple-300">
        <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Progress is built only from your completed session reports. Missing data stays
          unavailable until a session is finished.
        </p>
      </div>
    </div>
  );
}
