import os
import time
from typing import Optional

import jwt

from tools.openrouter_client import _get_http_client
from tools.providers.base import JobProviderAdapter, JobSearchQuery, JobSearchResult, NormalizedJobListing


def _build_service_jwt() -> Optional[str]:
    secret = (os.environ.get("INTERNAL_AGENT_JWT_SECRET") or "").strip()
    if not secret:
        return None
    now = int(time.time())
    payload = {
        "uid": "agent-service",
        "sub": "agent-service",
        "iat": now,
        "exp": now + 60,
    }
    token = jwt.encode(payload, secret, algorithm="HS256")
    return token if isinstance(token, str) else token.decode("utf-8")


class NextInternalJobProvider(JobProviderAdapter):
    """
    Adapter calling HireLens Next.js multi-provider job orchestrator (/api/internal/jobs/search).
    Reuses live JSearch/Indeed/Glassdoor adapters, caching, deduplication, and resume ranking.
    """

    async def search(self, query: JobSearchQuery) -> JobSearchResult:
        base_url = (os.environ.get("NEXT_INTERNAL_URL") or "http://localhost:3000").rstrip("/")
        token = (query.internal_jwt or "").strip() or _build_service_jwt()
        if not token:
            return JobSearchResult(
                status="not_configured",
                listings=[],
                message="INTERNAL_AGENT_JWT_SECRET is not configured for live job search.",
            )

        payload: dict = {
            "keywords": query.keywords.strip()[:120],
            "location": (query.location or "India").strip()[:100],
            "countryCode": (query.country_code or "in").strip()[:2].lower(),
            "limit": max(1, min(15, query.limit)),
        }
        if query.remote_only:
            payload["remote"] = True
        if query.employment_type in {"full_time", "part_time", "contract", "internship"}:
            payload["employmentType"] = query.employment_type
        if query.posted_within_days and query.posted_within_days > 0:
            payload["postedWithinDays"] = min(365, int(query.posted_within_days))
        if query.resume_text and query.resume_text.strip():
            payload["resumeText"] = query.resume_text.strip()[:8000]

        endpoint = f"{base_url}/api/internal/jobs/search"
        try:
            client = _get_http_client()
            resp = client.post(
                endpoint,
                headers={
                    "Content-Type": "application/json",
                    "X-Internal-Auth": token,
                },
                json=payload,
                timeout=16.0,
            )
            if resp.status_code == 401:
                return JobSearchResult(
                    status="provider_error",
                    listings=[],
                    message="Internal authentication rejected by live job search service.",
                )
            if resp.status_code == 429:
                return JobSearchResult(
                    status="provider_error",
                    listings=[],
                    message="Job search rate limit reached. Please wait a moment and try again.",
                )
            if resp.status_code >= 500:
                return JobSearchResult(
                    status="provider_error",
                    listings=[],
                    message=f"Live job search service returned HTTP {resp.status_code}.",
                )

            data = resp.json()
            raw_status = str(data.get("status") or "ok")
            if raw_status == "not_configured":
                return JobSearchResult(
                    status="not_configured",
                    listings=[],
                    message=str(data.get("message") or "Live job provider API is not configured."),
                )

            listings: list[NormalizedJobListing] = []
            for item in data.get("listings") or []:
                if not isinstance(item, dict):
                    continue
                title = str(item.get("title") or "").strip()
                url = str(item.get("url") or "").strip()
                if not title or not url:
                    continue
                listings.append(
                    NormalizedJobListing(
                        id=str(item.get("id") or "") or None,
                        title=title,
                        company=str(item.get("company") or "Company Confidential"),
                        location=str(item.get("location") or query.location or "India"),
                        source=str(item.get("source") or "job_board"),
                        url=url,
                        relevant_skills=[str(s) for s in (item.get("relevant_skills") or []) if s][:6],
                        employment_type=item.get("employment_type"),
                        posted_at=item.get("posted_at"),
                        remote=item.get("remote") if isinstance(item.get("remote"), bool) else None,
                    )
                )

            return JobSearchResult(
                status="ok" if raw_status == "ok" else "provider_error",
                listings=listings,
                message=str(data.get("message") or f"Found {len(listings)} matching openings."),
            )
        except Exception as e:
            return JobSearchResult(
                status="provider_error",
                listings=[],
                message=f"Failed to reach live job search service: {str(e)}",
            )
