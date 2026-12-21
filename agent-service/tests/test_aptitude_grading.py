import os
import sys
import pytest
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from crew.interview_strategies import get_strategy
from crew.interview_strategies.aptitude import AptitudeStrategy
from schemas.interview_contracts import InterviewPlanRequest
from schemas.role_intelligence import RoleIntelligence


def _sample_role_intel() -> RoleIntelligence:
    return RoleIntelligence(
        target_role="Backend Engineer",
        role_summary="Backend services and APIs",
        likely_competencies=["Problem solving"],
        interview_categories=[{"category": "Core", "weight": 1.0}],
        technical_balance="mostly_technical",
        suggested_topics=["Quantitative"],
        evidence_basis="role_inference",
        assumptions=["Standard aptitude assessment"],
    )


def test_aptitude_strategy_registered_and_plans_verified_items_with_server_keys():
    strategy = get_strategy("aptitude")
    assert isinstance(strategy, AptitudeStrategy)

    req = InterviewPlanRequest(
        target_role="Backend Engineer",
        company_name="Acme Corp",
        interview_mode="aptitude",
        training_mode="coaching",
        difficulty="intermediate",
        planned_question_count=5,
        job_description="Build distributed microservices in Go and Python.",
        candidate_context={
            "skills": ["Kubernetes", "Go"],
            "projects": [],
            "experience": [],
            "education": [],
            "source": "resume",
            "summary_text": "5 years building Kubernetes operators.",
        },
    )

    with patch("crew.interview_strategies.aptitude.generate_verbal_mcq", return_value=None):
        question_plan, plan_notes, answer_keys = strategy.plan(req, _sample_role_intel())

    assert len(question_plan) == 5
    assert len(answer_keys) == 5
    assert any("ignores resume, company, and job description" in note for note in plan_notes)
    assert any("Unverified verbal item(s) were replaced" in note for note in plan_notes)

    for q in question_plan:
        assert q.id in answer_keys
        key_rec = answer_keys[q.id]
        assert key_rec["question_id"] == q.id
        assert key_rec["correct_answer"]
        assert key_rec["explanation"]
        assert q.category in ("quantitative", "logical", "verbal")
        assert q.verification == "deterministic"
        assert "Acme" not in q.question
        assert "Kubernetes" not in q.question
        # Question plan must NEVER leak correct_answer or explanation
        dumped_q = q.model_dump()
        assert "correct_answer" not in dumped_q
        assert "explanation" not in dumped_q


def test_aptitude_mode_disabled_env_flag_blocks_planning(monkeypatch):
    monkeypatch.setenv("INTERVIEW_MODE_APTITUDE_ENABLED", "false")
    strategy = get_strategy("aptitude")
    req = InterviewPlanRequest(
        target_role="Analyst",
        interview_mode="aptitude",
        planned_question_count=3,
    )
    with pytest.raises(ValueError, match="PLANNING_FAILED"):
        strategy.plan(req, _sample_role_intel())
