import os
import sys
import pytest

AGENT_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AGENT_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AGENT_SERVICE_DIR)

from crew.interview_state import (
    TRANSITION_TABLE,
    can_transition,
    transition_phase,
    is_duplicate_request,
    migrate_v1_session,
)
from schemas.trainer_session import InterviewTrainerSession


def test_legal_and_illegal_phase_transitions():
    """IT-24: Every legal and illegal state transition in doc 04 §9 is enforced."""
    assert can_transition("planning", "ready") is True
    assert can_transition("planning", "failed_recoverable") is True
    assert can_transition("planning", "completed") is False

    assert can_transition("ready", "awaiting_answer") is True
    assert can_transition("awaiting_answer", "evaluating") is True
    assert can_transition("awaiting_answer", "completed") is False

    assert can_transition("evaluating", "awaiting_answer") is True
    assert can_transition("evaluating", "awaiting_followup") is True
    assert can_transition("evaluating", "reporting") is True
    assert can_transition("evaluating", "failed_recoverable") is True
    assert can_transition("evaluating", "evaluating") is False

    assert can_transition("reporting", "completed") is True
    assert can_transition("reporting", "failed_recoverable") is True

    # Completed is terminal (except staying completed or explicitly forbidden jumps)
    assert can_transition("completed", "awaiting_answer") is False
    assert can_transition("abandoned", "awaiting_answer") is False

    assert "awaiting_answer" in TRANSITION_TABLE


def test_transition_phase_mutates_or_raises():
    sess = InterviewTrainerSession(
        session_id="sm-1",
        target_role="Backend Engineer",
        phase="awaiting_answer",
        status="in_progress",
    )
    updated = transition_phase(sess, "evaluating")
    assert updated.phase == "evaluating"

    with pytest.raises(ValueError, match="Illegal phase transition"):
        transition_phase(updated, "completed")


def test_idempotent_request_detection():
    sess = InterviewTrainerSession(
        session_id="sm-2",
        target_role="Backend Engineer",
        last_request_id="req-abc-123",
    )
    assert is_duplicate_request(sess, "req-abc-123") is True
    assert is_duplicate_request(sess, "req-xyz-999") is False
    assert is_duplicate_request(sess, "") is False


def test_migrate_v1_session_preserves_data():
    v1_raw = {
        "session_id": "v1-sess-01",
        "target_role": "Frontend Engineer",
        "interview_type": "behavioral",
        "difficulty": "intermediate",
        "training_mode": "coaching",
        "question_index": 1,
        "questions_asked": [
            {"id": "q1", "question": "Legacy Q1", "category": "Behavioral", "difficulty": "intermediate"},
            {"id": "q2", "question": "Legacy Q2", "category": "Behavioral", "difficulty": "intermediate"},
        ],
        "answers_given": [
            {"question_id": "q1", "answer": "My answer", "feedback": {"strengths": ["Clear"]}}
        ],
        "status": "completed",
    }
    migrated = migrate_v1_session(v1_raw)
    assert migrated.schema_version == 1
    assert migrated.interview_mode == "hr_behavioral"
    assert migrated.planned_question_count == 2
    assert migrated.base_completed == 1
    assert len(migrated.question_plan) == 2
    assert migrated.question_plan[0].provenance == "legacy_client_template"
    assert migrated.phase == "completed"
