import json
import random
from typing import Optional, Callable, List

from schemas.aptitude import GeneratedAptitudeItem
from tools.openrouter_client import call_openrouter_api

VERBAL_SUBTOPICS = ("vocabulary", "grammar", "reading_comprehension")


def _clean_json_payload(raw_text: str):
    """Strip optional markdown code fences and parse JSON cleanly without importing crew package."""
    text = (raw_text or "").strip()
    if text.startswith("```json"):
        text = text[7:].strip()
    elif text.startswith("```"):
        text = text[3:].strip()
    if text.endswith("```"):
        text = text[:-3].strip()
    return json.loads(text)


def _normalize_option(opt: str) -> str:
    return " ".join((opt or "").strip().split()).lower()


def generate_verbal_mcq(
    subtopic: str,
    seed: int,
    difficulty: str = "intermediate",
    llm_caller: Optional[Callable[[str, str], Optional[str]]] = None,
    max_attempts: int = 2,
) -> Optional[GeneratedAptitudeItem]:
    """
    Two-pass LLM verbal MCQ generator with independent blind solver verification:
    Pass 1 proposes question, 4 unique options, key, and explanation.
    Pass 2 solves question + shuffled options WITHOUT seeing Pass 1's key/explanation.
    Accepts only when Pass 1 and Pass 2 agree; marks verification='model_asserted'.
    """
    caller = llm_caller or call_openrouter_api

    sys_propose = (
        "You are designing an objective verbal aptitude MCQ (vocabulary, grammar, or reading comprehension). "
        "Return ONLY valid JSON: "
        '{"prompt": "...", "options": ["...", "...", "...", "..."], "correct_option": "...", "explanation": "..."}'
    )
    user_propose = (
        f"Subtopic: {subtopic} | Difficulty: {difficulty}\n"
        "Requirements:\n"
        "1. Create ONE concise verbal reasoning question (<= 350 chars).\n"
        "2. Provide exactly 4 distinct answer options.\n"
        "3. Provide 'correct_option' matching ONE option verbatim.\n"
        "4. Provide a concise 1-2 sentence explanation."
    )

    sys_verify = (
        "Solve this multiple-choice verbal question independently. "
        'Return ONLY valid JSON: {"selected_option": "..."}'
    )

    for attempt in range(max_attempts):
        raw_p1 = caller(sys_propose, user_propose)
        if not raw_p1:
            return None

        try:
            p1 = _clean_json_payload(raw_p1)
        except Exception:
            continue

        if not isinstance(p1, dict):
            continue

        prompt = str(p1.get("prompt") or "").strip()
        raw_opts = p1.get("options")
        correct_opt = str(p1.get("correct_option") or "").strip()
        explanation = str(p1.get("explanation") or "").strip()

        if not prompt or len(prompt) < 10 or not isinstance(raw_opts, list):
            continue

        clean_opts: List[str] = []
        seen_norm = set()
        for o in raw_opts:
            s = str(o).strip()
            if s and _normalize_option(s) not in seen_norm:
                seen_norm.add(_normalize_option(s))
                clean_opts.append(s)

        if len(clean_opts) != 4:
            continue

        matched_key = next((o for o in clean_opts if _normalize_option(o) == _normalize_option(correct_opt)), None)
        if not matched_key or not explanation:
            continue

        # Shuffle options deterministically before blind Pass 2 check
        shuffled_opts = list(clean_opts)
        random.Random(seed + attempt).shuffle(shuffled_opts)

        verify_prompt = (
            f"Question: {prompt}\n"
            f"Options:\n" + "\n".join(f"- {o}" for o in shuffled_opts)
        )
        raw_p2 = caller(sys_verify, verify_prompt)
        if not raw_p2:
            continue

        try:
            p2 = _clean_json_payload(raw_p2)
        except Exception:
            continue

        if not isinstance(p2, dict):
            continue

        selected = str(p2.get("selected_option") or "").strip()
        if _normalize_option(selected) != _normalize_option(matched_key):
            # Two-pass disagreement: discard and retry or fall back to deterministic
            continue

        correct_idx = shuffled_opts.index(matched_key)
        return GeneratedAptitudeItem(
            category="verbal",
            subtopic=subtopic,
            difficulty=difficulty,  # type: ignore[arg-type]
            format="mcq",
            prompt=prompt,
            params={"attempt": attempt + 1},
            options=shuffled_opts,
            correct_answer=matched_key,
            correct_option_index=correct_idx,
            tolerance=0.0,
            trace=f"Two-pass blind verification agreed on '{matched_key}'.",
            explanation=explanation,
            verification="model_asserted",
            seed=seed,
        )

    return None
