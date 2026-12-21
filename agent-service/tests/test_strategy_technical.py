import os
import sys
import json
import pytest
from unittest.mock import patch

AGENT_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AGENT_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AGENT_SERVICE_DIR)

from schemas.role_intelligence import RoleIntelligence
from schemas.trainer_session import CandidateContext
from schemas.interview_contracts import InterviewPlanRequest, InterviewEvaluateRequest
from schemas.answer_evaluation import TECHNICAL_DIMENSIONS
from crew.interview_strategies.technical import TechnicalStrategy, allocate_technical_slots


def _role_intel(role: str = "Software Engineer") -> RoleIntelligence:
    return RoleIntelligence(
        target_role=role,
        role_summary=f"Role summary for {role}",
        likely_competencies=["API Design", "Databases", "Caching"],
        interview_categories=[{"category": "Core", "weight": 1.0}],
        technical_balance="mostly_technical",
        suggested_topics=["SQL", "Caching"],
        evidence_basis="role_inference",
        assumptions=[],
    )


def test_technical_slot_allocation_and_reallocation():
    # With projects, N=8: ceil(4) concepts, floor(2) projects, 2 problem_solving
    s_with, notes_with = allocate_technical_slots(8, has_projects=True)
    assert s_with == {"concept": 4, "project": 2, "problem_solving": 2}
    assert notes_with == []

    # Without projects, N=8: project slots=0, reallocated to concept/problem_solving + explicit note
    s_no, notes_no = allocate_technical_slots(8, has_projects=False)
    assert s_no["project"] == 0
    assert s_no["concept"] + s_no["problem_solving"] == 8
    assert any("reallocated" in n.lower() for n in notes_no)


def test_technical_plan_with_retry_on_ungrounded_first_attempt():
    strategy = TechnicalStrategy()
    ctx = CandidateContext(
        skills=["SQL", "Redis"],
        projects=[{"name": "Order Engine", "description": "Distributed billing pipeline", "technologies": ["Python", "Redis"]}],
        source="resume",
        summary_text="Skills: SQL, Redis\nProjects:\n- Order Engine [Python, Redis]: Distributed billing pipeline",
    )
    req = InterviewPlanRequest(
        target_role="Software Engineer",
        interview_mode="technical",
        difficulty="intermediate",
        planned_question_count=5,
        focus_topics=["SQL", "Caching"],
        candidate_context=ctx,
    )

    bad_first_response = json.dumps({
        "questions": [
            {"question": "Explain SQL indexing internals.", "category": "Core Technical Concepts", "difficulty": "intermediate", "format": "concept", "source_basis": "focus_topic"},
            {"question": "Explain SQL indexing internals cleanly.", "category": "Core Technical Concepts", "difficulty": "intermediate", "format": "concept", "source_basis": "focus_topic"},  # duplicate
            {"question": "How do you manage cache invalidation?", "category": "Core Technical Concepts", "difficulty": "intermediate", "format": "concept", "source_basis": "focus_topic"},
            {"question": "How did you scale ImaginaryProjectX?", "category": "Resume Project Deep-Dive", "difficulty": "intermediate", "format": "project_deep_dive", "source_basis": "resume_project"},
            {"question": "Design a rate limiter with Redis trade-offs.", "category": "Problem Solving & Trade-offs", "difficulty": "intermediate", "format": "trade_off", "source_basis": "role_intelligence"},
        ]
    })

    good_retry_response = json.dumps({
        "questions": [
            {"question": "How do B-tree and composite SQL indexes speed up range queries?", "category": "Core Technical Concepts", "difficulty": "intermediate", "format": "concept", "source_basis": "focus_topic"},
            {"question": "Compare write-through and write-behind Caching strategies under load.", "category": "Core Technical Concepts", "difficulty": "intermediate", "format": "concept", "source_basis": "focus_topic"},
            {"question": "When would you choose cursor pagination over OFFSET in SQL?", "category": "Core Technical Concepts", "difficulty": "intermediate", "format": "concept", "source_basis": "focus_topic"},
            {"question": "Walk through the Redis architecture inside your Order Engine project.", "category": "Resume Project Deep-Dive", "difficulty": "intermediate", "format": "project_deep_dive", "source_basis": "resume_project"},
            {"question": "Compare token bucket vs sliding window trade-offs for API rate limiting.", "category": "Problem Solving & Trade-offs", "difficulty": "advanced", "format": "trade_off", "source_basis": "role_intelligence"},
        ]
    })

    with patch("crew.interview_strategies.base.call_openrouter_api", side_effect=[bad_first_response, good_retry_response]) as mock_llm:
        plan, notes, keys = strategy.plan(req, _role_intel())

    assert mock_llm.call_count == 2
    assert len(plan) == 5
    assert keys == {}
    assert any("Order Engine" in q.question for q in plan)
    assert any("sql" in q.question.lower() for q in plan)
    assert any("caching" in q.question.lower() for q in plan)


def test_technical_plan_no_silent_fallback_raises_planning_failed():
    strategy = TechnicalStrategy()
    req = InterviewPlanRequest(
        target_role="Software Engineer",
        interview_mode="technical",
        planned_question_count=3,
    )
    with patch("crew.interview_strategies.base.call_openrouter_api", return_value=None):
        with pytest.raises(ValueError, match="PLANNING_FAILED"):
            strategy.plan(req, _role_intel())


def test_technical_evaluate_produces_exact_5_dimensions_with_evidence():
    strategy = TechnicalStrategy()
    ans = "We partitioned the orders SQL table by event_date and placed a Redis read-through cache with 30-second TTL, cutting p99 latency by 45% at the cost of brief eventual consistency."
    req = InterviewEvaluateRequest(
        session_id="s-tech-1",
        question_id="q_1",
        question="How would you scale high-read order lookup queries?",
        category="Core Technical Concepts",
        difficulty="intermediate",
        interview_mode="technical",
        training_mode="coaching",
        target_role="Software Engineer",
        answer_text=ans,
    )
    canned = json.dumps({
        "dimensions": [
            {"name": "correctness", "band": "strong", "evidence": "Accurately paired SQL table partitioning by event_date with Redis read-through caching."},
            {"name": "depth", "band": "strong", "evidence": "Specified 30-second TTL and p99 latency drop of 45%."},
            {"name": "reasoning", "band": "strong", "evidence": "Linked Redis caching directly to cutting read latency."},
            {"name": "trade_offs", "band": "adequate", "evidence": "Acknowledged eventual consistency cost, though cache stampede prevention is omitted."},
            {"name": "completeness", "band": "strong", "evidence": "Covered both database partitioning and Redis TTL layer."},
        ],
        "strengths": ["Grounded metric (45% p99 latency reduction)."],
        "improvements": ["Explain cache stampede / thundering herd mitigation."],
        "suggested_direction": "Include singleflight/locking strategies on cold keys.",
        "follow_up_recommended": True,
        "follow_up_reason": "Probe cache stampede handling.",
    })
    with patch("crew.interview_strategies.base.call_openrouter_api", return_value=canned):
        ev = strategy.evaluate(req)

    assert [d.name for d in ev.dimensions] == list(TECHNICAL_DIMENSIONS)
    assert ev.follow_up_recommended is True
    assert ev.star_applicable is None
