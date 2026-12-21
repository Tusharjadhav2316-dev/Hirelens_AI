import os
import re
import json
import datetime
from typing import Dict, Any, List, Optional, Set, Callable

from schemas.trainer_report import (
    TrainerReport,
    TrainerReportStatus,
    DimensionCountRow,
    EvidenceStatement,
    DeliveryReportSection,
    VisualReportSection,
    QuestionReviewItem,
)
from schemas.answer_evaluation import BAND_LEGEND
from tools.openrouter_client import call_openrouter_api


def report_v2_enabled() -> bool:
    return os.environ.get("INTERVIEW_REPORT_V2_ENABLED", "true").lower() != "false"


def _normalize_band_summary(strong: int, adequate: int, weak: int) -> str:
    """Map observed dimension band counts to qualitative readiness label (zero numeric scores)."""
    total = strong + adequate + weak
    if total == 0:
        return "Not Assessed"
    if strong > weak and strong >= adequate:
        return "Strong"
    if weak > strong and weak >= adequate:
        return "Needs Improvement"
    return "Moderate"


def _extract_numeric_tokens(text: str) -> Set[str]:
    return set(re.findall(r"\b\d+(?:\.\d+)?\b", text or ""))


def validate_narrative_numbers(narrative: str, allowed_numbers: Set[str]) -> Optional[str]:
    """
    Ensure optional narrative contains NO numeric tokens absent from verified report facts.
    Returns error message if any ungrounded number is found, else None.
    """
    found = _extract_numeric_tokens(narrative)
    unexpected = sorted(n for n in found if n not in allowed_numbers)
    if unexpected:
        return f"Narrative introduced ungrounded number(s): {', '.join(unexpected)}"
    return None


def _collect_allowed_numbers(report: TrainerReport) -> Set[str]:
    nums: Set[str] = {
        str(report.questions_asked),
        str(report.planned_question_count),
        str(report.follow_ups_used),
        str(len(report.missing_evaluations)),
    }
    for row in report.dimension_counts:
        nums.update([str(row.strong), str(row.adequate), str(row.weak), str(row.not_assessed)])
    if report.delivery:
        nums.update([
            str(report.delivery.answers_measured),
            str(report.delivery.total_answers),
            str(report.delivery.total_fillers),
            str(report.delivery.total_long_pauses),
        ])
        if report.delivery.avg_words_per_minute is not None:
            wpm = report.delivery.avg_words_per_minute
            nums.add(str(wpm))
            nums.add(str(int(round(wpm))))
            nums.add(f"{wpm:.1f}")
    if report.visual:
        nums.update([str(report.visual.answers_measured), str(report.visual.total_out_of_frame_events)])
        if report.visual.avg_face_detected_ratio is not None:
            pct = int(round(report.visual.avg_face_detected_ratio * 100))
            nums.add(str(pct))
            nums.add(str(report.visual.avg_face_detected_ratio))
    if report.aptitude_summary:
        for k in ("correct_count", "total_answered", "accuracy_pct", "avg_time_ms", "within_time_count"):
            if k in report.aptitude_summary and report.aptitude_summary[k] is not None:
                nums.add(str(report.aptitude_summary[k]))
    return nums


def build_report(
    session_dict: Dict[str, Any],
    include_narrative: bool = False,
    llm_caller: Optional[Callable[[str, str], Optional[str]]] = None,
) -> TrainerReport:
    """
    Deterministically construct a TrainerReport strictly from persisted session data,
    stored evaluations/aptitude_results, and verified speech/visual signals.
    Zero hardcoded scores, zero unmeasured filler/WPM defaults.
    """
    now_iso = str(session_dict.get("completed_at") or datetime.datetime.now(datetime.timezone.utc).isoformat())
    session_id = str(session_dict.get("session_id") or "unknown")
    target_role = str(session_dict.get("target_role") or "Target Role")
    interview_type = str(session_dict.get("interview_type") or "mixed")
    interview_mode = session_dict.get("interview_mode")
    training_mode = "realistic_mock" if session_dict.get("training_mode") == "realistic_mock" else "coaching"

    questions_asked = list(session_dict.get("questions_asked") or [])
    answers_given = list(session_dict.get("answers_given") or [])
    planned_count = int(session_dict.get("planned_question_count") or len(questions_asked) or 0)
    follow_ups_used = int(
        session_dict.get("follow_ups_used")
        if session_dict.get("follow_ups_used") is not None
        else sum(1 for q in questions_asked if q.get("kind") == "follow_up" or "_followup" in str(q.get("id", "")))
    )

    # Rollback switch -> unavailable report with truthful per-question note, never hardcoded numbers
    if not report_v2_enabled():
        return TrainerReport(
            session_id=session_id,
            target_role=target_role,
            interview_type=interview_type,
            interview_mode=interview_mode,
            training_mode=training_mode,
            report_status="unavailable",
            status_reason="Structured reporting temporarily disabled via configuration flag.",
            questions_asked=len([a for a in answers_given if "_followup" not in str(a.get("question_id", ""))]),
            planned_question_count=planned_count,
            follow_ups_used=follow_ups_used,
            priority_topics=list(session_dict.get("focus_topics") or []),
            band_legend=dict(BAND_LEGEND),
            note="Detailed report generation is temporarily disabled. Recorded answers remain safely persisted.",
            completed_at=now_iso,
        )

    ans_by_qid: Dict[str, Dict[str, Any]] = {
        str(a.get("question_id")): a for a in answers_given if isinstance(a, dict) and a.get("question_id")
    }
    q_by_qid: Dict[str, Dict[str, Any]] = {
        str(q.get("id")): q for q in questions_asked if isinstance(q, dict) and q.get("id")
    }

    # Check missing evaluations across presented base/follow-up questions and answers
    missing_evaluations: List[str] = []
    evaluated_answers: List[Dict[str, Any]] = []
    graded_aptitude: List[Dict[str, Any]] = []

    for q in questions_asked:
        qid = str(q.get("id") or "")
        ans = ans_by_qid.get(qid)
        if not ans:
            missing_evaluations.append(f"{qid} (unanswered)")
            continue
        has_eval = isinstance(ans.get("evaluation"), dict)
        has_apt = isinstance(ans.get("aptitude_result"), dict)
        if not has_eval and not has_apt:
            missing_evaluations.append(f"{qid} (evaluation unavailable)")
        if has_eval:
            evaluated_answers.append(ans)
        if has_apt:
            graded_aptitude.append(ans)

    base_answered = len(
        [
            a
            for a in answers_given
            if "_followup" not in str(a.get("question_id", ""))
            and (a.get("evaluation") or a.get("aptitude_result") or a.get("feedback"))
        ]
    )

    total_evaluated = len(evaluated_answers) + len(graded_aptitude)
    raw_status = str(session_dict.get("status") or "in_progress")

    if total_evaluated < 1:
        report_status: TrainerReportStatus = "unavailable"
        status_reason = "No evaluated answers recorded yet for this session."
    elif raw_status in {"abandoned", "paused"} or base_answered < planned_count or len(missing_evaluations) > 0:
        report_status = "partial"
        status_reason = (
            f"Completed {base_answered} of {planned_count} planned base questions"
            + (f" ({len(missing_evaluations)} missing/unanswered)." if missing_evaluations else ".")
        )
    else:
        report_status = "complete"
        status_reason = f"All {planned_count} planned base questions answered and evaluated."

    # 1. Dimension counts & readiness by category (strictly from persisted AnswerEvaluation)
    dim_buckets: Dict[str, Dict[str, int]] = {}
    cat_buckets: Dict[str, Dict[str, int]] = {}

    strength_evidence: List[EvidenceStatement] = []
    improvement_evidence: List[EvidenceStatement] = []
    seen_strengths: Dict[str, Set[str]] = {}
    seen_improvements: Dict[str, Set[str]] = {}

    focus_topic_perf: Dict[str, Dict[str, Any]] = {}
    requirement_coverage: List[Dict[str, Any]] = []

    for ans in evaluated_answers:
        qid = str(ans.get("question_id") or "")
        ev = ans.get("evaluation") or {}
        q_meta = q_by_qid.get(qid, {})
        q_cat = str(q_meta.get("category") or "General")

        if q_cat not in cat_buckets:
            cat_buckets[q_cat] = {"strong": 0, "adequate": 0, "weak": 0}

        for d in ev.get("dimensions") or []:
            if not isinstance(d, dict):
                continue
            d_name = str(d.get("name") or "").strip()
            band = str(d.get("band") or "not_assessed").strip()
            if band not in {"strong", "adequate", "weak", "not_assessed"}:
                band = "not_assessed"
            if d_name:
                if d_name not in dim_buckets:
                    dim_buckets[d_name] = {"strong": 0, "adequate": 0, "weak": 0, "not_assessed": 0}
                dim_buckets[d_name][band] += 1
                if band != "not_assessed":
                    cat_buckets[q_cat][band] += 1

                if d_name.startswith("topic:") and band != "not_assessed":
                    t_label = d_name[len("topic:") :]
                    bucket = focus_topic_perf.setdefault(t_label, {"bands": [], "count": 0})
                    bucket["bands"].append(band)
                    bucket["count"] += 1

                if d_name == "jd_requirement_coverage" and interview_mode == "company_specific":
                    requirement_coverage.append(
                        {
                            "question_id": qid,
                            "requirement": q_meta.get("competency") or q_cat,
                            "band": band,
                            "evidence": str(d.get("evidence") or ""),
                        }
                    )

        for s in ev.get("strengths") or []:
            s_clean = str(s).strip()
            if s_clean:
                seen_strengths.setdefault(s_clean, set()).add(qid)

        for imp in ev.get("improvements") or []:
            i_clean = str(imp).strip()
            if i_clean:
                seen_improvements.setdefault(i_clean, set()).add(qid)

    for text, qids in list(seen_strengths.items())[:8]:
        strength_evidence.append(EvidenceStatement(text=text, supporting_question_ids=sorted(qids)))
    for text, qids in list(seen_improvements.items())[:8]:
        improvement_evidence.append(EvidenceStatement(text=text, supporting_question_ids=sorted(qids)))

    strengths = [s.text for s in strength_evidence]
    improvement_areas = [i.text for i in improvement_evidence]

    dimension_counts = [
        DimensionCountRow(
            name=name,
            strong=counts["strong"],
            adequate=counts["adequate"],
            weak=counts["weak"],
            not_assessed=counts["not_assessed"],
        )
        for name, counts in dim_buckets.items()
    ]

    readiness_by_category: Dict[str, str] = {
        cat: _normalize_band_summary(b["strong"], b["adequate"], b["weak"])
        for cat, b in cat_buckets.items()
    }

    # 2. Aptitude objective aggregation (when aptitude_result present)
    aptitude_summary: Optional[Dict[str, Any]] = None
    if graded_aptitude:
        total_correct = 0
        total_time_ms = 0
        within_time_count = 0
        apt_cat_agg: Dict[str, Dict[str, int]] = {}
        item_review: List[Dict[str, Any]] = []

        for ans in graded_aptitude:
            r = ans["aptitude_result"]
            qid = str(r.get("question_id") or ans.get("question_id") or "")
            cat = str(r.get("category") or "quantitative")
            t_ms = int(r.get("time_taken_ms") or 0)
            is_corr = bool(r.get("correct"))
            if is_corr:
                total_correct += 1
            if r.get("within_time", True):
                within_time_count += 1
            total_time_ms += t_ms

            bucket = apt_cat_agg.setdefault(cat, {"correct": 0, "total": 0, "total_time_ms": 0})
            bucket["total"] += 1
            if is_corr:
                bucket["correct"] += 1
            bucket["total_time_ms"] += t_ms

            item_review.append(
                {
                    "question_id": qid,
                    "question": str(q_by_qid.get(qid, {}).get("question") or ""),
                    "category": cat,
                    "subtopic": str(r.get("subtopic") or ""),
                    "format": str(r.get("format") or "mcq"),
                    "correct": is_corr,
                    "selected": str(r.get("selected") or ""),
                    "correct_option": str(r.get("correct_option") or ""),
                    "explanation": str(r.get("explanation") or ""),
                    "time_taken_ms": t_ms,
                    "within_time": bool(r.get("within_time", True)),
                    "verification": str(r.get("verification") or "deterministic"),
                }
            )

        by_category_metrics: Dict[str, Any] = {}
        for cat, agg in apt_cat_agg.items():
            avg_ms = round(agg["total_time_ms"] / agg["total"]) if agg["total"] > 0 else 0
            pct = round((agg["correct"] / agg["total"]) * 100) if agg["total"] > 0 else 0
            by_category_metrics[cat] = {
                "correct": agg["correct"],
                "total": agg["total"],
                "accuracy_pct": pct,
                "avg_time_ms": avg_ms,
            }
            readiness_by_category[cat] = f"{agg['correct']}/{agg['total']} correct ({pct}%, avg {avg_ms / 1000:.1f}s)"
            if pct >= 70:
                msg = f"{cat}: {agg['correct']}/{agg['total']} accurate (avg {avg_ms / 1000:.1f}s)"
                strengths.append(msg)
                strength_evidence.append(EvidenceStatement(text=msg, supporting_question_ids=[r["question_id"] for r in item_review if r["category"] == cat]))
            else:
                msg = f"{cat}: {agg['correct']}/{agg['total']} correct — review verified solver explanations"
                improvement_areas.append(msg)
                improvement_evidence.append(EvidenceStatement(text=msg, supporting_question_ids=[r["question_id"] for r in item_review if r["category"] == cat]))

        total_ans_apt = len(graded_aptitude)
        aptitude_summary = {
            "correct_count": total_correct,
            "total_answered": total_ans_apt,
            "accuracy_pct": round((total_correct / total_ans_apt) * 100) if total_ans_apt > 0 else 0,
            "avg_time_ms": round(total_time_ms / total_ans_apt) if total_ans_apt > 0 else 0,
            "within_time_count": within_time_count,
            "by_category": by_category_metrics,
            "item_review": item_review,
        }

    # 3. Persisted Speech Delivery Signals (NEVER zero-filled if unmeasured)
    speech_rows = [
        ans.get("speech_signals")
        for ans in answers_given
        if isinstance(ans, dict) and isinstance(ans.get("speech_signals"), dict)
    ]
    delivery: Optional[DeliveryReportSection] = None
    if len(speech_rows) >= 1:
        wpm_vals = [float(s["words_per_minute"]) for s in speech_rows if isinstance(s.get("words_per_minute"), (int, float))]
        avg_wpm = round(sum(wpm_vals) / len(wpm_vals), 1) if wpm_vals else None
        total_fillers = sum(int(s.get("total_fillers") or 0) for s in speech_rows)
        total_pauses = sum(int(s.get("long_pause_count") or 0) for s in speech_rows)
        delivery = DeliveryReportSection(
            answers_measured=len(speech_rows),
            total_answers=max(len(answers_given), len(speech_rows)),
            avg_words_per_minute=avg_wpm,
            total_fillers=total_fillers,
            total_long_pauses=total_pauses,
        )

    # 4. Persisted Visual Framing Signals (ONLY if camera was enabled AND >= 1 measured row)
    camera_enabled = bool(session_dict.get("camera_enabled"))
    visual_rows = [
        ans.get("visual_signals")
        for ans in answers_given
        if isinstance(ans, dict)
        and isinstance(ans.get("visual_signals"), dict)
        and ans["visual_signals"].get("camera_enabled")
    ]
    visual: Optional[VisualReportSection] = None
    if camera_enabled and len(visual_rows) >= 1:
        ratios = [
            float(v["face_detected_ratio"])
            for v in visual_rows
            if isinstance(v.get("face_detected_ratio"), (int, float))
        ]
        avg_ratio = round(sum(ratios) / len(ratios), 3) if ratios else None
        out_events = sum(int(v.get("out_of_frame_events") or 0) for v in visual_rows)
        last_note = next((str(v.get("framing_note")) for v in reversed(visual_rows) if v.get("framing_note")), None)
        visual = VisualReportSection(
            camera_enabled=True,
            answers_measured=len(visual_rows),
            avg_face_detected_ratio=avg_ratio,
            total_out_of_frame_events=out_events,
            framing_note=last_note,
        )

    # 5. Deterministic next-practice suggestions from weakest observed dimensions/topics
    suggestions: List[str] = []
    weak_dims = sorted(
        dimension_counts,
        key=lambda row: (row.weak, -row.strong),
        reverse=True,
    )
    for row in weak_dims:
        if row.weak > 0:
            suggestions.append(
                f"Practice '{row.name.replace('_', ' ')}' ({row.weak} weak rating(s) recorded across session)."
            )
        elif row.strong == 0 and row.adequate > 0:
            suggestions.append(
                f"Strengthen '{row.name.replace('_', ' ')}' with more concrete examples to move from adequate to strong."
            )
    if missing_evaluations:
        suggestions.append(f"Complete the {len(missing_evaluations)} remaining/unevaluated prompt(s) for full session coverage.")

    # 6. Per-question review items
    question_review: List[QuestionReviewItem] = []
    for q in questions_asked:
        qid = str(q.get("id") or "")
        ans = ans_by_qid.get(qid)
        ev = (ans or {}).get("evaluation") if isinstance(ans, dict) else None
        apt = (ans or {}).get("aptitude_result") if isinstance(ans, dict) else None
        attempts_list = (ans or {}).get("attempts") if isinstance(ans, dict) else None
        retry_count = int((ans or {}).get("retry_count") or 0) if isinstance(ans, dict) else 0
        raw_ans = str((ans or {}).get("answer") or "") if isinstance(ans, dict) else ""
        excerpt = (raw_ans[:180] + "...") if len(raw_ans) > 180 else raw_ans
        dims_clean = [
            {"name": str(d.get("name")), "band": str(d.get("band")), "evidence": str(d.get("evidence") or "")}
            for d in ((ev or {}).get("dimensions") or [])
            if isinstance(d, dict) and d.get("name")
        ]
        q_kind: Any = "follow_up" if (q.get("kind") == "follow_up" or "_followup" in qid) else "base"
        question_review.append(
            QuestionReviewItem(
                question_id=qid,
                question=str(q.get("question") or ""),
                category=str(q.get("category") or "General"),
                kind=q_kind,
                parent_id=q.get("parent_id"),
                retry_count=retry_count,
                attempts_count=len(attempts_list) if isinstance(attempts_list, list) and attempts_list else (1 if ans else 0),
                answer_excerpt=excerpt,
                evaluation_present=bool(ev or apt),
                dimensions=dims_clean,
                aptitude_result=apt if isinstance(apt, dict) else None,
            )
        )

    provenance_notice = (
        "Questions are AI-generated practice questions, not actual company questions."
        if interview_mode == "company_specific"
        else None
    )

    report = TrainerReport(
        session_id=session_id,
        target_role=target_role,
        interview_type=interview_type,
        interview_mode=interview_mode,
        training_mode=training_mode,
        report_status=report_status,
        status_reason=status_reason,
        questions_asked=base_answered,
        planned_question_count=planned_count,
        follow_ups_used=follow_ups_used,
        missing_evaluations=missing_evaluations,
        dimension_counts=dimension_counts,
        readiness_by_category=readiness_by_category,
        strengths=strengths,
        improvement_areas=improvement_areas,
        strength_evidence=strength_evidence,
        improvement_evidence=improvement_evidence,
        priority_topics=list(session_dict.get("focus_topics") or []),
        next_practice_suggestions=suggestions[:5],
        delivery=delivery,
        visual=visual,
        aptitude_summary=aptitude_summary,
        provenance_notice=provenance_notice,
        requirement_coverage=requirement_coverage,
        focus_topic_performance=focus_topic_perf if focus_topic_perf else None,
        question_review=question_review,
        band_legend=dict(BAND_LEGEND),
        narrative=None,
        note=(
            provenance_notice
            or "Generated directly from persisted session records, evaluation bands, and measured delivery signals without arbitrary numeric readiness scores."
        ),
        completed_at=now_iso,
    )

    if include_narrative and total_evaluated > 0:
        allowed_nums = _collect_allowed_numbers(report)
        caller = llm_caller or call_openrouter_api
        facts_json = json.dumps(
            {
                "target_role": report.target_role,
                "report_status": report.report_status,
                "questions_asked": report.questions_asked,
                "planned_question_count": report.planned_question_count,
                "dimension_counts": [d.model_dump() for d in report.dimension_counts],
                "delivery": report.delivery.model_dump() if report.delivery else None,
            }
        )
        raw_narr = caller(
            "Summarize the exact verified counts below in 1-2 neutral sentences. Never invent any numbers, percentages, or hiring predictions.",
            f"VERIFIED_FACTS:\n{facts_json}",
        )
        if raw_narr:
            cand = str(raw_narr).strip()[:600]
            if not validate_narrative_numbers(cand, allowed_nums):
                report.narrative = cand

    return report
