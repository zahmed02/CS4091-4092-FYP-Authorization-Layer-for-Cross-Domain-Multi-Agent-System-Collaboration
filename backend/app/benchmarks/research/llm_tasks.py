"""Tasks for the real-LLM run of the five architectures.

Each task is a multi-step stock problem with one exact integer answer. It is
generated from a seed, so every architecture sees the same tasks and the right
answer is known without asking any model. Steps use whole-number maths only
(add, remove, multiply, a percentage that divides exactly, a fraction rounded
down), so there is no ambiguity about the answer.

Difficulty level 0 is the plain version. Level 1 adds three harder kinds of step:
a large multiplication that keeps only the last four digits, a remainder, and a
step that refers back to the stock after an earlier step. These are what make a
strong model slip, which is what lets the five designs be told apart.
"""

from __future__ import annotations

import random
import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Problem:
    id: int
    text: str
    answer: int
    steps: int


_PCT = (10, 20, 25, 40, 50)


def _hard_step(rng: random.Random, cur: int, hist: list[int]) -> tuple[str, int] | None:
    op = rng.choice(("modmul", "rem", "backref"))
    if op == "modmul":
        k = rng.randint(101, 997)
        return (
            (
                f"The stock is multiplied by {k} and only the last four digits "
                "of the result are kept."
            ),
            cur * k % 10000,
        )
    if op == "rem":
        return (
            "The stock is replaced by its remainder when divided by 97, plus 150.",
            cur % 97 + 150,
        )
    if len(hist) < 2:
        return None
    j = rng.randint(1, len(hist) - 1)
    return (
        f"The units you had right after Step {j} arrive again as an extra delivery.",
        cur + hist[j - 1],
    )


def _step(
    rng: random.Random, cur: int, hist: list[int] | None = None, level: int = 0
) -> tuple[str, int]:
    if level >= 1 and hist is not None and rng.random() < 0.6:
        hard = _hard_step(rng, cur, hist)
        if hard is not None:
            return hard
    ops = ["add", "sub", "frac", "pct"]
    if cur < 3000:
        ops.append("mul")
    op = rng.choice(ops)
    if op == "add":
        x = rng.randint(7, 95)
        return f"{x} more units arrive.", cur + x
    if op == "sub" and cur > 30:
        x = rng.randint(5, max(6, cur // 3))
        return f"{x} units are shipped out.", cur - x
    if op == "mul":
        k = rng.choice((2, 3))
        return f"The stock is multiplied by {k} after a bulk delivery.", cur * k
    if op == "frac":
        return (
            "One third of the units (rounded down) are moved to another site.",
            cur - cur // 3,
        )
    for _ in range(5):
        p = rng.choice(_PCT)
        if (cur * p) % 100 == 0:
            return (
                f"A promotion adds {p} percent of the current stock.",
                cur + cur * p // 100,
            )
    x = rng.randint(7, 95)
    return f"{x} more units arrive.", cur + x


def make_problems(
    count: int,
    seed: int,
    steps_min: int = 6,
    steps_max: int = 10,
    level: int = 0,
) -> list[Problem]:
    rng = random.Random(seed)
    out: list[Problem] = []
    for i in range(count):
        m = rng.randint(steps_min, steps_max)
        cur = rng.randint(40, 220)
        lines = [f"A warehouse starts with {cur} units."]
        hist: list[int] = []
        for j in range(m):
            text, cur = _step(rng, cur, hist, level)
            hist.append(cur)
            lines.append(f"Step {j + 1}: {text}")
        lines.append("How many units are in the warehouse at the end?")
        out.append(Problem(id=i, text="\n".join(lines), answer=cur, steps=m))
    return out


_ANS = re.compile(r"ANSWER\s*[:=]\s*\**\s*(-?[\d,]+)", re.IGNORECASE)
_FINAL = re.compile(r"FINAL\s*[:=]\s*\**\s*(-?[\d,]+)", re.IGNORECASE)


def _to_int(s: str) -> int | None:
    try:
        return int(s.replace(",", ""))
    except ValueError:
        return None


def parse_answer(text: str) -> int | None:
    """The last 'ANSWER: <integer>' in a reply, or None if there is none."""
    found = _ANS.findall(text or "")
    return _to_int(found[-1]) if found else None


def parse_final(text: str) -> int | None:
    found = _FINAL.findall(text or "")
    return _to_int(found[-1]) if found else None


def parse_retry(text: str, n: int) -> list[int]:
    """Worker numbers (1..n) the orchestrator asked to redo, from 'RETRY: 1,3'."""
    m = re.search(r"RETRY\s*[:=]\s*([^\n]*)", text or "", re.IGNORECASE)
    if not m:
        return []
    ids = {int(d) for d in re.findall(r"\d+", m.group(1))}
    return sorted(i for i in ids if 1 <= i <= n)
