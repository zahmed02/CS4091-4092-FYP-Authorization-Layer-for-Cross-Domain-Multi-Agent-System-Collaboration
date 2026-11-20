"""Groq chat calls for the agents. One place for the key, the model and the
token accounting. Raises LlmError on any failure so callers can fall back."""

from __future__ import annotations

import asyncio
import os
import time
from dataclasses import dataclass

from dotenv import dotenv_values

from app.agents.client import ENV_DIR

DEFAULT_MODEL = "openai/gpt-oss-20b"
DEFAULT_BASE_URL = "https://api.groq.com/openai/v1"


class LlmError(Exception):
    pass


@dataclass(frozen=True)
class LlmSettings:
    api_key: str | None
    model: str
    framework: str = "crewai"
    base_url: str = DEFAULT_BASE_URL


@dataclass(frozen=True)
class LlmResult:
    text: str
    model: str
    latency_ms: float
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    searches: int = 0
    sources: tuple[str, ...] = ()


def _search_trail(message) -> tuple[int, tuple[str, ...]]:
    """How many tool calls the model made and which pages it read."""
    tools = getattr(message, "executed_tools", None) or []
    urls: list[str] = []
    for tool in tools:
        found = getattr(getattr(tool, "search_results", None), "results", None) or []
        pages = getattr(tool, "browser_results", None) or []
        for item in [*found, *pages]:
            url = getattr(item, "url", None)
            if url and url not in urls:
                urls.append(url)
    return len(tools), tuple(urls)


def load_settings() -> LlmSettings:
    file_env = dotenv_values(ENV_DIR / "agents.env")
    key = os.environ.get("GROQ_API_KEY") or file_env.get("GROQ_API_KEY")
    model = os.environ.get("GROQ_MODEL") or file_env.get("GROQ_MODEL") or DEFAULT_MODEL
    framework = (
        (
            os.environ.get("AGENT_FRAMEWORK")
            or file_env.get("AGENT_FRAMEWORK")
            or "crewai"
        )
        .strip()
        .lower()
    )
    base_url = (
        os.environ.get("GROQ_BASE_URL")
        or file_env.get("GROQ_BASE_URL")
        or DEFAULT_BASE_URL
    )
    return LlmSettings(key or None, model, framework, base_url)


def available() -> bool:
    return load_settings().api_key is not None


def complete_sync(
    system: str,
    user: str,
    *,
    max_tokens: int = 700,
    temperature: float = 0.3,
    api_key: str | None = None,
    web_search: bool = False,
) -> LlmResult:
    settings = load_settings()
    key = api_key or settings.api_key
    if not key:
        raise LlmError("GROQ_API_KEY is not set")
    try:
        from groq import Groq
    except ImportError as exc:
        raise LlmError("the groq package is not installed") from exc

    client = Groq(api_key=key, timeout=30.0, max_retries=1)
    extra = (
        {"reasoning_effort": "low"}
        if settings.model.startswith("openai/gpt-oss")
        else None
    )
    use_search = web_search and settings.model.startswith("openai/gpt-oss")
    tools = [{"type": "browser_search"}] if use_search else None
    t0 = time.perf_counter()
    try:
        resp = client.chat.completions.create(
            model=settings.model,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            temperature=temperature,
            max_completion_tokens=max(max_tokens, 3000) if use_search else max_tokens,
            extra_body=extra,
            tools=tools,
        )
    except Exception as exc:  # network, auth, rate limit, bad model
        raise LlmError(f"{type(exc).__name__}: {str(exc)[:160]}") from exc
    latency = (time.perf_counter() - t0) * 1000
    text = (resp.choices[0].message.content or "").strip()
    if not text:
        raise LlmError("empty reply (the model spent its whole token budget thinking)")
    usage = resp.usage
    searches, sources = _search_trail(resp.choices[0].message)
    return LlmResult(
        text=text,
        model=settings.model,
        latency_ms=latency,
        prompt_tokens=usage.prompt_tokens if usage else 0,
        completion_tokens=usage.completion_tokens if usage else 0,
        total_tokens=usage.total_tokens if usage else 0,
        searches=searches,
        sources=sources,
    )


async def complete(
    system: str,
    user: str,
    *,
    max_tokens: int = 700,
    temperature: float = 0.3,
    web_search: bool = False,
) -> LlmResult:
    return await asyncio.to_thread(
        complete_sync,
        system,
        user,
        max_tokens=max_tokens,
        temperature=temperature,
        web_search=web_search,
    )
