from typing import List, Dict, Any, Optional, Literal
from pydantic import BaseModel, Field

AptitudeCategory = Literal["quantitative", "logical", "verbal"]
AptitudeFormat = Literal["mcq", "numeric"]
AptitudeVerification = Literal["deterministic", "model_asserted"]


class GeneratedAptitudeItem(BaseModel):
    """Internal generator/solver result; answer & trace never sent directly to client."""
    category: AptitudeCategory
    subtopic: str = Field(..., min_length=1)
    difficulty: Literal["beginner", "intermediate", "advanced"] = "intermediate"
    format: AptitudeFormat = "mcq"
    prompt: str = Field(..., min_length=10, max_length=800)
    params: Dict[str, Any] = Field(default_factory=dict)
    options: Optional[List[str]] = Field(default=None)
    correct_answer: str = Field(..., min_length=1)
    correct_option_index: Optional[int] = Field(default=None, ge=0, le=3)
    tolerance: float = Field(default=0.0, ge=0.0)
    trace: str = Field(..., min_length=1)
    explanation: str = Field(..., min_length=5)
    verification: AptitudeVerification = "deterministic"
    seed: int = Field(default=0)

    model_config = {
        "extra": "forbid"
    }


class ServerAnswerKeyRecord(BaseModel):
    """Server-only record stored in users/{uid}/interviewTrainerSessions/{sid}/private/answerKeys."""
    question_id: str = Field(..., min_length=1)
    category: AptitudeCategory
    subtopic: str = Field(..., min_length=1)
    format: AptitudeFormat
    correct_answer: str = Field(..., min_length=1)
    correct_option_index: Optional[int] = Field(default=None, ge=0, le=3)
    tolerance: float = Field(default=0.0, ge=0.0)
    explanation: str = Field(..., min_length=1)
    verification: AptitudeVerification = "deterministic"

    model_config = {
        "extra": "forbid"
    }


class AptitudeResult(BaseModel):
    """Deterministic grading outcome per doc 05 §B4."""
    question_id: str = Field(..., min_length=1)
    category: AptitudeCategory
    subtopic: str = Field(..., min_length=1)
    format: AptitudeFormat
    correct: bool
    selected: str
    correct_option: str
    explanation: str
    time_taken_ms: int = Field(default=0, ge=0)
    within_time: bool = Field(default=True)
    verification: AptitudeVerification = "deterministic"

    model_config = {
        "extra": "forbid"
    }
