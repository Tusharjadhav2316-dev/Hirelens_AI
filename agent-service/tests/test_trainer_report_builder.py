import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from crew.interview_report import build_report, validate_narrative_numbers


def _make_session(status="in_progress", camera_enabled=False, include_signals=False, eval_count=2, planned=2):
    questions = [
        {"id": f"q_{i+1}", "question": f"Question {i+1} about system design", "category": "Architecture", "kind": "base"}
        for i in range(planned)
    ]
    answers = []
    for i in range(eval_count):
        ans = {
            "question_id": f"q_{i+1}",
            "answer": f"We used sharding and health probes for question {i+1}.",
            "evaluation": {
                "question_id": f"q_{i+1}",
                "mode": "technical",
                "dimensions": [
                    {"name": "correctness", "band": "strong" if i == 0 else "adequate", "evidence": "Cited sharding and health probes."},
                    {"name": "depth", "band": "weak", "evidence": "Needs deeper failure analysis."},
                ],
                "strengths": [f"Clear mechanism on q_{i+1}"],
                "improvements": [f"Discuss recovery SLOs on q_{i+1}"],
            },
            "retry_count": 1 if i == 0 else 0,
            "attempts": [{"answer": "Initial draft"}, {"answer": f"Final answer {i+1}"}] if i == 0 else [{"answer": "Answer 2"}],
        }
        if include_signals:
            ans["speech_signals"] = {
                "word_count": 100,
                "duration_seconds": 50.0,
                "words_per_minute": 120 if i == 0 else 140,
                "filler_word_counts": {"um": 2},
                "total_fillers": 2 if i == 0 else 4,
                "repeated_phrases": [],
                "long_pause_count": 1 if i == 0 else 2,
                "answer_length_band": "optimal",
            }
            if camera_enabled:
                ans["visual_signals"] = {
                    "camera_enabled": True,
                    "face_detected_ratio": 0.9 if i == 0 else 0.8,
                    "out_of_frame_events": 1,
                    "out_of_frame_total_seconds": 2.0,
                    "framing_note": "Centered at eye level",
                }
        answers.append(ans)

    return {
        "session_id": "sess-report-1",
        "target_role": "Backend Engineer",
        "interview_type": "technical",
        "interview_mode": "technical",
        "training_mode": "coaching",
        "planned_question_count": planned,
        "base_completed": eval_count,
        "follow_ups_used": 0,
        "camera_enabled": camera_enabled,
        "status": status,
        "questions_asked": questions,
        "answers_given": answers,
    }


def test_build_report_complete_partial_unavailable_statuses():
    # Unavailable (0 evaluated answers)
    r_unavail = build_report(_make_session(eval_count=0, planned=3))
    assert r_unavail.report_status == "unavailable"
    assert len(r_unavail.missing_evaluations) == 3

    # Partial (abandoned with 1 of 3 answered)
    r_partial = build_report(_make_session(status="abandoned", eval_count=1, planned=3))
    assert r_partial.report_status == "partial"
    assert "q_2 (unanswered)" in r_partial.missing_evaluations
    assert "q_3 (unanswered)" in r_partial.missing_evaluations

    # Complete (all answered & evaluated)
    r_comp = build_report(_make_session(status="completed", eval_count=2, planned=2))
    assert r_comp.report_status == "complete"
    assert r_comp.missing_evaluations == []
    assert any(d.name == "correctness" and d.strong == 1 and d.adequate == 1 for d in r_comp.dimension_counts)
    # Zero numeric overall score keys (IT-27)
    dumped = r_comp.model_dump()
    for bad in ("score", "overall_score", "readiness_score", "hire_probability"):
        assert bad not in dumped


def test_build_report_delivery_and_visual_exact_persisted_math():
    # Typed session (no signals) -> delivery & visual strictly None, never 145 or 0.95 or zero-filled
    r_typed = build_report(_make_session(include_signals=False, camera_enabled=False))
    assert r_typed.delivery is None
    assert r_typed.visual is None

    # Measured voice + camera -> exact arithmetic means and sums
    r_measured = build_report(_make_session(include_signals=True, camera_enabled=True))
    assert r_measured.delivery is not None
    assert r_measured.delivery.answers_measured == 2
    assert r_measured.delivery.avg_words_per_minute == 130.0  # (120 + 140) / 2
    assert r_measured.delivery.total_fillers == 6             # 2 + 4
    assert r_measured.delivery.total_long_pauses == 3         # 1 + 2

    assert r_measured.visual is not None
    assert r_measured.visual.answers_measured == 2
    assert r_measured.visual.avg_face_detected_ratio == 0.85  # (0.9 + 0.8) / 2
    assert r_measured.visual.total_out_of_frame_events == 2   # 1 + 1


def test_narrative_validator_rejects_unseen_numbers():
    assert validate_narrative_numbers("You scored 87% across 5 answers.", {"5"}) is not None
    assert validate_narrative_numbers("Completed 2 of 2 planned questions with 130 WPM.", {"2", "130"}) is None


def test_report_v2_rollback_flag_yields_unavailable(monkeypatch):
    monkeypatch.setenv("INTERVIEW_REPORT_V2_ENABLED", "false")
    rep = build_report(_make_session(status="completed", eval_count=2, planned=2))
    assert rep.report_status == "unavailable"
    assert rep.delivery is None
