import asyncio
import concurrent.futures
import json
import os
import re
from typing import Any, Dict, Optional

from crewai.tools import tool
from tools.openrouter_client import call_openrouter_api
from tools.providers.base import JobProviderAdapter, JobSearchQuery, JobSearchResult
from tools.providers.next_internal_provider import NextInternalJobProvider
from tools.providers.null_provider import NullJobProvider

# Explicit provider override (used by unit tests via set_configured_provider).
_provider_override: Optional[JobProviderAdapter] = None


def get_configured_provider() -> JobProviderAdapter:
    if _provider_override is not None:
        return _provider_override
    if (os.environ.get("INTERNAL_AGENT_JWT_SECRET") or "").strip():
        return NextInternalJobProvider()
    return NullJobProvider()


def set_configured_provider(provider: Optional[JobProviderAdapter]) -> None:
    global _provider_override
    _provider_override = provider


def _run_async_fn(async_fn, *args):
    """
    Executes an async function safely in a new event loop inside a worker thread
    when called from an already running asyncio event loop.
    """
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        loop = None

    if loop and loop.is_running():
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
            future = executor.submit(lambda: asyncio.run(async_fn(*args)))
            return future.result()
    else:
        return asyncio.run(async_fn(*args))


def _deterministic_resume_keywords(user_message: str, resume_text: str) -> Dict[str, Any]:
    lower_msg = (user_message or "").lower()
    lower_res = (resume_text or "").lower()

    wants_intern = bool(
        re.search(r"\b(internships?|interns?|interships?|intrenships?|trainees?|fresher)\b", lower_msg)
    )
    remote_only = bool(re.search(r"\b(remote|work\s+from\s+home|wfh)\b", lower_msg))
    posted_days = (
        14
        if re.search(r"\b(latest|latset|laest|recent|new|newest|today|this\s+week)\b", lower_msg)
        else None
    )

    # Detect explicit location in user message first, else fallback to common resume cities
    location = "India"
    loc_match = re.search(r"\bin\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)", user_message or "")
    if loc_match:
        location = loc_match.group(1).strip()
    else:
        for city in ("Pune", "Bengaluru", "Bangalore", "Mumbai", "Hyderabad", "Delhi", "Chennai", "Noida", "Gurugram"):
            if city.lower() in lower_res:
                location = city
                break

    # Strip conversational filler words (including common typos) before checking for explicit domain terms
    stopwords = {
        "now", "find", "the", "latest", "latset", "laest", "recent", "new", "newest",
        "jobs", "job", "internships", "internship", "intern", "interns", "intership",
        "openings", "opening", "listings", "listing", "vacancies", "vacancy",
        "based", "according", "on", "to", "of", "from", "this", "that", "these", "my",
        "resume", "resme", "cv", "profile", "me", "for", "please", "pls", "bro",
        "show", "give", "get", "search", "matching", "match", "suited", "suitable",
        "and", "or", "with", "relevant", "role", "roles", "one", "ones", "any",
        "in", "india", "remote", "hiring", "some", "best", "top", "good", "can", "you",
    }
    explicit_tokens = [
        tok for tok in re.findall(r"[A-Za-z0-9+#.]+", user_message or "")
        if tok.lower() not in stopwords and len(tok) > 1
    ]
    if explicit_tokens and not (resume_text or "").strip():
        keywords = " ".join(explicit_tokens[:5])
    elif len(explicit_tokens) >= 1 and any(t.lower() in {"developer", "engineer", "analyst", "manager", "designer", "architect", "react", "python", "java", "node", "frontend", "backend", "fullstack", "ai", "ml", "data", "devops", "cloud", "marketing", "finance", "sales", "hr"} for t in explicit_tokens):
        keywords = " ".join(explicit_tokens[:5])
    else:
        # Derive core role/skills cleanly from resume text without hardcoding software bias
        role_terms = []
        skill_candidates = [
            ("full stack", "Full Stack"),
            ("full-stack", "Full Stack"),
            ("software engineer", "Software Engineer"),
            ("react", "React"),
            ("next.js", "Next.js"),
            ("python", "Python"),
            ("node.js", "Node.js"),
            ("typescript", "TypeScript"),
            ("javascript", "JavaScript"),
            ("java", "Java"),
            ("data science", "Data Science"),
            ("machine learning", "Machine Learning"),
            ("data analyst", "Data Analyst"),
            ("cloud", "Cloud"),
            ("devops", "DevOps"),
            ("backend", "Backend"),
            ("frontend", "Frontend"),
            ("marketing", "Marketing"),
            ("finance", "Finance"),
            ("product manager", "Product Manager"),
        ]
        for needle, label in skill_candidates:
            if needle in lower_res and label not in role_terms:
                role_terms.append(label)
            if len(role_terms) >= 3:
                break

        if not role_terms and (resume_text or "").strip():
            top_words = [
                w for w in re.findall(r"[A-Za-z][A-Za-z0-9+#.-]{2,}", resume_text[:600])
                if w.lower() not in stopwords and "@" not in w
            ][:4]
            keywords = " ".join(top_words) or "Software Engineer"
        else:
            base = " ".join(role_terms[:2]) if role_terms else "Software Engineer"
            keywords = f"{base} Intern" if wants_intern and "intern" not in base.lower() else base

    if wants_intern and "intern" not in keywords.lower():
        keywords = f"{keywords} Intern"

    return {
        "keywords": keywords[:100].strip() or "Software Engineer",
        "location": location,
        "remote_only": remote_only,
        "employment_type": "internship" if wants_intern else None,
        "posted_within_days": posted_days,
    }


def build_resume_aware_job_query(user_message: str, resume_text: Optional[str] = None) -> Dict[str, Any]:
    """
    Build clean search keywords, location, and filters from a natural-language request + resume.
    Uses fast LLM extraction when a resume is attached, with deterministic fallback.
    """
    fallback = _deterministic_resume_keywords(user_message, resume_text or "")
    if not resume_text or len(resume_text.strip()) < 40:
        return fallback

    try:
        sys_prompt = (
            "Extract concise live job-board search parameters from the user's request and candidate resume. "
            'Return ONLY valid JSON: {"keywords": "<2-5 words job title/skills>", "location": "<city or country>", '
            '"employment_type": "internship|full_time|null", "remote_only": false}'
        )
        usr_prompt = (
            f"User request: {user_message[:400]}\n\n"
            f"Candidate resume excerpt:\n{resume_text.strip()[:2000]}"
        )
        raw = call_openrouter_api(sys_prompt, usr_prompt, max_tokens=250)
        if raw:
            text = raw.strip()
            if text.startswith("```"):
                text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.MULTILINE).strip()
            start, end = text.find("{"), text.rfind("}")
            if start >= 0 and end > start:
                parsed = json.loads(text[start : end + 1])
                kw = str(parsed.get("keywords") or "").strip()[:100]
                loc = str(parsed.get("location") or "").strip()[:80]
                emp = parsed.get("employment_type")
                if kw and len(kw.split()) <= 8:
                    fallback["keywords"] = kw
                if loc:
                    fallback["location"] = loc
                if emp in {"internship", "full_time", "part_time", "contract"}:
                    fallback["employment_type"] = emp
                if isinstance(parsed.get("remote_only"), bool):
                    fallback["remote_only"] = fallback["remote_only"] or parsed["remote_only"]
    except Exception:
        pass

    return fallback


@tool("search_jobs")
def search_jobs(
    query: str = "",
    location: Optional[str] = None,
    remote_only: bool = False,
    employment_type: Optional[str] = None,
    posted_within_days: Optional[int] = None,
    resume_text: Optional[str] = None,
    internal_jwt: Optional[str] = None,
) -> str:
    """
    Search live open job & internship listings matched to query keywords, location, and resume context.
    Queries the configured JobProviderAdapter (defaults to NextInternalJobProvider when configured, else NullJobProvider).
    """
    clean_query = (query or "").strip()
    if not clean_query:
        return json.dumps({
            "status": "not_configured",
            "listings": [],
            "message": "A valid search query (keywords or job title) is required."
        })

    search_query = JobSearchQuery(
        keywords=clean_query,
        location=location.strip() if location else None,
        remote_only=remote_only,
        employment_type=employment_type,
        posted_within_days=posted_within_days,
        resume_text=resume_text,
        internal_jwt=internal_jwt,
    )

    provider = get_configured_provider()

    try:
        result: JobSearchResult = _run_async_fn(provider.search, search_query)
    except Exception as e:
        print(f"[search_jobs] Async execution fallback exception: {str(e)}")
        result = JobSearchResult(
            status="not_configured",
            listings=[],
            message="Job search isn't connected to a live job board yet."
        )

    # Strict enforcement: if status is not_configured, force listings to be empty
    if result.status == "not_configured":
        result.listings = []

    return result.model_dump_json()
