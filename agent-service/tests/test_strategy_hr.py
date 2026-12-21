import os
import sys
import json
import pytest
from unittest.mock import patch

AGENT_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AGENT_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AGENT_SERVICE_DIR)

from schemas.role_intelligence import RoleIntelligence
from schemas.interview_contracts import InterviewPlanRequest, InterviewEvaluateRequest
from schemas.answer_evaluation import HR_BEHAVIORAL_DIMENSIONS
from crew.interview_strategies.hr_behavioral import (
    HRBehavioralStrategy,
    is_experience_question,
)
from crew.interview_validators import SOFTWARE_DENYLIST_TERMS


def _hr_role_intel(role: str) -> RoleIntelligence:
    return RoleIntelligence(
        target_role=role,
        role_summary=f"Role expectations for {role}",
        likely_competencies=["Communication", "Conflict Resolution", "Adaptability"],
        interview_categories=[{"category": "Behavioral", "weight": 1.0}],
        technical_balance="mostly_non_technical",
        suggested_topics=["Stakeholder alignment"],
        evidence_basis="role_inference",
        assumptions=[],
    )


def test_hr_role_agnostic_and_curated_fallback_labeled():
    strategy = HRBehavioralStrategy()
    req = InterviewPlanRequest(
        target_role="Elementary School Teacher",
        interview_mode="hr_behavioral",
        difficulty="beginner",
        planned_question_count=5,
    )

    with patch("crew.interview_strategies.base.call_openrouter_api", return_value=None):
        plan, notes, keys = strategy.plan(req, _hr_role_intel("Elementary School Teacher"))

    assert len(plan) == 5
    assert keys == {}
    assert all(q.provenance == "curated_standard" for q in plan)
    assert any("Standard question" in n for n in notes)
    assert any("No resume provided" in n for n in notes)
    # Zero software deny-list leaks in any question
    for q in plan:
        lower = q.question.lower()
        assert not any(term in lower for term in SOFTWARE_DENYLIST_TERMS)


def test_hr_star_applicability_and_no_correctness_dimension():
    assert is_experience_question("Tell me about a time you resolved a classroom disagreement.", "experience") is True
    assert is_experience_question("Why are you interested in teaching at this school?", "situational") is False

    strategy = HRBehavioralStrategy()
    ans = "I met individually with both parents after class, listened to their concerns about homework volume, and introduced a shared weekly checklist that improved parent feedback."
    req_exp = InterviewEvaluateRequest(
        session_id="s-hr-1",
        question_id="q_1",
        question="Tell me about a time you navigated conflicting expectations with parents.",
        category="Collaboration",
        difficulty="intermediate",
        interview_mode="hr_behavioral",
        training_mode="coaching",
        target_role="Elementary School Teacher",
        answer_text=ans,
        question_format="experience",
    )

    canned = json.dumps({
        "dimensions": [
            {"name": "relevance", "band": "strong", "evidence": "Directly addressed conflicting parent homework expectations."},
            {"name": "clarity", "band": "strong", "evidence": "Described listening to parent concerns and adding a shared weekly checklist."},
            {"name": "structure", "band": "adequate", "evidence": "Followed clear actions and outcome with the shared weekly checklist."},
            {"name": "specific_example", "band": "strong", "evidence": "Cited concrete classroom homework checklist example."},
            {"name": "completeness", "band": "adequate", "evidence": "Included stakeholder listening and positive parent feedback result."},
        ],
        "strengths": ["Proactive parent communication and concrete checklist outcome."],
        "improvements": ["Mention how long the checklist trial ran."],
        "suggested_direction": "Include timeframe metrics for parent feedback improvement.",
        "follow_up_recommended": False,
        "follow_up_reason": None,
    })

    with patch("crew.interview_strategies.base.call_openrouter_api", return_value=canned):
        ev = strategy.evaluate(req_exp)

    dim_names = [d.name for d in ev.dimensions]
    assert dim_names == list(HR_BEHAVIORAL_DIMENSIONS)
    assert "correctness" not in dim_names
    assert ev.star_applicable is True

    # Now test motivation/situational prompt -> star_applicable must be False
    req_mot = InterviewEvaluateRequest(
        session_id="s-hr-2",
        question_id="q_3",
        question="What motivates you in your day-to-day work as a Museum Curator?",
        category="Motivation & Values",
        difficulty="beginner",
        interview_mode="hr_behavioral",
        training_mode="coaching",
        target_role="Museum Curator",
        answer_text="Preserving historical artifacts and curating accessible community exhibitions motivates me every day in museum collections.",
        question_format="situational",
    )
    canned_mot = json.dumps({
        "dimensions": [
            {"name": "relevance", "band": "strong", "evidence": "Directly answered motivation around preserving historical artifacts."},
            {"name": "clarity", "band": "strong", "evidence": "Clear commitment to accessible community exhibitions."},
            {"name": "structure", "band": "adequate", "evidence": "Paired preservation mission with community exhibitions."},
            {"name": "specific_example", "band": "weak", "evidence": "Broad motivation around historical artifacts without naming a specific exhibition."},
            {"name": "completeness", "band": "adequate", "evidence": "Covered historical artifacts preservation and community exhibitions cleanly."},
        ],
        "strengths": ["Clear mission alignment."],
        "improvements": ["Add a specific exhibit example."],
        "suggested_direction": "Reference one past community exhibition.",
        "follow_up_recommended": False,
        "follow_up_reason": None,
    })
    with patch("crew.interview_strategies.base.call_openrouter_api", return_value=canned_mot):
        ev_mot = strategy.evaluate(req_mot)

    assert ev_mot.star_applicable is False
