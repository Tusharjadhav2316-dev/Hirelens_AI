from typing import List, Dict, Any, Optional, Literal
from pydantic import BaseModel, Field
from schemas.role_intelligence import RoleIntelligence
from schemas.interview_session import QuestionAskedRecord

InterviewMode = Literal["technical", "hr_behavioral", "aptitude", "company_specific", "custom"]
LegacyInterviewType = Literal["hr", "behavioral", "technical", "mixed", "role_specific"]
SessionPhase = Literal[
    "planning",
    "ready",
    "awaiting_answer",
    "evaluating",
    "awaiting_followup",
    "reporting",
    "completed",
    "paused",
    "failed_recoverable",
    "abandoned",
]

_MODE_TO_LEGACY_TYPE: Dict[str, LegacyInterviewType] = {
    "technical": "technical",
    "hr_behavioral": "behavioral",
    "company_specific": "role_specific",
    "custom": "role_specific",
    "aptitude": "mixed",
}


def legacy_interview_type(mode: str) -> LegacyInterviewType:
    """Map canonical Sprint 12 interview_mode onto legacy interview_type enum for backward compatibility."""
    return _MODE_TO_LEGACY_TYPE.get(mode, "mixed")


class CandidateContext(BaseModel):
    """Bounded, PII-free structured summary built from a candidate resume at session creation."""
    skills: List[str] = Field(default_factory=list, max_length=40)
    projects: List[Dict[str, Any]] = Field(default_factory=list, max_length=12)
    experience: List[Dict[str, Any]] = Field(default_factory=list, max_length=12)
    education: List[Dict[str, Any]] = Field(default_factory=list, max_length=8)
    source: Literal["resume", "none"] = Field(default="none")
    summary_text: str = Field(default="", max_length=3000)
    content_hash: str = Field(default="")
    built_at: Optional[str] = Field(default=None)

    model_config = {
        "extra": "forbid"
    }


class PlannedQuestion(BaseModel):
    """Authoritative server-planned base question stored in question_plan."""
    id: str = Field(..., min_length=1)
    question: str = Field(..., min_length=5)
    category: str = Field(default="General")
    difficulty: Literal["beginner", "intermediate", "advanced"] = Field(default="intermediate")
    format: str = Field(default="open_ended")
    provenance: Literal[
        "generated_practice",
        "curated_standard",
        "deterministic_generator",
        "legacy_client_template",
    ] = Field(default="generated_practice")
    source_basis: Literal["role_intelligence", "resume_project", "focus_topic", "job_description", "legacy"] = Field(
        default="role_intelligence"
    )
    competency: Optional[str] = Field(default=None)
    verification: Optional[Literal["deterministic", "model_asserted"]] = Field(default=None)
    options: Optional[List[str]] = Field(default=None)
    subtopic: Optional[str] = Field(default=None)
    tolerance: Optional[float] = Field(default=None, ge=0.0)

    model_config = {
        "extra": "forbid"
    }


class TrainerAnswerRecord(BaseModel):
    question_id: str = Field(..., description="ID of the question being answered")
    answer: str = Field(..., description="Transcript text or typed response")
    feedback: Optional[Dict[str, Any]] = Field(default=None, description="Structured feedback on the answer")
    evaluation: Optional[Dict[str, Any]] = Field(default=None, description="Canonical AnswerEvaluation payload")
    speech_signals: Optional[Dict[str, Any]] = Field(default=None, description="Observable speech and delivery signals")
    visual_signals: Optional[Dict[str, Any]] = Field(default=None, description="Geometric visual framing signals")
    retry_count: int = Field(default=0, ge=0, le=1, description="Number of retries attempted for this question (max 1)")
    attempts: List[Dict[str, Any]] = Field(default_factory=list, description="Ordered submission attempts preserved on retry")
    request_id: Optional[str] = Field(default=None, description="Idempotency clientRequestId")
    time_taken_ms: Optional[int] = Field(default=None, ge=0, description="Answer duration in milliseconds")
    aptitude_result: Optional[Dict[str, Any]] = Field(default=None, description="Deterministic aptitude grading result")
    submitted_at: Optional[str] = Field(default=None, description="ISO timestamp of submission")

    model_config = {
        "extra": "forbid"
    }


class InterviewTrainerSession(BaseModel):
    session_id: str = Field(..., description="Unique UUID for this trainer session")
    target_role: str = Field(..., description="Target role name (source of truth from user)")
    interview_type: LegacyInterviewType = Field(
        default="mixed", description="Legacy category focus (derived from interview_mode)"
    )
    interview_mode: Optional[InterviewMode] = Field(
        default=None, description="Canonical Sprint 12 mode source of truth"
    )
    difficulty: Literal["beginner", "intermediate", "advanced"] = Field(
        default="intermediate", description="Target difficulty level"
    )
    training_mode: Literal["coaching", "realistic_mock"] = Field(
        default="coaching", description="Interactive coaching vs realistic mock mode"
    )
    planned_question_count: int = Field(
        default=5, ge=1, le=15, description="Authoritative planned base question count (1-15)"
    )
    time_per_question_seconds: int = Field(
        default=180, ge=30, le=900, description="Persisted per-question timer target in seconds"
    )
    focus_topics: List[str] = Field(default_factory=list, max_length=8, description="Candidate focus topics")
    company_name: Optional[str] = Field(default=None, max_length=80, description="Target company for company_specific mode")
    job_description: Optional[str] = Field(default=None, max_length=6000, description="Bounded job description text")
    candidate_context: Optional[CandidateContext] = Field(
        default=None, description="Bounded PII-free candidate context summary"
    )
    role_intelligence: Optional[RoleIntelligence] = Field(
        default=None, description="Structured role intelligence decomposition"
    )
    question_plan: List[PlannedQuestion] = Field(
        default_factory=list, description="Server-planned base question sequence"
    )
    plan_notes: List[str] = Field(default_factory=list, description="Planner transparency/reallocation notes")
    active_question_id: Optional[str] = Field(default=None, description="Authoritative active question ID")
    question_index: int = Field(default=0, ge=0, description="Current question index in progress")
    base_completed: int = Field(default=0, ge=0, description="Completed base question count")
    follow_ups_used: int = Field(default=0, ge=0, description="Separate follow-up turn count")
    questions_asked: List[QuestionAskedRecord] = Field(
        default_factory=list, description="List of questions presented to candidate"
    )
    answers_given: List[TrainerAnswerRecord] = Field(
        default_factory=list, description="List of candidate answers and evaluations"
    )
    voice_enabled: bool = Field(default=True, description="Whether voice/mic input mode is enabled")
    camera_enabled: bool = Field(default=False, description="Whether camera framing assistance is enabled")
    answer_mode: Literal["voice", "typed"] = Field(default="voice", description="Primary answer modality")
    status: Literal["setup", "in_progress", "paused", "completed", "abandoned"] = Field(
        default="setup", description="Lifecycle state of the training session"
    )
    phase: SessionPhase = Field(default="planning", description="Server-authoritative sub-phase lock state")
    last_request_id: Optional[str] = Field(default=None, description="Last processed clientRequestId for idempotency")
    schema_version: int = Field(default=2, ge=1, description="Session schema version (1=legacy, 2=Sprint 12)")
    started_at: Optional[str] = Field(default=None, description="ISO timestamp of session start")
    completed_at: Optional[str] = Field(default=None, description="ISO timestamp of session completion")
    final_report: Optional[Dict[str, Any]] = Field(default=None, description="Final qualitative report data")
    created_at: Optional[str] = Field(default=None, description="ISO timestamp of session creation")
    updated_at: Optional[str] = Field(default=None, description="ISO timestamp of last update")

    model_config = {
        "extra": "forbid"
    }
