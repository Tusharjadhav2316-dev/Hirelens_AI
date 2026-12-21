import os
import sys
import asyncio
import json
import re
from typing import Optional, Dict, Any, List

# Ensure agent-service root directory is on Python path
AGENT_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AGENT_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AGENT_SERVICE_DIR)

from crewai import Agent, Crew, Process
from tools import (
    generate_cover_letter_tool,
    get_ats_analysis_tool,
    optimize_resume_section_tool,
    get_resume_tool,
    get_ats_analysis,
    optimize_resume_section,
    generate_cover_letter,
    prepare_interview_questions,
    search_jobs,
    analyze_skill_gap,
)
from tools.job_search_tools import build_resume_aware_job_query
from tools.openrouter_client import call_openrouter_api
from crew.agents.resume_agent import resume_agent
from crew.agents.ats_agent import ats_agent
from crew.agents.optimizer_agent import optimizer_agent
from crew.agents.career_agent import career_agent
from crew.agents.job_search_agent import job_search_agent
from crew.agents.interview_coach_agent import interview_coach_agent
from crew.workflows import detect_compound_intent, run_application_workflow_async, run_application_workflow
from crew.grounded_resume import generate_grounded_structured_resume
from crew.event_bus import EventBus
from crew import interview_manager
from schemas.interview_session import InterviewSessionState
from schemas.trainer_session import InterviewTrainerSession

manager = Agent(
    role="HireLens Career Agent Manager",
    goal="Understand what the user needs, delegate tasks to the appropriate specialized agent(s), and synthesize a final response.",
    backstory=(
        "You coordinate specialized career agents. You delegate tasks to domain specialists "
        "and never perform their specialized work yourself. You synthesize outputs into a coherent final answer."
    ),
    tools=[generate_cover_letter_tool],
    allow_delegation=True,
    max_iter=6,
)

def get_career_crew() -> Crew:
    return Crew(
        agents=[
            resume_agent,
            ats_agent,
            optimizer_agent,
            career_agent,
            job_search_agent,
            interview_coach_agent,
        ],
        manager_agent=manager,
        process=Process.hierarchical,
        memory=False,
    )

def is_empty_resume_json(text: str) -> bool:
    """Helper to check if resume_text is empty or just an empty JSON object/template."""
    cleaned = (text or "").strip()
    if not cleaned or len(cleaned) < 15:
        return True
    if cleaned.startswith("{") and cleaned.endswith("}"):
        try:
            parsed = json.loads(cleaned)
            if not isinstance(parsed, dict) or not parsed:
                return True
            # Check if all top-level keys contain empty values/arrays
            has_content = False
            for v in parsed.values():
                if v and (isinstance(v, str) or (isinstance(v, list) and len(v) > 0) or (isinstance(v, dict) and len(v) > 0)):
                    has_content = True
                    break
            return not has_content
        except Exception:
            return True
    return False

def classify_manager_intent(
    message: str,
    has_jd: bool = False,
    has_active_interview_session: bool = False,
    trainer_session: Optional[InterviewTrainerSession] = None,
) -> str:
    """
    Accurate word-boundary multi-feature intent classifier with LLM tie-breaker.
    Prevents substring misfires (e.g. typos like 'latset' matching 'ats') and
    supports all HireLens agent features reliably.
    """
    if trainer_session is not None:
        return "interview_trainer"
    if has_active_interview_session:
        return "interview_prep"

    if detect_compound_intent(message, has_jd=has_jd) == "application_workflow":
        return "application_workflow"

    clean = (message or "").lower().strip()
    if not clean:
        return "career_qa"

    # Explicit structured-resume creation from scratch / reference document
    if re.search(r"\b(build|create|format|structure|convert)\b", clean) and re.search(r"\b(resume|cv)\b", clean):
        if not re.search(r"\b(jobs?|internships?|ats|score|skill|gap|cover\s*letter|interview)\b", clean):
            return "build_resume"

    scores: Dict[str, int] = {
        "job_search": 0,
        "ats_score": 0,
        "skill_gap": 0,
        "optimize_resume": 0,
        "cover_letter": 0,
        "interview_prep": 0,
        "build_resume": 0,
    }

    # 1. Job & Internship Search
    if re.search(r"\b(jobs?|internships?|interns?|openings?|vacanc(?:y|ies)|hiring|opportunities)\b", clean):
        scores["job_search"] += 4
    if re.search(r"\b(find|search|latest|recent|remote|apply)\b", clean) and re.search(r"\b(jobs?|internships?|interns?|roles?|positions?|openings?|work)\b", clean):
        scores["job_search"] += 3

    # 2. ATS Score & Resume Audit (word boundaries ONLY — never substring 'ats' inside words!)
    if re.search(r"\b(ats|ats\s*score|ats\s*check|score|audit|rate|parseability)\b", clean):
        scores["ats_score"] += 4
    if re.search(r"\b(analyze|check|evaluate|scan)\b", clean) and re.search(r"\b(ats|resume|cv|score)\b", clean):
        if not re.search(r"\b(jobs?|internships?|interns?|openings?|skill\s*gaps?|missing)\b", clean):
            scores["ats_score"] += 3

    # 3. Skill Gap / JD Match
    if re.search(r"\b(skill\s*gaps?|missing\s+skills?|jd\s*match|job\s*match|compare|compatibility)\b", clean):
        scores["skill_gap"] += 4
    if re.search(r"\b(gap|missing)\b", clean) and re.search(r"\b(skills?|keywords?|requirements?|jd)\b", clean):
        scores["skill_gap"] += 3

    # 4. Resume Section Optimization
    if re.search(r"\b(improve|optimize|rewrite|reword|polish|strengthen|enhance|fix)\b", clean) and re.search(r"\b(resume|summary|experience|bullets?|projects?|cv|achievements?)\b", clean):
        scores["optimize_resume"] += 4

    # 5. Cover Letter Generation
    if re.search(r"\b(cover\s*letters?|motivation\s+letter|application\s+letter)\b", clean):
        scores["cover_letter"] += 5
    elif re.search(r"\bletter\b", clean) and re.search(r"\b(write|draft|generate|job|company|role)\b", clean):
        scores["cover_letter"] += 3

    # 6. Interview Prep
    if re.search(r"\b(interviews?|mock\s+interview|interview\s+questions|interview\s+prep|practice\s+questions)\b", clean):
        scores["interview_prep"] += 5

    # 7. Build / Format Resume
    if re.search(r"\b(build|create|generate|format|parse|structure)\b", clean) and re.search(r"\b(resume|cv)\b", clean):
        scores["build_resume"] += 4

    ranked = sorted(scores.items(), key=lambda x: x[1], reverse=True)
    top_intent, top_score = ranked[0]
    second_score = ranked[1][1] if len(ranked) > 1 else 0

    if top_score >= 3 and top_score > second_score:
        return top_intent

    # Optional fast LLM tie-breaker for ambiguous or typo-heavy queries outside unit tests
    if not os.environ.get("PYTEST_CURRENT_TEST"):
        try:
            allowed = {
                "job_search", "ats_score", "skill_gap", "optimize_resume",
                "cover_letter", "interview_prep", "build_resume", "career_qa",
            }
            sys_p = (
                "Classify the user's career-assistant request into ONE label: "
                "job_search, ats_score, skill_gap, optimize_resume, cover_letter, interview_prep, build_resume, career_qa. "
                "Return ONLY the exact label."
            )
            res = call_openrouter_api(sys_p, f"User message: {message[:500]}", max_tokens=20)
            if res:
                label = res.strip().lower().splitlines()[0].strip().strip("`\"'.")
                if label in allowed:
                    return label
        except Exception:
            pass

    if top_score > 0:
        return top_intent
    return "career_qa"


def _extract_cover_letter_targets(message: str, effective_jd: str) -> tuple[str, str]:
    title = "Software Engineer"
    company = "Target Company"
    comp_m = re.search(r"\bat\s+([A-Z][A-Za-z0-9&.\- ]{1,40})", message or "")
    if comp_m:
        company = comp_m.group(1).strip().rstrip(".,;")
    role_m = re.search(r"\bfor\s+(?:a\s+|an\s+|the\s+)?([A-Za-z0-9/+.\- ]{2,45}?)\s+(?:role|position|at\b|job\b)", message or "", re.IGNORECASE)
    if role_m:
        title = role_m.group(1).strip()
    elif effective_jd and "role" in effective_jd.lower():
        first_line = effective_jd.strip().splitlines()[0][:60].strip()
        if first_line:
            title = first_line
    return title, company


async def process_manager_request_async(
    message: str,
    resume_text: str,
    job_description: Optional[str] = None,
    attachments: Optional[List[Dict[str, Any]]] = None,
    internal_jwt: Optional[str] = None,
    bus: Optional[EventBus] = None,
    interview_session: Optional[InterviewSessionState] = None,
    trainer_session: Optional[InterviewTrainerSession] = None
) -> Dict[str, Any]:
    """
    Asynchronous Manager entry point.
    Executes compound application workflows or delegates single-intent tool workflows cleanly.
    Emits real NDJSON events, real structured artifacts, and friendly conversational responses.
    """
    effective_resume = resume_text or ""
    effective_jd = job_description or ""

    # Infer resume_text and job_description from attachments if present
    if attachments:
        for att in attachments:
            name_lower = att.get("name", "").lower()
            text = att.get("extractedText", "").strip()
            if not text:
                continue

            # Diagnostic log (safe metadata only, no sensitive content)
            print(f"[Attachment Context] Document '{att.get('name')}' attached. Character count: {len(text)}")

            if ("resume" in name_lower or "cv" in name_lower) or is_empty_resume_json(effective_resume):
                effective_resume = text
            elif ("job" in name_lower or "jd" in name_lower or "description" in name_lower) and len(effective_jd.strip()) < 20:
                effective_jd = text
            elif is_empty_resume_json(effective_resume):
                effective_resume = text

    has_jd = bool(effective_jd and effective_jd.strip())
    clean = (message or "").lower().strip()
    has_active_interview_session = interview_session is not None and interview_session.status == "in_progress"
    intent = classify_manager_intent(
        message=message,
        has_jd=has_jd,
        has_active_interview_session=has_active_interview_session,
        trainer_session=trainer_session,
    )

    # Special check: Resume building from scratch / reference document request
    if intent == "build_resume":
        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "agent_started", "agent": "resume_agent"})

        if effective_resume and len(effective_resume.strip()) > 30 and not is_empty_resume_json(effective_resume):
            # Read reference resume & structure into grounded Resume object
            structured_res = generate_grounded_structured_resume(
                resume_text=effective_resume,
                target_role_or_instruction=message,
                job_description=effective_jd
            )

            art = {
                "type": "resume_preview",
                "status": "completed",
                "data": {
                    "resume": structured_res,
                    "summaryNote": "Structured ATS-optimized resume generated from reference document."
                }
            }
            msg_text = "I've analyzed your reference resume and generated a structured, ATS-optimized resume proposal. You can review, edit, and export it as a PDF in the Artifact Canvas."

            if bus:
                await bus.push({"type": "artifact", "artifact": art})
                await bus.push({"type": "message_delta", "agent": "resume_agent", "text": msg_text})
                await bus.push({"type": "agent_completed", "agent": "resume_agent"})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()

            return {"status": "single_intent_delegation", "message": msg_text, "artifacts": [art]}
        else:
            msg_text = (
                "To build an ATS-optimized resume, please upload or attach your reference resume (PDF, DOCX, TXT), "
                "or provide your details for the following sections:\n\n"
                "1. **Contact Info**: Full Name, Email, Phone, Location\n"
                "2. **Professional Summary**: 2-3 sentence overview\n"
                "3. **Work Experience**: Titles, companies, bullet points\n"
                "4. **Technical Skills**: Languages, frameworks, tools\n"
                "5. **Education**: Degrees, institutions\n\n"
                "Once provided, I will generate a structured, ATS-tailored resume proposal for you."
            )

            if bus:
                await bus.push({"type": "message_delta", "agent": "resume_agent", "text": msg_text})
                await bus.push({"type": "agent_completed", "agent": "resume_agent"})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()

            return {"status": "single_intent_delegation", "message": msg_text, "artifacts": []}

    if intent == "application_workflow":
        return await run_application_workflow_async(
            message=message,
            resume_text=effective_resume,
            job_description=effective_jd,
            attachments=attachments,
            internal_jwt=internal_jwt,
            bus=bus
        )

    # Route 1: ATS Score Analysis
    if intent == "ats_score":
        target_agent = "ats_agent"
        tool_name = "get_ats_analysis"

        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "agent_started", "agent": target_agent})
            await bus.push({"type": "tool_started", "agent": target_agent, "tool": tool_name})

        try:
            res_str = get_ats_analysis._run(
                resume_text=effective_resume,
                job_description=effective_jd,
                internal_jwt=internal_jwt
            )
            ats_data = json.loads(res_str) if isinstance(res_str, str) else res_str
            if bus:
                await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})

            if isinstance(ats_data, dict) and "error" in ats_data:
                art = {"type": "ats_score_card", "status": "failed", "data": {"error": ats_data["error"]}}
                msg_text = f"ATS Analysis error: {ats_data['error']}"
            else:
                ats_result_obj = ats_data.get("result") if (isinstance(ats_data, dict) and "result" in ats_data) else ats_data
                overall = 0
                if isinstance(ats_result_obj, dict):
                    overall = (
                        ats_result_obj.get("finalScore") or
                        ats_result_obj.get("overallScore") or
                        ats_result_obj.get("score") or
                        0
                    )
                    if "finalScore" in ats_result_obj and "overallScore" not in ats_result_obj:
                        ats_result_obj["overallScore"] = ats_result_obj["finalScore"]

                art = {
                    "type": "ats_score_card",
                    "status": "completed",
                    "source": "deterministic_hirelens_ats_engine",
                    "data": {
                        "result": ats_result_obj,
                        "explanation": f"Deterministic ATS Analysis completed. Score: {overall}/100."
                    }
                }
                msg_text = f"I've analyzed your resume against the deterministic ATS engine. Your overall ATS score is {overall}/100. Check the ATS Score Card artifact for the complete breakdown."

            if bus:
                await bus.push({"type": "artifact", "artifact": art})
                await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()

            return {"status": "single_intent_delegation", "artifacts": [art]}
        except Exception as e:
            err_msg = f"ATS analysis tool error: {str(e)}"
            if bus:
                await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})
                await bus.push({"type": "error", "message": err_msg})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()
            return {"status": "failed", "error": err_msg}

    # Route 2: Targeted Resume Optimization
    elif intent == "optimize_resume":
        target_agent = "optimizer_agent"
        tool_name = "optimize_resume_section"

        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "agent_started", "agent": target_agent})
            await bus.push({"type": "tool_started", "agent": target_agent, "tool": tool_name})

        try:
            target_sec = "summary" if "summary" in clean else "experience"
            opt_res = optimize_resume_section._run(
                section=target_sec,
                content=effective_resume or "Candidate Experience",
                mode="ats",
                job_description=effective_jd,
                internal_jwt=internal_jwt
            )
            opt_data = json.loads(opt_res) if isinstance(opt_res, str) else opt_res
            if bus:
                await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})

            if isinstance(opt_data, dict) and "error" in opt_data:
                art = {"type": "resume_diff", "status": "failed", "data": {"error": opt_data["error"]}}
                msg_text = f"Resume optimization error: {opt_data['error']}"
            else:
                improved = ""
                if isinstance(opt_data, dict):
                    improved = opt_data.get("improvedContent") or opt_data.get("content") or json.dumps(opt_data)
                else:
                    improved = str(opt_res)

                art = {
                    "type": "resume_diff",
                    "status": "proposal_only",
                    "applied": False,
                    "data": {
                        "section": "experience",
                        "itemId": "exp_opt",
                        "before": (effective_resume[:250] + "...") if len(effective_resume) > 250 else (effective_resume or "Original Resume Content"),
                        "after": improved,
                        "rationale": "Optimized bullet points for ATS keyword visibility without inventing unevidenced skills."
                    }
                }
                msg_text = "I've generated an optimized proposal for your resume section. Review the proposed diff in the Artifact Canvas."

            if bus:
                await bus.push({"type": "artifact", "artifact": art})
                await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()

            return {"status": "single_intent_delegation", "artifacts": [art]}
        except Exception as e:
            err_msg = f"Resume optimization tool error: {str(e)}"
            if bus:
                await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})
                await bus.push({"type": "error", "message": err_msg})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()
            return {"status": "failed", "error": err_msg}

    # Route 3: Cover Letter Generation
    elif intent == "cover_letter":
        target_agent = "manager"
        tool_name = "generate_cover_letter"

        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "tool_started", "agent": "manager", "tool": tool_name})

        try:
            target_job_title, target_company = _extract_cover_letter_targets(message, effective_jd)
            cl_res = generate_cover_letter._run(
                job_title=target_job_title,
                company=target_company,
                job_description=effective_jd,
                resume_text=effective_resume,
                tone="Professional and Confident",
                internal_jwt=internal_jwt
            )
            cl_data = json.loads(cl_res) if isinstance(cl_res, str) else cl_res
            if bus:
                await bus.push({"type": "tool_completed", "agent": "manager", "tool": tool_name})

            if isinstance(cl_data, dict) and "error" in cl_data:
                art = {"type": "cover_letter_preview", "status": "failed", "data": {"error": cl_data["error"]}}
                msg_text = f"Cover letter error: {cl_data['error']}"
            else:
                cl_content = ""
                if isinstance(cl_data, dict):
                    cl_content = cl_data.get("coverLetter") or cl_data.get("content") or json.dumps(cl_data)
                else:
                    cl_content = str(cl_res)

                art = {
                    "type": "cover_letter_preview",
                    "status": "completed",
                    "data": {
                        "content": cl_content,
                        "jobTitle": target_job_title,
                        "companyName": target_company
                    }
                }
                msg_text = "I've generated a tailored cover letter based on your resume and target role. You can review and edit it in the Artifact Canvas."

            if bus:
                await bus.push({"type": "artifact", "artifact": art})
                await bus.push({"type": "message_delta", "agent": "manager", "text": msg_text})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()

            return {"status": "single_intent_delegation", "artifacts": [art]}
        except Exception as e:
            err_msg = f"Cover letter generation tool error: {str(e)}"
            if bus:
                await bus.push({"type": "tool_completed", "agent": "manager", "tool": tool_name})
                await bus.push({"type": "error", "message": err_msg})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()
            return {"status": "failed", "error": err_msg}

    # Route 4t: AI Interview Trainer (Sprint 10 Multimodal & Adaptive Training Engine)
    elif intent == "interview_trainer" and trainer_session is not None:
        target_agent = "interview_coach_agent"

        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "agent_started", "agent": target_agent})

        try:
            if message and len(message.strip()) > 0 and not any(k in clean for k in ["start", "restart", "new session", "begin"]):
                # Route 4t-1: Process candidate trainer answer
                tool_name = "evaluate_interview_answer"
                if bus:
                    await bus.push({"type": "tool_started", "agent": target_agent, "tool": tool_name})

                proc_res = interview_manager.process_trainer_answer(
                    session=trainer_session,
                    answer=message.strip(),
                    resume_text=effective_resume,
                    job_description=effective_jd
                )
                session = proc_res["session"]
                feedback = proc_res["feedback"]
                next_q = proc_res.get("next_question")
                is_follow_up = proc_res.get("is_follow_up", False)
                retry_offered = proc_res.get("retry_offered", False)
                art = proc_res["artifact"]

                if bus:
                    await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})

                artifacts_list = [art]

                if session.status == "completed":
                    msg_text = "Great work! You have completed your interview training session. Review your full qualitative feedback report in the Artifact Canvas."
                elif retry_offered:
                    msg_text = (
                        "I've provided structured coaching on your answer. "
                        "You may try answering this question once more to apply the coaching feedback, or advance to the next question."
                    )
                elif is_follow_up:
                    msg_text = f"Thanks for your response! Let's explore that a bit deeper:\n\n**Follow-Up Question**: {next_q.question if next_q else ''}"
                else:
                    msg_text = f"Feedback evaluated. Moving to the next question (Difficulty: {session.difficulty.capitalize()}):\n\n**Next Question**: {next_q.question if next_q else ''}"

                if bus:
                    for a_item in artifacts_list:
                        await bus.push({"type": "artifact", "artifact": a_item})
                    await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                    await bus.push({"type": "agent_completed", "agent": target_agent})
                    await bus.push({"type": "agent_completed", "agent": "manager"})
                    await bus.push({"type": "completed"})
                    await bus.push_end()

                return {
                    "status": "single_intent_delegation",
                    "message": msg_text,
                    "artifacts": artifacts_list,
                    "trainer_session": session.model_dump()
                }
            else:
                # Route 4t-0: Present initial or active trainer question
                pres = interview_manager.present_trainer_question(
                    session=trainer_session,
                    resume_text=effective_resume,
                    job_description=effective_jd
                )
                session = pres["session"]
                active_q = pres.get("active_question")

                art = {
                    "type": "trainer_question_card",
                    "status": "completed",
                    "data": {
                        "session_id": session.session_id,
                        "target_role": session.target_role,
                        "question_index": session.question_index,
                        "active_question": active_q.model_dump() if active_q else None,
                        "is_follow_up": False,
                        "difficulty": session.difficulty,
                        "training_mode": session.training_mode
                    }
                }
                msg_text = f"Welcome to your AI Interview Training for {session.target_role} ({session.training_mode.replace('_', ' ').capitalize()} mode).\n\n**Question 1**: {active_q.question if active_q else ''}"

                if bus:
                    await bus.push({"type": "artifact", "artifact": art})
                    await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                    await bus.push({"type": "agent_completed", "agent": target_agent})
                    await bus.push({"type": "agent_completed", "agent": "manager"})
                    await bus.push({"type": "completed"})
                    await bus.push_end()

                return {
                    "status": "single_intent_delegation",
                    "message": msg_text,
                    "artifacts": [art],
                    "trainer_session": session.model_dump()
                }

        except Exception as e:
            err_msg = f"Interview trainer error: {str(e)}"
            if bus:
                await bus.push({"type": "error", "message": err_msg})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()
            return {"status": "failed", "error": err_msg}

    # Route 4: Mock Interview Session & Coaching (Sub-Router 4a/4b/4c)
    elif intent == "interview_prep":
        target_agent = "interview_coach_agent"

        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "agent_started", "agent": target_agent})

        try:
            if interview_session is None:
                # Route 4a: Start a new interview session
                tool_name = "prepare_interview_questions"
                if bus:
                    await bus.push({"type": "tool_started", "agent": target_agent, "tool": tool_name})

                detected_type = interview_manager.detect_interview_type(clean)
                detected_role = interview_manager.detect_target_role(clean, effective_resume)
                session = interview_manager.start_session(
                    interview_type=detected_type,
                    target_role=detected_role,
                    difficulty="intermediate",
                    resume_text=effective_resume,
                    job_description=effective_jd,
                    attachments=attachments
                )
                pres = interview_manager.present_question(
                    session=session,
                    resume_text=effective_resume,
                    job_description=effective_jd
                )
                active_q = pres.get("active_question")

                if bus:
                    await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})

                art = {
                    "type": "interview_question_card",
                    "status": "completed",
                    "data": {
                        "questions": [q.model_dump() for q in session.questions_asked],
                        "session": session.model_dump(),
                        "active_question": active_q.model_dump() if active_q else None
                    }
                }
                msg_text = f"I've started your {session.interview_type} mock interview for the {session.target_role} role (Difficulty: {session.difficulty.capitalize()}).\n\n**Question 1**: {active_q.question if active_q else ''}\n\nTake your time to type your response below."

                if bus:
                    await bus.push({"type": "artifact", "artifact": art})
                    await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                    await bus.push({"type": "agent_completed", "agent": target_agent})
                    await bus.push({"type": "agent_completed", "agent": "manager"})
                    await bus.push({"type": "completed"})
                    await bus.push_end()

                return {
                    "status": "single_intent_delegation",
                    "message": msg_text,
                    "artifacts": [art],
                    "interview_session": session.model_dump()
                }

            elif message and len(message.strip()) > 0 and not any(k in clean for k in ["start", "restart", "new interview"]):
                # Route 4b: Process a submitted candidate answer
                tool_name = "evaluate_interview_answer"
                if bus:
                    await bus.push({"type": "tool_started", "agent": target_agent, "tool": tool_name})

                proc_res = interview_manager.process_answer(
                    session=interview_session,
                    answer=message.strip(),
                    resume_text=effective_resume,
                    job_description=effective_jd
                )
                session = proc_res["session"]
                feedback = proc_res["feedback"]
                next_q = proc_res.get("next_question")
                is_follow_up = proc_res.get("is_follow_up", False)

                if bus:
                    await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})

                feedback_art = {
                    "type": "interview_feedback_card",
                    "status": "completed",
                    "data": feedback if isinstance(feedback, dict) else {"raw_feedback": str(feedback)}
                }

                if session.status == "completed":
                    if bus:
                        await bus.push({"type": "tool_started", "agent": target_agent, "tool": "generate_interview_report"})
                    report_data = proc_res.get("report")
                    if not report_data:
                        _, report_data = interview_manager.complete_session(session)
                    if bus:
                        await bus.push({"type": "tool_completed", "agent": target_agent, "tool": "generate_interview_report"})

                    report_art = {
                        "type": "interview_report_card",
                        "status": "completed",
                        "data": report_data
                    }
                    artifacts_list = [feedback_art, report_art]
                    msg_text = "Great job! You have completed all questions in this mock interview session. Review your overall feedback and qualitative report in the Artifact Canvas."
                else:
                    question_art = {
                        "type": "interview_question_card",
                        "status": "completed",
                        "data": {
                            "questions": [q.model_dump() for q in session.questions_asked],
                            "session": session.model_dump(),
                            "active_question": next_q.model_dump() if next_q else None,
                            "latest_feedback": feedback,
                            "is_follow_up": is_follow_up
                        }
                    }
                    artifacts_list = [feedback_art, question_art]
                    if is_follow_up:
                        msg_text = f"Thanks for your response! Let's dive a bit deeper:\n\n**Follow-Up Question**: {next_q.question if next_q else ''}"
                    else:
                        msg_text = f"Feedback evaluated (Difficulty is now {session.difficulty.capitalize()}).\n\n**Next Question**: {next_q.question if next_q else ''}"

                if bus:
                    for a_item in artifacts_list:
                        await bus.push({"type": "artifact", "artifact": a_item})
                    await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                    await bus.push({"type": "agent_completed", "agent": target_agent})
                    await bus.push({"type": "agent_completed", "agent": "manager"})
                    await bus.push({"type": "completed"})
                    await bus.push_end()

                return {
                    "status": "single_intent_delegation",
                    "message": msg_text,
                    "artifacts": artifacts_list,
                    "interview_session": session.model_dump()
                }

            else:
                # Route 4c: Session exists, re-present active question (idempotent)
                pres = interview_manager.present_question(
                    session=interview_session,
                    resume_text=effective_resume,
                    job_description=effective_jd
                )
                active_q = pres.get("active_question")

                art = {
                    "type": "interview_question_card",
                    "status": "completed",
                    "data": {
                        "questions": [q.model_dump() for q in interview_session.questions_asked],
                        "session": interview_session.model_dump(),
                        "active_question": active_q.model_dump() if active_q else None
                    }
                }
                msg_text = f"Continuing your mock interview session.\n\n**Active Question**: {active_q.question if active_q else ''}"

                if bus:
                    await bus.push({"type": "artifact", "artifact": art})
                    await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                    await bus.push({"type": "agent_completed", "agent": target_agent})
                    await bus.push({"type": "agent_completed", "agent": "manager"})
                    await bus.push({"type": "completed"})
                    await bus.push_end()

                return {
                    "status": "single_intent_delegation",
                    "message": msg_text,
                    "artifacts": [art],
                    "interview_session": interview_session.model_dump()
                }

        except Exception as e:
            err_msg = f"Interview prep tool error: {str(e)}"
            if bus:
                await bus.push({"type": "error", "message": err_msg})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()
            return {"status": "failed", "error": err_msg}

    # Route 5: Job & Internship Search (Live Multi-Provider Integration via Next.js)
    elif intent == "job_search":
        target_agent = "job_search_agent"
        tool_name = "search_jobs"

        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "agent_started", "agent": target_agent})
            await bus.push({"type": "tool_started", "agent": target_agent, "tool": tool_name})

        try:
            q_params = build_resume_aware_job_query(message, effective_resume)
            job_res = search_jobs._run(
                query=q_params["keywords"],
                location=q_params.get("location"),
                remote_only=bool(q_params.get("remote_only")),
                employment_type=q_params.get("employment_type"),
                posted_within_days=q_params.get("posted_within_days"),
                resume_text=effective_resume or None,
                internal_jwt=internal_jwt,
            )
            job_data = json.loads(job_res) if isinstance(job_res, str) else job_res
            if bus:
                await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})

            raw_status = job_data.get("status", "not_configured") if isinstance(job_data, dict) else "not_configured"
            raw_listings = job_data.get("listings", []) if isinstance(job_data, dict) else []

            formatted_listings = []
            for idx, item in enumerate(raw_listings):
                if not isinstance(item, dict):
                    continue
                formatted_listings.append({
                    "id": item.get("id") or f"job-{idx + 1}",
                    "title": item.get("title") or "Open Position",
                    "company": item.get("company") or "Company Confidential",
                    "location": item.get("location") or q_params.get("location") or "India",
                    "provider": item.get("source") or item.get("provider") or "job_board",
                    "url": item.get("url") or "",
                    "skills": item.get("relevant_skills") or item.get("skills") or [],
                    "employmentType": item.get("employment_type") or item.get("employmentType"),
                    "postedAt": item.get("posted_at") or item.get("postedAt"),
                    "remote": item.get("remote"),
                })

            card_status = "not_configured" if raw_status == "not_configured" else ("provider_error" if raw_status == "provider_error" and len(formatted_listings) == 0 else "configured")
            art = {
                "type": "job_result_card",
                "status": "completed",
                "data": {
                    "status": card_status,
                    "listings": formatted_listings,
                    "message": job_data.get("message") if isinstance(job_data, dict) else None,
                },
            }

            if card_status == "not_configured":
                msg_text = "Live job search integration isn't connected yet. You can view provider status details in the Job Results artifact card."
            elif len(formatted_listings) > 0:
                msg_text = (
                    f"I searched live job boards for **{q_params['keywords']}** in **{q_params.get('location') or 'India'}** "
                    f"and found **{len(formatted_listings)} matching opening(s)** tailored to your profile. "
                    "Review direct apply links and required skills in the Job Opportunities card."
                )
            else:
                msg_text = (
                    f"I searched live job boards for **{q_params['keywords']}** in **{q_params.get('location') or 'India'}**, "
                    "but no active openings matched those exact filters right now. Try broadening your role keywords or location in Job Matcher."
                )

            if bus:
                await bus.push({"type": "artifact", "artifact": art})
                await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()

            return {"status": "single_intent_delegation", "artifacts": [art]}
        except Exception as e:
            err_msg = f"Job search tool error: {str(e)}"
            if bus:
                await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})
                await bus.push({"type": "error", "message": err_msg})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()
            return {"status": "failed", "error": err_msg}

    # Route 6: Skill Gap Analysis
    elif intent == "skill_gap":
        target_agent = "job_search_agent"
        tool_name = "analyze_skill_gap"

        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "agent_started", "agent": target_agent})
            await bus.push({"type": "tool_started", "agent": target_agent, "tool": tool_name})

        try:
            sg_res = analyze_skill_gap._run(
                job_description=effective_jd or "Target Job Description",
                resume_text=effective_resume,
                internal_jwt=internal_jwt
            )
            sg_data = json.loads(sg_res) if isinstance(sg_res, str) else sg_res
            if bus:
                await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})

            if isinstance(sg_data, dict) and "error" in sg_data:
                art = {"type": "skill_gap_card", "status": "failed", "data": {"error": sg_data["error"]}}
                msg_text = f"Skill gap error: {sg_data['error']}"
            else:
                art = {
                    "type": "skill_gap_card",
                    "status": "completed",
                    "source": "deterministic_hirelens_jd_matcher",
                    "data": sg_data
                }
                match_score = sg_data.get("matchScore", 0) if isinstance(sg_data, dict) else 0
                msg_text = f"I've completed a skill gap analysis comparing your resume to the target role requirements. Match score: {match_score}%."

            if bus:
                await bus.push({"type": "artifact", "artifact": art})
                await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()

            return {"status": "single_intent_delegation", "artifacts": [art]}
        except Exception as e:
            err_msg = f"Skill gap tool error: {str(e)}"
            if bus:
                await bus.push({"type": "tool_completed", "agent": target_agent, "tool": tool_name})
                await bus.push({"type": "error", "message": err_msg})
                await bus.push({"type": "agent_completed", "agent": target_agent})
                await bus.push({"type": "agent_completed", "agent": "manager"})
                await bus.push({"type": "completed"})
                await bus.push_end()
            return {"status": "failed", "error": err_msg}

    # Route 7: Conversational & Grounded Inquiries ("hii", "Tell me my strongest skills", etc.)
    else:
        target_agent = "career_agent"
        if bus:
            await bus.push({"type": "agent_started", "agent": "manager"})
            await bus.push({"type": "agent_started", "agent": target_agent})

        msg_text = ""

        # Ground answer in uploaded resume if resume text is present
        if effective_resume and len(effective_resume.strip()) > 30 and not is_empty_resume_json(effective_resume):
            system_prompt = (
                "You are the HireLens AI Career Agent. Base your response ONLY on the provided candidate resume context. "
                "Never fabricate candidate experience, skills, or projects not mentioned in the resume. "
                "Be direct, encouraging, concise, and professional."
            )
            user_prompt = f"Candidate Resume Context:\n{effective_resume[:3000]}\n\nUser Question:\n{message}"
            llm_reply = call_openrouter_api(system_prompt, user_prompt, max_tokens=600)
            if llm_reply:
                msg_text = llm_reply

        if not msg_text:
            msg_text = (
                "Hello! I'm your HireLens AI Career Agent. I'm here to assist you with every step of your job application:\n\n"
                "• **ATS Score Analysis**: Get a deterministic match score and keyword breakdown.\n"
                "• **Resume Optimization**: Improve bullet points and experience summaries for target roles.\n"
                "• **Tailored Cover Letters**: Craft compelling, customized cover letters.\n"
                "• **Skill Gap Analysis**: Identify missing keywords and skills required by employers.\n"
                "• **Interview Prep**: Practice with mock interview questions and structured feedback.\n\n"
                "How can I help you advance your career today?"
            )

        if bus:
            await bus.push({"type": "message_delta", "agent": target_agent, "text": msg_text})
            await bus.push({"type": "agent_completed", "agent": target_agent})
            await bus.push({"type": "agent_completed", "agent": "manager"})
            await bus.push({"type": "completed"})
            await bus.push_end()

        return {"status": "single_intent_delegation", "message": msg_text, "artifacts": []}

def process_manager_request(
    message: str,
    resume_text: str,
    job_description: Optional[str] = None,
    internal_jwt: Optional[str] = None,
    interview_session: Optional[InterviewSessionState] = None,
    trainer_session: Optional[InterviewTrainerSession] = None
) -> Dict[str, Any]:
    """Sync wrapper preserving Day 2/Day 5 API compatibility."""
    return asyncio.run(process_manager_request_async(
        message=message,
        resume_text=resume_text,
        job_description=job_description,
        internal_jwt=internal_jwt,
        bus=None,
        interview_session=interview_session,
        trainer_session=trainer_session
    ))
