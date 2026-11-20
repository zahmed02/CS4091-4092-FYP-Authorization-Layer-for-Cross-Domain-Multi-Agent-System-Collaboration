"""The four demo agents as real CrewAI agents.

Each agent is a CrewAI Agent with a role, a goal and a backstory, given one Task
and run in its own Crew. The Researcher also gets a web research tool. CrewAI does
the thinking; every cross-domain action (join, send a fact, read the facts) still
goes through the authorization layer and is checked on its capability token.

CrewAI talks to Groq through Groq's OpenAI-compatible endpoint. Any failure raises
CrewError so the caller can fall back to the direct model call.
"""

from __future__ import annotations

import asyncio
import os
import time
from dataclasses import dataclass
from typing import Any

from app.agents import llm

os.environ.setdefault("CREWAI_DISABLE_TELEMETRY", "true")
os.environ.setdefault("OTEL_SDK_DISABLED", "true")


class CrewError(Exception):
    pass


@dataclass(frozen=True)
class Persona:
    role: str
    goal: str


PERSONAS: dict[str, Persona] = {
    "researcher": Persona(
        "Researcher",
        "Find accurate, current facts on the topic you are given and name the "
        "source of each one.",
    ),
    "analyst": Persona(
        "Data Analyst",
        "Find the single most important pattern in the research notes and one "
        "risk it addresses.",
    ),
    "writer": Persona(
        "Writer",
        "Write a short, faithful summary that uses only the research notes.",
    ),
    "reviewer": Persona(
        "Reviewer",
        "Check that a summary uses only the research notes and invents nothing.",
    ),
}


def available() -> bool:
    try:
        import crewai  # noqa: F401
    except ImportError:
        return False
    return True


def active() -> bool:
    """CrewAI runs the agents when it is installed, unless switched off with
    AGENT_FRAMEWORK=direct in infra/docker/agents.env."""
    return llm.load_settings().framework == "crewai" and available()


class _Trail:
    """What the web research tool did, so the run can report it."""

    def __init__(self) -> None:
        self.searches = 0
        self.sources: list[str] = []
        self.prompt_tokens = 0
        self.completion_tokens = 0
        self.latency_ms = 0.0

    def add(self, res: llm.LlmResult) -> None:
        self.searches += max(res.searches, 1)
        for url in res.sources:
            if url not in self.sources:
                self.sources.append(url)
        self.prompt_tokens += res.prompt_tokens
        self.completion_tokens += res.completion_tokens
        self.latency_ms += res.latency_ms


def _research_tool(trail: _Trail, api_key: str) -> Any:
    from crewai.tools import BaseTool
    from pydantic import BaseModel, Field

    class Query(BaseModel):
        query: str = Field(description="What to look up on the web.")

    class WebResearch(BaseTool):
        name: str = "web_research"
        description: str = (
            "Search the live web for current information. Input is a search "
            "query. Returns findings and the names of the source sites."
        )
        args_schema: type[BaseModel] = Query

        def _run(self, query: str) -> str:
            try:
                res = llm.complete_sync(
                    "You are a web research tool. Report findings only.",
                    "Search the web and report the key current findings for: "
                    f"{query}\nPlain text, under 250 words, naming the source "
                    "site of each finding.",
                    api_key=api_key,
                    web_search=True,
                )
            except llm.LlmError as exc:
                return f"The search failed: {exc}"
            trail.add(res)
            return res.text

    return WebResearch()


def run_sync(
    persona_key: str,
    backstory: str,
    description: str,
    *,
    web_search: bool,
    api_key: str,
) -> llm.LlmResult:
    try:
        from crewai import LLM, Agent, Crew, Process, Task
    except ImportError as exc:
        raise CrewError("the crewai package is not installed") from exc

    settings = llm.load_settings()
    persona = PERSONAS[persona_key]
    trail = _Trail()
    use_tool = web_search and settings.model.startswith("openai/gpt-oss")
    t0 = time.perf_counter()
    try:
        brain = LLM(
            model=f"openai/{settings.model}",
            custom_openai=True,
            base_url=settings.base_url,
            api_key=api_key,
            temperature=0.3,
            max_tokens=3000,
            reasoning_effort="low"
            if settings.model.startswith("openai/gpt-oss")
            else None,
        )
        agent = Agent(
            role=persona.role,
            goal=persona.goal,
            backstory=backstory,
            llm=brain,
            tools=[_research_tool(trail, api_key)] if use_tool else [],
            allow_delegation=False,
            verbose=False,
            max_iter=4,
        )
        task = Task(
            description=description,
            expected_output="The answer in plain text, exactly as the task asks.",
            agent=agent,
        )
        crew = Crew(
            agents=[agent], tasks=[task], process=Process.sequential, verbose=False
        )
        result = crew.kickoff()
        text = (getattr(result, "raw", None) or str(result) or "").strip()
        usage = crew.usage_metrics
    except Exception as exc:  # any CrewAI, network or model failure
        raise CrewError(f"{type(exc).__name__}: {str(exc)[:160]}") from exc
    if not text:
        raise CrewError("the agent returned an empty answer")
    prompt = (getattr(usage, "prompt_tokens", 0) or 0) + trail.prompt_tokens
    completion = (getattr(usage, "completion_tokens", 0) or 0) + trail.completion_tokens
    return llm.LlmResult(
        text=text,
        model=settings.model,
        latency_ms=(time.perf_counter() - t0) * 1000,
        prompt_tokens=prompt,
        completion_tokens=completion,
        total_tokens=prompt + completion,
        searches=trail.searches,
        sources=tuple(trail.sources),
    )


async def run(
    persona_key: str,
    backstory: str,
    description: str,
    *,
    web_search: bool,
    api_key: str,
) -> llm.LlmResult:
    return await asyncio.to_thread(
        run_sync,
        persona_key,
        backstory,
        description,
        web_search=web_search,
        api_key=api_key,
    )
