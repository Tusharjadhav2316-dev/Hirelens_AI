from typing import List, Dict, Any, Optional, Literal
from pydantic import BaseModel, Field
from schemas.trainer_session import InterviewMode

TrainerReportStatus = Literal["complete", "partial", "unavailable"]


class DimensionCountRow(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    strong: int = Field(default=0, ge=0)
    adequate: int = Field(default=0, ge=0)
    weak: int = Field(default=0, ge=0)
    not_assessed: int = Field(default=0, ge=0)

    model_config = {"extra": "forbid"}


class EvidenceStatement(BaseModel):
    text: str = Field(..., min_length=1, max_length=600)
    supporting_question_ids: List[str] = Field(default_factory=list)

    model_config = {"extra": "forbid"}


class DeliveryReportSection(BaseModel):
    answers_measured: int = Field(..., ge=1)
    total_answers: int = Field(..., ge=1)
    avg_words_per_minute: Optional[float] = Field(default=None, ge=0.0)
    total_fillers: int = Field(default=0, ge=0)
    total_long_pauses: int = Field(default=0, ge=0)

    model_config = {"extra": "forbid"}


class VisualReportSection(BaseModel):
    camera_enabled: bool = Field(default=True)
    answers_measured: int = Field(..., ge=1)
    avg_face_detected_ratio: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    total_out_of_frame_events: int = Field(default=0, ge=0)
    framing_note: Optional[str] = Field(default=None, max_length=300)

    model_config = {"extra": "forbid"}


class QuestionReviewItem(BaseModel):
    question_id: str = Field(..., min_length=1)
    question: str = Field(default="")
    category: str = Field(default="General")
    kind: Literal["base", "follow_up"] = Field(default="base")
    parent_id: Optional[str] = Field(default=None)
    retry_count: int = Field(default=0, ge=0)
    attempts_count: int = Field(default=1, ge=0)
    answer_excerpt: str = Field(default="")
    evaluation_present: bool = Field(default=False)
    dimensions: List[Dict[str, str]] = Field(default_factory=list)
    aptitude_result: Optional[Dict[str, Any]] = Field(default=None)

    model_config = {"extra": "forbid"}


class TrainerReport(BaseModel):
    """
    Server-generated Interview Trainer completion report computed exclusively
    from persisted session fields, evaluations, and validated signals.
    Strictly forbids invented numeric overall scores or hiring probabilities.
    """
    session_id: str = Field(..., min_length=1)
    target_role: str = Field(..., min_length=1)
    interview_type: str = Field(default="mixed")
    interview_mode: Optional[InterviewMode] = Field(default=None)
    training_mode: Literal["coaching", "realistic_mock"] = Field(default="coaching")
    report_status: TrainerReportStatus = Field(default="unavailable")
    status_reason: Optional[str] = Field(default=None)
    questions_asked: int = Field(default=0, ge=0)
    planned_question_count: int = Field(default=0, ge=0)
    follow_ups_used: int = Field(default=0, ge=0)
    missing_evaluations: List[str] = Field(default_factory=list)
    dimension_counts: List[DimensionCountRow] = Field(default_factory=list)
    readiness_by_category: Dict[str, str] = Field(default_factory=dict)
    strengths: List[str] = Field(default_factory=list)
    improvement_areas: List[str] = Field(default_factory=list)
    strength_evidence: List[EvidenceStatement] = Field(default_factory=list)
    improvement_evidence: List[EvidenceStatement] = Field(default_factory=list)
    priority_topics: List[str] = Field(default_factory=list)
    next_practice_suggestions: List[str] = Field(default_factory=list)
    delivery: Optional[DeliveryReportSection] = Field(default=None)
    visual: Optional[VisualReportSection] = Field(default=None)
    aptitude_summary: Optional[Dict[str, Any]] = Field(default=None)
    provenance_notice: Optional[str] = Field(default=None)
    requirement_coverage: List[Dict[str, Any]] = Field(default_factory=list)
    focus_topic_performance: Optional[Dict[str, Any]] = Field(default=None)
    question_review: List[QuestionReviewItem] = Field(default_factory=list)
    band_legend: Dict[str, str] = Field(default_factory=dict)
    narrative: Optional[str] = Field(default=None, max_length=1200)
    note: str = Field(default="")
    completed_at: str = Field(..., min_length=1)

    model_config = {"extra": "forbid"}
