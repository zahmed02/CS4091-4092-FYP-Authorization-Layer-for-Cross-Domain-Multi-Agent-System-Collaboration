"""Executable versions of the five agent architectures in Kim et al. (2025).

Source: Y. Kim et al., "Towards a Science of Scaling Agent Systems",
arXiv:2512.08296 (also Nature Machine Intelligence, 2026). Section 3.1, Table 2
and Appendix E.2 define the five architectures and their parameters:

  SAS            one agent, k iterations                          O(k)
  Independent    n agents in parallel + synthesis only            O(nk) + O(1)
  Decentralized  n agents, d debate rounds, all-to-all, voting    O(dnk) + O(1)
  Centralized    orchestrator + n sub-agents, r rounds            O(rnk) + O(r)
  Hybrid         centralized + p peer rounds                      O(rnk) + O(r) + O(p)

The authors ran real LLMs on benchmarks. This file does the same protocols with a
stochastic stand-in for the LLM, so that every number in the comparison table is
produced by running the architecture and counting what happens, never typed in.
What the stand-in assumes is listed in SimParams and printed on the page.

An "LLM call" is one reasoning turn of one agent. A "message" is one transfer of
text from one agent (or the orchestrator) to another. Everything that depends on
how good a real model is (success rate and what follows from it) depends on the
assumed step accuracy; everything structural (calls, messages, depth, memory,
tokens) comes directly from the protocol.
"""

from __future__ import annotations

import random
import sys
import zlib
from dataclasses import asdict, dataclass

import numpy as np

ARCH_IDS = ("sas", "independent", "decentralized", "centralized", "hybrid")

LABELS = {
    "sas": "Single agent (SAS)",
    "independent": "Independent MAS",
    "decentralized": "Decentralized MAS",
    "centralized": "Centralized MAS",
    "hybrid": "Hybrid MAS",
}

# Complexity classes exactly as printed in Table 2 of the paper.
COMPLEXITY = {
    "sas": {"calls": "O(k)", "memory": "O(k)", "depth": "k", "overhead": "0"},
    "independent": {
        "calls": "O(nk) + O(1)",
        "memory": "O(n*k)",
        "depth": "k",
        "overhead": "1",
    },
    "decentralized": {
        "calls": "O(dnk) + O(1)",
        "memory": "O(d*n*k)",
        "depth": "d",
        "overhead": "d*n",
    },
    "centralized": {
        "calls": "O(rnk) + O(r)",
        "memory": "O(r*n*k)",
        "depth": "r",
        "overhead": "r*n",
    },
    "hybrid": {
        "calls": "O(rnk) + O(r) + O(p)",
        "memory": "O((r+p)*n*k)",
        "depth": "r",
        "overhead": "r*n + p*m",
    },
}


@dataclass(frozen=True)
class SimParams:
    # Architecture parameters, from Appendix E.2 of the paper.
    n: int = 3  # agents (3 sub-agents / 3 peers)
    iters_per_round: int = 3  # k: iterations per agent per round
    sas_max_iters: int = 10  # single agent: at most 10 iterations
    orch_rounds: int = 5  # r: at most 5 orchestration rounds
    debate_rounds: int = 3  # d: debate rounds
    peer_rounds: int = 1  # p: peer communication rounds (hybrid)
    peer_requests: int = 1  # m: peer requests per round (hybrid)
    # Assumptions about the model and the task (not from the paper).
    step_accuracy: float = 0.90  # chance one reasoning step is right
    steps_min: int = 4  # a task needs between steps_min and steps_max steps
    steps_max: int = 10
    judge_recall: float = 0.70  # orchestrator flags a wrong answer
    judge_false_alarm: float = 0.10  # orchestrator flags a right answer
    persuade: float = 0.60  # a wrong agent adopts a right majority
    mislead: float = 0.15  # a right agent adopts a wrong majority
    # Cost model.
    msg_bytes: int = 480
    base_prompt_tokens: int = 400
    completion_tokens: int = 150
    tokens_per_msg: int = 120
    tasks: int = 2000
    seed: int = 20261125

    def as_dict(self) -> dict:
        return asdict(self)


class Agent:
    def __init__(self, name: str) -> None:
        self.name = name
        self.steps: list[bool] = []
        self.words: list[str] = []
        self.history: list[bytes] = []
        self.hist_tokens = 0
        self.clock = 0
        self.pending_taint = False

    @property
    def ok(self) -> bool:
        return all(self.steps)


@dataclass
class TaskResult:
    calls: int
    tainted_calls: int
    tokens: int
    messages: int
    rounds: int
    depth: int
    correct: bool
    memory_bytes: int
    redundancy: float
    agents: int
    latency_ms: float = 0.0  # real runs only: model time on the critical path
    retained_bytes: float = 0.0  # blackboard design only: shared state kept at the end


class Trace:
    """Counts everything that happens while one task is run."""

    def __init__(self, P: SimParams, rng: random.Random) -> None:
        self.P = P
        self.rng = rng
        self.agents: list[Agent] = []
        self.calls = 0
        self.tainted = 0
        self.tokens = 0
        self.messages = 0

    def agent(self, name: str) -> Agent:
        a = Agent(name)
        self.agents.append(a)
        return a

    def _remember(self, a: Agent) -> None:
        a.history.append(bytes(self.P.msg_bytes))
        a.hist_tokens += self.P.tokens_per_msg

    def call(self, a: Agent, tainted: bool) -> None:
        self.calls += 1
        a.clock += 1
        if tainted or a.pending_taint:
            self.tainted += 1
        a.pending_taint = False
        self.tokens += (
            self.P.base_prompt_tokens + a.hist_tokens + self.P.completion_tokens
        )
        self._remember(a)

    def send(self, src: Agent, dst: Agent) -> None:
        self.messages += 1
        dst.clock = max(dst.clock, src.clock)
        self._remember(dst)

    def advance(self, a: Agent) -> None:
        """One reasoning step that moves the agent one step further."""
        before_ok = a.ok
        right = self.rng.random() < self.P.step_accuracy
        a.steps.append(right)
        a.words.append(f"s{len(a.steps)}" if right else f"x{self.rng.randrange(10**6)}")
        self.call(a, tainted=(not before_ok) or (not right))

    def work(self, a: Agent, m: int) -> None:
        """One iteration: advance if the task is not finished, otherwise re-check."""
        if len(a.steps) < m:
            self.advance(a)
        else:
            self.call(a, tainted=not a.ok)

    def influence(self, a: Agent, peers: list[tuple[list[bool], list[str]]]) -> None:
        """Peers' states reach agent a. A right majority can fix a, a wrong one can mislead it."""
        if not peers:
            return
        oks = [all(s) for s, _ in peers]
        if not all(oks):
            a.pending_taint = True
        right = sum(oks)
        if not a.ok and right > len(peers) / 2 and self.rng.random() < self.P.persuade:
            s, w = next(p for p, ok in zip(peers, oks, strict=True) if ok)
            a.steps, a.words = s[:], w[:]
        elif (
            a.ok
            and (len(peers) - right) > len(peers) / 2
            and self.rng.random() < self.P.mislead
        ):
            s, w = next(p for p, ok in zip(peers, oks, strict=True) if not ok)
            a.steps, a.words = s[:], w[:]

    def judge(self, a: Agent) -> bool:
        """The orchestrator's review of one candidate. True means 'flagged as wrong'."""
        if a.ok:
            return self.rng.random() < self.P.judge_false_alarm
        return self.rng.random() < self.P.judge_recall

    def rewind(self, a: Agent) -> None:
        k = min(self.P.iters_per_round, len(a.steps))
        if k:
            del a.steps[-k:]
            del a.words[-k:]

    def finish(
        self, workers: list[Agent], final: Agent, m: int, rounds: int, parallel: int
    ) -> TaskResult:
        memory = sum(
            sys.getsizeof(a.history) + sum(sys.getsizeof(h) for h in a.history)
            for a in self.agents
        )
        return TaskResult(
            calls=self.calls,
            tainted_calls=self.tainted,
            tokens=self.tokens,
            messages=self.messages,
            rounds=rounds,
            depth=max(a.clock for a in self.agents),
            correct=bool(final.ok and len(final.steps) >= m),
            memory_bytes=memory,
            redundancy=_redundancy(workers),
            agents=parallel,
        )


def _vec(words: list[str], dim: int = 256) -> np.ndarray:
    v = np.zeros(dim)
    for w in words:
        v[zlib.crc32(w.encode()) % dim] += 1.0
    return v


def _redundancy(workers: list[Agent]) -> float:
    """Mean pairwise cosine similarity of the agents' final output embeddings."""
    if len(workers) < 2:
        return 0.0
    vecs = [_vec(a.words) for a in workers]
    sims = []
    for i in range(len(vecs)):
        for j in range(i + 1, len(vecs)):
            d = np.linalg.norm(vecs[i]) * np.linalg.norm(vecs[j])
            if d > 0:
                sims.append(float(vecs[i] @ vecs[j] / d))
    return float(np.mean(sims)) if sims else 0.0


# ---- the five architectures -------------------------------------------------


def run_sas(
    P: SimParams, rng: random.Random, m: int, n: int | None = None
) -> TaskResult:
    t = Trace(P, rng)
    a = t.agent("agent")
    for _ in range(min(m, P.sas_max_iters)):
        t.advance(a)
    return t.finish([a], a, m, rounds=len(a.steps), parallel=1)


def run_independent(
    P: SimParams, rng: random.Random, m: int, n: int | None = None
) -> TaskResult:
    n = n or P.n
    t = Trace(P, rng)
    agents = [t.agent(f"a{i}") for i in range(n)]
    for a in agents:
        for _ in range(min(m, P.sas_max_iters)):
            t.advance(a)
    agg = t.agent("aggregator")
    for a in agents:
        t.send(a, agg)
    t.call(agg, tainted=any(not a.ok for a in agents))
    final = rng.choice(agents)  # synthesis only: no cross-validation, no voting
    return t.finish(agents, final, m, rounds=min(m, P.sas_max_iters), parallel=n)


def run_decentralized(
    P: SimParams, rng: random.Random, m: int, n: int | None = None
) -> TaskResult:
    n = n or P.n
    t = Trace(P, rng)
    agents = [t.agent(f"a{i}") for i in range(n)]
    for rnd in range(P.debate_rounds):
        if rnd > 0:
            snaps = [(a.steps[:], a.words[:]) for a in agents]
            for a in agents:
                for b in agents:
                    if a is not b:
                        t.send(b, a)
            for i, a in enumerate(agents):
                t.influence(a, [s for j, s in enumerate(snaps) if j != i])
        for a in agents:
            for _ in range(P.iters_per_round):
                t.work(a, m)
    for a in agents[1:]:
        t.send(a, agents[0])
    t.call(agents[0], tainted=any(not a.ok for a in agents))  # the vote
    good = [a for a in agents if a.ok and len(a.steps) >= m]
    final = good[0] if len(good) > n / 2 else agents[0]
    return t.finish(agents, final, m, rounds=P.debate_rounds, parallel=n)


def _orchestrated(
    P: SimParams, rng: random.Random, m: int, n: int, peers: bool
) -> TaskResult:
    t = Trace(P, rng)
    orch = t.agent("orchestrator")
    subs = [t.agent(f"s{i}") for i in range(n)]
    final: Agent | None = None
    used = 0
    for _ in range(P.orch_rounds):
        used += 1
        t.call(orch, tainted=False)  # plan and dispatch
        for s in subs:
            t.send(orch, s)
        for s in subs:
            for _ in range(P.iters_per_round):
                t.work(s, m)
        if peers:
            for _ in range(P.peer_rounds):
                snaps = [(s.steps[:], s.words[:]) for s in subs]
                for i, s in enumerate(subs):
                    others = [j for j in range(n) if j != i]
                    chosen = rng.sample(others, min(P.peer_requests, len(others)))
                    for j in chosen:
                        t.send(subs[j], s)
                    t.influence(s, [snaps[j] for j in chosen])
                    t.call(s, tainted=False)  # integrate what the peer said
        for s in subs:
            t.send(s, orch)
        t.call(orch, tainted=any(not s.ok for s in subs))  # review
        flags = [t.judge(s) for s in subs]
        accepted = [
            s for s, f in zip(subs, flags, strict=True) if not f and len(s.steps) >= m
        ]
        if accepted:
            final = accepted[0]
            break
        for s, f in zip(subs, flags, strict=True):
            if f:
                t.send(orch, s)
                t.rewind(s)
    if final is None:
        final = max(subs, key=lambda s: len(s.steps))
    return t.finish(subs, final, m, rounds=used, parallel=n)


def run_centralized(
    P: SimParams, rng: random.Random, m: int, n: int | None = None
) -> TaskResult:
    return _orchestrated(P, rng, m, n or P.n, peers=False)


def run_hybrid(
    P: SimParams, rng: random.Random, m: int, n: int | None = None
) -> TaskResult:
    return _orchestrated(P, rng, m, n or P.n, peers=True)


RUNNERS = {
    "sas": run_sas,
    "independent": run_independent,
    "decentralized": run_decentralized,
    "centralized": run_centralized,
    "hybrid": run_hybrid,
}


def run_architecture(
    arch: str, P: SimParams, tasks: int | None = None, n: int | None = None
) -> list[TaskResult]:
    """Run one architecture on the same sequence of tasks every other one sees."""
    count = tasks or P.tasks
    task_rng = random.Random(P.seed)
    lengths = [task_rng.randint(P.steps_min, P.steps_max) for _ in range(count)]
    rng = random.Random(P.seed + 1 + ARCH_IDS.index(arch))
    run = RUNNERS[arch]
    return [run(P, rng, m, n) for m in lengths]
