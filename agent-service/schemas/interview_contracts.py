from typing import List, Dict, Any, Optional, Literal
from pydantic import BaseModel, Field
from schemas.role_intelligence import RoleIntelligence
from schemas.trainer_session import InterviewMode, PlannedQuestion, CandidateContext
from schemas.answer_evaluation import EvaluationBand, EvaluationDimension, AnswerEvaluation


class InterviewPlanRequest(BaseModel):
    target_role: str = Field(..., min_length=1, max_length=120)
    interview_mode: InterviewMode = Field(default="technical")
    difficulty: Literal["beginner", "intermediate", "advanced"] = Field(default="intermediate")
    training_mode: Literal["coaching", "realistic_mock"] = Field(default="coaching")
    planned_question_count: int = Field(default=5, ge=1, le=15)
    time_per_question_seconds: int = Field(default=180, ge=30, le=900)
    focus_topics: List[str] = Field(default_factory=list, max_length=8)
    company_name: Optional[str] = Field(default=None, max_length=80)
    job_description: Optional[str] = Field(default=None, max_length=6000)
    candidate_context: Optional[CandidateContext] = Field(default=None)

    model_config = {
        "extra": "forbid"
    }


class InterviewPlanResponse(BaseModel):
    role_intelligence: RoleIntelligence
    question_plan: List[PlannedQuestion] = Field(..., min_length=1, max_length=15)
    answer_keys: Dict[str, Any] = Field(default_factory=dict)
    plan_notes: List[str] = Field(default_factory=list)

    model_config = {
        "extra": "forbid"
    }


class InterviewEvaluateRequest(BaseModel):
    session_id: str = Field(..., min_length=1)
    question_id: str = Field(..., min_length=1)
    question: str = Field(..., min_length=1)
    category: str = Field(default="General")
    difficulty: Literal["beginner", "intermediate", "advanced"] = Field(default="intermediate")
    interview_mode: InterviewMode = Field(default="technical")
    training_mode: Literal["coaching", "realistic_mock"] = Field(default="coaching")
    target_role: str = Field(..., min_length=1, max_length=120)
    answer_text: str = Field(..., min_length=1, max_length=8000)
    job_description: Optional[str] = Field(default=None, max_length=6000)
    candidate_context: Optional[CandidateContext] = Field(default=None)
    speech_signals: Optional[Dict[str, Any]] = Field(default=None)
    visual_signals: Optional[Dict[str, Any]] = Field(default=None)
    is_retry: bool = Field(default=False)
    question_format: Optional[str] = Field(default=None)
    question_competency: Optional[str] = Field(default=None)
    company_name: Optional[str] = Field(default=None, max_length=80)
    focus_topics: List[str] = Field(default_factory=list, max_length=8)

    model_config = {
        "extra": "forbid"
    }


class InterviewFollowUpRequest(BaseModel):
    session_id: str = Field(..., min_length=1)
    parent_question_id: str = Field(..., min_length=1)
    parent_question: str = Field(..., min_length=1)
    answer_text: str = Field(..., min_length=1, max_length=8000)
    follow_up_reason: Optional[str] = Field(default=None, max_length=500)
    category: str = Field(default="Follow-up")
    difficulty: Literal["beginner", "intermediate", "advanced"] = Field(default="intermediate")
    interview_mode: InterviewMode = Field(default="technical")
    target_role: str = Field(..., min_length=1, max_length=120)
    job_description: Optional[str] = Field(default=None, max_length=6000)
    candidate_context: Optional[CandidateContext] = Field(default=None)
    prior_questions: List[str] = Field(default_factory=list, max_length=30)

    model_config = {
        "extra": "forbid"
    }


class InterviewFollowUpResponse(BaseModel):
    parent_question_id: str = Field(..., min_length=1)
    question: str = Field(..., min_length=10, max_length=400)
    rationale: str = Field(default="", max_length=400)
    category: str = Field(default="Follow-up")
    difficulty: Literal["beginner", "intermediate", "advanced"] = Field(default="intermediate")
    provenance: Literal["generated_practice"] = "generated_practice"

    model_config = {
        "extra": "forbid"
    }


class InterviewReportRequest(BaseModel):
    session: Dict[str, Any]
    include_narrative: bool = Field(default=False)

    model_config = {
        "extra": "forbid"
    }
