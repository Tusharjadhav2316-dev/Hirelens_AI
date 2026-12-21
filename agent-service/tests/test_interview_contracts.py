import os
import sys
import json
import jwt
import time
import pytest
from unittest.mock import patch
from pydantic import ValidationError
from fastapi.testclient import TestClient

AGENT_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AGENT_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AGENT_SERVICE_DIR)

from main import app
from crew import interview_manager
from schemas.trainer_session import InterviewTrainerSession, legacy_interview_type
from schemas.interview_session import QuestionAskedRecord
from schemas.interview_contracts import (
    InterviewPlanRequest,
    InterviewPlanResponse,
    InterviewEvaluateRequest,
    AnswerEvaluation,
)

client = TestClient(app)


def _mint_test_jwt(uid: str = "test_user_day9") -> str:
    secret = os.environ.setdefault("INTERNAL_AGENT_JWT_SECRET", "test-secret-key-at-least-32-bytes-long-123456")
    now = int(time.time())
    return jwt.encode({"uid": uid, "sub": uid, "iat": now, "exp": now + 60}, secret, algorithm="HS256")


def test_legacy_interview_type_mapping():
    assert legacy_interview_type("technical") == "technical"
    assert legacy_interview_type("hr_behavioral") == "behavioral"
    assert legacy_interview_type("company_specific") == "role_specific"
    assert legacy_interview_type("custom") == "role_specific"
    assert legacy_interview_type("aptitude") == "mixed"


def test_contracts_forbid_extra_fields():
    with pytest.raises(ValidationError):
        InterviewPlanRequest(
            target_role="Backend Engineer",
            interview_mode="technical",
            planned_question_count=5,
            unexpected_extra="forbidden",
        )

    with pytest.raises(ValidationError):
        AnswerEvaluation(
            question_id="q1",
            mode="technical",
            dimensions=[{"name": "Correctness", "band": "strong", "evidence": "Used indexed lookup."}],
            strengths=["Clear explanation"],
            improvements=["Mention edge cases"],
            suggested_direction="Expand on failure modes.",
            follow_up_recommended=False,
            score=95,  # forbidden numeric score
        )


def test_planned_question_count_bounds_on_session():
    sess = InterviewTrainerSession(
        session_id="count-15",
        target_role="Backend Engineer",
        interview_mode="technical",
        planned_question_count=15,
    )
    assert sess.planned_question_count == 15

    with pytest.raises(ValidationError):
        InterviewTrainerSession(
            session_id="count-16",
            target_role="Backend Engineer",
            planned_question_count=16,
        )


def test_it19_active_question_evaluated_not_last_question():
    """IT-19 / Defect G: When 5 questions are loaded and question_index=1, Q2 must be evaluated, not Q5."""
    questions = [
        QuestionAskedRecord(id=f"q_{i}", question=f"Question number {i}", category="Technical", difficulty="intermediate")
        for i in range(1, 6)
    ]
    sess = InterviewTrainerSession(
        session_id="it19-test",
        target_role="Backend Engineer",
        interview_type="technical",
        interview_mode="technical",
        difficulty="intermediate",
        training_mode="coaching",
        planned_question_count=5,
        question_index=1,
        active_question_id="q_2",
        questions_asked=questions,
        status="in_progress",
        phase="awaiting_answer",
    )

    captured = {}

    def fake_eval(question, answer, resume_text=None):
        captured["evaluated_question"] = question
        return json.dumps({
            "clarity": "Clear.",
            "structure": "Good.",
            "specificity": "Concrete.",
            "technical_depth": "Solid.",
            "strengths": ["Directly answered Q2."],
            "improvements": ["Add metrics."],
            "suggested_answer_direction": "Provide concrete latency numbers.",
        })

    with patch("crew.interview_manager.evaluate_interview_answer._run", side_effect=fake_eval), \
         patch("crew.interview_manager.prepare_interview_questions._run", return_value=json.dumps({"questions": []})):
        interview_manager.process_trainer_answer(sess, "My answer specifically for Q2")

    assert captured.get("evaluated_question") == "Question number 2"
    assert sess.answers_given[0].question_id == "q_2"


def test_python_interview_plan_endpoint_requires_auth():
    res = client.post("/interview/plan", json={"target_role": "Backend Engineer"})
    assert res.status_code == 401


def test_python_interview_plan_and_evaluate_endpoints():
    token = _mint_test_jwt()
    plan_payload = {
        "target_role": "Data Engineer",
        "interview_mode": "technical",
        "difficulty": "intermediate",
        "training_mode": "coaching",
        "planned_question_count": 3,
        "time_per_question_seconds": 180,
        "focus_topics": ["SQL", "Pipelines"],
    }
    mock_role_intel = json.dumps({
        "target_role": "Data Engineer",
        "role_summary": "Builds and maintains reliable data pipelines.",
        "likely_competencies": ["SQL", "ETL", "Data Modeling"],
        "interview_categories": [
            {"category": "SQL", "weight": 0.5},
            {"category": "Pipelines", "weight": 0.5},
        ],
        "technical_balance": "mostly_technical",
        "suggested_topics": ["Partitioning", "Incremental loads"],
        "evidence_basis": "role_inference",
        "assumptions": ["Assumed standard mid-level Data Engineer scope."],
    })
    mock_questions = json.dumps({
        "questions": [
            {"question": "How do you partition large SQL fact tables?", "category": "Core Technical Concepts", "difficulty": "intermediate"},
            {"question": "Explain idempotent SQL pipelines design.", "category": "Core Technical Concepts", "difficulty": "intermediate"},
            {"question": "How do you handle late-arriving data trade-offs?", "category": "Problem Solving & Trade-offs", "difficulty": "intermediate"},
        ]
    })

    with patch("tools.interview_tools.analyze_role._run", return_value=mock_role_intel), \
         patch("crew.interview_strategies.base.call_openrouter_api", return_value=mock_questions):
        plan_res = client.post("/interview/plan", json=plan_payload, headers={"X-Internal-Auth": token})

    assert plan_res.status_code == 200
    body = plan_res.json()
    assert len(body["question_plan"]) == 3
    assert all(q["provenance"] == "generated_practice" for q in body["question_plan"])
    assert body["role_intelligence"]["target_role"] == "Data Engineer"

    eval_payload = {
        "session_id": "sess-eval-1",
        "question_id": body["question_plan"][0]["id"],
        "question": body["question_plan"][0]["question"],
        "category": "SQL",
        "difficulty": "intermediate",
        "interview_mode": "technical",
        "training_mode": "coaching",
        "target_role": "Data Engineer",
        "answer_text": "We partition SQL tables by event_date and cluster by customer_id to prune scanned files during analytical queries.",
    }
    mock_eval_json = json.dumps({
        "dimensions": [
            {"name": "correctness", "band": "strong", "evidence": "Used event_date partition and customer_id clustering to prune scanned files."},
            {"name": "depth", "band": "strong", "evidence": "Explained file pruning mechanism for analytical SQL queries."},
            {"name": "reasoning", "band": "adequate", "evidence": "Connected event_date and customer_id directly to prune scanned files."},
            {"name": "trade_offs", "band": "adequate", "evidence": "Selected SQL tables and analytical queries without discussing write compaction."},
            {"name": "completeness", "band": "strong", "evidence": "Covered SQL tables partition, customer_id cluster, and scanned files pruning."},
        ],
        "strengths": ["Explained partition pruning by event_date and customer_id."],
        "improvements": ["Mention small-file compaction trade-offs."],
        "suggested_direction": "Note compaction and skew mitigation.",
        "follow_up_recommended": False,
        "follow_up_reason": None,
    })
    with patch("crew.interview_strategies.base.call_openrouter_api", return_value=mock_eval_json):
        eval_res = client.post("/interview/evaluate", json=eval_payload, headers={"X-Internal-Auth": token})

    assert eval_res.status_code == 200
    ev = eval_res.json()
    assert ev["question_id"] == body["question_plan"][0]["id"]
    assert ev["mode"] == "technical"
    assert len(ev["dimensions"]) == 5
    assert "score" not in ev


def test_python_evaluate_too_short_answer_returns_400():
    token = _mint_test_jwt()
    short_payload = {
        "session_id": "sess-short",
        "question_id": "q_1",
        "question": "Explain database indexing.",
        "category": "Core Technical Concepts",
        "difficulty": "intermediate",
        "interview_mode": "technical",
        "training_mode": "coaching",
        "target_role": "Backend Engineer",
        "answer_text": "Indexes speed queries.",
    }
    res = client.post("/interview/evaluate", json=short_payload, headers={"X-Internal-Auth": token})
    assert res.status_code == 400
    assert "INVALID_ANSWER" in res.json().get("detail", "")


def test_evaluate_interview_answer_extended_optional_params():
    from tools.interview_tools import evaluate_interview_answer
    out = evaluate_interview_answer._run(
        question="How do you scale reads?",
        answer="I add read replicas and Redis caching with explicit TTLs to isolate write load.",
        resume_text="Senior Backend Engineer",
        mode="technical",
        rubric=["correctness", "trade_offs"],
        job_description="Scaling distributed Postgres clusters.",
        candidate_context={"summary_text": "Skills: Postgres, Redis"},
    )
    parsed = json.loads(out)
    assert "strengths" in parsed
    assert "improvements" in parsed
