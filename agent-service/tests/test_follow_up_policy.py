import json
import os
import sys
import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from crew.interview_manager import is_follow_up_eligible, generate_validated_follow_up
from schemas.interview_contracts import InterviewFollowUpRequest


def test_follow_up_eligibility_policy_caps_and_guards(monkeypatch):
    # Eligible base turn with quota remaining
    assert (
        is_follow_up_eligible(
            follow_up_recommended=True,
            interview_mode="technical",
            question_kind="base",
            question_id="q_1",
            follow_ups_for_base=0,
            follow_ups_used=0,
            planned_question_count=5,
            time_remaining=True,
        )
        is True
    )

    # Disallowed in aptitude
    assert (
        is_follow_up_eligible(
            follow_up_recommended=True,
            interview_mode="aptitude",
            question_kind="base",
            question_id="q_1",
            follow_ups_for_base=0,
            follow_ups_used=0,
            planned_question_count=5,
        )
        is False
    )

    # Disallowed when parent is already a follow-up (never nested)
    assert (
        is_follow_up_eligible(
            follow_up_recommended=True,
            interview_mode="technical",
            question_kind="follow_up",
            question_id="q_1_followup",
            follow_ups_for_base=0,
            follow_ups_used=1,
            planned_question_count=5,
        )
        is False
    )

    # Disallowed when per-base cap reached (1) or session cap reached floor(5/2)=2
    assert (
        is_follow_up_eligible(
            follow_up_recommended=True,
            interview_mode="technical",
            question_kind="base",
            question_id="q_2",
            follow_ups_for_base=1,
            follow_ups_used=1,
            planned_question_count=5,
        )
        is False
    )
    assert (
        is_follow_up_eligible(
            follow_up_recommended=True,
            interview_mode="technical",
            question_kind="base",
            question_id="q_3",
            follow_ups_for_base=0,
            follow_ups_used=2,
            planned_question_count=5,
        )
        is False
    )

    # Disabled via rollback env var
    monkeypatch.setenv("INTERVIEW_FOLLOWUPS_ENABLED", "false")
    assert (
        is_follow_up_eligible(
            follow_up_recommended=True,
            interview_mode="technical",
            question_kind="base",
            question_id="q_1",
            follow_ups_for_base=0,
            follow_ups_used=0,
            planned_question_count=5,
        )
        is False
    )


def test_generate_validated_follow_up_rejects_duplicate_and_accepts_grounded():
    req = InterviewFollowUpRequest(
        session_id="s1",
        parent_question_id="q_1",
        parent_question="How did you scale database reads cleanly?",
        answer_text="We added Redis caching and read replicas behind our billing API.",
        follow_up_reason="Probe cache invalidation strategy",
        interview_mode="technical",
        target_role="Backend Engineer",
        prior_questions=["How did you scale database reads cleanly?"],
    )

    canned_unique = json.dumps(
        {
            "question": "How do you prevent stale billing balances in Redis when writes hit primary storage?",
            "rationale": "Probes cache invalidation and consistency trade-offs.",
        }
    )
    resp = generate_validated_follow_up(req, llm_caller=lambda _s, _u: canned_unique)
    assert resp.parent_question_id == "q_1"
    assert resp.provenance == "generated_practice"
    assert "stale billing" in resp.question.lower()

    # Duplicate of parent fails twice -> raises FOLLOWUP_FAILED
    canned_dup = json.dumps(
        {
            "question": "How did you scale database reads cleanly?",
            "rationale": "Repeated parent",
        }
    )
    with pytest.raises(ValueError, match="FOLLOWUP_FAILED"):
        generate_validated_follow_up(req, llm_caller=lambda _s, _u: canned_dup)
