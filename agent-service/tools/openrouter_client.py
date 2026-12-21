import os
import random
import threading
import time
from typing import Dict, List, Optional

import httpx

_HTTP_CLIENT_LOCK = threading.Lock()
_SHARED_HTTP_CLIENT: Optional[httpx.Client] = None


def _get_http_client() -> httpx.Client:
    global _SHARED_HTTP_CLIENT
    with _HTTP_CLIENT_LOCK:
        if _SHARED_HTTP_CLIENT is None or _SHARED_HTTP_CLIENT.is_closed:
            _SHARED_HTTP_CLIENT = httpx.Client(
                timeout=httpx.Timeout(45.0, connect=10.0),
                limits=httpx.Limits(
                    max_connections=120,
                    max_keepalive_connections=40,
                    keepalive_expiry=30.0,
                ),
            )
        return _SHARED_HTTP_CLIENT


def close_shared_http_client() -> None:
    global _SHARED_HTTP_CLIENT
    with _HTTP_CLIENT_LOCK:
        if _SHARED_HTTP_CLIENT is not None and not _SHARED_HTTP_CLIENT.is_closed:
            _SHARED_HTTP_CLIENT.close()
        _SHARED_HTTP_CLIENT = None

GROQ_MODELS = [
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-20b",
]

GEMINI_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-flash-latest",
    "gemini-3.8-flash",
]

DEFAULT_MODELS = [
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3.5-lightning:free",
    "z-ai/glm-5.3:free",
    "openrouter/free",
]


def _resolve_models(env_var: str, defaults: List[str]) -> List[str]:
    override = os.environ.get(env_var, "").strip()
    if override:
        models = [m.strip() for m in override.split(",") if m.strip()]
        if models:
            return models
    return defaults


def _models_to_try() -> List[str]:
    return _resolve_models("OPENROUTER_MODELS", DEFAULT_MODELS)


def _post_with_backoff(
    provider_name: str,
    model: str,
    url: str,
    headers: Dict[str, str],
    payload: Dict[str, object],
    timeout_sec: float,
) -> Optional[httpx.Response]:
    client = _get_http_client()
    for attempt in range(2):
        try:
            resp = client.post(url, headers=headers, json=payload, timeout=timeout_sec)
            if resp.status_code == 200:
                return resp
            if resp.status_code in (429, 503) and attempt == 0:
                print(f"[{provider_name} Client] Model {model} returned HTTP {resp.status_code}; brief backoff")
                time.sleep(0.25 + random.uniform(0.0, 0.25))
                continue
            print(f"[{provider_name} Client] Model {model} returned HTTP {resp.status_code}")
            return None
        except Exception as e:
            print(f"[{provider_name} Client] Exception for model {model}: {str(e)}")
            return None
    return None


def _call_openai_compatible(
    provider_name: str,
    endpoint_url: str,
    headers: Dict[str, str],
    models: List[str],
    system_prompt: str,
    user_prompt: str,
    max_tokens: int,
    timeout_sec: float = 35.0,
) -> Optional[str]:
    for model in models:
        payload: Dict[str, object] = {
            "model": model,
            "temperature": 0.3,
            "max_tokens": max_tokens,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        resp = _post_with_backoff(provider_name, model, endpoint_url, headers, payload, timeout_sec)
        if not resp:
            continue
        data = resp.json()
        choices = data.get("choices") or []
        if choices and isinstance(choices[0], dict):
            message = choices[0].get("message") or {}
            raw_content = message.get("content")
            content = raw_content.strip() if isinstance(raw_content, str) else ""
            if content:
                return content
            print(
                f"[{provider_name} Client] Model {model} returned empty content "
                f"(finish_reason={choices[0].get('finish_reason')})"
            )
    return None


def _call_gemini(
    api_key: str,
    models: List[str],
    system_prompt: str,
    user_prompt: str,
    max_tokens: int,
    timeout_sec: float = 35.0,
) -> Optional[str]:
    for model in models:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        payload: Dict[str, object] = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": 0.3,
                "maxOutputTokens": max_tokens,
            },
        }
        resp = _post_with_backoff(
            "Gemini",
            model,
            url,
            {"x-goog-api-key": api_key, "Content-Type": "application/json"},
            payload,
            timeout_sec,
        )
        if not resp:
            continue
        data = resp.json()
        candidates = data.get("candidates") or []
        if candidates and isinstance(candidates[0], dict):
            parts = (candidates[0].get("content") or {}).get("parts") or []
            texts = [
                p.get("text", "")
                for p in parts
                if isinstance(p, dict) and isinstance(p.get("text"), str) and not p.get("thought")
            ]
            content = "".join(texts).strip()
            if content:
                return content
            print(f"[Gemini Client] Model {model} returned empty content")
    return None


def call_openrouter_api(system_prompt: str, user_prompt: str, max_tokens: int = 3000) -> Optional[str]:
    """
    Execute an LLM completion using provider priority:
    1) Groq (GROQ_API_KEY)
    2) Google Gemini (GEMINI_API_KEY)
    3) OpenRouter backup (OPENROUTER_API_KEY)
    """
    # Reasoning-enabled models spend part of max_tokens on thinking before content.
    effective_max_tokens = max(max_tokens, 3500)

    groq_key = (os.environ.get("GROQ_API_KEY") or "").strip()
    if groq_key:
        result = _call_openai_compatible(
            provider_name="Groq",
            endpoint_url="https://api.groq.com/openai/v1/chat/completions",
            headers={"Authorization": f"Bearer {groq_key}", "Content-Type": "application/json"},
            models=_resolve_models("GROQ_MODELS", GROQ_MODELS),
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_tokens=effective_max_tokens,
        )
        if result:
            return result

    gemini_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if gemini_key:
        result = _call_gemini(
            api_key=gemini_key,
            models=_resolve_models("GEMINI_MODELS", GEMINI_MODELS),
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_tokens=effective_max_tokens,
        )
        if result:
            return result

    openrouter_key = (os.environ.get("OPENROUTER_API_KEY") or "").strip()
    if openrouter_key:
        return _call_openai_compatible(
            provider_name="OpenRouter",
            endpoint_url="https://openrouter.ai/api/v1/chat/completions",
            headers={"Authorization": f"Bearer {openrouter_key}", "Content-Type": "application/json"},
            models=_models_to_try(),
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_tokens=effective_max_tokens,
            timeout_sec=45.0,
        )

    return None
