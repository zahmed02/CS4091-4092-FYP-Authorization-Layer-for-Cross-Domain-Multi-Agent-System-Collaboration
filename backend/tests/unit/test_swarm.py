"""The swarm scenario against two fake domains: no servers, no network.

Checks the property the scenario exists to show: at scale, every agent of a
revoked team is refused and every other agent gets through.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

from app.agents.client import Reply
from app.agents.runtime import Control, Event, Reporter
from app.agents.scenario import Ctx, _swarm


class FakeDomain:
    """Issues tokens, accepts joins and contributions, honours revocations.
    `revoked` is shared by both fakes, standing in for revocation sync."""

    def __init__(self, name: str, revoked: set[str]) -> None:
        self.name = name
        self.revoked = revoked
        self.joined: set[str] = set()

    async def create_team(self, name: str) -> str:
        return str(uuid.uuid4())

    async def issue_token(
        self, team: str, role: str, actions, audience, ttl: int = 600
    ) -> dict[str, Any]:
        jti = str(uuid.uuid4())
        return {"jti": jti, "token": jti, "audience": audience}

    def _check(self, token: str) -> Reply | None:
        if token in self.revoked:
            return Reply(401, {"error": {"code": "TOKEN_REVOKED"}}, 1.0)
        return None

    async def join(self, token: str, task_id: str, agent: str, role: str) -> Reply:
        await asyncio.sleep(0)
        if (bad := self._check(token)) is not None:
            return bad
        self.joined.add(token)
        return Reply(200, {"verification_ms": 0.5}, 2.0)

    async def contribute(
        self, token: str, task_id: str, agent: str, kind: str, content: str
    ) -> Reply:
        await asyncio.sleep(0)
        if (bad := self._check(token)) is not None:
            return bad
        return Reply(200, {"verification_ms": 0.5}, 2.0)

    async def revoke(self, jti: str, reason: str) -> Reply:
        self.revoked.add(jti)
        return Reply(200, {"propagation": []}, 1.0)


def _run(n: int, revoke_team: bool, monkeypatch) -> tuple[list[Event], int]:
    events: list[Event] = []
    revoked: set[str] = set()
    a, b = FakeDomain("domain-a", revoked), FakeDomain("domain-b", revoked)
    ctx = Ctx(
        Reporter(events.append), Control("fast"), a, b, "task-x", "abc123", "topic"
    )  # type: ignore[arg-type]

    import app.agents.scenario as sc

    monkeypatch.setattr(sc, "SWARM_RATE_PER_S", 10_000.0)  # no real waiting here

    async def go() -> int:
        return (await _swarm(ctx, n, revoke_team)).exit_code

    return events, asyncio.run(go())


def _final_stages(events: list[Event]) -> dict[str, str]:
    out: dict[str, str] = {}
    for e in events:
        if e.kind == "agent":
            out[e.data["agent"]] = e.data["stage"]
    return out


def test_every_agent_delivers_without_revocation(monkeypatch) -> None:
    events, code = _run(100, False, monkeypatch)
    stages = _final_stages(events)
    assert code == 0
    assert len(stages) == 100
    assert set(stages.values()) == {"done"}


def test_a_revoked_team_is_refused_and_the_rest_deliver(monkeypatch) -> None:
    events, code = _run(100, True, monkeypatch)
    stages = _final_stages(events)
    assert code == 0
    blocked = {a for a, s in stages.items() if s == "revoked"}
    assert len(blocked) == 10  # exactly one team of ten
    assert all(s == "done" for a, s in stages.items() if a not in blocked)
    done = next(e for e in events if e.kind == "done")
    assert done.data["leaked"] == 0
    assert done.data["delivered"] == 90


def test_agents_are_split_across_both_domains_in_teams_of_ten(monkeypatch) -> None:
    events, _ = _run(40, False, monkeypatch)
    issued = [
        e.data for e in events if e.kind == "agent" and e.data["stage"] == "issued"
    ]
    assert sum(d["domain"] == "domain-a" for d in issued) == 20
    assert {d["team"] for d in issued} == {
        "a-team-1",
        "a-team-2",
        "b-team-1",
        "b-team-2",
    }
    assert all(d["target"] != d["domain"] for d in issued)


def test_three_domains_form_a_ring_and_revocation_still_holds(monkeypatch) -> None:
    import app.agents.scenario as sc

    monkeypatch.setattr(sc, "SWARM_RATE_PER_S", 10_000.0)
    events: list[Event] = []
    revoked: set[str] = set()
    a, b, c = (FakeDomain(f"domain-{k}", revoked) for k in "abc")
    ctx = Ctx(
        Reporter(events.append),
        Control("fast"),
        a,
        b,
        "task-x",
        "abc123",
        "topic",
        extra={"domain-c": c},
    )  # type: ignore[arg-type]
    code = asyncio.run(_swarm(ctx, 90, True)).exit_code

    issued = [
        e.data for e in events if e.kind == "agent" and e.data["stage"] == "issued"
    ]
    by_home = {
        d: sum(x["domain"] == d for x in issued)
        for d in ("domain-a", "domain-b", "domain-c")
    }
    assert by_home == {"domain-a": 30, "domain-b": 30, "domain-c": 30}
    ring = {x["domain"]: x["target"] for x in issued}
    assert ring == {
        "domain-a": "domain-b",
        "domain-b": "domain-c",
        "domain-c": "domain-a",
    }
    assert {x["team"] for x in issued if x["domain"] == "domain-c"} == {
        "c-team-1",
        "c-team-2",
        "c-team-3",
    }

    stages = _final_stages(events)
    assert code == 0
    assert sum(s == "revoked" for s in stages.values()) == 10
    assert sum(s == "done" for s in stages.values()) == 80
