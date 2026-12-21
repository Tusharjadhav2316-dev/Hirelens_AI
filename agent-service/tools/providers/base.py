from typing import Protocol, Optional, List, Literal
from pydantic import BaseModel, Field

class JobSearchQuery(BaseModel):
    keywords: str = Field(..., description="Keywords or job title to search for")
    location: Optional[str] = Field(None, description="Geographic location or 'Remote'")
    remote_only: bool = Field(False, description="Filter for remote positions only")
    employment_type: Optional[str] = Field(None, description="Optional employment type (e.g. 'internship', 'full_time')")
    posted_within_days: Optional[int] = Field(None, description="Optional max age of job listings in days")
    country_code: str = Field("in", description="Two-letter country code")
    resume_text: Optional[str] = Field(None, description="Optional candidate resume text for relevance matching")
    internal_jwt: Optional[str] = Field(None, description="Optional caller X-Internal-Auth JWT")
    limit: int = Field(8, ge=1, le=15, description="Maximum listings to return")

class NormalizedJobListing(BaseModel):
    id: Optional[str] = None
    title: str
    company: str
    location: str
    source: str
    url: str
    relevant_skills: List[str] = Field(default_factory=list)
    employment_type: Optional[str] = None
    posted_at: Optional[str] = None
    remote: Optional[bool] = None

class JobSearchResult(BaseModel):
    status: Literal["ok", "not_configured", "provider_error"]
    listings: List[NormalizedJobListing] = Field(default_factory=list)
    message: Optional[str] = None

class JobProviderAdapter(Protocol):
    async def search(self, query: JobSearchQuery) -> JobSearchResult:
        ...
