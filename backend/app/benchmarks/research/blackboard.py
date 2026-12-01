"""Sixth design for the benchmark: "Blackboard + capability" (BB-CAP).

It comes from a friend's architecture notes (FYP_Architecture_specifications and
FYP_Architecture_Refined). It is NOT one of the five designs of Kim et al. (2025);
it is a candidate for our own FYP, tested here BEFORE anything in the FYP changes.

What is taken from the notes:
  - agents do not message each other; they post updates to one shared board
  - the board holds a small, bounded state and a deterministic merge rule
  - every update carries an id and the state version it was made for, so a stale
    or repeated update is refused
  - the orchestrator keeps no per-agent history

What this file makes concrete (the notes leave these open, so they are our choices
and are printed on the dashboard): the merge rule, the size limits, the window of
update ids that is remembered.

Protocol (one task):
  solve state   n workers solve once, in parallel, and post their answer
  guard         if every worker posted the same answer, the task is done
  check state   otherwise ONE checker reads the bounded board and settles it
"""

from __future__ import annotations

import json
from collections import deque
from dataclasses import dataclass, replace

from app.benchmarks.research.architectures import TaskResult
from app.benchmarks.research.llm_architectures import RealParams, _majority, _Run
from app.benchmarks.research.llm_client import LlmFn
from app.benchmarks.research.llm_tasks import Problem, parse_answer

CHECKER = (
    "You settle a disagreement between analysts. You get the problem and a short "
    "list of candidate answers with a sample of the working behind each. Do the "
    "calculation yourself, then pick the right answer. End with one line exactly "
    "like: ANSWER: <integer>"
)

GRAPH_BYTES = (
    200  # the task graph G=(V,E) of the notes: two nodes (solve, check), one edge
)


@dataclass(frozen=True)
class BBParams:
    keep: int = 3  # distinct answers the board keeps
    sample_chars: int = 400  # characters of working kept per answer
    window: int = 16  # update ids remembered (for duplicate refusal)

    def as_dict(self) -> dict:
        return {
            "keep": self.keep,
            "sample_chars": self.sample_chars,
            "window": self.window,
        }


class Blackboard:
    """Shared state with a bounded size, a deterministic merge and update gates."""

    def __init__(self, bp: BBParams | None = None) -> None:
        self.bp = bp or BBParams()
        self.state = "solve"
        self.state_version = 0
        self.accepted = 0
        self.dropped = 0
        self.answers: dict[str, list] = {}  # answer -> [count, sample]
        self.seen: deque[str] = deque(maxlen=self.bp.window)

    def accept(
        self, update_id: str, version: int, answer: int | None, text: str
    ) -> tuple[bool, str]:
        """The gate. Returns (accepted, reason)."""
        if version != self.state_version:
            return False, "STALE_VERSION"
        if update_id in self.seen:
            return False, "DUPLICATE"
        if answer is None:
            return False, "NO_ANSWER"
        self.seen.append(update_id)
        self.accepted += 1
        key = str(answer)
        if key in self.answers:
            self.answers[key][0] += 1
        else:
            self.answers[key] = [1, text[-self.bp.sample_chars :]]
            if len(self.answers) > self.bp.keep:
                # deterministic: drop the answer with the fewest posts, oldest first
                worst = min(self.answers, key=lambda k: self.answers[k][0])
                del self.answers[worst]
                self.dropped += 1
        return True, "ACCEPTED"

    def advance(self, state: str) -> None:
        self.state = state
        self.state_version += 1

    def candidates(self) -> list[tuple[str, int, str]]:
        return sorted(
            ((k, v[0], v[1]) for k, v in self.answers.items()),
            key=lambda c: (-c[1], c[0]),
        )

    def retained_bytes(self) -> int:
        body = json.dumps(
            {
                "state": self.state,
                "version": self.state_version,
                "answers": self.answers,
                "seen": list(self.seen),
            },
            ensure_ascii=False,
        )
        return len(body.encode()) + GRAPH_BYTES

    def bound_bytes(self) -> int:
        """Worst case, whatever the number of agents: it depends only on the limits."""
        per_answer = 30 + 4 * self.bp.sample_chars + 12
        return GRAPH_BYTES + 200 + self.bp.keep * per_answer + self.bp.window * 40


def run_blackboard(
    P: RealParams, llm: LlmFn, prob: Problem, bp: BBParams | None = None
) -> TaskResult:
    r = _Run(P, llm, prob, "blackboard")
    bb = Blackboard(bp)
    board = r.agent("board")
    workers = [r.agent(f"w{i + 1}") for i in range(P.n)]

    # solve state: every worker works once and posts to the board
    v = bb.state_version
    r.parallel([lambda w=w: r.solve(w) for w in workers])
    for w in workers:
        r.send(w, board)
        bb.accept(f"t{prob.id}|{w.name}|v{v}", v, w.answer, w.reply)
    r.rounds = 1

    cands = bb.candidates()
    if len(cands) == 1:
        final: int | None = int(cands[0][0])
    else:
        bb.advance("check")
        r.rounds = 2
        checker = r.agent("checker")
        r.send(board, checker)
        listing = "\n\n".join(
            f"Candidate {k} (posted by {c} analyst(s)):\n{s}" for k, c, s in cands
        )
        text = r.ask(
            checker,
            CHECKER,
            f"{prob.text}\n\n{listing}",
            [int(k) for k, _, _ in cands],
        )
        final = parse_answer(text)
        if final is None:
            final = _majority([w.answer for w in workers])
    bb.advance("done")
    res = r.finish(final, workers)
    return replace(res, retained_bytes=float(bb.retained_bytes()))
