"""Run the sixth design (Blackboard + capability) with a real LLM, next to the five.

Run from the backend folder, after run_llm has been run (same tasks, same call log):

    python -m app.benchmarks.research.run_blackboard --tasks 12 --difficulty 1 \
        --steps-min 14 --steps-max 22 --agents 3 8 --budget-tokens 150000
    python -m app.benchmarks.research.run_blackboard --mock --tasks 12   # free dry run

Writes <repo>/benchmarks/results/research/blackboard_runs.json. The predictions
were written down before the run; the scorecard in the file checks them.
Nothing in the FYP backend is touched.
"""

from __future__ import annotations

import argparse
import json
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.benchmarks.research import ours
from app.benchmarks.research.architectures import ARCH_IDS, LABELS, TaskResult
from app.benchmarks.research.blackboard import BBParams, Blackboard, run_blackboard
from app.benchmarks.research.llm_architectures import RealParams
from app.benchmarks.research.llm_client import (
    BudgetExhausted,
    CachedLlm,
    GroqLlm,
    MockLlm,
)
from app.benchmarks.research.llm_tasks import make_problems
from app.benchmarks.research.run_llm import wilson

OUT_DIR = ours.REPO_ROOT / "benchmarks" / "results" / "research"
OUT = OUT_DIR / "blackboard_runs.json"
LLM_RUNS = OUT_DIR / "llm_runs.json"


def load_five(path: Path = LLM_RUNS) -> dict | None:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None


def five_summary(five: dict | None, ids: set[int]) -> dict[str, dict] | None:
    """The five published designs, on exactly the tasks the blackboard also did."""
    if not five or not five.get("per_task"):
        return None
    rows = [t for t in five["per_task"] if t["id"] in ids]
    if not rows:
        return None
    sas_calls = sum(t["sas"]["calls"] for t in rows) / len(rows)
    out = {}
    for a in ARCH_IDS:
        n = len(rows)
        calls = sum(t[a]["calls"] for t in rows) / n
        ok = sum(t[a]["correct"] for t in rows)
        out[a] = {
            "tasks": n,
            "successes": ok,
            "success": ok / n,
            "calls": calls,
            "overhead_pct": (calls - sas_calls) / sas_calls * 100,
            "tokens": sum(t[a]["tokens"] for t in rows) / n,
            "message_density": sum(t[a]["messages"] for t in rows)
            / max(1, sum(t[a]["calls"] for t in rows)),
            "efficiency": (ok / n) / (calls / sas_calls),
        }
    return out


def summarize_n(rows: list[dict], five: dict | None, bound: int) -> dict[str, Any]:
    n = len(rows)
    ok = sum(r["correct"] for r in rows)
    lo, hi = wilson(ok, n)
    calls = sum(r["calls"] for r in rows) / n
    sas_calls = None
    vs: dict[str, dict[str, int]] = {}
    if five:
        by_id = {t["id"]: t for t in five["per_task"]}
        sas_calls = sum(by_id[r["id"]]["sas"]["calls"] for r in rows) / n
        for a in ARCH_IDS:
            vs[a] = {
                "better": sum(
                    1 for r in rows if r["correct"] and not by_id[r["id"]][a]["correct"]
                ),
                "worse": sum(
                    1 for r in rows if not r["correct"] and by_id[r["id"]][a]["correct"]
                ),
            }
    return {
        "agents": rows[0]["agents"],
        "tasks": n,
        "successes": ok,
        "success": ok / n,
        "success_wilson_lo": lo,
        "success_wilson_hi": hi,
        "calls": calls,
        "overhead_pct": None
        if sas_calls is None
        else (calls - sas_calls) / sas_calls * 100,
        "tokens": sum(r["tokens"] for r in rows) / n,
        "message_density": sum(r["messages"] for r in rows)
        / max(1, sum(r["calls"] for r in rows)),
        "efficiency": None if sas_calls is None else (ok / n) / (calls / sas_calls),
        "memory_bytes": sum(r["memory_bytes"] for r in rows) / n,
        "retained_mean": sum(r["retained"] for r in rows) / n,
        "retained_max": max(r["retained"] for r in rows),
        "bound_bytes": bound,
        "checker_rate": sum(1 for r in rows if r["checked"]) / n,
        "vs": vs,
    }


def score(per_n: dict[str, dict], five_s: dict | None) -> list[dict]:
    """Check the predictions that were written before the run."""
    ns = sorted(per_n, key=int)
    out: list[dict] = []
    held = all(per_n[k]["retained_max"] <= per_n[k]["bound_bytes"] for k in ns)
    first, last = per_n[ns[0]], per_n[ns[-1]]
    growth = (
        (last["retained_mean"] - first["retained_mean"]) / first["retained_mean"] * 100
    )
    out.append(
        {
            "id": "P1",
            "claim": "Shared state never exceeds the computed bound, at any number of agents",
            "expected": "retained bytes <= bound for every task and every n",
            "observed": ", ".join(
                f"n={k}: max {per_n[k]['retained_max']:.0f} of {per_n[k]['bound_bytes']}"
                for k in ns
            )
            + f". Mean growth n={ns[0]} to n={ns[-1]}: {growth:+.0f}% (reported, not a pass condition)",
            "verdict": "held" if held else "did not hold",
        }
    )
    if five_s:
        low = min(five_s["centralized"]["tokens"], five_s["hybrid"]["tokens"])
        t0 = first["tokens"]
        out.append(
            {
                "id": "P2",
                "claim": f"Tokens per task at n={ns[0]} are below Centralized and Hybrid",
                "expected": "tokens < min(Centralized, Hybrid)",
                "observed": f"{t0:.0f} vs Centralized {five_s['centralized']['tokens']:.0f}, Hybrid {five_s['hybrid']['tokens']:.0f}",
                "verdict": "held" if t0 < low else "did not hold",
            }
        )
        sas = five_s["sas"]["successes"]
        out.append(
            {
                "id": "P3",
                "claim": "Solves at least as many tasks as the single agent (not worse)",
                "expected": "successes >= successes of SAS on the same tasks",
                "observed": ", ".join(
                    f"n={k}: {per_n[k]['successes']} vs SAS {sas}" for k in ns
                ),
                "verdict": "held"
                if all(per_n[k]["successes"] >= sas for k in ns)
                else "did not hold",
            }
        )
    else:
        for pid, claim in (
            ("P2", "Tokens below Centralized and Hybrid"),
            ("P3", "At least as many solved tasks as SAS"),
        ):
            out.append(
                {
                    "id": pid,
                    "claim": claim,
                    "expected": "",
                    "observed": "run_llm results not found",
                    "verdict": "cannot tell",
                }
            )
    return out


def build(
    problems,
    runs: dict[int, list[dict]],
    five: dict | None,
    meta: dict,
    spent: dict,
    complete: bool,
    bp: BBParams,
) -> dict:
    data: dict[str, Any] = {
        "generated_utc": datetime.now(UTC).isoformat(),
        "complete": complete,
        "labels": LABELS,
        **meta,
        "params": bp.as_dict(),
        "spent": spent,
        "per_n": {},
    }
    done_ids = None
    for rows in runs.values():
        ids = {r["id"] for r in rows}
        done_ids = ids if done_ids is None else done_ids & ids
    ids = done_ids or set()
    five_s = five_summary(five, ids) if ids else None
    five_paired = (
        {**five, "per_task": [t for t in five["per_task"] if t["id"] in ids]}
        if five and ids
        else None
    )
    bound = Blackboard(bp).bound_bytes()
    for n, rows in runs.items():
        rows = [r for r in rows if r["id"] in ids] if ids else rows
        if rows:
            data["per_n"][str(n)] = summarize_n(rows, five_paired, bound)
    data["tasks_paired"] = len(ids)
    data["five"] = five_s
    data["five_model"] = five.get("model") if five else None
    data["per_task"] = [
        {
            "id": p.id,
            **{
                f"n{n}": {
                    k: r[k]
                    for k in ("correct", "calls", "tokens", "checked", "retained")
                }
                for n, rows in runs.items()
                for r in rows
                if r["id"] == p.id
            },
        }
        for p in problems
        if any(r["id"] == p.id for rows in runs.values() for r in rows)
    ]
    if data["per_n"]:
        data["predictions"] = score(data["per_n"], five_s)
    return data


def one(P: RealParams, llm, prob, bp: BBParams) -> tuple[TaskResult, dict]:
    res = run_blackboard(P, llm, prob, bp)
    row = {
        "id": prob.id,
        "agents": res.agents,
        "correct": res.correct,
        "calls": res.calls,
        "tokens": res.tokens,
        "messages": res.messages,
        "memory_bytes": res.memory_bytes,
        "retained": res.retained_bytes,
        "checked": res.calls > res.agents,
    }
    return res, row


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--tasks", type=int, default=12)
    ap.add_argument("--seed", type=int, default=20261128)
    ap.add_argument("--steps-min", type=int, default=14)
    ap.add_argument("--steps-max", type=int, default=22)
    ap.add_argument("--difficulty", type=int, default=1, choices=(0, 1))
    ap.add_argument("--agents", type=int, nargs="+", default=[3, 8])
    ap.add_argument("--rpm", type=int, default=25)
    ap.add_argument("--tpm", type=int, default=7000)
    ap.add_argument("--max-tokens", type=int, default=1500)
    ap.add_argument("--budget-tokens", type=int, default=0)
    ap.add_argument("--mock", action="store_true")
    ap.add_argument("--mock-accuracy", type=float, default=0.8)
    ap.add_argument(
        "--five", type=Path, default=LLM_RUNS, help="run_llm results to pair with"
    )
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()

    problems = make_problems(
        args.tasks, args.seed, args.steps_min, args.steps_max, args.difficulty
    )
    bp = BBParams()
    out: Path = args.out
    out.parent.mkdir(parents=True, exist_ok=True)
    if args.mock:
        inner = MockLlm(problems, args.mock_accuracy)
        model = "mock (dry run, not a real model)"
        log = out.with_suffix(".mock.jsonl")
    else:
        inner = GroqLlm(max_tokens=args.max_tokens, rpm=args.rpm, tpm=args.tpm)
        model = inner.model
        log = out.parent / "llm_calls.jsonl"  # shared with run_llm: same cache
    llm = CachedLlm(inner, log, args.budget_tokens)
    five = load_five(args.five)
    if five and (five.get("seed"), five.get("steps_min"), five.get("steps_max")) != (
        args.seed,
        args.steps_min,
        args.steps_max,
    ):
        print("Warning: run_llm used other tasks, so the comparison is not paired.")
        five = None
    meta = {
        "mock": args.mock,
        "model": model,
        "tasks_requested": args.tasks,
        "seed": args.seed,
        "steps_min": args.steps_min,
        "steps_max": args.steps_max,
        "difficulty": args.difficulty,
        "task_kind": "multi-step stock problems with one exact integer answer",
    }
    t0 = time.perf_counter()

    def spent() -> dict:
        return {
            "fresh_calls": llm.fresh_calls,
            "replayed_calls": llm.cached_calls,
            "tokens_this_session": llm.spent,
            "wall_seconds": round(time.perf_counter() - t0, 1),
        }

    runs: dict[int, list[dict]] = {n: [] for n in args.agents}
    stopped = ""
    try:
        for prob in problems:
            line = []
            for n in args.agents:
                P = RealParams(n=n, k=1)
                _, row = one(P, llm, prob, bp)
                runs[n].append(row)
                line.append(
                    f"n={n}:{'Y' if row['correct'] else 'n'}{'*' if row['checked'] else ''}"
                )
            print(
                f"task {prob.id + 1}/{len(problems)}  {'  '.join(line)}  tokens so far {llm.spent}"
            )
            out.write_text(
                json.dumps(
                    build(problems, runs, five, meta, spent(), False, bp), indent=2
                ),
                encoding="utf-8",
            )
    except BudgetExhausted as exc:
        stopped = str(exc)
    except KeyboardInterrupt:
        stopped = "stopped by you"
    except Exception as exc:  # noqa: BLE001  a call that kept failing: keep what finished
        stopped = f"{type(exc).__name__}: {str(exc)[:200]}"

    complete = all(len(v) == len(problems) for v in runs.values())
    data = build(problems, runs, five, meta, spent(), complete, bp)
    if stopped:
        data["stopped_because"] = stopped
    out.write_text(json.dumps(data, indent=2), encoding="utf-8")
    print(f"\nwrote {out}  ({data['tasks_paired']} tasks finished for every n)")
    if stopped:
        print(f"Stopped: {stopped}\nRun the same command again to continue.")
    for k, s in data["per_n"].items():
        print(
            f"n={k}: success {s['success']:.2f}  calls {s['calls']:.1f}  tokens {s['tokens']:.0f}  "
            f"retained max {s['retained_max']:.0f} of bound {s['bound_bytes']}"
        )
    for p in data.get("predictions", []):
        print(f"{p['id']}: {p['verdict']}  ({p['observed']})")


if __name__ == "__main__":
    main()
