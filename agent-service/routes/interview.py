import json
from typing import Dict, Any, List
from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError

from auth import verify_internal_jwt
from schemas.role_intelligence import RoleIntelligence
from schemas.trainer_session import PlannedQuestion
from schemas.interview_contracts import (
    InterviewPlanRequest,
    InterviewPlanResponse,
    InterviewEvaluateRequest,
    InterviewFollowUpRequest,
    InterviewFollowUpResponse,
    InterviewReportRequest,
    EvaluationDimension,
    AnswerEvaluation,
)
from schemas.trainer_report import TrainerReport
from crew.interview_strategies import get_strategy
from crew.interview_strategies.company_specific import company_mode_enabled, is_valid_company_name
from crew.interview_strategies.custom import build_custom_topics
from crew.interview_manager import generate_validated_follow_up
from crew.interview_report import build_report
from crew.interview_validators import is_answer_too_short
from tools.interview_tools import analyze_role, prepare_interview_questions, evaluate_interview_answer

router = APIRouter(prefix="/interview", tags=["interview"])

_MODE_TO_TOOL_TYPE: Dict[str, str] = {
    "technical": "technical",
    "hr_behavioral": "behavioral",
    "aptitude": "mixed",
    "company_specific": "mixed",
    "custom": "mixed",
}


def _infer_band(text: str) -> str:
    lower = (text or "").lower()
    if any(k in lower for k in ["weak", "unclear", "lacks", "missing", "vague", "brief", "insufficient", "no metric"]):
        return "weak"
    if any(k in lower for k in ["strong", "excellent", "deep", "clear", "solid", "concrete", "structured", "accurate"]):
        return "strong"
    return "adequate"


def _clean_json_load(raw: Any) -> Any:
    if isinstance(raw, (dict, list)):
        return raw
    return json.loads(str(raw))


@router.post("/plan", response_model=InterviewPlanResponse)
def plan_interview_endpoint(
    req: InterviewPlanRequest,
    _uid: str = Depends(verify_internal_jwt),
):
    """
    Server-side interview planner.
    Dispatches through ModeStrategy registry for Technical and HR/Behavioral (Day 10),
    falling back to Day 9 minimal planner for modes arriving on Days 11-12 or when toggled off.
    """
    if req.interview_mode == "company_specific":
        if not company_mode_enabled():
            raise HTTPException(
                status_code=503,
                detail="PLANNING_FAILED: Company-specific mode is currently disabled (coming soon).",
            )
        ok_co, co_err = is_valid_company_name(req.company_name)
        if not ok_co:
            raise HTTPException(status_code=400, detail=f"INVALID_CONFIG: {co_err}")

    if req.interview_mode == "custom" and not build_custom_topics(req):
        raise HTTPException(
            status_code=400,
            detail="INVALID_CONFIG: Custom mode requires at least 1 focus topic or a job description.",
        )

    resume_summary = req.candidate_context.summary_text if req.candidate_context else ""
    jd_context = req.job_description or ""
    if req.focus_topics:
        topics_line = "Focus topics: " + ", ".join(req.focus_topics)
        jd_context = f"{jd_context}\n{topics_line}".strip() if jd_context else topics_line
    if req.company_name:
        company_line = f"Target Company: {req.company_name}"
        jd_context = f"{company_line}\n{jd_context}".strip() if jd_context else company_line

    try:
        raw_role = analyze_role._run(
            target_role=req.target_role,
            job_description=jd_context or None,
            resume_text=resume_summary or None,
        )
        role_intel = RoleIntelligence.model_validate(_clean_json_load(raw_role))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"PLANNING_FAILED: Role analysis failed ({str(e)})")

    strategy = get_strategy(req.interview_mode)
    if strategy is not None:
        try:
            planned, plan_notes, answer_keys = strategy.plan(req, role_intel)
            return InterviewPlanResponse(
                role_intelligence=role_intel,
                question_plan=planned,
                answer_keys=answer_keys,
                plan_notes=plan_notes,
            )
        except Exception as e:
            raise HTTPException(status_code=502, detail=str(e) if "PLANNING_FAILED" in str(e) else f"PLANNING_FAILED: {str(e)}")

    # Minimal fallback for Aptitude / Company / Custom until Days 11-12 or rollback
    tool_type = _MODE_TO_TOOL_TYPE.get(req.interview_mode, "mixed")
    try:
        raw_q = prepare_interview_questions._run(
            role=req.target_role,
            count=req.planned_question_count,
            resume_text=resume_summary or None,
            job_description=jd_context or None,
            interview_type=tool_type,
            difficulty=req.difficulty,
        )
        parsed_q = _clean_json_load(raw_q)
        raw_list = parsed_q.get("questions", []) if isinstance(parsed_q, dict) else parsed_q
        if not isinstance(raw_list, list) or len(raw_list) == 0:
            raise ValueError("Empty question list from planner")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"PLANNING_FAILED: Question generation failed ({str(e)})")

    source_basis = (
        "job_description"
        if (req.job_description and len(req.job_description.strip()) > 20)
        else ("resume_project" if (req.candidate_context and req.candidate_context.source == "resume") else "role_intelligence")
    )

    plan_notes: List[str] = []
    if not req.candidate_context or req.candidate_context.source == "none":
        plan_notes.append("No resume provided — questions are role-based.")

    planned: List[PlannedQuestion] = []
    for idx in range(req.planned_question_count):
        item = raw_list[idx] if idx < len(raw_list) else None
        if not isinstance(item, dict) or not str(item.get("question") or "").strip():
            focus_hint = req.focus_topics[idx % len(req.focus_topics)] if req.focus_topics else req.target_role
            q_text = f"Explain how you approach {focus_hint} decisions and trade-offs as a {req.target_role} (Scenario {idx + 1})."
            q_cat = str(focus_hint)
        else:
            q_text = str(item.get("question")).strip()
            q_cat = str(item.get("category") or req.interview_mode.replace("_", " ").title()).strip()

        raw_diff = str((item or {}).get("difficulty") or req.difficulty).lower()
        mapped_diff = (
            "beginner"
            if raw_diff in {"easy", "beginner"}
            else "advanced"
            if raw_diff in {"hard", "advanced"}
            else "intermediate"
        )
        planned.append(
            PlannedQuestion(
                id=f"q_{idx + 1}",
                question=q_text,
                category=q_cat or "General",
                difficulty=mapped_diff,
                format="open_ended",
                provenance="generated_practice",
                source_basis=source_basis,
                competency=q_cat or None,
            )
        )

    if len(raw_list) < req.planned_question_count:
        plan_notes.append(f"Planner supplemented {req.planned_question_count - len(raw_list)} slot(s) to match requested count.")

    try:
        return InterviewPlanResponse(
            role_intelligence=role_intel,
            question_plan=planned,
            answer_keys={},
            plan_notes=plan_notes,
        )
    except ValidationError as e:
        raise HTTPException(status_code=502, detail=f"PLANNING_FAILED: Invalid plan schema ({str(e)})")


@router.post("/evaluate", response_model=AnswerEvaluation)
def evaluate_answer_endpoint(
    req: InterviewEvaluateRequest,
    _uid: str = Depends(verify_internal_jwt),
):
    """
    Evaluate a single active answer cleanly without trusting client session snapshots.
    Rejects answers under 8 words with HTTP 400 INVALID_ANSWER before calling any model.
    """
    if is_answer_too_short(req.answer_text):
        raise HTTPException(
            status_code=400,
            detail="INVALID_ANSWER: Answer is too brief (fewer than 8 words). Please provide a fuller response.",
        )

    strategy = get_strategy(req.interview_mode)
    if strategy is not None:
        try:
            return strategy.evaluate(req)
        except Exception as e:
            raise HTTPException(status_code=502, detail=str(e) if "EVALUATION_FAILED" in str(e) else f"EVALUATION_FAILED: {str(e)}")

    resume_summary = req.candidate_context.summary_text if req.candidate_context else None
    try:
        raw_eval = evaluate_interview_answer._run(
            question=req.question,
            answer=req.answer_text,
            resume_text=resume_summary,
            mode=req.interview_mode,
            job_description=req.job_description,
            candidate_context=req.candidate_context.model_dump() if req.candidate_context else None,
        )
        parsed = _clean_json_load(raw_eval)
        if not isinstance(parsed, dict):
            parsed = {"raw_feedback": str(raw_eval)}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"EVALUATION_FAILED: {str(e)}")

    for bad_key in ["score", "numeric_score", "overall_score", "passed", "failed", "hired", "rejected", "hire_probability"]:
        parsed.pop(bad_key, None)

    excerpt = req.answer_text.strip()[:120]
    dimensions: List[EvaluationDimension] = []
    for field_name, label in [
        ("clarity", "clarity"),
        ("structure", "structure"),
        ("specificity", "specificity"),
        ("technical_depth", "technical_depth"),
    ]:
        val = parsed.get(field_name)
        if isinstance(val, str) and val.strip():
            dimensions.append(
                EvaluationDimension(
                    name=label,
                    band=_infer_band(val),
                    evidence=f"Observed in response ('{excerpt}'): {val.strip()[:160]}",
                )
            )

    if not dimensions:
        dimensions.append(
            EvaluationDimension(
                name="relevance",
                band="adequate",
                evidence=f"Candidate responded: '{excerpt}'",
            )
        )

    strengths = [str(s) for s in (parsed.get("strengths") or []) if str(s).strip()]
    improvements = [str(i) for i in (parsed.get("improvements") or []) if str(i).strip()]
    suggested_direction = str(parsed.get("suggested_answer_direction") or "").strip()

    return AnswerEvaluation(
        question_id=req.question_id,
        mode=req.interview_mode,
        dimensions=dimensions,
        strengths=strengths,
        improvements=improvements,
        suggested_direction=suggested_direction,
        follow_up_recommended=False,
        evaluator_version="day9-v1",
        raw_feedback=parsed,
    )


@router.post("/follow-up", response_model=InterviewFollowUpResponse)
def generate_followup_endpoint(
    req: InterviewFollowUpRequest,
    _uid: str = Depends(verify_internal_jwt),
):
    """Generate a single bounded, grounded, non-duplicate adaptive follow-up question."""
    if req.interview_mode == "aptitude":
        raise HTTPException(
            status_code=400,
            detail="FOLLOWUP_NOT_APPLICABLE: Aptitude mode does not support open follow-ups.",
        )
    try:
        return generate_validated_follow_up(req)
    except Exception as e:
        raise HTTPException(
            status_code=502,
            detail=str(e) if "FOLLOWUP_FAILED" in str(e) else f"FOLLOWUP_FAILED: {str(e)}",
        )


@router.post("/report", response_model=TrainerReport)
def generate_report_endpoint(
    req: InterviewReportRequest,
    _uid: str = Depends(verify_internal_jwt),
):
    """Build measured TrainerReport strictly from persisted session records."""
    try:
        return build_report(req.session, include_narrative=req.include_narrative)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"REPORT_FAILED: {str(e)}")
