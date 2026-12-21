import { ATSAnalysisResult } from "@/lib/atsAnalyzer";
import { JobMatchResult } from "@/lib/jdMatcher";
import { Resume } from "@/types/resume";

export type EventType =
  | "agent_started"
  | "agent_thinking"
  | "tool_started"
  | "tool_completed"
  | "artifact_generated"
  | "agent_completed"
  | "agent_error";

export interface AgentEventPayload {
  event: EventType;
  timestamp: string;
  agent_name?: string;
  tool_name?: string;
  data?: Record<string, any>;
  error?: string;
}

export interface AgentAction {
  tool: string;
  tool_input: Record<string, any>;
  log?: string;
}

export type AttachmentCategory = "resume" | "job_description" | "cover_letter" | "document";

export interface AgentAttachment {
  id: string;
  name: string;
  mimeType: string;
  category: AttachmentCategory;
  text?: string;
  extractedText?: string;
  size?: number;
  uploadedAt: number;
}

export interface AttachmentContext {
  id: string;
  name: string;
  mimeType: string;
  extractedText: string;
  category?: AttachmentCategory;
  size: number;
}

export interface AgentChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface AgentStreamPayload {
  messages: AgentChatMessage[];
  resume?: Resume;
  attachments?: AttachmentContext[];
  interview_session?: InterviewSessionState;
}

// 1. ATS Score Card Payload
export interface ATSScoreArtifactData {
  result: ATSAnalysisResult | any;
  explanation?: string;
}

// 2. Resume Diff Payload
export interface ResumeDiffArtifactData {
  section: string;
  itemId?: string;
  before: string;
  after: string;
  rationale: string;
}

// 3. Job Listing Item & Search Result Payload
export interface NormalizedJobListing {
  id: string;
  title: string;
  company: string;
  location: string;
  skills: string[];
  url?: string;
  provider?: string;
  employmentType?: string;
  postedAt?: string;
  remote?: boolean;
}

export interface JobResultArtifactData {
  status?: "configured" | "not_configured" | "provider_error";
  listings?: NormalizedJobListing[];
  message?: string;
}

// 4. Skill Gap Payload (reuses canonical JobMatchResult)
export interface SkillGapArtifactData extends Partial<JobMatchResult> {
  targetRole?: string;
  matchedKeywords: string[];
  missingKeywords: string[];
  matchScore: number;
}

// 5. Cover Letter Payload
export interface CoverLetterArtifactData {
  content: string;
  jobTitle?: string;
  companyName?: string;
}

// 6. Interview Question Item & Payload
export interface InterviewQuestionItem {
  id: string;
  question: string;
  category?: string;
  difficulty?: "Easy" | "Medium" | "Hard" | string;
  keyTips?: string[];
  isActive?: boolean;
  questionIndex?: number;
  totalQuestions?: number;
}

export interface InterviewQuestionArtifactData {
  questions: InterviewQuestionItem[];
  session?: InterviewSessionState;
  active_question?: InterviewQuestionItem | QuestionAskedRecord;
  latest_feedback?: Record<string, any>;
  is_follow_up?: boolean;
}

export interface QuestionAskedRecord {
  id: string;
  question: string;
  category?: string;
  difficulty?: string;
  format?: string;
  kind?: "base" | "follow_up";
  parent_id?: string | null;
  options?: string[];
  subtopic?: string;
  tolerance?: number | null;
  verification?: "deterministic" | "model_asserted" | null;
  provenance?: PlannedQuestion["provenance"];
  competency?: string | null;
}

export interface AnswerGivenRecord {
  questionId: string;
  answer: string;
  feedback?: Record<string, any>;
}

export interface InterviewSessionState {
  sessionId: string;
  interviewType: "hr" | "behavioral" | "technical" | "mixed";
  targetRole: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  questionIndex: number;
  questionsAsked: QuestionAskedRecord[];
  answersGiven: AnswerGivenRecord[];
  status: "in_progress" | "completed";
}

export interface InterviewFeedbackArtifactData {
  question: string;
  answer: string;
  clarity: string;
  structure: string;
  specificity: string;
  technical_depth: string;
  strengths: string[];
  improvements: string[];
  suggested_answer_direction: string;
}

export interface InterviewReportArtifactData {
  interview_type: string;
  target_role: string;
  questions_asked: number;
  readiness_by_category: Record<string, "Strong" | "Moderate" | "Needs Improvement">;
  strengths: string[];
  improvement_areas: string[];
  priority_topics: string[];
  note?: string;
}

// Sprint 10 AI Interview Trainer Schemas
export interface CategoryWeightItem {
  category: string;
  weight: number;
}

export interface RoleIntelligenceData {
  target_role: string;
  role_summary: string;
  likely_competencies: string[];
  interview_categories: CategoryWeightItem[];
  technical_balance: "mostly_technical" | "balanced" | "mostly_non_technical";
  suggested_topics: string[];
  evidence_basis: "job_description" | "role_inference" | "role_inference_plus_resume";
  assumptions: string[];
}

export type InterviewMode =
  | "technical"
  | "hr_behavioral"
  | "aptitude"
  | "company_specific"
  | "custom";

export type SessionPhase =
  | "planning"
  | "ready"
  | "awaiting_answer"
  | "evaluating"
  | "awaiting_followup"
  | "reporting"
  | "completed"
  | "paused"
  | "failed_recoverable"
  | "abandoned";

export interface CandidateContext {
  skills: string[];
  projects: Array<{ name: string; description: string; technologies: string[] }>;
  experience: Array<{ position: string; company: string; description: string; current: boolean }>;
  education: Array<{ degree: string; fieldOfStudy: string; institution: string }>;
  source: "resume" | "none";
  summary_text: string;
  content_hash: string;
  built_at?: string;
}

export interface PlannedQuestion {
  id: string;
  question: string;
  category: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  format?: string;
  provenance: "generated_practice" | "curated_standard" | "deterministic_generator" | "legacy_client_template";
  source_basis?: "role_intelligence" | "resume_project" | "focus_topic" | "job_description" | "legacy";
  competency?: string | null;
  verification?: "deterministic" | "model_asserted" | null;
  options?: string[] | null;
  subtopic?: string | null;
  tolerance?: number | null;
}

export interface AptitudeResult {
  question_id: string;
  category: "quantitative" | "logical" | "verbal" | string;
  subtopic: string;
  format: "mcq" | "numeric";
  correct: boolean;
  selected: string;
  correct_option: string;
  explanation: string;
  time_taken_ms: number;
  within_time: boolean;
  verification: "deterministic" | "model_asserted";
}

export interface EvaluationDimension {
  name: string;
  band: "strong" | "adequate" | "weak" | "not_assessed";
  evidence: string;
}

export interface AnswerEvaluation {
  question_id: string;
  mode: InterviewMode;
  dimensions: EvaluationDimension[];
  strengths: string[];
  improvements: string[];
  suggested_direction: string;
  follow_up_recommended: boolean;
  follow_up_reason?: string | null;
  star_applicable?: boolean | null;
  band_legend?: Record<string, string>;
  evaluator_version: string;
  raw_feedback?: Record<string, any> | null;
}

export interface TrainerAnswerRecord {
  question_id: string;
  answer: string;
  feedback?: Record<string, any>;
  evaluation?: AnswerEvaluation | Record<string, any> | null;
  speech_signals?: Record<string, any>;
  visual_signals?: Record<string, any>;
  retry_count?: number;
  attempts?: Array<{ answer: string; submitted_at?: string; retry_count: number }>;
  request_id?: string;
  time_taken_ms?: number;
  aptitude_result?: AptitudeResult | null;
  submitted_at?: string;
}

export interface InterviewTrainerSession {
  session_id: string;
  target_role: string;
  interview_type: "hr" | "behavioral" | "technical" | "mixed" | "role_specific";
  interview_mode?: InterviewMode;
  difficulty: "beginner" | "intermediate" | "advanced";
  training_mode: "coaching" | "realistic_mock";
  planned_question_count?: number;
  time_per_question_seconds?: number;
  focus_topics?: string[];
  company_name?: string | null;
  job_description?: string | null;
  candidate_context?: CandidateContext | null;
  role_intelligence?: RoleIntelligenceData | null;
  question_plan?: PlannedQuestion[];
  plan_notes?: string[];
  active_question_id?: string | null;
  question_index: number;
  base_completed?: number;
  follow_ups_used?: number;
  questions_asked: QuestionAskedRecord[];
  answers_given: TrainerAnswerRecord[];
  voice_enabled: boolean;
  camera_enabled: boolean;
  answer_mode?: "voice" | "typed";
  status: "setup" | "in_progress" | "paused" | "completed" | "abandoned";
  phase?: SessionPhase;
  last_request_id?: string | null;
  last_answer_response?: Record<string, any> | null;
  schema_version?: number;
  legacy_label?: string;
  started_at?: string;
  completed_at?: string;
  final_report?: Record<string, any>;
  created_at?: string;
  updated_at?: string;
}

export type TrainerSessionPatchAction =
  | { action: "append_turn"; question: QuestionAskedRecord; answer_record: TrainerAnswerRecord }
  | { action: "update_status"; status: "setup" | "in_progress" | "paused" | "completed" | "abandoned" }
  | { action: "save_report"; final_report: Record<string, any> };


// 7. Task Progress Payload
export interface TaskProgressArtifactData {
  label: string;
  percent: number;
}

// 8. Structured Resume Artifact Payload
export interface ResumeArtifactData {
  resume: Resume;
  targetRole?: string;
  summaryNote?: string;
}

// 9. Interview Setup Summary Payload
export interface InterviewSetupSummaryArtifactData {
  role_intelligence: RoleIntelligenceData;
  training_mode: "coaching" | "realistic_mock";
  difficulty: "beginner" | "intermediate" | "advanced";
  voice_enabled: boolean;
  camera_enabled: boolean;
}

// 10. Trainer Question Card Payload
export interface TrainerQuestionArtifactData {
  session_id: string;
  target_role: string;
  question_index: number;
  active_question?: QuestionAskedRecord | null;
  is_follow_up?: boolean;
  difficulty: string;
  training_mode: "coaching" | "realistic_mock";
  time_per_question_seconds?: number;
}

// 11. Trainer Answer Feedback Payload
export interface TrainerAnswerFeedbackArtifactData {
  session_id: string;
  feedback: Record<string, any>;
  aptitude_result?: AptitudeResult | null;
  speech_signals?: Record<string, any> | null;
  visual_signals?: Record<string, any> | null;
  retry_offered?: boolean;
  is_follow_up?: boolean;
  next_question?: QuestionAskedRecord | null;
  difficulty: string;
  training_mode: "coaching" | "realistic_mock";
}

export interface AptitudeSummaryReportData {
  correct_count: number;
  total_answered: number;
  accuracy_pct: number;
  avg_time_ms: number;
  within_time_count: number;
  by_category?: Record<
    string,
    { correct: number; total: number; accuracy_pct: number; avg_time_ms: number }
  >;
  item_review?: Array<{
    question_id: string;
    question: string;
    category: string;
    subtopic: string;
    format: "mcq" | "numeric" | string;
    correct: boolean;
    selected: string;
    correct_option: string;
    explanation: string;
    time_taken_ms: number;
    within_time: boolean;
    verification?: "deterministic" | "model_asserted" | string;
  }>;
}

// 12. Trainer Interview Report Payload
export interface TrainerInterviewReportArtifactData {
  session_id: string;
  target_role: string;
  interview_type?: string;
  interview_mode?: InterviewMode;
  training_mode: "coaching" | "realistic_mock";
  report_status?: "complete" | "partial" | "unavailable";
  status_reason?: string | null;
  questions_asked: number;
  planned_question_count?: number;
  follow_ups_used?: number;
  missing_evaluations?: string[];
  dimension_counts?: Array<{
    name: string;
    strong: number;
    adequate: number;
    weak: number;
    not_assessed: number;
  }>;
  readiness_by_category: Record<string, string>;
  strengths: string[];
  improvement_areas: string[];
  priority_topics: string[];
  next_practice_suggestions?: string[];
  delivery?: {
    answers_measured: number;
    total_answers: number;
    avg_words_per_minute?: number | null;
    total_fillers: number;
    total_long_pauses: number;
  } | null;
  visual?: {
    camera_enabled: boolean;
    answers_measured: number;
    avg_face_detected_ratio?: number | null;
    total_out_of_frame_events: number;
    framing_note?: string | null;
  } | null;
  aptitude_summary?: AptitudeSummaryReportData | null;
  provenance_notice?: string | null;
  requirement_coverage?: Array<{
    question_id: string;
    requirement: string;
    band: string;
    evidence: string;
  }>;
  focus_topic_performance?: Record<string, { bands: string[]; count: number }> | null;
  question_review?: Array<{
    question_id: string;
    question: string;
    category: string;
    kind: "base" | "follow_up";
    parent_id?: string | null;
    retry_count: number;
    attempts_count: number;
    answer_excerpt: string;
    evaluation_present: boolean;
    dimensions: Array<{ name: string; band: string; evidence: string }>;
    aptitude_result?: AptitudeResult | null;
  }>;
  band_legend?: Record<string, string>;
  narrative?: string | null;
  communication_summary?: {
    avg_words_per_minute?: number;
    total_fillers?: number;
    pace_assessment?: string;
    actionable_tip?: string;
  };
  visual_summary?: {
    camera_enabled: boolean;
    face_detected_ratio?: number;
    out_of_frame_events?: number;
    framing_note?: string;
  };
  completed_at?: string;
  note?: string;
}

// Closed Discriminated Union for Artifacts (14 Types)
export type ATSScoreArtifact = { id?: string; title?: string; type: "ats_score_card"; data: ATSScoreArtifactData };
export type ResumeDiffArtifact = { id?: string; title?: string; type: "resume_diff"; data: ResumeDiffArtifactData };
export type JobResultArtifact = { id?: string; title?: string; type: "job_result_card"; data: JobResultArtifactData };
export type SkillGapArtifact = { id?: string; title?: string; type: "skill_gap_card"; data: SkillGapArtifactData };
export type CoverLetterArtifact = { id?: string; title?: string; type: "cover_letter_preview"; data: CoverLetterArtifactData };
export type InterviewQuestionArtifact = { id?: string; title?: string; type: "interview_question_card"; data: InterviewQuestionArtifactData };
export type InterviewFeedbackArtifact = { id?: string; title?: string; type: "interview_feedback_card"; data: InterviewFeedbackArtifactData };
export type InterviewReportArtifact = { id?: string; title?: string; type: "interview_report_card"; data: InterviewReportArtifactData };
export type TaskProgressArtifact = { id?: string; title?: string; type: "task_progress"; data: TaskProgressArtifactData };
export type ResumeArtifact = { id?: string; title?: string; type: "resume_preview"; data: ResumeArtifactData };
export type InterviewSetupSummaryArtifact = { id?: string; title?: string; type: "interview_setup_summary"; data: InterviewSetupSummaryArtifactData };
export type TrainerQuestionArtifact = { id?: string; title?: string; type: "trainer_question_card"; data: TrainerQuestionArtifactData };
export type TrainerAnswerFeedbackArtifact = { id?: string; title?: string; type: "trainer_answer_feedback"; data: TrainerAnswerFeedbackArtifactData };
export type TrainerInterviewReportArtifact = { id?: string; title?: string; type: "trainer_interview_report"; data: TrainerInterviewReportArtifactData };

export type Artifact =
  | ATSScoreArtifact
  | ResumeDiffArtifact
  | JobResultArtifact
  | SkillGapArtifact
  | CoverLetterArtifact
  | InterviewQuestionArtifact
  | InterviewFeedbackArtifact
  | InterviewReportArtifact
  | TaskProgressArtifact
  | ResumeArtifact
  | InterviewSetupSummaryArtifact
  | TrainerQuestionArtifact
  | TrainerAnswerFeedbackArtifact
  | TrainerInterviewReportArtifact;

export interface AgentResponse {
  output: string;
  artifacts?: Artifact[];
  actions_taken?: AgentAction[];
}
