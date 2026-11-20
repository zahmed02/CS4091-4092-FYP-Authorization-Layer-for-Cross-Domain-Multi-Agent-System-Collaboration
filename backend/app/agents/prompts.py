"""Prompt templates for the agents. Kept apart from the code that sends them."""

from __future__ import annotations

FACTS_SYSTEM = (
    "You are a careful research assistant. Work on exactly the topic you are "
    "given, whatever it is. Reply with plain text only."
)

SUMMARY_SYSTEM = (
    "You write for a university jury. Use only the research notes you are given "
    "and never add facts that are not in them."
)

REVIEW_SYSTEM = (
    "You are a strict reviewer. You check that a summary uses only the research "
    "notes and contains no invented facts."
)


def facts_user(topic: str, n: int, *, searched: bool) -> str:
    if searched:
        how = (
            "Search the web for this topic and prefer recent, reputable sources. "
            f"Write {n} distinct factual statements that the sources support, one "
            "per line, each under 30 words and ending with the source site in "
            "square brackets, for example [nature.com]. If you cannot find enough, "
            "write fewer. "
        )
    else:
        how = (
            f"Write exactly {n} distinct factual statements from your own "
            "knowledge, one per line, each under 28 words. "
        )
    return f"Topic: {topic}\n{how}No numbering, no bullets, no preface."


def summary_user(topic: str, facts: list[str]) -> str:
    notes = "\n".join(f"- {f}" for f in facts)
    return (
        f"Topic: {topic}\nResearch notes:\n{notes}\n"
        "Write one paragraph of at most 90 words that summarises only these notes."
    )


def review_user(topic: str, facts: list[str], summary: str) -> str:
    notes = "\n".join(f"- {f}" for f in facts)
    return (
        f"Topic: {topic}\nResearch notes:\n{notes}\n\nSummary to review:\n{summary}\n\n"
        "Reply on one line: APPROVE or REVISE, then a colon, then one sentence of at "
        "most 30 words explaining why."
    )


ANALYSIS_SYSTEM = (
    "You are a data analyst. Use only the "
    "research notes you are given and never add facts that are not in them."
)


def analysis_user(topic: str, facts: list[str]) -> str:
    notes = "\n".join(f"- {f}" for f in facts)
    return (
        f"Topic: {topic}\nResearch notes:\n{notes}\n"
        "In at most 45 words, state the single most important pattern across "
        "these notes and one risk it addresses."
    )
