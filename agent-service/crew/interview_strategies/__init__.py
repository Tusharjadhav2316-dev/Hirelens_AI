import os
from typing import Dict, Optional
from schemas.trainer_session import InterviewMode
from crew.interview_strategies.base import ModeStrategy
from crew.interview_strategies.technical import TechnicalStrategy
from crew.interview_strategies.hr_behavioral import HRBehavioralStrategy
from crew.interview_strategies.aptitude import AptitudeStrategy
from crew.interview_strategies.company_specific import CompanySpecificStrategy
from crew.interview_strategies.custom import CustomStrategy

_REGISTRY: Dict[InterviewMode, ModeStrategy] = {
    "technical": TechnicalStrategy(),
    "hr_behavioral": HRBehavioralStrategy(),
    "aptitude": AptitudeStrategy(),
    "company_specific": CompanySpecificStrategy(),
    "custom": CustomStrategy(),
}


def strategies_enabled() -> bool:
    return os.environ.get("INTERVIEW_STRATEGIES_ENABLED", "true").lower() != "false"


def get_strategy(mode: InterviewMode) -> Optional[ModeStrategy]:
    if not strategies_enabled():
        return None
    return _REGISTRY.get(mode)
