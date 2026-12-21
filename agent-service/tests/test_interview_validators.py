import os
import sys
import pytest

AGENT_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AGENT_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AGENT_SERVICE_DIR)

from schemas.trainer_session import PlannedQuestion, CandidateContext
from schemas.answer_evaluation import AnswerEvaluation, EvaluationDimension
from crew.interview_validators import (
    is_answer_too_short,
    normalized_jaccard,
    validate_planned_questions,
    validate_evaluation_evidence,
    SOFTWARE_DENYLIST_TERMS,
)


def test_it15_too_short_answer_threshold():
    assert is_answer_too_short("Yes I did.") is True
    assert is_answer_too_short("I built APIs with caching and read replicas to reduce p99 latency.") is False


def test_it09_jaccard_duplicate_and_length_rejected():
    q1 = PlannedQuestion(
        id="q_1",
        question="How do you optimize PostgreSQL query performance on large tables?",
        category="Core Technical Concepts",
        difficulty="intermediate",
    )
    q_dup = PlannedQuestion(
        id="q_2",
        question="How do you optimize PostgreSQL query performance on large tables please?",
        category="Core Technical Concepts",
        difficulty="intermediate",
    )
    q_too_long = PlannedQuestion(
        id="q_3",
        question="Explain " + ("architecture trade-offs " * 25),
        category="Core Technical Concepts",
        difficulty="intermediate",
    )

    assert normalized_jaccard(q1.question, q_dup.question) >= 0.8
    valid, errs = validate_planned_questions([q1, q_dup, q_too_long], target_role="Backend Engineer")
    assert len(valid) == 1
    assert any("near-duplicate" in e for e in errs)
    assert any("exceeds 400 chars" in e for e in errs)


def test_it09_grounding_rejects_absent_project_and_non_software_jargon():
    ctx = CandidateContext(
        skills=["PostgreSQL", "FastAPI"],
        projects=[{"name": "Order Engine", "description": "Billing pipeline", "technologies": ["Python"]}],
        source="resume",
        summary_text="Projects: Order Engine (Python): Billing pipeline",
    )
    hallucinated = PlannedQuestion(
        id="q_1",
        question="Walk through your architectural decisions in QuantumSearch Engine.",
        category="Resume Project Deep-Dive",
        difficulty="intermediate",
        source_basis="resume_project",
    )
    valid, errs = validate_planned_questions(
        [hallucinated],
        target_role="Backend Engineer",
        candidate_context=ctx,
    )
    assert len(valid) == 0
    assert any("does not reference any provided project" in e or "Ungrounded" in e for e in errs)

    # Role-agnostic check for Teacher / Museum Curator against software deny-list
    for role in ["High School History Teacher", "Museum Curator"]:
        leaked = PlannedQuestion(
            id="q_leak",
            question=f"As a {role}, how do you deploy microservices on Kubernetes?",
            category="Core",
            difficulty="intermediate",
        )
        ok_qs, leak_errs = validate_planned_questions([leaked], target_role=role)
        assert len(ok_qs) == 0
        assert any("Role-agnostic violation" in e for e in leak_errs)
        assert "kubernetes" in SOFTWARE_DENYLIST_TERMS


def test_evidence_less_or_ungrounded_dimension_rejected():
    answer = "We added Redis caching with a 60-second TTL in front of Postgres to cut read latency."
    ungrounded = AnswerEvaluation(
        question_id="q_1",
        mode="technical",
        dimensions=[
            EvaluationDimension(name="correctness", band="strong", evidence="Very impressive clarity and structure."),
            EvaluationDimension(name="depth", band="adequate", evidence="Redis caching 60-second TTL Postgres read latency."),
            EvaluationDimension(name="reasoning", band="adequate", evidence="Adding caching reduced Postgres read latency."),
            EvaluationDimension(name="trade_offs", band="weak", evidence="TTL mentioned without eviction discussion."),
            EvaluationDimension(name="completeness", band="adequate", evidence="Covered Redis caching and latency."),
        ],
    )
    errs = validate_evaluation_evidence(ungrounded, answer_text=answer, expected_mode="technical")
    assert any("correctness" in e and "content token" in e for e in errs)
