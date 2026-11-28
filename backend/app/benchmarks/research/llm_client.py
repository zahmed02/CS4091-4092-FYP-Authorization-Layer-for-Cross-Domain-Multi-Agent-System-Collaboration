"""The model behind the real-LLM run: Groq, with a call log you can resume from.

Every call is written to a JSONL log, keyed by task, architecture, agent and
prompt. If the run stops (a rate limit, a closed laptop), start it again and the
finished calls are read back from the log instead of being paid for twice.
The Groq key and model come from the same place the FYP agents use
(infra/docker/agents.env or the GROQ_API_KEY / GROQ_MODEL variables).
"""

from __future__ import annotations

import hashlib
import json
import random
import re
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Reply:
    text: str
    prompt_tokens: int
    completion_tokens: int
    latency_ms: float = 0.0
    cached: bool = False

    @property
    def total_tokens(self) -> int:
        return self.prompt_tokens + self.completion_tokens


# (system, user, key) -> Reply
LlmFn = Callable[[str, str, str], Reply]


class BudgetExhausted(Exception):
    """The token budget for this run is used up. Finished tasks are kept."""


class RateLimiter:
    """At most `rpm` requests and `tpm` tokens in any rolling 60 seconds."""

    def __init__(self, rpm: int, tpm: int) -> None:
        self.rpm, self.tpm = rpm, tpm
        self._reqs: deque[float] = deque()
        self._toks: deque[tuple[float, int]] = deque()
        self._lock = threading.Lock()

    def wait(self, est_tokens: int) -> None:
        while True:
            with self._lock:
                now = time.monotonic()
                while self._reqs and now - self._reqs[0] > 60:
                    self._reqs.popleft()
                while self._toks and now - self._toks[0][0] > 60:
                    self._toks.popleft()
                used = sum(t for _, t in self._toks)
                ok_r = self.rpm <= 0 or len(self._reqs) < self.rpm
                ok_t = self.tpm <= 0 or used + est_tokens <= self.tpm or not self._toks
                if ok_r and ok_t:
                    self._reqs.append(now)
                    self._toks.append((now, est_tokens))
                    return
            time.sleep(0.5)

    def record(self, actual: int, estimated: int) -> None:
        with self._lock:
            if self._toks:
                t, _ = self._toks[-1]
                self._toks[-1] = (t, actual)


_RETRY_IN = re.compile(r"try again in ([\d.]+)\s*(ms|s|m)", re.IGNORECASE)


def _retry_delay(message: str, attempt: int) -> float:
    m = _RETRY_IN.search(message)
    if m:
        v = float(m.group(1))
        return (
            v / 1000 + 1
            if m.group(2).lower() == "ms"
            else v * (60 if m.group(2).lower() == "m" else 1) + 1
        )
    return min(60.0, 4.0 * 2**attempt)


class GroqLlm:
    """Calls Groq through the FYP's own wrapper (app.agents.llm.complete_sync)."""

    def __init__(
        self,
        *,
        max_tokens: int = 1500,
        temperature: float = 0.3,
        rpm: int = 25,
        tpm: int = 7000,
        retries: int = 6,
    ) -> None:
        from app.agents import llm

        self._llm = llm
        self.settings = llm.load_settings()
        if not self.settings.api_key:
            raise SystemExit(
                "No GROQ_API_KEY found. Put it in infra/docker/agents.env "
                "(same file the FYP agents use) or set the GROQ_API_KEY variable."
            )
        self.model = self.settings.model
        self.max_tokens, self.temperature, self.retries = (
            max_tokens,
            temperature,
            retries,
        )
        self.limiter = RateLimiter(rpm, tpm)

    def __call__(self, system: str, user: str, key: str) -> Reply:
        est = (len(system) + len(user)) // 3 + self.max_tokens // 2
        last = ""
        for attempt in range(self.retries + 1):
            self.limiter.wait(est)
            try:
                r = self._llm.complete_sync(
                    system,
                    user,
                    max_tokens=self.max_tokens,
                    temperature=self.temperature,
                )
            except self._llm.LlmError as exc:
                last = str(exc)
                low = last.lower()
                if "per day" in low or "(tpd)" in low or "(rpd)" in low:
                    raise  # the daily allowance is spent: stop, resume tomorrow
                transient = any(
                    s in low
                    for s in (
                        "ratelimit",
                        "429",
                        "timeout",
                        "connection",
                        "500",
                        "502",
                        "503",
                        "504",
                        "empty reply",
                    )
                )
                if not transient or attempt == self.retries:
                    raise
                time.sleep(_retry_delay(last, attempt))
                continue
            self.limiter.record(r.total_tokens, est)
            return Reply(r.text, r.prompt_tokens, r.completion_tokens, r.latency_ms)
        raise RuntimeError(last)


class CachedLlm:
    """Wraps a model with the resumable call log and the token budget."""

    def __init__(
        self, inner: LlmFn, log_path: Path | None, max_total_tokens: int = 0
    ) -> None:
        self.inner = inner
        self.path = log_path
        self.budget = max_total_tokens
        self.spent = 0
        self.fresh_calls = 0
        self.cached_calls = 0
        self._lock = threading.Lock()
        self._seen: dict[str, Reply] = {}
        if log_path and log_path.exists():
            for line in log_path.read_text(encoding="utf-8").splitlines():
                try:
                    d = json.loads(line)
                except json.JSONDecodeError:
                    continue
                self._seen[d["key"]] = Reply(
                    d["text"], d["pt"], d["ct"], d.get("ms", 0.0), True
                )

    @staticmethod
    def _key(system: str, user: str, key: str) -> str:
        h = hashlib.sha256(f"{system}\x00{user}".encode()).hexdigest()[:16]
        return f"{key}|{h}"

    def __call__(self, system: str, user: str, key: str) -> Reply:
        k = self._key(system, user, key)
        with self._lock:
            hit = self._seen.get(k)
            if hit is not None:
                self.cached_calls += 1
                return hit
            if self.budget and self.spent >= self.budget:
                raise BudgetExhausted(f"token budget of {self.budget} reached")
        reply = self.inner(system, user, key)
        with self._lock:
            self.spent += reply.total_tokens
            self.fresh_calls += 1
            self._seen[k] = reply
            if self.path:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with self.path.open("a", encoding="utf-8") as f:
                    f.write(
                        json.dumps(
                            {
                                "key": k,
                                "text": reply.text,
                                "pt": reply.prompt_tokens,
                                "ct": reply.completion_tokens,
                                "ms": reply.latency_ms,
                            }
                        )
                        + "\n"
                    )
        return reply


class MockLlm:
    """A model stand-in for dry runs and tests (no network, no key).

    It knows the right answer to each generated problem and gets it right with
    probability `accuracy`, so the pipeline can be checked end to end for free.
    It is NOT used for the numbers on the dashboard.
    """

    def __init__(self, problems, accuracy: float = 0.8, seed: int = 1) -> None:
        self.by_text = {p.text: p.answer for p in problems}
        self.accuracy = accuracy
        self.rng = random.Random(seed)
        self.model = "mock"
        self._lock = threading.Lock()

    def __call__(self, system: str, user: str, key: str) -> Reply:
        truth = next((a for t, a in self.by_text.items() if t in user), 0)
        with self._lock:
            right = self.rng.random() < self.accuracy
            wrong = truth + self.rng.choice((-7, -1, 1, 10))
        ans = truth if right else wrong
        if "RETRY" in system and "FINAL" in system:
            with self._lock:
                redo = self.rng.random() < 0.4
            first = re.search(r"round 1 of ([2-9])", user, re.IGNORECASE)
            body = (
                "RETRY: 1\nCheck your arithmetic."
                if (first and redo)
                else f"FINAL: {ans}"
            )
        else:
            body = f"Working: computed step by step.\nANSWER: {ans}"
        return Reply(body, len(system + user) // 4, len(body) // 4, 1.0)
