"use client";

import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Calculator, ShieldCheck, Sparkles, Send } from "lucide-react";

export interface AptitudeStructuredPayload {
  selectedOption?: string;
  numericValue?: number;
}

interface AptitudeAnswerInputProps {
  questionId: string;
  format: "mcq" | "numeric";
  options?: string[] | null;
  tolerance?: number | null;
  verification?: "deterministic" | "model_asserted" | null;
  timePerQuestionSeconds?: number;
  isSubmitting?: boolean;
  onSubmit: (answerText: string, structured: AptitudeStructuredPayload, elapsedMs: number) => void;
}

function formatSeconds(totalSec: number): string {
  const abs = Math.max(0, Math.abs(Math.floor(totalSec)));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function AptitudeAnswerInput({
  questionId,
  format,
  options,
  tolerance,
  verification,
  timePerQuestionSeconds = 180,
  isSubmitting = false,
  onSubmit,
}: AptitudeAnswerInputProps) {
  const [selectedOption, setSelectedOption] = useState<string>("");
  const [numericText, setNumericText] = useState<string>("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const startedAtRef = useRef<number>(0);

  useEffect(() => {
    startedAtRef.current = Date.now();
    const id = window.setInterval(() => {
      if (startedAtRef.current > 0) {
        setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [questionId]);

  const remaining = timePerQuestionSeconds - elapsedSec;
  const overLimit = remaining < 0;
  const disabled = isSubmitting;

  const handleConfirm = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (disabled) return;

    const elapsedMs = startedAtRef.current > 0 ? Math.max(0, Date.now() - startedAtRef.current) : 0;

    if (format === "mcq") {
      const chosen = selectedOption.trim();
      if (!chosen) {
        setInputError("Select one option before submitting.");
        return;
      }
      setInputError(null);
      onSubmit(chosen, { selectedOption: chosen }, elapsedMs);
      return;
    }

    const cleaned = numericText.trim().replace(/,/g, "");
    if (!cleaned || !Number.isFinite(Number(cleaned))) {
      setInputError("Enter a valid integer or decimal number.");
      return;
    }
    const parsed = Number(cleaned);
    setInputError(null);
    onSubmit(cleaned, { numericValue: parsed }, elapsedMs);
  };

  return (
    <form onSubmit={handleConfirm} className="space-y-3">
      {/* Verification provenance & soft countdown strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          {verification === "model_asserted" ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 font-medium">
              <Sparkles className="w-3 h-3" />
              AI-assisted verification
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-medium">
              <ShieldCheck className="w-3 h-3" />
              Solver-verified item
            </span>
          )}
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-mono ${
            overLimit
              ? "bg-amber-500/15 border border-amber-500/30 text-amber-300"
              : "bg-slate-800 border border-slate-700 text-slate-300"
          }`}
        >
          <Clock className="w-3 h-3" />
          {overLimit
            ? `Over target (+${formatSeconds(-remaining)}) — still accepted`
            : `Target time left: ${formatSeconds(remaining)}`}
        </span>
      </div>

      {/* MCQ or Numeric input control */}
      {format === "mcq" && Array.isArray(options) && options.length > 0 ? (
        <div role="radiogroup" aria-label="Answer options" className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {options.map((opt, idx) => {
            const label = String.fromCharCode(65 + idx);
            const active = selectedOption === opt;
            return (
              <button
                key={`${questionId}-opt-${idx}`}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => {
                  setSelectedOption(opt);
                  setInputError(null);
                }}
                className={`text-left p-3 rounded-xl border transition-all flex items-start gap-2.5 ${
                  active
                    ? "bg-indigo-600/20 border-indigo-400 text-white ring-1 ring-indigo-500/40"
                    : "bg-slate-900/70 border-slate-800 hover:border-slate-700 text-slate-200"
                } ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
              >
                <span
                  className={`w-6 h-6 rounded-md text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                    active ? "bg-indigo-500 text-white" : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {label}
                </span>
                <span className="text-sm leading-snug break-words flex-1">{opt}</span>
                {active && <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="p-3 bg-slate-900/70 border border-slate-800 rounded-xl space-y-2">
          <label
            htmlFor={`apt-num-${questionId}`}
            className="text-xs font-semibold text-slate-300 flex items-center gap-1.5"
          >
            <Calculator className="w-3.5 h-3.5 text-amber-400" />
            Numeric Answer ({tolerance && tolerance > 0 ? `tolerance ±${tolerance}` : "exact integer"})
          </label>
          <input
            id={`apt-num-${questionId}`}
            type="text"
            inputMode="decimal"
            disabled={disabled}
            value={numericText}
            onChange={(e) => {
              setNumericText(e.target.value);
              setInputError(null);
            }}
            placeholder="e.g. 24 or 12.5"
            className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
          />
        </div>
      )}

      {inputError && <p className="text-xs text-rose-400">{inputError}</p>}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={disabled || (format === "mcq" ? !selectedOption : !numericText.trim())}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all shadow-md ${
            !disabled && (format === "mcq" ? Boolean(selectedOption) : Boolean(numericText.trim()))
              ? "bg-indigo-600 hover:bg-indigo-500 text-white"
              : "bg-slate-800 text-slate-500 cursor-not-allowed"
          }`}
        >
          <Send className="w-4 h-4" />
          <span>{isSubmitting ? "Checking Answer..." : "Submit Answer"}</span>
        </button>
      </div>
    </form>
  );
}
