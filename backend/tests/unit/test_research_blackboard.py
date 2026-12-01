"""The blackboard design: protocol, gate and size bound (fake model, no network)."""

import asyncio

from app.benchmarks.research import blackboard_attacks as battacks
from app.benchmarks.research.blackboard import BBParams, Blackboard, run_blackboard
from app.benchmarks.research.llm_architectures import RealParams
from app.benchmarks.research.llm_client import MockLlm
from app.benchmarks.research.llm_tasks import make_problems
from app.benchmarks.research.run_blackboard import build, one, score

PROBS = make_problems(6, 7, 6, 8, 1)


def test_unanimous_board_needs_no_checker() -> None:
    llm = MockLlm(PROBS, accuracy=1.0)
    for n in (3, 8):
        res = run_blackboard(RealParams(n=n, k=1), llm, PROBS[0])
        assert res.calls == n and res.correct
        assert res.messages == n


def test_disagreement_adds_exactly_one_checker_call() -> None:
    many = make_problems(30, 7, 6, 8, 1)
    llm = MockLlm(many, accuracy=0.9, seed=3)
    seen = set()
    for p in many:
        res = run_blackboard(RealParams(n=3, k=1), llm, p)
        assert res.calls in (3, 4)
        seen.add(res.calls)
    assert seen == {3, 4}


def test_gate_refuses_replay_and_stale_version() -> None:
    bb = Blackboard()
    assert bb.accept("a", 0, 1, "x") == (True, "ACCEPTED")
    assert bb.accept("a", 0, 1, "x") == (False, "DUPLICATE")
    bb.advance("check")
    assert bb.accept("b", 0, 1, "x") == (False, "STALE_VERSION")
    assert bb.accept("b", 1, 1, "x")[0]


def test_window_is_bounded_and_old_ids_are_forgotten() -> None:
    bp = BBParams(window=4)
    bb = Blackboard(bp)
    for i in range(10):
        bb.accept(f"u{i}", 0, 5, "x")
    assert len(bb.seen) == 4
    assert bb.accept("u0", 0, 5, "x")[0]  # fell out of the window: the known limit


def test_state_stays_under_the_bound_at_any_number_of_agents() -> None:
    bp = BBParams()
    for n in (3, 50, 500):
        bb = Blackboard(bp)
        for i in range(n):
            bb.accept(f"u{i}", 0, i, "é" * 900)  # every agent disagrees, long text
        assert len(bb.answers) <= bp.keep
        assert bb.retained_bytes() <= bb.bound_bytes()


def test_summary_and_scorecard_run_end_to_end() -> None:
    llm = MockLlm(PROBS, accuracy=0.8)
    runs = {3: [], 8: []}
    for p in PROBS:
        for n, rows in runs.items():
            rows.append(one(RealParams(n=n, k=1), llm, p, BBParams())[1])
    five = {
        "model": "mock",
        "per_task": [
            {
                "id": p.id,
                **{
                    a: {"correct": True, "calls": 6, "tokens": 9000, "messages": 8}
                    for a in (
                        "sas",
                        "independent",
                        "decentralized",
                        "centralized",
                        "hybrid",
                    )
                },
            }
            for p in PROBS
        ],
    }
    data = build(PROBS, runs, five, {"mock": True}, {}, True, BBParams())
    assert set(data["per_n"]) == {"3", "8"}
    assert data["tasks_paired"] == len(PROBS)
    assert {p["id"] for p in data["predictions"]} == {"P1", "P2", "P3"}
    assert data["predictions"][0]["verdict"] == "held"
    assert score(data["per_n"], None)[1]["verdict"] == "cannot tell"


class FakeA:
    async def create_team(self, name):
        return "t"

    async def issue_token(self, *a, **k):
        return {"token": "tok", "jti": "j"}


class FakeB:
    async def protected(self, token):
        from app.agents.client import Reply

        return Reply(200, {}, 1.0)


def test_attacks_pass_the_token_layer_but_stop_at_the_gate() -> None:
    rows = {}
    for kind, _, _ in battacks.KINDS:
        r = asyncio.run(battacks.trial(FakeA(), FakeB(), "t", kind))
        rows[kind] = r
    assert rows["honest"]["layer"] and rows["honest"]["gate"]
    for k in ("replay", "stale"):
        assert rows[k]["layer"] and not rows[k]["gate"]
    assert rows["replay"]["reason"] == "DUPLICATE"
    assert rows["stale"]["reason"] == "STALE_VERSION"
    assert rows["replay_old"]["gate"]  # reported honestly as a limit
