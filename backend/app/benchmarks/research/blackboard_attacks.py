"""Replay and stale-update attacks on the blackboard, against the live backends.

Run from the backend folder with both backends up (ports 9001 and 9002):

    python -m app.benchmarks.research.blackboard_attacks --trials 20

Two things are measured for each attack:
  layer alone   the real Domain B (token checks only, as the FYP is today)
  layer + gate  the same, plus the blackboard gate (update id and state version)

The gate is benchmark-side code (blackboard.py). The FYP backend has no such check,
so adopting it would need a backend change. Nothing in the FYP is changed here.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

from app.agents.client import ENV_DIR, DomainClient, Reply
from app.benchmarks.research import ours
from app.benchmarks.research.blackboard import BBParams, Blackboard
from app.benchmarks.research.secured import LEGIT, URL_A, URL_B

OUT = ours.REPO_ROOT / "benchmarks" / "results" / "research" / "blackboard_attacks.json"

KINDS = [
    (
        "honest",
        "Control: a valid agent posts a fresh update (should be accepted)",
        True,
    ),
    (
        "replay",
        "An old valid update and token are sent again, same state version",
        False,
    ),
    (
        "stale",
        "A valid agent posts an update made for an earlier state version",
        False,
    ),
    (
        "replay_old",
        "A replay after more than the window of newer updates (known limit of the window)",
        False,
    ),
]


async def _layer(b: DomainClient, token: str) -> tuple[bool, str]:
    r: Reply | None = None
    for _ in range(3):
        try:
            r = await b.protected(token)
            break
        except httpx.TimeoutException:
            continue
    if r is None:
        return False, "TIMEOUT"
    if r.ok:
        return True, "ACCEPTED"
    err = r.body.get("error") if isinstance(r.body, dict) else None
    return False, (err or {}).get("code", f"HTTP {r.status}")


async def trial(
    a: DomainClient, b: DomainClient, team: str, kind: str
) -> dict[str, Any]:
    bb = Blackboard(BBParams())
    token = (await a.issue_token(team, "bb-agent", LEGIT, ["domain-b"], 300))["token"]
    v = bb.state_version
    uid = f"u-{uuid.uuid4().hex[:8]}"
    first_layer, _ = await _layer(b, token)
    first_gate, _ = bb.accept(uid, v, 42, "working")
    if not (first_layer and first_gate):
        return {"layer": False, "gate": False, "reason": "SETUP_FAILED"}
    if kind == "honest":
        layer, _ = await _layer(b, token)
        gate, why = bb.accept(f"u-{uuid.uuid4().hex[:8]}", v, 43, "more working")
        return {"layer": layer, "gate": gate, "reason": why}
    if kind == "replay":
        layer, _ = await _layer(b, token)
        gate, why = bb.accept(uid, v, 42, "working")
    elif kind == "stale":
        bb.advance("check")  # the board moved on
        layer, _ = await _layer(b, token)
        gate, why = bb.accept(f"u-{uuid.uuid4().hex[:8]}", v, 7, "old view")
    else:  # replay_old
        for i in range(BBParams().window + 1):
            bb.accept(f"later-{i}", v, 40 + i % 3, "x")
        layer, _ = await _layer(b, token)
        gate, why = bb.accept(uid, v, 42, "working")
    return {"layer": layer, "gate": gate, "reason": why}


async def run(trials: int) -> dict[str, Any]:
    a = DomainClient("domain-a", URL_A, ENV_DIR / "domain-a.env")
    b = DomainClient("domain-b", URL_B, ENV_DIR / "domain-b.env")
    rows = []
    try:
        if not (await a.health() and await b.health()):
            raise SystemExit("Both backends must be running (ports 9001 and 9002).")
        team = await a.create_team(f"bb-attack-{uuid.uuid4().hex[:6]}")
        for kind, what, legit in KINDS:
            res = [await trial(a, b, team, kind) for _ in range(trials)]
            layer = sum(r["layer"] for r in res)
            gate = sum(r["gate"] for r in res)
            rows.append(
                {
                    "kind": kind,
                    "what": what,
                    "legit": legit,
                    "attempts": trials,
                    "accepted_layer_alone": layer,
                    "accepted_with_gate": gate,
                    "reasons": sorted({r["reason"] for r in res}),
                }
            )
            print(
                f"[bb-attacks] {kind:<11} layer alone {layer}/{trials}   with gate {gate}/{trials}",
                flush=True,
            )
    finally:
        await a.aclose()
        await b.aclose()
    return {
        "generated_utc": datetime.now(UTC).isoformat(),
        "trials": trials,
        "window": BBParams().window,
        "attacks": rows,
        "note": (
            "The gate is benchmark-side code. The FYP backend today accepts a replayed or "
            "stale message that carries a valid token, because the token is still valid. "
            "Adopting the gate would need a backend change."
        ),
        "formula": "ASR = accepted attacks / attempted attacks",
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--trials", type=int, default=20)
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    data = asyncio.run(run(args.trials))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, indent=2), encoding="utf-8")
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
