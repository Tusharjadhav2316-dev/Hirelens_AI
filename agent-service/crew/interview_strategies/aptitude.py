import os
import secrets
from typing import Dict, Any, List, Tuple

from fastapi import HTTPException

from schemas.role_intelligence import RoleIntelligence
from schemas.trainer_session import PlannedQuestion, InterviewTrainerSession
from schemas.interview_contracts import InterviewPlanRequest, InterviewEvaluateRequest
from schemas.answer_evaluation import AnswerEvaluation, EvaluationDimension
from schemas.aptitude import ServerAnswerKeyRecord
from crew.interview_strategies.base import ModeStrategy, compute_difficulty_ramp
from tools.aptitude_generators import (
    QUANTITATIVE_SUBTOPICS,
    LOGICAL_SUBTOPICS,
    VERBAL_SUBTOPICS,
    generate_verified_item,
    generate_verbal_mcq,
)


def aptitude_mode_enabled() -> bool:
    return os.environ.get("INTERVIEW_MODE_APTITUDE_ENABLED", "true").lower() != "false"


class AptitudeStrategy(ModeStrategy):
    mode = "aptitude"

    def plan(
        self,
        req: InterviewPlanRequest,
        role_intel: RoleIntelligence,
    ) -> Tuple[List[PlannedQuestion], List[str], Dict[str, Any]]:
        if not aptitude_mode_enabled():
            raise ValueError("PLANNING_FAILED: Aptitude mode is currently disabled (coming soon).")

        count = req.planned_question_count
        ramp = compute_difficulty_ramp(req.difficulty, count)
        plan_notes: List[str] = [
            "Aptitude mode evaluates objective quantitative, logical, and verbal reasoning and intentionally ignores resume, company, and job description."
        ]

        # Even category rotation across quantitative, logical, and optional 1-2 verbal slots
        verbal_enabled = os.environ.get("INTERVIEW_APTITUDE_VERBAL_ENABLED", "true").lower() != "false"
        slots: List[Tuple[str, str]] = []
        q_idx = 0
        l_idx = 0
        v_idx = 0
        for i in range(count):
            if verbal_enabled and count >= 3 and i % 4 == 3:
                slots.append(("verbal", VERBAL_SUBTOPICS[v_idx % len(VERBAL_SUBTOPICS)]))
                v_idx += 1
            elif i % 2 == 0:
                slots.append(("quantitative", QUANTITATIVE_SUBTOPICS[q_idx % len(QUANTITATIVE_SUBTOPICS)]))
                q_idx += 1
            else:
                slots.append(("logical", LOGICAL_SUBTOPICS[l_idx % len(LOGICAL_SUBTOPICS)]))
                l_idx += 1

        question_plan: List[PlannedQuestion] = []
        answer_keys: Dict[str, Any] = {}
        verbal_replaced = False
        base_seed = secrets.randbelow(2_000_000_000)

        for idx in range(count):
            cat, subtopic = slots[idx]
            diff = ramp[idx]
            seed = base_seed + idx * 7919
            item = None

            if cat == "verbal":
                item = generate_verbal_mcq(subtopic=subtopic, seed=seed, difficulty=diff)
                if item is None:
                    verbal_replaced = True
                    fallback_cat = "logical" if idx % 2 == 1 else "quantitative"
                    fallback_sub = (
                        LOGICAL_SUBTOPICS[idx % len(LOGICAL_SUBTOPICS)]
                        if fallback_cat == "logical"
                        else QUANTITATIVE_SUBTOPICS[idx % len(QUANTITATIVE_SUBTOPICS)]
                    )
                    try:
                        item = generate_verified_item(fallback_cat, fallback_sub, seed, diff)
                    except Exception:
                        item = generate_verified_item("quantitative", "percentages", seed + 99, diff)
            else:
                try:
                    item = generate_verified_item(cat, subtopic, seed, diff)
                except Exception:
                    # Try next deterministic category if specific subtopic generator fails bounds
                    alt_cat = "quantitative" if cat == "logical" else "logical"
                    alt_sub = QUANTITATIVE_SUBTOPICS[0] if alt_cat == "quantitative" else LOGICAL_SUBTOPICS[0]
                    try:
                        item = generate_verified_item(alt_cat, alt_sub, seed + 17, diff)
                    except Exception as err:
                        raise ValueError(f"PLANNING_FAILED: Unable to generate verified aptitude item ({str(err)})")

            q_id = f"q_{idx + 1}"
            key_record = ServerAnswerKeyRecord(
                question_id=q_id,
                category=item.category,
                subtopic=item.subtopic,
                format=item.format,
                correct_answer=item.correct_answer,
                correct_option_index=item.correct_option_index,
                tolerance=item.tolerance,
                explanation=item.explanation,
                verification=item.verification,
            )
            answer_keys[q_id] = key_record.model_dump()

            question_plan.append(
                PlannedQuestion(
                    id=q_id,
                    question=item.prompt,
                    category=item.category,
                    difficulty=item.difficulty,
                    format=item.format,
                    provenance="deterministic_generator" if item.verification == "deterministic" else "generated_practice",
                    source_basis="role_intelligence",
                    competency=item.subtopic,
                    verification=item.verification,
                    options=item.options,
                    subtopic=item.subtopic,
                    tolerance=item.tolerance,
                )
            )

        if verbal_replaced:
            plan_notes.append("Unverified verbal item(s) were replaced with solver-verified deterministic reasoning items.")

        if len(question_plan) != count or len(answer_keys) != count:
            raise ValueError("PLANNING_FAILED: Failed to validate answer keys for all aptitude slots.")

        return question_plan, plan_notes, answer_keys

    def evaluate(self, req: InterviewEvaluateRequest) -> AnswerEvaluation:
        """Backup wrapper; authoritative aptitude grading runs deterministically in Next.js against private/answerKeys."""
        return AnswerEvaluation(
            question_id=req.question_id,
            mode="aptitude",
            dimensions=[
                EvaluationDimension(
                    name="accuracy",
                    band="adequate",
                    evidence=f"Submitted objective aptitude response: '{req.answer_text[:100]}'",
                )
            ],
            strengths=["Recorded objective response cleanly."],
            improvements=[],
            suggested_direction="",
            follow_up_recommended=False,
            evaluator_version="day11-v1",
        )

    def report_sections(self, session: InterviewTrainerSession) -> List[str]:
        return ["overview", "aptitude_accuracy", "timing_summary", "per_question_review"]
