import datetime
from typing import Dict, Set, Any
from schemas.trainer_session import (
    InterviewTrainerSession,
    SessionPhase,
    PlannedQuestion,
    InterviewMode,
)

# Canonical state transition table matching Sprint 12 04_Interview_Trainer_Architecture.md §9
TRANSITION_TABLE: Dict[SessionPhase, Set[SessionPhase]] = {
    "planning": {"ready", "awaiting_answer", "failed_recoverable", "abandoned"},
    "ready": {"awaiting_answer", "paused", "abandoned"},
    "awaiting_answer": {"evaluating", "paused", "reporting", "abandoned"},
    "evaluating": {"awaiting_answer", "awaiting_followup", "reporting", "failed_recoverable"},
    "awaiting_followup": {"evaluating", "paused", "reporting", "abandoned"},
    "reporting": {"completed", "failed_recoverable"},
    "failed_recoverable": {"planning", "awaiting_answer", "evaluating", "reporting", "abandoned"},
    "paused": {"awaiting_answer", "awaiting_followup", "reporting", "abandoned"},
    "completed": set(),
    "abandoned": set(),
}

_LEGACY_TYPE_TO_MODE: Dict[str, InterviewMode] = {
    "technical": "technical",
    "behavioral": "hr_behavioral",
    "hr": "hr_behavioral",
    "mixed": "custom",
    "role_specific": "custom",
}


def can_transition(current_phase: SessionPhase, next_phase: SessionPhase) -> bool:
    """Return True iff next_phase is reachable from current_phase under doc 04 §9 rules."""
    allowed = TRANSITION_TABLE.get(current_phase, set())
    return next_phase in allowed


def transition_phase(
    session: InterviewTrainerSession,
    next_phase: SessionPhase,
) -> InterviewTrainerSession:
    """Apply a validated phase transition and update timestamp, raising ValueError on illegal jumps."""
    if not can_transition(session.phase, next_phase):
        raise ValueError(
            f"Illegal phase transition from '{session.phase}' to '{next_phase}'."
        )
    session.phase = next_phase
    if next_phase == "completed":
        session.status = "completed"
    elif next_phase == "paused":
        session.status = "paused"
    elif next_phase == "abandoned":
        session.status = "abandoned"
    elif next_phase in {"awaiting_answer", "awaiting_followup", "evaluating", "reporting"}:
        session.status = "in_progress"
    session.updated_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
    return session


def is_duplicate_request(session: InterviewTrainerSession, client_request_id: str) -> bool:
    """Return True when a non-empty clientRequestId matches the last processed turn request."""
    clean = (client_request_id or "").strip()
    if not clean or not session.last_request_id:
        return False
    return session.last_request_id == clean


def migrate_v1_session(raw_data: Dict[str, Any]) -> InterviewTrainerSession:
    """Non-destructively migrate a Sprint 10/11 v1 session payload into v2 fields on read."""
    data = dict(raw_data)
    version = int(data.get("schema_version") or 1)
    if version >= 2 and data.get("interview_mode"):
        return InterviewTrainerSession.model_validate(data)

    legacy_type = str(data.get("interview_type") or "mixed")
    derived_mode = data.get("interview_mode") or _LEGACY_TYPE_TO_MODE.get(legacy_type, "custom")

    questions_asked = list(data.get("questions_asked") or [])
    answers_given = list(data.get("answers_given") or [])
    planned_count = min(15, max(1, len(questions_asked) or 5))
    base_completed = sum(1 for a in answers_given if "_followup" not in str(a.get("question_id", "")))

    question_plan = [
        PlannedQuestion(
            id=str(q.get("id") or f"q_{idx + 1}"),
            question=str(q.get("question") or "Legacy question"),
            category=str(q.get("category") or "General"),
            difficulty=(
                q.get("difficulty")
                if q.get("difficulty") in {"beginner", "intermediate", "advanced"}
                else "intermediate"
            ),
            format="open_ended",
            provenance="legacy_client_template",
            source_basis="legacy",
        ).model_dump()
        for idx, q in enumerate(questions_asked[:15])
    ]

    status = str(data.get("status") or "setup")
    derived_phase: SessionPhase = (
        "completed"
        if status == "completed"
        else "abandoned"
        if status == "abandoned"
        else "paused"
        if status == "paused"
        else "awaiting_answer"
    )

    data["schema_version"] = 1
    data["interview_mode"] = derived_mode
    data["planned_question_count"] = planned_count
    data["base_completed"] = base_completed
    data["follow_ups_used"] = max(0, len(answers_given) - base_completed)
    data["question_plan"] = question_plan
    data["phase"] = data.get("phase") or derived_phase
    if not data.get("active_question_id") and questions_asked:
        q_idx = max(0, min(int(data.get("question_index") or 0), len(questions_asked) - 1))
        data["active_question_id"] = str(questions_asked[q_idx].get("id"))

    return InterviewTrainerSession.model_validate(data)
