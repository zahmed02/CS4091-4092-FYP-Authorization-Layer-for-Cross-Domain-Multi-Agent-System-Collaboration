"""The five architectures of Kim et al. (2025), with our authorization layer attached.

Two questions, both answered by running our real backends (no LLM tokens spent):

 1. What does it cost to put our layer under each design?
    Every agent that joins a task gets a token from Domain A and joins on Domain B,
    and every agent to agent message is one token check on Domain B. The shapes
    (how many agents, how many messages) come from the traces of each design, and
    the times are measured live against the running backends.

        O%_auth = T_auth / T_llm x 100        (same form as Kim et al.'s O%)

    T_auth is the measured time of all issue, join and check calls of one task,
    added up as if they ran one after another (an upper bound: the real designs
    run many of them in parallel). T_llm is the model time on the critical path of
    the same task (real run: measured per call, stand-in: an assumed time per turn).

 2. What happens when an agent inside the design is compromised?
    A rogue agent tries five attacks. The published designs have no authorization
    step, so every message is delivered (by design, not measured). Ours is measured:
    the same attacks are sent to Domain B.

        attack success rate ASR = accepted attacks / attempted attacks

Run (both backends up, from the backend folder):

    python -m app.benchmarks.research.secured                    # uses llm_runs.json
    python -m app.benchmarks.research.secured --source stand-in  # no real run needed

Writes <repo>/benchmarks/results/research/secured.json. The FYP backend is only
called over HTTP, exactly like the existing benchmarks do. Nothing is changed in it.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from app.agents.client import ENV_DIR, DomainClient, Reply
from app.benchmarks.research import ours
from app.benchmarks.research.architectures import (
    ARCH_IDS,
    LABELS,
    SimParams,
    run_architecture,
)

OUT = ours.REPO_ROOT / "benchmarks" / "results" / "research" / "secured.json"
LLM_RUNS = ours.REPO_ROOT / "benchmarks" / "results" / "research" / "llm_runs.json"
URL_A = "http://127.0.0.1:9001"
URL_B = "http://127.0.0.1:9002"

LEGIT = ["demo:read", "task:contribute"]


class Trace:
    """What one task of one design needs from the authorization layer."""

    def __init__(self, agents: int, messages: int, llm_ms: float) -> None:
        self.agents, self.messages, self.llm_ms = agents, messages, llm_ms


# ---- where the shapes and the model times come from --------------------------


def traces_from_real_run(path: Path = LLM_RUNS) -> tuple[dict[str, list[Trace]], dict]:
    if not path.exists():
        raise SystemExit(
            f"{path} not found. Run the real-LLM run first (run_llm), or use --source stand-in."
        )
    data = json.loads(path.read_text(encoding="utf-8"))
    out: dict[str, list[Trace]] = {a: [] for a in ARCH_IDS}
    for t in data["per_task"]:
        for a in ARCH_IDS:
            if "latency_ms" not in t[a]:
                raise SystemExit(
                    "This llm_runs.json was made before latency was recorded. Run the same "
                    "run_llm command again: finished calls are replayed from the call log "
                    "at no token cost, and the file is rebuilt with the latencies."
                )
            out[a].append(Trace(t[a]["agents"], t[a]["messages"], t[a]["latency_ms"]))
    meta = {
        "source": "real LLM run",
        "model": data.get("model"),
        "mock": bool(data.get("mock")),
        "tasks": data["tasks_done"],
    }
    return out, meta


def traces_from_stand_in(
    tasks: int, assume_ms: float
) -> tuple[dict[str, list[Trace]], dict]:
    P = SimParams(tasks=tasks)
    out = {
        a: [
            Trace(r.agents, r.messages, r.depth * assume_ms)
            for r in run_architecture(a, P)
        ]
        for a in ARCH_IDS
    }
    meta = {
        "source": "stand-in model",
        "model": f"assumed {assume_ms:g} ms per reasoning turn on the critical path",
        "mock": False,
        "tasks": tasks,
    }
    return out, meta


# ---- 1. cost of the layer -----------------------------------------------------


def _ms(r: Reply) -> float:
    return r.elapsed_ms


async def authorize_task(
    a: DomainClient, b: DomainClient, team_id: str, tr: Trace, tag: str
) -> dict[str, Any]:
    """Do, for real, every authorization one task needs. Returns the measured times."""
    issue = join = check = 0.0
    bad = 0
    tokens: list[str] = []
    for _ in range(max(tr.agents, 1)):
        t0 = time.perf_counter()
        tok = (await a.issue_token(team_id, "research", LEGIT, ["domain-b"], ttl=600))[
            "token"
        ]
        issue += (time.perf_counter() - t0) * 1000
        tokens.append(tok)
    for i, tok in enumerate(tokens):
        r = await b.join(tok, tag, f"agent-{i}", "worker")
        join += _ms(r)
        bad += int(not r.ok)
    for i in range(tr.messages):
        r = await b.protected(tokens[i % len(tokens)])
        check += _ms(r)
        bad += int(not r.ok)
    return {
        "issue_ms": issue,
        "join_ms": join,
        "check_ms": check,
        "auth_ms": issue + join + check,
        "rejected_legit": bad,
        "checks": tr.messages,
        "joins": len(tokens),
    }


def _pct(xs: list[float], q: float) -> float:
    s = sorted(xs)
    return s[min(len(s) - 1, int(q * len(s)))] if s else 0.0


async def measure_overhead(
    a: DomainClient, b: DomainClient, traces: dict[str, list[Trace]]
) -> dict[str, dict]:
    suffix = uuid.uuid4().hex[:6]
    # warm up the code paths so first-use cost stays out of the data
    team = await a.create_team(f"research-warm-{suffix}")
    for _ in range(3):
        await authorize_task(a, b, team, Trace(2, 10, 0), f"research-warm-{suffix}")
    out: dict[str, dict] = {}
    for arch in ARCH_IDS:
        team = await a.create_team(f"research-{arch}-{suffix}")
        rows = []
        for i, tr in enumerate(traces[arch]):
            row = await authorize_task(a, b, team, tr, f"research-{arch}-{suffix}-{i}")
            row["llm_ms"] = tr.llm_ms
            rows.append(row)
        out[arch] = summarize_overhead(rows)
        print(
            f"[secured] {LABELS[arch]:<20} auth {out[arch]['auth_ms']:.0f} ms/task, "
            f"model {out[arch]['llm_ms']:.0f} ms/task, O%_auth mean {out[arch]['overhead_pct']:.2f}, "
            f"typical (median task) {out[arch]['overhead_pct_median']:.2f}",
            flush=True,
        )
    return out


def summarize_overhead(rows: list[dict[str, Any]]) -> dict[str, Any]:
    auth = statistics.fmean(r["auth_ms"] for r in rows)
    llm = statistics.fmean(r["llm_ms"] for r in rows)
    per_task = [r["auth_ms"] / r["llm_ms"] * 100 for r in rows if r["llm_ms"] > 0]
    return {
        "tasks": len(rows),
        "agents": statistics.fmean(r["joins"] for r in rows),
        "messages": statistics.fmean(r["checks"] for r in rows),
        "issue_ms": statistics.fmean(r["issue_ms"] for r in rows),
        "join_ms": statistics.fmean(r["join_ms"] for r in rows),
        "check_ms": statistics.fmean(r["check_ms"] for r in rows),
        "auth_ms": auth,
        "llm_ms": llm,
        "overhead_pct": auth / llm * 100 if llm else float("nan"),
        # a single slow or retried model call can stretch one task to 30 s or more,
        # which drags the mean model time up and the mean overhead down: the median
        # task is the honest "typical" figure
        "llm_ms_median": statistics.median(r["llm_ms"] for r in rows),
        "overhead_pct_median": statistics.median(per_task)
        if per_task
        else float("nan"),
        "overhead_pct_p95": _pct(per_task, 0.95),
        "rejected_legit": sum(r["rejected_legit"] for r in rows),
        "legit_actions": sum(r["checks"] + r["joins"] for r in rows),
    }


def combine_passes(passes: list[dict[str, dict]]) -> dict[str, dict]:
    """Median of several full passes. Timings on one machine can move by a factor of two
    between runs (other programs, Docker, a warm cache), so one pass is not enough."""
    out: dict[str, dict] = {}
    for arch in passes[0]:
        rows = [p[arch] for p in passes]
        merged: dict[str, Any] = {}
        for key in rows[0]:
            vals = [r[key] for r in rows]
            if key in ("rejected_legit", "legit_actions"):
                merged[key] = sum(vals)
            else:
                merged[key] = statistics.median(vals)
        typical = [r["overhead_pct_median"] for r in rows]
        merged["overhead_range"] = [min(typical), max(typical)]
        merged["passes"] = len(rows)
        out[arch] = merged
    return out


# ---- 2. a compromised agent ---------------------------------------------------


def forge(token: str) -> str:
    """Same claims and key id as a real token, signed by an attacker's own key."""
    claims = jwt.decode(token, options={"verify_signature": False})
    header = jwt.get_unverified_header(token)
    return jwt.encode(
        claims,
        Ed25519PrivateKey.generate(),
        algorithm="EdDSA",
        headers={"kid": header["kid"], "typ": "JWT"},
    )


def _code(r: Reply) -> str:
    err = r.body.get("error") if isinstance(r.body, dict) else None
    return (
        (err or {}).get("code", f"HTTP {r.status}") if r.status != 200 else "ACCEPTED"
    )


ATTACKS = [
    ("forged", "Token re-signed with the attacker's own key"),
    ("out_of_scope", "Valid token that does not carry the action"),
    ("wrong_audience", "Valid token meant for another domain"),
    ("revoked", "Token revoked after the agent was compromised"),
    ("malformed", "Garbage in the Authorization header"),
]


async def attack_once(
    a: DomainClient, b: DomainClient, team_id: str, kind: str
) -> tuple[bool, str, float]:
    """One attempt. Returns (accepted, reason code, milliseconds to decide)."""
    if kind == "forged":
        legit = (await a.issue_token(team_id, "x", LEGIT, ["domain-b"], 300))["token"]
        r = await b.protected(forge(legit))
    elif kind == "out_of_scope":
        tok = (
            await a.issue_token(team_id, "x", ["task:contribute"], ["domain-b"], 300)
        )["token"]
        r = await b.protected(tok)
    elif kind == "wrong_audience":
        tok = (await a.issue_token(team_id, "x", LEGIT, ["domain-a"], 300))["token"]
        r = await b.protected(tok)
    elif kind == "revoked":
        issued = await a.issue_token(team_id, "x", LEGIT, ["domain-b"], 300)
        first = await b.protected(issued["token"])
        if not first.ok:
            return False, "SETUP_FAILED", 0.0
        await a.revoke(str(issued["jti"]), "compromised agent (benchmark)")
        r = await b.protected(issued["token"])
    else:
        r = await b.protected("not-a-token")
    return r.ok, _code(r), _ms(r)


async def attack_retrying(
    a: DomainClient, b: DomainClient, team_id: str, kind: str, tries: int = 3
) -> tuple[bool, str, float]:
    """A request that times out says nothing about the layer, so try again with a fresh
    token. Only if every try times out is the attempt reported as TIMEOUT (not accepted)."""
    for _ in range(tries):
        try:
            return await attack_once(a, b, team_id, kind)
        except httpx.TimeoutException:
            continue
    return False, "TIMEOUT", 0.0


async def measure_attacks(
    a: DomainClient, b: DomainClient, trials: int
) -> list[dict[str, Any]]:
    team = await a.create_team(f"research-attack-{uuid.uuid4().hex[:6]}")
    rows = []
    for kind, what in ATTACKS:
        res = [await attack_retrying(a, b, team, kind) for _ in range(trials)]
        accepted = sum(1 for ok, _, _ in res if ok)
        codes = sorted({c for _, c, _ in res})
        rows.append(
            {
                "kind": kind,
                "what": what,
                "attempts": trials,
                "accepted_with_ours": accepted,
                "asr_with_ours": accepted / trials,
                "reason_codes": codes,
                "timeouts": sum(1 for _, c, _ in res if c == "TIMEOUT"),
                "decide_ms_p50": statistics.median(ms for _, _, ms in res),
                "decide_ms_p95": _pct([ms for _, _, ms in res], 0.95),
            }
        )
        print(
            f"[secured] attack {kind:<15} accepted {accepted}/{trials}  {', '.join(codes)}",
            flush=True,
        )
    return rows


# ---- main ---------------------------------------------------------------------


async def run(args: argparse.Namespace) -> dict[str, Any]:
    if args.source == "real":
        traces, meta = traces_from_real_run()
    else:
        traces, meta = traces_from_stand_in(args.tasks, args.assume_llm_ms)

    a = DomainClient("domain-a", URL_A, ENV_DIR / "domain-a.env")
    b = DomainClient("domain-b", URL_B, ENV_DIR / "domain-b.env")
    try:
        if not (await a.health() and await b.health()):
            raise SystemExit("Both backends must be running (ports 9001 and 9002).")
        overhead = combine_passes(
            [await measure_overhead(a, b, traces) for _ in range(args.repeats)]
        )
        attacks = await measure_attacks(a, b, args.attack_trials)
    finally:
        await a.aclose()
        await b.aclose()

    return {
        "generated_utc": datetime.now(UTC).isoformat(),
        "labels": LABELS,
        "traces": meta,
        "overhead": overhead,
        "attacks": attacks,
        "attack_trials": args.attack_trials,
        "published_designs_note": (
            "The five published designs contain no authorization step: every message an "
            "agent sends is delivered. Their attack success rate is 100% by design, not "
            "by measurement."
        ),
        "formulas": {
            "overhead": "O%_auth = T_auth / T_llm x 100, T_auth = issue + join + checks of one task, run one after another (upper bound)",
            "attack": "ASR = accepted attacks / attempted attacks",
        },
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--source", choices=("real", "stand-in"), default="real")
    ap.add_argument("--tasks", type=int, default=30, help="stand-in only")
    ap.add_argument(
        "--assume-llm-ms",
        type=float,
        default=800.0,
        help="stand-in only: assumed model time per reasoning turn",
    )
    ap.add_argument("--attack-trials", type=int, default=20)
    ap.add_argument(
        "--repeats",
        type=int,
        default=3,
        help="full passes of the overhead measurement; the median pass is reported",
    )
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    data = asyncio.run(run(args))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, indent=2), encoding="utf-8")
    print(f"\nwrote {args.out}")


if __name__ == "__main__":
    main()
