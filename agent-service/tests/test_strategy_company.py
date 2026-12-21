import json
import os
import sys
import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from crew.interview_strategies import get_strategy
from crew.interview_strategies.company_specific import CompanySpecificStrategy, is_valid_company_name
from schemas.interview_contracts import InterviewPlanRequest, InterviewEvaluateRequest
from schemas.role_intelligence import RoleIntelligence
from schemas.answer_evaluation import COMPANY_SPECIFIC_DIMENSIONS


def _sample_ba_role_intel() -> RoleIntelligence:
    return RoleIntelligence(
        target_role="Business Analyst",
        role_summary="Requirements gathering, SQL analysis, and stakeholder reporting",
        likely_competencies=["Requirements Analysis", "Stakeholder Management", "Reporting"],
        interview_categories=[{"category": "JD Requirement Coverage", "weight": 1.0}],
        technical_balance="balanced",
        suggested_topics=["KPIs", "Workflow Mapping"],
        evidence_basis="job_description",
        assumptions=["Standard analyst responsibilities"],
    )


def test_company_name_validation_rejects_urls_and_empty():
    assert is_valid_company_name("Acme Corp")[0] is True
    assert is_valid_company_name("https://acme.com")[0] is False
    assert is_valid_company_name("www.google.com")[0] is False
    assert is_valid_company_name("   ")[0] is False
    assert is_valid_company_name("!!!")[0] is False


def test_company_strategy_tags_generated_practice_and_ties_jd_requirements():
    strategy = get_strategy("company_specific")
    assert isinstance(strategy, CompanySpecificStrategy)

    jd = (
        "- Define monthly KPI dashboards and variance reports for finance leaders.\n"
        "- Gather functional requirements with operations managers and document edge cases.\n"
        "- Analyze vendor procurement data to spot cost-saving opportunities.\n"
    )
    req = InterviewPlanRequest(
        target_role="Business Analyst",
        company_name="Acme Corp",
        interview_mode="company_specific",
        training_mode="coaching",
        difficulty="intermediate",
        planned_question_count=5,
        job_description=jd,
    )

    canned_plan = json.dumps(
        {
            "questions": [
                {
                    "slot": "1",
                    "question": "How do you define monthly KPI dashboards and variance reports for finance leadership?",
                    "category": "JD Requirement Coverage",
                    "difficulty": "intermediate",
                    "format": "jd_coverage",
                    "competency": "KPI dashboards",
                },
                {
                    "slot": "2",
                    "question": "Walk through how you gather functional requirements with operations managers and handle conflicting requests.",
                    "category": "JD Requirement Coverage",
                    "difficulty": "intermediate",
                    "format": "jd_coverage",
                    "competency": "Requirements gathering",
                },
                {
                    "slot": "3",
                    "question": "Suppose vendor procurement numbers look inconsistent right before a leadership review — how do you validate accuracy?",
                    "category": "Role Scenarios",
                    "difficulty": "intermediate",
                    "format": "scenario",
                    "competency": "Data validation",
                },
                {
                    "slot": "4",
                    "question": "What excites you about supporting financial visibility as a Business Analyst at Acme Corp?",
                    "category": "Company & Role Fit",
                    "difficulty": "advanced",
                    "format": "motivation",
                    "competency": "Motivation",
                },
                {
                    "slot": "5",
                    "question": "How do you build alignment when business stakeholders disagree on reporting priorities?",
                    "category": "Company & Role Fit",
                    "difficulty": "advanced",
                    "format": "motivation",
                    "competency": "Alignment",
                },
            ]
        }
    )

    questions, notes, keys = strategy.plan(req, _sample_ba_role_intel(), llm_caller=lambda _s, _u: canned_plan)
    assert keys == {}
    assert len(questions) == 5
    assert all(q.provenance == "generated_practice" for q in questions)
    assert any("not actual company questions" in n for n in notes)
    assert any((q.competency or "").startswith("req_") for q in questions)


def test_company_strategy_without_jd_states_inferred_note():
    strategy = CompanySpecificStrategy()
    req = InterviewPlanRequest(
        target_role="Business Analyst",
        company_name="Acme Corp",
        interview_mode="company_specific",
        planned_question_count=3,
    )
    canned = json.dumps(
        {
            "questions": [
                {"slot": "1", "question": "How do you prioritize conflicting stakeholder reporting tasks?", "category": "Role Scenarios"},
                {"slot": "2", "question": "Describe how you verify dashboard numbers before executive reviews.", "category": "Role Scenarios"},
                {"slot": "3", "question": "What interests you in bringing your analyst perspective to Acme Corp?", "category": "Company & Role Fit"},
            ]
        }
    )
    questions, notes, _ = strategy.plan(req, _sample_ba_role_intel(), llm_caller=lambda _s, _u: canned)
    assert len(questions) == 3
    assert any("requirements inferred from target role only" in n for n in notes)


def test_company_strategy_rejects_fabricated_claims_twice_without_fallback():
    strategy = CompanySpecificStrategy()
    req = InterviewPlanRequest(
        target_role="Software Engineer",
        company_name="Google",
        interview_mode="company_specific",
        planned_question_count=3,
    )
    fabricated = json.dumps(
        {
            "questions": [
                {"slot": "1", "question": "Google requires 5 rounds of whiteboard coding interviews for hiring — how do you prepare?", "category": "Role Scenarios"},
                {"slot": "2", "question": "Because Google mandates Borg clusters for every team, explain container scheduling.", "category": "Role Scenarios"},
                {"slot": "3", "question": "Why are you excited to join Google?", "category": "Company & Role Fit"},
            ]
        }
    )
    calls = {"n": 0}

    def always_hallucinating(_s: str, _u: str) -> str:
        calls["n"] += 1
        return fabricated

    with pytest.raises(ValueError, match="PLANNING_FAILED"):
        strategy.plan(req, _sample_ba_role_intel(), llm_caller=always_hallucinating)
    assert calls["n"] == 2  # initial attempt + 1 retry, zero generic fallback


def test_company_strategy_evaluate_dimensions_and_evidence():
    strategy = CompanySpecificStrategy()
    req = InterviewEvaluateRequest(
        session_id="s1",
        question_id="q_1",
        question="How do you define monthly KPI dashboards for finance leaders?",
        category="JD Requirement Coverage",
        question_competency="req_1: KPI dashboards",
        company_name="Acme Corp",
        interview_mode="company_specific",
        target_role="Business Analyst",
        answer_text="I align monthly KPI definitions with finance controllers using variance thresholds and audited reconciliation tables.",
        job_description="- Define monthly KPI dashboards and variance reports for finance leaders.",
    )
    eval_json = json.dumps(
        {
            "dimensions": [
                {"name": "role_relevance", "band": "strong", "evidence": "Aligns KPI definitions directly with finance controllers."},
                {"name": "jd_requirement_coverage", "band": "strong", "evidence": "Addresses req_1 via variance thresholds and KPI definitions."},
                {"name": "clarity", "band": "adequate", "evidence": "Concise explanation naming reconciliation tables."},
                {"name": "depth", "band": "adequate", "evidence": "Explained audited reconciliation tables and variance thresholds."},
            ],
            "strengths": ["Clear mention of reconciliation tables and variance thresholds."],
            "improvements": ["Add an example CADENCE or SLA metric."],
            "suggested_direction": "Mention specific KPI formulas used.",
        }
    )
    res = strategy.evaluate(req, llm_caller=lambda _s, _u: eval_json)
    assert tuple(d.name for d in res.dimensions) == COMPANY_SPECIFIC_DIMENSIONS


def test_company_mode_disabled_flag_blocks_planning(monkeypatch):
    monkeypatch.setenv("INTERVIEW_MODE_COMPANY_ENABLED", "false")
    strategy = get_strategy("company_specific")
    req = InterviewPlanRequest(
        target_role="Analyst",
        company_name="Acme Corp",
        interview_mode="company_specific",
        planned_question_count=3,
    )
    with pytest.raises(ValueError, match="PLANNING_FAILED"):
        strategy.plan(req, _sample_ba_role_intel())
