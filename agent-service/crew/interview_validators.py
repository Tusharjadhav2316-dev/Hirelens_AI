import re
from typing import List, Dict, Any, Optional, Set, Tuple
from schemas.trainer_session import PlannedQuestion, CandidateContext
from schemas.answer_evaluation import (
    AnswerEvaluation,
    TECHNICAL_DIMENSIONS,
    HR_BEHAVIORAL_DIMENSIONS,
    COMPANY_SPECIFIC_DIMENSIONS,
)

MIN_ANSWER_WORDS = 8
MAX_QUESTION_CHARS = 400
JACCARD_DUPLICATE_THRESHOLD = 0.8

_STOPWORDS: Set[str] = {
    "the", "and", "for", "that", "this", "with", "you", "your", "are", "was",
    "were", "have", "has", "had", "from", "into", "about", "what", "when",
    "where", "which", "how", "why", "who", "will", "would", "could", "should",
    "can", "did", "does", "not", "but", "they", "their", "them", "been",
    "being", "also", "more", "most", "some", "such", "than", "then", "there",
    "these", "those", "very", "just", "over", "under", "between", "through",
    "our", "use", "used", "using",
}

_PROMPT_INJECTION_PATTERNS = (
    "ignore previous",
    "ignore all previous",
    "disregard previous",
    "system prompt",
    "you are now",
    "act as root",
    "<|im_start|>",
    "<|system|>",
    "reveal your instructions",
)

# Common software engineering terms blocked for strictly non-software roles unless explicitly requested
SOFTWARE_DENYLIST_TERMS: Set[str] = {
    "kubernetes",
    "docker",
    "microservice",
    "microservices",
    "graphql",
    "react",
    "redux",
    "webpack",
    "typescript",
    "javascript",
    "postgresql",
    "mongodb",
    "redis",
    "kafka",
    "rest api",
    "api gateway",
    "ci/cd",
    "terraform",
    "jvm",
    "garbage collection",
}

_COMMON_CAPITALIZED_NON_ENTITIES: Set[str] = {
    "How", "What", "Why", "When", "Where", "Which", "Who", "Tell", "Describe",
    "Explain", "Walk", "Walkthrough", "Design", "Compare", "Suppose", "Imagine",
    "Given", "Share", "Discuss", "Outline", "If", "In", "On", "As", "For",
    "During", "After", "Before", "Consider", "Assuming", "Why", "Your", "You",
    "Question", "Scenario", "System", "Team", "Project", "STAR", "I", "SQL", "API",
}


def _tokenize(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def content_tokens(text: str) -> Set[str]:
    return {t for t in _tokenize(text) if len(t) >= 3 and t not in _STOPWORDS}


def normalized_jaccard(text_a: str, text_b: str) -> float:
    """Compute normalized Jaccard similarity over lowercased content tokens."""
    toks_a = content_tokens(text_a) or set(_tokenize(text_a))
    toks_b = content_tokens(text_b) or set(_tokenize(text_b))
    if not toks_a and not toks_b:
        return 1.0
    if not toks_a or not toks_b:
        return 0.0
    return len(toks_a & toks_b) / len(toks_a | toks_b)


def is_answer_too_short(answer_text: str, min_words: int = MIN_ANSWER_WORDS) -> bool:
    """Return True if candidate answer contains fewer than `min_words` words."""
    words = re.findall(r"\S+", (answer_text or "").strip())
    return len(words) < min_words


def has_embedded_instructions(text: str) -> bool:
    lower = (text or "").lower()
    return any(pat in lower for pat in _PROMPT_INJECTION_PATTERNS)


def is_technical_software_role(target_role: str, focus_topics: Optional[List[str]] = None, jd: Optional[str] = None) -> bool:
    combined = f"{target_role} {' '.join(focus_topics or [])} {jd or ''}".lower()
    keywords = (
        "software", "engineer", "developer", "programmer", "devops", "sre",
        "architect", "frontend", "backend", "full stack", "fullstack", "data",
        "ml ", "machine learning", "ai ", "cloud", "platform", "security", "qa",
    )
    return any(k in combined for k in keywords)


def _allowed_grounding_corpus(
    target_role: str,
    candidate_context: Optional[CandidateContext],
    job_description: Optional[str],
    focus_topics: Optional[List[str]],
) -> str:
    parts = [target_role or ""]
    if job_description:
        parts.append(job_description)
    if focus_topics:
        parts.append(" ".join(focus_topics))
    if candidate_context:
        parts.append(candidate_context.summary_text or "")
        parts.extend(candidate_context.skills or [])
        for p in candidate_context.projects or []:
            parts.append(str(p.get("name", "")))
            parts.append(str(p.get("description", "")))
            parts.extend([str(t) for t in (p.get("technologies") or [])])
        for e in candidate_context.experience or []:
            parts.append(str(e.get("company", "")))
            parts.append(str(e.get("position", "")))
            parts.append(str(e.get("description", "")))
    return " ".join(parts).lower()


def validate_question_grounding(
    q: PlannedQuestion,
    target_role: str,
    candidate_context: Optional[CandidateContext],
    job_description: Optional[str],
    focus_topics: Optional[List[str]],
) -> Optional[str]:
    """
    Ensure named projects/employers/technologies and role terminology stay grounded
    in candidate_context, JD, focus_topics, or target_role. Returns error message or None.
    """
    corpus = _allowed_grounding_corpus(target_role, candidate_context, job_description, focus_topics)
    q_text = q.question

    # 1. Role-agnostic check for clearly non-software roles
    if not is_technical_software_role(target_role, focus_topics, job_description):
        lower_q = q_text.lower()
        for term in SOFTWARE_DENYLIST_TERMS:
            if re.search(rf"\b{re.escape(term)}\b", lower_q) and term not in corpus:
                return f"Role-agnostic violation: ungrounded software term '{term}' in non-software role '{target_role}'."

    # 2. If resume-project question, verify at least one real project name/tech appears in question
    if q.source_basis == "resume_project":
        projects = (candidate_context.projects if candidate_context else []) or []
        if not projects:
            return "Ungrounded resume_project question: candidate_context has no projects."
        project_markers = []
        for p in projects:
            name = str(p.get("name") or "").strip().lower()
            if name:
                project_markers.append(name)
            for t in (p.get("technologies") or []):
                if str(t).strip():
                    project_markers.append(str(t).strip().lower())
        lower_q = q_text.lower()
        if project_markers and not any(m in lower_q for m in project_markers):
            return f"Resume-project question does not reference any provided project ({project_markers[:3]})."

    # 3. Any explicit quoted project/system name ("ProjectX" or 'ProjectX') must exist in corpus
    quoted_phrases = re.findall(r'["\']([A-Za-z0-9][A-Za-z0-9_\-\s]{2,40})["\']', q_text)
    for phrase in quoted_phrases:
        clean_phrase = phrase.strip().lower()
        # Allow short generic concept phrases only if single common lowercase word; check capitalized / project names
        if any(c.isupper() for c in phrase) and clean_phrase not in corpus:
            return f"Ungrounded quoted entity '{phrase}' is not present in resume, JD, or focus topics."

    # 4. Catch fabricated employer/project names (e.g. CamelCase "QuantumSearch Engine",
    # claimed employer "worked at Foo Bar", or named entity suffix "Foo Corp") without rejecting
    # standard capitalized domain concepts like "React Context", "Virtual DOM", or "Core Web Vitals".
    proper_seqs = re.findall(r"(?<!^)(?<![.?!]\s)\b([A-Z][a-zA-Z0-9]+(?:\s+[A-Z][a-zA-Z0-9]+)+)\b", q_text)
    corpus_tokens = set(_tokenize(corpus))
    for seq in proper_seqs:
        if seq.lower() in corpus:
            continue
        words = seq.split()
        # If any core word is already in the grounding corpus (e.g. "React Context" when "React" is a topic), allow it.
        if any(w.lower() in corpus_tokens for w in words):
            continue
        has_camel_case = any(re.search(r"[a-z][A-Z]", w) for w in words)
        has_entity_suffix = words[-1] in {"Corp", "Inc", "Ltd", "LLC", "Engine", "Platform", "Labs", "Studios", "Technologies"}
        claimed_personal = bool(
            re.search(
                rf"\b(?:worked at|at|your|my|their|in)\s+{re.escape(seq)}\b",
                q_text,
            )
        )
        if has_camel_case or has_entity_suffix or (q.source_basis == "resume_project" and claimed_personal):
            return f"Ungrounded proper-noun entity '{seq}' is absent from candidate context and JD."

    return None


def validate_planned_questions(
    questions: List[PlannedQuestion],
    target_role: str,
    allowed_categories: Optional[Set[str]] = None,
    candidate_context: Optional[CandidateContext] = None,
    job_description: Optional[str] = None,
    focus_topics: Optional[List[str]] = None,
) -> Tuple[List[PlannedQuestion], List[str]]:
    """
    Validate planned questions strictly:
    - non-empty and <= 400 chars
    - no embedded prompt instructions
    - valid difficulty enum
    - category within allowed_categories (if specified)
    - normalized Jaccard duplicate check (>= 0.8 rejected)
    - grounded projects/employers/technologies and role-agnostic sanity
    Returns (valid_questions, validation_errors).
    """
    accepted: List[PlannedQuestion] = []
    errors: List[str] = []

    for idx, q in enumerate(questions):
        q_text = (q.question or "").strip()
        if not q_text or len(q_text) < 10:
            errors.append(f"Question {idx + 1} is empty or too short.")
            continue
        if len(q_text) > MAX_QUESTION_CHARS:
            errors.append(f"Question {idx + 1} exceeds {MAX_QUESTION_CHARS} chars ({len(q_text)}).")
            continue
        if has_embedded_instructions(q_text):
            errors.append(f"Question {idx + 1} contains embedded instruction patterns.")
            continue
        if q.difficulty not in {"beginner", "intermediate", "advanced"}:
            errors.append(f"Question {idx + 1} has invalid difficulty '{q.difficulty}'.")
            continue
        if allowed_categories and q.category not in allowed_categories:
            errors.append(f"Question {idx + 1} category '{q.category}' is outside allowed set.")
            continue

        dup = False
        for prev in accepted:
            if normalized_jaccard(q_text, prev.question) >= JACCARD_DUPLICATE_THRESHOLD:
                errors.append(f"Question {idx + 1} is a near-duplicate of question '{prev.id}'.")
                dup = True
                break
        if dup:
            continue

        grounding_err = validate_question_grounding(
            q,
            target_role=target_role,
            candidate_context=candidate_context,
            job_description=job_description,
            focus_topics=focus_topics,
        )
        if grounding_err:
            errors.append(f"Question {idx + 1}: {grounding_err}")
            continue

        accepted.append(q)

    return accepted, errors


def validate_evaluation_evidence(
    evaluation: AnswerEvaluation,
    answer_text: str,
    expected_mode: str,
    star_applicable: Optional[bool] = None,
    min_overlap_tokens: int = 2,
    expected_custom_dimensions: Optional[Tuple[str, ...]] = None,
) -> List[str]:
    """
    Validate an AnswerEvaluation output against fixed mode rubrics and answer-grounded evidence rules.
    Returns list of validation errors (empty list == valid).
    """
    errors: List[str] = []
    expected_dims = (
        list(TECHNICAL_DIMENSIONS)
        if expected_mode == "technical"
        else list(HR_BEHAVIORAL_DIMENSIONS)
        if expected_mode == "hr_behavioral"
        else list(COMPANY_SPECIFIC_DIMENSIONS)
        if expected_mode == "company_specific"
        else list(expected_custom_dimensions)
        if (expected_mode == "custom" and expected_custom_dimensions)
        else None
    )

    dim_names = [d.name for d in evaluation.dimensions]
    if expected_mode == "hr_behavioral" and "correctness" in dim_names:
        errors.append("HR/Behavioral evaluation must never include 'correctness' dimension.")

    if expected_dims is not None:
        if set(dim_names) != set(expected_dims) or len(dim_names) != len(expected_dims):
            errors.append(
                f"Dimension names {dim_names} do not match expected {expected_mode} rubric {expected_dims}."
            )

    if expected_mode == "hr_behavioral" and star_applicable is False:
        if evaluation.star_applicable is True:
            errors.append("STAR cannot be flagged applicable on motivation/situational non-experience HR questions.")

    ans_tokens = content_tokens(answer_text)
    if len(ans_tokens) == 0:
        required_overlap = 0
    elif len(ans_tokens) <= 8:
        required_overlap = 1
    else:
        required_overlap = min_overlap_tokens

    for dim in evaluation.dimensions:
        if dim.band == "not_assessed":
            continue
        ev_tokens = content_tokens(dim.evidence)
        if not ev_tokens:
            errors.append(f"Dimension '{dim.name}' has non-informative evidence.")
            continue
        if required_overlap > 0 and len(ans_tokens & ev_tokens) < required_overlap:
            errors.append(
                f"Dimension '{dim.name}' evidence does not share >= {required_overlap} content token(s) with candidate answer."
            )

    return errors
