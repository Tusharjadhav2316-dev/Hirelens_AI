import json
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from crew.interview_strategies import get_strategy
from crew.interview_report import build_report
from tools.interview_tools import _fallback_report


def test_all_five_canonical_modes_have_registered_strategies():
    for mode in ("technical", "hr_behavioral", "aptitude", "company_specific", "custom"):
        assert get_strategy(mode) is not None, f"Missing strategy for mode '{mode}'"


def test_tools_fallback_report_contains_no_fabricated_fixed_strings():
    raw = _fallback_report("Backend Engineer", "technical", 5)
    parsed = json.loads(raw)
    assert parsed["strengths"] == []
    assert parsed["improvement_areas"] == []
    assert "Demonstrated foundational understanding" not in raw
    assert "Delivered clear explanations" not in raw

    rep = build_report({"session_id": "empty", "target_role": "Backend Engineer", "questions_asked": [], "answers_given": []})
    assert rep.report_status == "unavailable"
