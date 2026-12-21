import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tools.aptitude_generators import (
    QUANTITATIVE_SUBTOPICS,
    LOGICAL_SUBTOPICS,
    generate_verified_item,
    verify_item_with_solver,
    solve_quantitative,
    solve_logical,
)


def test_quantitative_200_seeds_per_subtopic():
    """IT-11: Every quantitative subtopic produces verified items across 200 seeds without LLM calls."""
    for subtopic in QUANTITATIVE_SUBTOPICS:
        for seed in range(1, 201):
            item = generate_verified_item("quantitative", subtopic, seed, difficulty="intermediate")
            verify_item_with_solver(item)
            recomputed, _, _ = solve_quantitative(subtopic, item.params)
            assert item.correct_answer == recomputed
            assert item.verification == "deterministic"
            assert item.explanation
            if item.format == "mcq":
                assert item.options is not None and len(item.options) == 4
                assert len(set(item.options)) == 4
                assert item.options.count(item.correct_answer) == 1


def test_logical_200_seeds_per_subtopic():
    """IT-11: Every logical subtopic produces verified items across 200 seeds without LLM calls."""
    for subtopic in LOGICAL_SUBTOPICS:
        for seed in range(1, 201):
            item = generate_verified_item("logical", subtopic, seed, difficulty="intermediate")
            verify_item_with_solver(item)
            recomputed, _ = solve_logical(subtopic, item.params)
            assert item.correct_answer == recomputed
            assert item.verification == "deterministic"
            assert item.explanation
            if item.format == "mcq":
                assert item.options is not None and len(item.options) == 4
                assert len(set(item.options)) == 4
                assert item.options.count(item.correct_answer) == 1


def test_deterministic_generators_are_reproducible():
    a = generate_verified_item("quantitative", "time_and_work", 42, "advanced")
    b = generate_verified_item("quantitative", "time_and_work", 42, "advanced")
    assert a.model_dump() == b.model_dump()

    c = generate_verified_item("logical", "ordering_puzzle", 99, "beginner")
    d = generate_verified_item("logical", "ordering_puzzle", 99, "beginner")
    assert c.model_dump() == d.model_dump()
