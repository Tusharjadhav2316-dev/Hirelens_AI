import json
import os
import sys
import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from crew.interview_strategies import get_strategy
from crew.interview_strategies.custom import CustomStrategy, build_custom_rubric_dimensions
from schemas.interview_contracts import InterviewPlanRequest, InterviewEvaluateRequest
from schemas.role_intelligence import RoleIntelligence


def _museum_curator_role_intel() -> RoleIntelligence:
    return RoleIntelligence(
        target_role="Museum Curator",
        role_summary="Collections stewardship, conservation planning, exhibitions, and philanthropy",
        likely_competencies=["Collection Care", "Donor Relations", "Exhibition Research"],
        interview_categories=[
            {"category": "collection care", "weight": 0.5},
            {"category": "donor relations", "weight": 0.5},
        ],
        technical_balance="mostly_non_technical",
        suggested_topics=["Conservation Ethics", "Grant Stewardship"],
        evidence_basis="role_inference",
        assumptions=["Museum & cultural institution scope"],
    )


def test_custom_strategy_rejects_empty_topics_and_jd():
    strategy = get_strategy("custom")
    assert isinstance(strategy, CustomStrategy)
    req = InterviewPlanRequest(
        target_role="Museum Curator",
        interview_mode="custom",
        planned_question_count=3,
        focus_topics=[],
        job_description=None,
    )
    with pytest.raises(ValueError, match="PLANNING_FAILED"):
        strategy.plan(req, _museum_curator_role_intel())


def test_custom_strategy_covers_all_focus_topics_for_non_software_role():
    strategy = get_strategy("custom")
    req = InterviewPlanRequest(
        target_role="Museum Curator",
        interview_mode="custom",
        planned_question_count=4,
        focus_topics=["collection care", "donor relations"],
    )
    canned = json.dumps(
        {
            "questions": [
                {
                    "slot": "1",
                    "question": "How do you establish humidity and lighting standards for fragile archival textiles?",
                    "category": "collection care",
                    "difficulty": "intermediate",
                    "format": "open_ended",
                    "competency": "collection care",
                },
                {
                    "slot": "2",
                    "question": "How do you cultivate long-term trust with major exhibition donors without compromising curatorial independence?",
                    "category": "donor relations",
                    "difficulty": "intermediate",
                    "format": "open_ended",
                    "competency": "donor relations",
                },
                {
                    "slot": "3",
                    "question": "Describe your provenance and loan-condition checklist before transporting artifacts to partner galleries.",
                    "category": "collection care",
                    "difficulty": "intermediate",
                    "format": "scenario",
                    "competency": "collection care",
                },
                {
                    "slot": "4",
                    "question": "How would you structure an endowment stewardship report to retain first-time benefactors?",
                    "category": "donor relations",
                    "difficulty": "advanced",
                    "format": "scenario",
                    "competency": "donor relations",
                },
            ]
        }
    )

    questions, _notes, _keys = strategy.plan(
        req,
        _museum_curator_role_intel(),
        llm_caller=lambda _s, _u: canned,
    )
    assert len(questions) == 4
    cats = [q.category for q in questions]
    assert "collection care" in cats
    assert "donor relations" in cats
    combined = " ".join(q.question.lower() for q in questions)
    assert "kubernetes" not in combined
    assert "microservice" not in combined


def test_custom_strategy_blocks_software_jargon_in_non_software_role():
    strategy = CustomStrategy()
    req = InterviewPlanRequest(
        target_role="Museum Curator",
        interview_mode="custom",
        planned_question_count=3,
        focus_topics=["collection care", "donor relations"],
    )
    leaked_sw = json.dumps(
        {
            "questions": [
                {"slot": "1", "question": "Design a Kubernetes microservice to catalog paintings.", "category": "collection care"},
                {"slot": "2", "question": "How do you engage museum donors for annual galas?", "category": "donor relations"},
                {"slot": "3", "question": "How do you manage climate controls in storage vaults?", "category": "collection care"},
            ]
        }
    )
    with pytest.raises(ValueError, match="PLANNING_FAILED"):
        strategy.plan(req, _museum_curator_role_intel(), llm_caller=lambda _s, _u: leaked_sw)


def test_custom_strategy_dynamic_rubric_per_topic_plus_clarity():
    dims = build_custom_rubric_dimensions(["collection care", "donor relations"])
    assert dims == ("topic:collection care", "topic:donor relations", "clarity")

    strategy = CustomStrategy()
    req = InterviewEvaluateRequest(
        session_id="s-custom",
        question_id="q_1",
        question="How do you establish climate standards for archival textiles?",
        category="collection care",
        focus_topics=["collection care", "donor relations"],
        interview_mode="custom",
        target_role="Museum Curator",
        answer_text="I maintain archival silica buffering, limit UV lux exposure, and log quarterly conservation inspections.",
    )
    eval_json = json.dumps(
        {
            "dimensions": [
                {"name": "topic:collection care", "band": "strong", "evidence": "Cited archival silica buffering, UV lux exposure limits, and conservation inspections."},
                {"name": "topic:donor relations", "band": "not_assessed", "evidence": "Not asked in this conservation-focused prompt."},
                {"name": "clarity", "band": "strong", "evidence": "Clear concrete steps listing inspections and buffering."},
            ],
            "strengths": ["Named UV lux exposure and silica buffering safeguards."],
            "improvements": ["Add disaster-response escalation protocols."],
            "suggested_direction": "Include loan-insurance inspection thresholds.",
        }
    )
    out = strategy.evaluate(req, llm_caller=lambda _s, _u: eval_json)
    assert [d.name for d in out.dimensions] == ["topic:collection care", "topic:donor relations", "clarity"]
