"""The real-LLM run of the five architectures, tested with a free stand-in model."""

from pathlib import Path

from app.benchmarks.research.llm_architectures import RUNNERS, RealParams
from app.benchmarks.research.llm_client import BudgetExhausted, CachedLlm, MockLlm
from app.benchmarks.research.llm_tasks import (
    make_problems,
    parse_answer,
    parse_final,
    parse_retry,
)

P = RealParams()
PROBLEMS = make_problems(12, seed=5)


def test_problems_are_repeatable_and_have_integer_answers() -> None:
    again = make_problems(12, seed=5)
    assert [p.text for p in PROBLEMS] == [p.text for p in again]
    assert all(isinstance(p.answer, int) and p.answer > 0 for p in PROBLEMS)
    assert all(6 <= p.steps <= 10 for p in PROBLEMS)


def test_parsers() -> None:
    assert parse_answer("work\nANSWER: 1,204") == 1204
    assert parse_answer("ANSWER: 3\nlater\nANSWER: **-5**") == -5
    assert parse_answer("no answer here") is None
    assert parse_final("FINAL: 77\nok") == 77
    assert parse_retry("RETRY: 1, 3\nredo", 3) == [1, 3]
    assert parse_retry("RETRY: 9", 3) == []


def test_call_counts_follow_the_protocols_with_a_perfect_model() -> None:
    llm = MockLlm(PROBLEMS, accuracy=1.0)
    n, k, d, p = P.n, P.k, P.debate_rounds, P.peer_rounds
    for prob in PROBLEMS:
        sas = RUNNERS["sas"](P, llm, prob)
        assert sas.calls == 2 and sas.correct and sas.messages == 0
        ind = RUNNERS["independent"](P, llm, prob)
        assert ind.calls == n * k + 1 and ind.correct and ind.messages == n
        dec = RUNNERS["decentralized"](P, llm, prob)
        assert dec.calls == n + d * n and dec.messages == d * n * (n - 1)
        cen = RUNNERS["centralized"](P, llm, prob)
        assert cen.calls >= n * k + 1 and cen.correct
        hyb = RUNNERS["hybrid"](P, llm, prob)
        assert hyb.calls >= n * k + n * p + 1 and hyb.correct


def test_more_coordination_costs_more_calls_and_tokens() -> None:
    llm = MockLlm(PROBLEMS, accuracy=0.8)
    mean = {
        a: sum(RUNNERS[a](P, llm, x).calls for x in PROBLEMS) / len(PROBLEMS)
        for a in RUNNERS
    }
    assert mean["sas"] < mean["independent"] < mean["hybrid"]


def test_call_log_replays_finished_calls_and_respects_the_budget(
    tmp_path: Path,
) -> None:
    log = tmp_path / "calls.jsonl"
    first = CachedLlm(MockLlm(PROBLEMS, 1.0), log)
    RUNNERS["independent"](P, first, PROBLEMS[0])
    assert first.fresh_calls > 0 and first.cached_calls == 0

    again = CachedLlm(MockLlm(PROBLEMS, 1.0), log)
    RUNNERS["independent"](P, again, PROBLEMS[0])
    assert again.fresh_calls == 0 and again.cached_calls == first.fresh_calls

    capped = CachedLlm(MockLlm(PROBLEMS, 1.0), None, max_total_tokens=1)
    try:
        RUNNERS["independent"](P, capped, PROBLEMS[1])
    except BudgetExhausted:
        return
    raise AssertionError("the budget should have stopped the run")


def _evaluate(text: str) -> int:
    """Independent re-computation of a problem from its own words."""
    import re

    lines = text.splitlines()
    cur = int(re.search(r"starts with (\d+) units", lines[0]).group(1))
    hist: list[int] = []
    for line in lines[1:-1]:
        body = line.split(": ", 1)[1]
        if m := re.match(r"(\d+) more units arrive", body):
            cur += int(m.group(1))
        elif m := re.match(r"(\d+) units are shipped out", body):
            cur -= int(m.group(1))
        elif m := re.match(r"The stock is multiplied by (\d+) after", body):
            cur *= int(m.group(1))
        elif m := re.match(r"The stock is multiplied by (\d+) and only", body):
            cur = cur * int(m.group(1)) % 10000
        elif body.startswith("One third"):
            cur -= cur // 3
        elif m := re.match(r"A promotion adds (\d+) percent", body):
            assert cur * int(m.group(1)) % 100 == 0
            cur += cur * int(m.group(1)) // 100
        elif body.startswith("The stock is replaced by its remainder"):
            cur = cur % 97 + 150
        elif m := re.match(r"The units you had right after Step (\d+)", body):
            cur += hist[int(m.group(1)) - 1]
        else:
            raise AssertionError(body)
        hist.append(cur)
    return cur


def test_stated_answers_match_an_independent_recomputation() -> None:
    for level in (0, 1):
        for p in make_problems(60, seed=11, steps_min=6, steps_max=24, level=level):
            assert _evaluate(p.text) == p.answer
    hard = make_problems(30, seed=3, steps_min=14, steps_max=20, level=1)
    assert any("last four digits" in p.text for p in hard)
    assert any("arrive again" in p.text for p in hard)
