import re
from typing import List, Dict, Any, Optional
from crew.interview_validators import content_tokens, has_embedded_instructions, normalized_jaccard

_REQUIREMENT_CUE_RE = re.compile(
    r"\b(?:experience|required|requirement|proficient|proficiency|strong|ability|manage|design|"
    r"lead|partner|maintain|develop|analy[sz]e|oversee|coordinate|knowledge|skills?|must|"
    r"preferred|responsible|collaborate|curate|preserve|budget|stakeholder|strategy|"
    r"architect|optimize|deliver|implement|build)\b",
    re.IGNORECASE,
)

_BULLET_PREFIX_RE = re.compile(r"^\s*(?:[-*•●▪◦]|\d+[.)])\s+")

_ASSERTIVE_VERB_PATTERN = (
    r"(?:requires|mandates|expects|hires|values|believes|prioritizes|uses|operates|"
    r"maintains|prefers|offers|runs|conducts|holds|asks|emphasizes|enforces|is\s+known\s+for|"
    r"focuses\s+on|follows|has\s+\d+|has\s+(?:a|an)\s+(?:strict|unique|multi-step|panel|bar\s+raiser))"
)

_INTERVIEW_PROCESS_ASSERTION_RE = re.compile(
    r"\b\d+\s+(?:rounds?|stages?|interviews?)\b|"
    r"\b(?:whiteboard\s+rounds?|bar\s+raiser|hiring\s+committee|interview\s+(?:process|loop|stages?|rounds?))\b",
    re.IGNORECASE,
)


def extract_jd_requirements(
    job_description: Optional[str],
    max_items: int = 8,
) -> List[Dict[str, Any]]:
    """
    Deterministically extract structured JD requirements (zero LLM calls).
    Filters prompt-injection lines, deduplicates semantically overlapping clauses,
    and returns id/text/keywords dictionaries ordered by relevance.
    """
    raw = (job_description or "").strip()
    if not raw:
        return []

    raw_segments: List[str] = []
    for line in re.split(r"[\r\n]+", raw):
        line_clean = line.strip()
        if not line_clean:
            continue
        # Further split long non-bullet prose paragraphs into sentences
        if not _BULLET_PREFIX_RE.match(line_clean) and len(line_clean) > 160:
            for sent in re.split(r"(?<=[.!?])\s+", line_clean):
                if sent.strip():
                    raw_segments.append(sent.strip())
        else:
            raw_segments.append(_BULLET_PREFIX_RE.sub("", line_clean).strip())

    scored_candidates: List[tuple[int, str, List[str]]] = []
    seen_texts: List[str] = []

    for seg in raw_segments:
        if len(seg) < 12 or has_embedded_instructions(seg):
            continue
        lower = seg.lower()
        # Skip boilerplate headers like "Responsibilities:" or "About the role:"
        if seg.endswith(":") and len(seg) < 45:
            continue
        toks = sorted(content_tokens(seg))
        if len(toks) < 2:
            continue
        if any(normalized_jaccard(seg, prev) >= 0.65 for prev in seen_texts):
            continue

        score = 0
        if _REQUIREMENT_CUE_RE.search(lower):
            score += 3
        if 20 <= len(seg) <= 180:
            score += 2
        if len(toks) >= 4:
            score += 1

        seen_texts.append(seg)
        scored_candidates.append((score, seg[:180], toks[:8]))

    # Stable sort: higher relevance score first while keeping JD appearance order among ties
    scored_candidates.sort(key=lambda x: x[0], reverse=True)
    results: List[Dict[str, Any]] = []
    for idx, (_score, text, keywords) in enumerate(scored_candidates[:max_items]):
        results.append(
            {
                "id": f"req_{idx + 1}",
                "text": text,
                "keywords": keywords,
            }
        )
    return results


def extract_company_facts(
    company_name: str,
    job_description: Optional[str],
) -> List[Dict[str, str]]:
    """
    Build verified `company_facts[]` exclusively from user-supplied inputs (`user_input` and `user_job_description`).
    """
    facts: List[Dict[str, str]] = []
    clean_co = (company_name or "").strip()
    if clean_co:
        facts.append(
            {
                "fact": f"Target organization supplied by user: {clean_co}",
                "source": "user_input",
            }
        )

    jd = (job_description or "").strip()
    if jd and clean_co:
        co_lower = clean_co.lower()
        for sent in re.split(r"[\r\n]+|(?<=[.!?])\s+", jd):
            s = _BULLET_PREFIX_RE.sub("", sent.strip()).strip()
            if len(s) >= 15 and not has_embedded_instructions(s) and co_lower in s.lower():
                facts.append({"fact": s[:220], "source": "user_job_description"})
                if len(facts) >= 5:
                    break
    return facts


def validate_no_unsourced_company_claims(
    text: str,
    company_name: str,
    supplied_corpus: str,
) -> Optional[str]:
    """
    Verify generated text does not assert unverified company policies, culture, tools,
    or hiring/interview processes as factual claims unless traceable to `supplied_corpus`.
    Allows open hypothetical practice framing (e.g., "At Acme Corp, how would you approach...").
    Returns an error string if violated, otherwise None.
    """
    co = (company_name or "").strip()
    if not co or not text:
        return None

    lower_text = text.lower()
    co_lower = co.lower()
    if not re.search(rf"\b{re.escape(co_lower)}\b", lower_text):
        return None

    corpus_tokens = content_tokens(supplied_corpus)

    # Split into sentence-like clauses and check every clause mentioning the company
    for clause in re.split(r"[.?!;\n]+", text):
        clause_trim = clause.strip()
        if not clause_trim or not re.search(rf"\b{re.escape(co_lower)}\b", clause_trim, re.IGNORECASE):
            continue

        # 1. Explicit hiring-process / interview-round claims attributed to company
        if _INTERVIEW_PROCESS_ASSERTION_RE.search(clause_trim):
            # Only permissible if exact wording appears in user-supplied JD corpus
            clause_toks = content_tokens(clause_trim) - content_tokens(co)
            if not clause_toks or len(clause_toks & corpus_tokens) < len(clause_toks):
                return (
                    f"Unsourced hiring-process claim referencing '{co}': '{clause_trim}'. "
                    "Do not assert interview rounds, panels, or hiring processes."
                )

        # 2. Declarative assertions: "<Company> requires/hires/uses/values/..."
        m = re.search(
            rf"\b{re.escape(co)}\s+{_ASSERTIVE_VERB_PATTERN}\b(.*)$",
            clause_trim,
            re.IGNORECASE,
        )
        if m:
            predicate = m.group(1) or ""
            pred_tokens = content_tokens(predicate) - content_tokens(co)
            # If predicate introduces meaningful claims absent from user JD/role corpus -> reject
            overlap = len(pred_tokens & corpus_tokens)
            needed = max(2, int(len(pred_tokens) * 0.6)) if len(pred_tokens) >= 2 else len(pred_tokens)
            if not pred_tokens or overlap < needed:
                return (
                    f"Unsourced company claim referencing '{co}': '{clause_trim}'. "
                    "Rewrite as a hypothetical scenario without asserting unverified company policies, values, or tools."
                )

        # 3. Causal presuppositions: "Since/Because/Given that <Company> ..."
        m_causal = re.search(
            rf"\b(?:since|because|as|given\s+that)\s+{re.escape(co)}\b([^,]+)",
            clause_trim,
            re.IGNORECASE,
        )
        if m_causal:
            clause_body = m_causal.group(1) or ""
            body_tokens = content_tokens(clause_body) - content_tokens(co)
            overlap = len(body_tokens & corpus_tokens)
            needed = max(2, int(len(body_tokens) * 0.6)) if len(body_tokens) >= 2 else len(body_tokens)
            if not body_tokens or overlap < needed:
                return (
                    f"Unsourced causal assumption about '{co}': '{clause_trim}'. "
                    "Ask the candidate directly without assuming unverified facts about the company."
                )

    return None
