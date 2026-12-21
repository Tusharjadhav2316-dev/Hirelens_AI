import json
from abc import ABC, abstractmethod
from typing import Dict, Any, List, Tuple, Optional, Callable

from tools.openrouter_client import call_openrouter_api

from schemas.role_intelligence import RoleIntelligence
from schemas.trainer_session import InterviewMode, PlannedQuestion, InterviewTrainerSession
from schemas.interview_contracts import InterviewPlanRequest, InterviewEvaluateRequest
from schemas.answer_evaluation import AnswerEvaluation, BAND_LEGEND, EvaluationDimension
from crew.interview_validators import validate_evaluation_evidence


def delimit_untrusted(label: str, text: Optional[str], max_chars: int = 3000) -> str:
    """Wrap untrusted user/candidate input inside explicit delimiter blocks."""
    cleaned = (text or "").strip()[:max_chars]
    safe = cleaned.replace("<<<", "[").replace(">>>", "]")
    if not safe:
        return f"<<<{label}:EMPTY>>>"
    return f"<<<{label}>>>\n{safe}\n<<<END_{label}>>>"


def clean_json_payload(raw: str) -> Any:
    text = (raw or "").strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Models sometimes wrap JSON in prose or code fences; extract first JSON object/array.
        starts = [i for i in (text.find("{"), text.find("[")) if i >= 0]
        if not starts:
            raise
        start = min(starts)
        opener = text[start]
        closer = "}" if opener == "{" else "]"
        end = text.rfind(closer)
        if end <= start:
            raise
        return json.loads(text[start : end + 1])


def compute_difficulty_ramp(
    base_difficulty: str,
    count: int,
) -> List[str]:
    """Generate a smooth difficulty ramp tailored to total count with at most one step up."""
    if count <= 0:
        return []
    if base_difficulty == "advanced":
        return ["advanced"] * count
    if base_difficulty == "beginner":
        if count <= 2:
            return ["beginner"] * count
        ramp_idx = max(1, (count * 2) // 3)
        return ["beginner"] * ramp_idx + ["intermediate"] * (count - ramp_idx)
    # intermediate default: mostly intermediate with optional advanced final push
    if count <= 3:
        return ["intermediate"] * count
    step_start = max(2, count - max(1, count // 3))
    return ["intermediate"] * step_start + ["advanced"] * (count - step_start)


def parse_and_validate_evaluation_json(
    raw_text: str,
    req: InterviewEvaluateRequest,
    expected_dimensions: Tuple[str, ...],
    star_applicable: Optional[bool],
) -> Tuple[Optional[AnswerEvaluation], List[str]]:
    """Parse model JSON, validate against AnswerEvaluation and answer-grounding rules."""
    try:
        parsed = clean_json_payload(raw_text)
    except Exception as e:
        return None, [f"Invalid JSON: {str(e)}"]

    if not isinstance(parsed, dict):
        return None, ["Evaluation response must be a JSON object."]

    for forbidden in ("score", "numeric_score", "overall_score", "passed", "failed", "hired", "rejected", "hire_probability"):
        parsed.pop(forbidden, None)

    raw_dims = parsed.get("dimensions")
    if not isinstance(raw_dims, list):
        return None, ["Missing 'dimensions' array."]

    expected_set = set(expected_dimensions)
    dims_by_name: Dict[str, EvaluationDimension] = {}
    extra_dims: List[EvaluationDimension] = []
    for item in raw_dims:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip().lower()
        if req.interview_mode == "custom" and name not in expected_set and f"topic:{name}" in expected_set:
            name = f"topic:{name}"
        band = str(item.get("band") or "adequate").strip().lower()
        evidence = str(item.get("evidence") or "").strip()
        if band not in BAND_LEGEND:
            band = "adequate"
        if name and evidence:
            ev_dim = EvaluationDimension(name=name, band=band, evidence=evidence[:600])
            if name in expected_set:
                dims_by_name[name] = ev_dim
            else:
                extra_dims.append(ev_dim)

    # If the model assessed core rubric dimensions (>= 2) and omitted an unapplicable one
    # (e.g. trade_offs on a pure concept question or another Custom topic on a single-topic prompt),
    # record it explicitly as 'not_assessed' rather than failing the user's turn.
    if not extra_dims and len(dims_by_name) >= 2 and len(dims_by_name) < len(expected_dimensions):
        for exp_name in expected_dimensions:
            if exp_name not in dims_by_name:
                dims_by_name[exp_name] = EvaluationDimension(
                    name=exp_name,
                    band="not_assessed",
                    evidence="Not directly tested in this question.",
                )

    dims: List[EvaluationDimension] = [dims_by_name[d] for d in expected_dimensions if d in dims_by_name] + extra_dims

    try:
        evaluation = AnswerEvaluation(
            question_id=req.question_id,
            mode=req.interview_mode,
            dimensions=dims,
            strengths=[str(s).strip() for s in (parsed.get("strengths") or []) if str(s).strip()][:8],
            improvements=[str(i).strip() for i in (parsed.get("improvements") or []) if str(i).strip()][:8],
            suggested_direction=str(parsed.get("suggested_direction") or parsed.get("suggested_answer_direction") or "").strip()[:1000],
            follow_up_recommended=bool(parsed.get("follow_up_recommended", False)),
            follow_up_reason=str(parsed.get("follow_up_reason") or "").strip()[:400] or None,
            star_applicable=star_applicable,
            evaluator_version="day10-v1",
            raw_feedback=parsed,
        )
    except Exception as e:
        return None, [f"Schema validation error: {str(e)}"]

    val_errors = validate_evaluation_evidence(
        evaluation,
        answer_text=req.answer_text,
        expected_mode=req.interview_mode,
        star_applicable=star_applicable,
        expected_custom_dimensions=expected_dimensions if req.interview_mode == "custom" else None,
    )
    if val_errors:
        return None, val_errors
    return evaluation, []


class ModeStrategy(ABC):
    """Strategy interface implemented per InterviewMode."""

    mode: InterviewMode

    @abstractmethod
    def plan(
        self,
        req: InterviewPlanRequest,
        role_intel: RoleIntelligence,
    ) -> Tuple[List[PlannedQuestion], List[str], Dict[str, Any]]:
        """Return (question_plan, plan_notes, answer_keys) or raise ValueError('PLANNING_FAILED: ...')."""

    @abstractmethod
    def evaluate(
        self,
        req: InterviewEvaluateRequest,
    ) -> AnswerEvaluation:
        """Evaluate active answer cleanly or raise ValueError('EVALUATION_FAILED: ...')."""

    @abstractmethod
    def report_sections(
        self,
        session: InterviewTrainerSession,
    ) -> List[str]:
        """Return ordered qualitative report section identifiers for this mode."""


def run_validated_llm_call(
    system_prompt: str,
    user_prompt: str,
    parse_and_validate: Callable[[str], Tuple[Any, List[str]]],
    llm_caller: Optional[Callable[[str, str], Optional[str]]] = None,
) -> Tuple[Any, List[str]]:
    """
    Execute an LLM JSON call with at most ONE targeted retry embedding validator errors.
    Returns (validated_result_or_None, last_errors).
    """
    caller = llm_caller or call_openrouter_api
    raw = caller(system_prompt, user_prompt)
    if not raw:
        return None, ["LLM provider returned empty response or is unavailable."]

    result, errors = parse_and_validate(raw)
    if result is not None and not errors:
        return result, []

    retry_prompt = (
        f"{user_prompt}\n\n"
        "CORRECTION REQUIRED: Your previous JSON response failed validation for these exact reasons:\n"
        + "\n".join(f"- {err}" for err in errors)
        + "\nReturn strictly corrected JSON fixing all listed issues."
    )
    raw_retry = caller(system_prompt, retry_prompt)
    if not raw_retry:
        return None, errors + ["Retry failed: LLM provider returned empty response."]

    return parse_and_validate(raw_retry)
