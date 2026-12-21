import os
import sys
import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tools.aptitude_generators.logical import solve_syllogism, solve_ordering_puzzle
from tools.aptitude_generators.quantitative import solve_quantitative
from tools.aptitude_generators import verify_item_with_solver, generate_verified_item


def test_syllogism_solver_barbara_valid_and_invalid():
    # All A are B, All B are C -> All A are C (index 0) and Some A are C (index 1); No A is C is false
    premises = [("all", 0, 1), ("all", 1, 2)]
    conclusions = [
        ("all", 0, 2),
        ("some", 0, 2),
        ("no", 0, 2),
    ]
    entailed = solve_syllogism(premises, conclusions)
    assert entailed == [0, 1]


def test_syllogism_solver_undistributed_middle_not_entailed():
    # All A are B, All C are B -> does NOT entail All A are C
    premises = [("all", 0, 1), ("all", 2, 1)]
    conclusions = [("all", 0, 2), ("some", 0, 2)]
    assert solve_syllogism(premises, conclusions) == []


def test_ordering_puzzle_solver_rejects_ambiguous_constraints():
    names = ["Aarav", "Bhavna", "Chirag"]
    ambiguous = [{"type": "left_of", "a": "Aarav", "b": "Chirag"}]
    with pytest.raises(ValueError, match="expected unique 1"):
        solve_ordering_puzzle(names, ambiguous, {"type": "at_position", "pos": 1})


def test_ordering_puzzle_solver_finds_unique_permutation():
    names = ["Aarav", "Bhavna", "Chirag"]
    unique_constraints = [
        {"type": "left_of", "a": "Aarav", "b": "Bhavna"},
        {"type": "left_of", "a": "Bhavna", "b": "Chirag"},
    ]
    assert solve_ordering_puzzle(names, unique_constraints, {"type": "at_position", "pos": 2}) == "Bhavna"
    assert solve_ordering_puzzle(names, unique_constraints, {"type": "right_of", "target": "Aarav"}) == "Bhavna"


def test_verify_item_catches_tampered_key():
    item = generate_verified_item("quantitative", "percentages", 7, "intermediate")
    tampered = item.model_copy(update={"correct_answer": "999999"})
    with pytest.raises(ValueError, match="solver mismatch"):
        verify_item_with_solver(tampered)


def test_quantitative_reverse_percentage_decimal_tolerance():
    ans, tol, _ = solve_quantitative("percentages", {"variant": "reverse", "p_inc": 25})
    assert ans == "20"
    assert tol == 0.0

    ans_dec, tol_dec, _ = solve_quantitative("percentages", {"variant": "reverse", "p_inc": 15})
    # 15 / 115 * 100 = 13.0434 -> 13.04 with 0.01 tolerance
    assert ans_dec == "13.04"
    assert tol_dec == 0.01
