from typing import List, Dict, Any, Optional, Literal
from pydantic import BaseModel, Field
from schemas.trainer_session import InterviewMode

EvaluationBand = Literal["strong", "adequate", "weak", "not_assessed"]

BAND_LEGEND: Dict[EvaluationBand, str] = {
    "strong": "Fully addressed with accurate reasoning and specific supporting content in the answer.",
    "adequate": "Addressed the core prompt with minor omissions or limited supporting detail.",
    "weak": "Largely unaddressed, unfocused, or containing material technical or logical errors.",
    "not_assessed": "Insufficient input in the answer to evaluate this dimension fairly.",
}

TECHNICAL_DIMENSIONS = (
    "correctness",
    "depth",
    "reasoning",
    "trade_offs",
    "completeness",
)

HR_BEHAVIORAL_DIMENSIONS = (
    "relevance",
    "clarity",
    "structure",
    "specific_example",
    "completeness",
)

COMPANY_SPECIFIC_DIMENSIONS = (
    "role_relevance",
    "jd_requirement_coverage",
    "clarity",
    "depth",
)


class EvaluationDimension(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    band: EvaluationBand
    evidence: str = Field(..., min_length=1, max_length=600)

    model_config = {
        "extra": "forbid"
    }


class AnswerEvaluation(BaseModel):
    question_id: str = Field(..., min_length=1)
    mode: InterviewMode
    dimensions: List[EvaluationDimension] = Field(..., min_length=1)
    strengths: List[str] = Field(default_factory=list, max_length=8)
    improvements: List[str] = Field(default_factory=list, max_length=8)
    suggested_direction: str = Field(default="", max_length=1000)
    follow_up_recommended: bool = Field(default=False)
    follow_up_reason: Optional[str] = Field(default=None, max_length=400)
    star_applicable: Optional[bool] = Field(default=None)
    band_legend: Dict[str, str] = Field(default_factory=lambda: dict(BAND_LEGEND))
    evaluator_version: str = Field(default="day10-v1")
    raw_feedback: Optional[Dict[str, Any]] = Field(default=None)

    model_config = {
        "extra": "forbid"
    }
