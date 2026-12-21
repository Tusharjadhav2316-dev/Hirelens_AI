import json
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tools.aptitude_generators.verbal import generate_verbal_mcq


def test_verbal_mcq_two_pass_agreement_returns_model_asserted():
    calls = []

    def fake_llm(sys_prompt: str, user_prompt: str) -> str:
        calls.append(sys_prompt)
        if len(calls) == 1:
            return json.dumps(
                {
                    "prompt": "Choose the word closest in meaning to 'ephemeral'.",
                    "options": ["Transient", "Permanent", "Ancient", "Massive"],
                    "correct_option": "Transient",
                    "explanation": "'Ephemeral' means lasting for a very short time, synonymous with transient.",
                }
            )
        return json.dumps({"selected_option": "Transient"})

    item = generate_verbal_mcq(subtopic="vocabulary", seed=123, difficulty="intermediate", llm_caller=fake_llm)
    assert item is not None
    assert item.category == "verbal"
    assert item.verification == "model_asserted"
    assert item.correct_answer == "Transient"
    assert len(calls) == 2


def test_verbal_mcq_disagreement_retries_then_returns_none():
    calls = []

    def disagreeing_llm(sys_prompt: str, user_prompt: str) -> str:
        calls.append(user_prompt)
        if "Options:" not in user_prompt:
            return json.dumps(
                {
                    "prompt": "Identify the grammatically correct sentence.",
                    "options": ["Option A", "Option B", "Option C", "Option D"],
                    "correct_option": "Option A",
                    "explanation": "Option A uses proper subject-verb agreement.",
                }
            )
        return json.dumps({"selected_option": "Option B"})

    item = generate_verbal_mcq(subtopic="grammar", seed=99, difficulty="intermediate", llm_caller=disagreeing_llm, max_attempts=2)
    assert item is None
    assert len(calls) == 4  # 2 proposals + 2 blind checks


def test_verbal_mcq_recovers_on_second_attempt():
    step = {"count": 0}

    def retry_then_agree(sys_prompt: str, user_prompt: str) -> str:
        step["count"] += 1
        if step["count"] == 1:
            return json.dumps(
                {
                    "prompt": "Ambiguous first attempt",
                    "options": ["One", "Two", "Three", "Four"],
                    "correct_option": "One",
                    "explanation": "First attempt explanation.",
                }
            )
        if step["count"] == 2:
            return json.dumps({"selected_option": "Two"})  # Disagrees on attempt 1
        if step["count"] == 3:
            return json.dumps(
                {
                    "prompt": "Clear second attempt question about concise prose.",
                    "options": ["Concise", "Verbose", "Redundant", "Rambling"],
                    "correct_option": "Concise",
                    "explanation": "Concise means brief and clearly expressed.",
                }
            )
        return json.dumps({"selected_option": "Concise"})

    item = generate_verbal_mcq(subtopic="vocabulary", seed=55, llm_caller=retry_then_agree, max_attempts=2)
    assert item is not None
    assert item.correct_answer == "Concise"
    assert item.verification == "model_asserted"
