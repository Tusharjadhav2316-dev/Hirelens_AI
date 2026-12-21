import os
import sys
import pytest
from pydantic import ValidationError

AGENT_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AGENT_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AGENT_SERVICE_DIR)

from schemas.answer_evaluation import (
    AnswerEvaluation,
    EvaluationDimension,
    BAND_LEGEND,
    TECHNICAL_DIMENSIONS,
    HR_BEHAVIORAL_DIMENSIONS,
)


def test_frozen_band_legend_and_dimension_constants():
    assert set(BAND_LEGEND.keys()) == {"strong", "adequate", "weak", "not_assessed"}
    assert TECHNICAL_DIMENSIONS == ("correctness", "depth", "reasoning", "trade_offs", "completeness")
    assert HR_BEHAVIORAL_DIMENSIONS == ("relevance", "clarity", "structure", "specific_example", "completeness")
    assert "correctness" not in HR_BEHAVIORAL_DIMENSIONS


def test_answer_evaluation_forbids_extra_fields_and_scores():
    with pytest.raises(ValidationError):
        AnswerEvaluation(
            question_id="q_1",
            mode="technical",
            dimensions=[EvaluationDimension(name="correctness", band="strong", evidence="Mentioned B-tree indexing.")],
            score=85,
        )

    with pytest.raises(ValidationError):
        EvaluationDimension(name="correctness", band="invalid_band", evidence="Quoted text")

    with pytest.raises(ValidationError):
        EvaluationDimension(name="correctness", band="strong", evidence="")
