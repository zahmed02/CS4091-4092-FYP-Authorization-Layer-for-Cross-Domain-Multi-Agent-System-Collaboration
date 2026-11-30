"""The five architectures of Kim et al. (2025), run with a real LLM.

The protocols are the same as in architectures.py (Table 2 and Appendix E.2 of
the paper), but every "reasoning turn" here is one real model call that reads and
writes real text, and success is judged by comparing the final answer with the
known answer of the task. Calls, tokens and messages are counted while it runs.

  SAS            one agent: solve, then self-check, until the answer stops changing
  Independent    n agents solve alone, one synthesis call combines the answers
  Decentralized  n agents, d debate rounds where every agent reads every peer, vote
  Centralized    n workers + an orchestrator that accepts or sends workers back
  Hybrid         centralized + p peer rounds before the orchestrator reviews

Settings are smaller than the paper's (fewer iterations and rounds) so a run is
affordable; they are printed on the dashboard next to the results.
"""

from __future__ import annotations

import threading
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass

from app.benchmarks.research.architectures import ARCH_IDS, TaskResult, _redundancy
from app.benchmarks.research.llm_client import LlmFn
from app.benchmarks.research.llm_tasks import (
    Problem,
    parse_answer,
    parse_final,
    parse_retry,
)


@dataclass(frozen=True)
class RealParams:
    n: int = 3  # agents (same as the paper)
    k: int = 2  # k: calls per agent per round (solve + one self-check)
    sas_iters: int = 3  # single agent: at most this many calls
    orch_rounds: int = 2  # r: orchestration rounds (the paper allows 5)
    debate_rounds: int = 2  # d: debate rounds (the paper uses 3)
    peer_rounds: int = 1  # p: peer rounds before review (hybrid)
    concurrency: int = 3  # agents of one stage are called in parallel
    peer_chars: int = 600  # how much of a peer's reply is passed on

    def as_dict(self) -> dict:
        return asdict(self)


WORKER = (
    "You are a careful analyst. Solve the problem exactly. Show brief working "
    "(at most 8 short lines). End with one line exactly like: ANSWER: <integer>"
)
ORCH = (
    "You are the orchestrator. You do not solve from scratch: you review the "
    "answers your workers returned. Trust an answer only if the working is "
    "sound and it matches the problem. Reply with exactly one line, either "
    "FINAL: <integer> or RETRY: <worker numbers, comma separated>, then at most "
    "two short lines of advice for the workers sent back."
)
SYNTH = (
    "You combine the answers of independent analysts into one final answer. Do "
    "not start a debate. Pick the answer best supported by the working. End "
    "with one line exactly like: ANSWER: <integer>"
)


class _Agent:
    def __init__(self, name: str) -> None:
        self.name = name
        self.reply = ""
        self.answer: int | None = None
        self.history_bytes = 0
        self.clock = 0
        self.time_ms = 0.0

    @property
    def words(self) -> list[str]:
        return self.reply.lower().split()


class _Run:
    """Everything counted while one task is run by one architecture."""

    def __init__(self, P: RealParams, llm: LlmFn, problem: Problem, arch: str) -> None:
        self.P, self.llm, self.prob, self.arch = P, llm, problem, arch
        self.calls = self.tainted = self.tokens = self.messages = 0
        self.rounds = 0
        self.agents: list[_Agent] = []
        self._lock = threading.Lock()

    def agent(self, name: str) -> _Agent:
        a = _Agent(name)
        self.agents.append(a)
        return a

    def _wrong(self, answers: list[int | None]) -> bool:
        return any(x != self.prob.answer for x in answers)

    def ask(self, a: _Agent, system: str, user: str, inputs: list[int | None]) -> str:
        """One model call. `inputs` are the answers the prompt carries; if any is
        wrong the call is counted as 'tainted' (it reads a wrong intermediate)."""
        key = f"t{self.prob.id}|{self.arch}|{a.name}|c{a.clock}"
        r = self.llm(system, user, key)
        with self._lock:
            self.calls += 1
            self.tokens += r.total_tokens
            if self._wrong(inputs):
                self.tainted += 1
        a.history_bytes += len((system + user + r.text).encode())
        a.time_ms += r.latency_ms
        a.clock += 1
        a.reply = r.text
        return r.text

    def send(self, src: _Agent, dst: _Agent, n: int = 1) -> None:
        with self._lock:
            self.messages += n
        dst.clock = max(dst.clock, src.clock)
        dst.time_ms = max(dst.time_ms, src.time_ms)

    def parallel(self, fns):
        if len(fns) == 1 or self.P.concurrency <= 1:
            return [f() for f in fns]
        with ThreadPoolExecutor(max_workers=self.P.concurrency) as ex:
            futures = [ex.submit(f) for f in fns]
            return [f.result() for f in futures]

    # ---- building blocks ----

    def solve(self, a: _Agent, extra: str = "", inputs=None) -> None:
        user = self.prob.text + (f"\n\n{extra}" if extra else "")
        text = self.ask(a, WORKER, user, inputs or [])
        a.answer = parse_answer(text) if parse_answer(text) is not None else a.answer

    def check(self, a: _Agent) -> None:
        prev = a.reply[-self.P.peer_chars * 2 :]
        user = (
            f"{self.prob.text}\n\nYour earlier attempt:\n{prev}\n\n"
            "Check every step against the problem. If anything is wrong, fix it."
        )
        text = self.ask(a, WORKER, user, [a.answer])
        got = parse_answer(text)
        if got is not None:
            a.answer = got

    def work(self, a: _Agent, extra: str = "", inputs=None) -> None:
        """k calls: one solve, then k - 1 self-checks."""
        self.solve(a, extra, inputs)
        for _ in range(self.P.k - 1):
            self.check(a)

    def peers_view(self, me: _Agent, others: list[_Agent]) -> str:
        parts = [
            f"{o.name} answered {o.answer}:\n{o.reply[-self.P.peer_chars :]}"
            for o in others
            if o is not me
        ]
        return "Other analysts reported:\n" + "\n\n".join(parts)

    def peer_round(self, workers: list[_Agent]) -> None:
        views = {w.name: self.peers_view(w, workers) for w in workers}
        peers = {w.name: [o.answer for o in workers if o is not w] for w in workers}
        for w in workers:
            for o in workers:
                if o is not w:
                    self.send(o, w)

        def go(w: _Agent) -> None:
            self.solve(
                w,
                views[w.name]
                + "\n\nConsider their working. Keep your answer if you are sure, "
                "otherwise correct it.",
                peers[w.name],
            )

        self.parallel([lambda w=w: go(w) for w in workers])

    def finish(self, final: int | None, workers: list[_Agent]) -> TaskResult:
        depth = max((a.clock for a in self.agents), default=0)
        return TaskResult(
            calls=self.calls,
            tainted_calls=self.tainted,
            tokens=self.tokens,
            messages=self.messages,
            rounds=self.rounds,
            depth=depth,
            correct=final == self.prob.answer,
            memory_bytes=sum(a.history_bytes for a in self.agents),
            redundancy=_redundancy(workers),
            agents=len(workers),
            latency_ms=max((a.time_ms for a in self.agents), default=0.0),
        )


def _majority(answers: list[int | None]) -> int | None:
    got = [a for a in answers if a is not None]
    return Counter(got).most_common(1)[0][0] if got else None


def run_sas(P: RealParams, llm: LlmFn, prob: Problem) -> TaskResult:
    r = _Run(P, llm, prob, "sas")
    a = r.agent("solo")
    r.solve(a)
    for _ in range(P.sas_iters - 1):
        before = a.answer
        r.check(a)
        r.rounds += 1
        if a.answer == before:
            break
    return r.finish(a.answer, [a])


def run_independent(P: RealParams, llm: LlmFn, prob: Problem) -> TaskResult:
    r = _Run(P, llm, prob, "independent")
    workers = [r.agent(f"w{i + 1}") for i in range(P.n)]
    r.parallel([lambda w=w: r.work(w) for w in workers])
    r.rounds = P.k
    synth = r.agent("synth")
    for w in workers:
        r.send(w, synth)
    report = "\n\n".join(
        f"Analyst {w.name}:\n{w.reply[-P.peer_chars :]}" for w in workers
    )
    text = r.ask(synth, SYNTH, f"{prob.text}\n\n{report}", [w.answer for w in workers])
    final = parse_answer(text)
    if final is None:
        final = _majority([w.answer for w in workers])
    return r.finish(final, workers)


def run_decentralized(P: RealParams, llm: LlmFn, prob: Problem) -> TaskResult:
    r = _Run(P, llm, prob, "decentralized")
    workers = [r.agent(f"w{i + 1}") for i in range(P.n)]
    r.parallel([lambda w=w: r.solve(w) for w in workers])
    for _ in range(P.debate_rounds):
        r.peer_round(workers)
        r.rounds += 1
    return r.finish(_majority([w.answer for w in workers]), workers)


def _orchestrated(P: RealParams, llm: LlmFn, prob: Problem, hybrid: bool) -> TaskResult:
    r = _Run(P, llm, prob, "hybrid" if hybrid else "centralized")
    orch = r.agent("orch")
    workers = [r.agent(f"w{i + 1}") for i in range(P.n)]
    todo = list(workers)
    advice = ""
    final: int | None = None
    for rnd in range(1, P.orch_rounds + 1):
        r.rounds = rnd
        for w in todo:
            r.send(orch, w)
        r.parallel([lambda w=w, a=advice: r.work(w, a) for w in todo])
        if hybrid:
            for _ in range(P.peer_rounds):
                r.peer_round(workers)
        for w in workers:
            r.send(w, orch)
        report = "\n\n".join(
            f"Worker {i + 1} (answer {w.answer}):\n{w.reply[-P.peer_chars :]}"
            for i, w in enumerate(workers)
        )
        text = r.ask(
            orch,
            ORCH,
            f"{prob.text}\n\n(round {rnd} of {P.orch_rounds})\n\n{report}",
            [w.answer for w in workers],
        )
        final = parse_final(text)
        redo = parse_retry(text, P.n)
        if final is not None or not redo or rnd == P.orch_rounds:
            break
        advice = "Your orchestrator sent you back:\n" + text[-300:]
        todo = [workers[i - 1] for i in redo]
    if final is None:
        final = _majority([w.answer for w in workers])
    return r.finish(final, workers)


def run_centralized(P: RealParams, llm: LlmFn, prob: Problem) -> TaskResult:
    return _orchestrated(P, llm, prob, False)


def run_hybrid(P: RealParams, llm: LlmFn, prob: Problem) -> TaskResult:
    return _orchestrated(P, llm, prob, True)


RUNNERS = {
    "sas": run_sas,
    "independent": run_independent,
    "decentralized": run_decentralized,
    "centralized": run_centralized,
    "hybrid": run_hybrid,
}
assert set(RUNNERS) == set(ARCH_IDS)
