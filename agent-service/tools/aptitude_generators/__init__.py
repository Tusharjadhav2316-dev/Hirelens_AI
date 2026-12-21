from schemas.aptitude import GeneratedAptitudeItem
from tools.aptitude_generators.quantitative import (
    QUANTITATIVE_SUBTOPICS,
    generate_quantitative,
    solve_quantitative,
)
from tools.aptitude_generators.logical import (
    LOGICAL_SUBTOPICS,
    generate_logical,
    solve_logical,
)
from tools.aptitude_generators.verbal import VERBAL_SUBTOPICS, generate_verbal_mcq


def verify_item_with_solver(item: GeneratedAptitudeItem) -> None:
    """Independently verify generated quantitative/logical items with solver and option invariants."""
    if item.category == "quantitative":
        recomputed, _, _ = solve_quantitative(item.subtopic, item.params)
        if recomputed != item.correct_answer:
            raise ValueError(f"Quantitative solver mismatch: {recomputed} != {item.correct_answer}")
    elif item.category == "logical":
        recomputed, _ = solve_logical(item.subtopic, item.params)
        if recomputed != item.correct_answer:
            raise ValueError(f"Logical solver mismatch: {recomputed} != {item.correct_answer}")

    if item.format == "mcq":
        if not item.options or len(item.options) != 4:
            raise ValueError("MCQ item must have exactly 4 options")
        if len(set(item.options)) != 4:
            raise ValueError("MCQ options must be unique")
        matches = [o for o in item.options if o == item.correct_answer]
        if len(matches) != 1:
            raise ValueError("MCQ must have exactly one option matching solver answer")


def generate_verified_item(
    category: str,
    subtopic: str,
    seed: int,
    difficulty: str = "intermediate",
) -> GeneratedAptitudeItem:
    """Generate and solver-verify a quantitative or logical item cleanly (bounded 5 seed retries)."""
    last_err: Exception = ValueError("Unknown generation failure")
    for offset in range(5):
        attempt_seed = seed + offset
        try:
            if category == "quantitative":
                item = generate_quantitative(subtopic, attempt_seed, difficulty)
            elif category == "logical":
                item = generate_logical(subtopic, attempt_seed, difficulty)
            else:
                raise ValueError(f"Unsupported deterministic category: {category}")
            verify_item_with_solver(item)
            return item
        except Exception as e:
            last_err = e
    raise ValueError(f"Failed solver verification for {category}/{subtopic}: {str(last_err)}")


__all__ = [
    "QUANTITATIVE_SUBTOPICS",
    "LOGICAL_SUBTOPICS",
    "VERBAL_SUBTOPICS",
    "generate_quantitative",
    "solve_quantitative",
    "generate_logical",
    "solve_logical",
    "generate_verbal_mcq",
    "verify_item_with_solver",
    "generate_verified_item",
]
