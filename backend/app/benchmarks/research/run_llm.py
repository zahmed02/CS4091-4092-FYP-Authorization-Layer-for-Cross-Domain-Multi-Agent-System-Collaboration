"""Run the five architectures of Kim et al. (2025) with a real LLM and count what happens.

Run from the backend folder:

    python -m app.benchmarks.research.run_llm --tasks 30          # real Groq calls
    python -m app.benchmarks.research.run_llm --mock --tasks 30   # free dry run, no key

Writes <repo>/benchmarks/results/research/llm_runs.json (read by the dashboard) and
a call log next to it, so a stopped run continues where it stopped. Nothing in the
FYP backend is touched. The model and key are the ones the FYP agents already use.
"""

from __future__ import annotations

import argparse
import json
import math
import time
from datetime import UTC, datetime
from pathlib import Path

from app.benchmarks.research import metrics, ours
from app.benchmarks.research.architectures import (
    ARCH_IDS,
    LABELS,
    SimParams,
    TaskResult,
    run_architecture,
)
from app.benchmarks.research.llm_architectures import RUNNERS, RealParams
from app.benchmarks.research.llm_client import (
    BudgetExhausted,
    CachedLlm,
    GroqLlm,
    MockLlm,
)
from app.benchmarks.research.llm_tasks import make_problems

OUT_DIR = ours.REPO_ROOT / "benchmarks" / "results" / "research"
OUT = OUT_DIR / "llm_runs.json"
LOG = OUT_DIR / "llm_calls.jsonl"
REFERENCE = Path(__file__).with_name("reference_kim2025.json")


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return 0.0, 0.0
    p = k / n
    d = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, centre - half), min(1.0, centre + half)


def build(
    done: list[dict[str, TaskResult]],
    problems,
    P: RealParams,
    meta: dict,
    spent: dict,
    complete: bool,
) -> dict:
    results = {a: [t[a] for t in done] for a in ARCH_IDS}
    data: dict = {
        "generated_utc": datetime.now(UTC).isoformat(),
        "complete": complete,
        "tasks_done": len(done),
        "labels": LABELS,
        "params": P.as_dict(),
        **meta,
        "spent": spent,
        "per_task": [
            {
                "id": problems[i].id,
                "steps": problems[i].steps,
                **{
                    a: {
                        "correct": t[a].correct,
                        "calls": t[a].calls,
                        "tokens": t[a].tokens,
                        "messages": t[a].messages,
                        "agents": t[a].agents,
                        "latency_ms": round(t[a].latency_ms, 1),
                    }
                    for a in ARCH_IDS
                },
            }
            for i, t in enumerate(done)
        ],
    }
    if done:
        S = metrics.summarize(results)
        for a in ARCH_IDS:
            k = sum(r.correct for r in results[a])
            lo, hi = wilson(k, len(results[a]))
            S[a]["successes"] = k
            S[a]["success_wilson_lo"] = lo
            S[a]["success_wilson_hi"] = hi
        data["summary"] = S
        sim = SimParams()
        data["simulated"] = metrics.summarize(
            {a: run_architecture(a, sim) for a in ARCH_IDS}
        )
        data["simulated_tasks"] = sim.tasks
    ref = json.loads(REFERENCE.read_text(encoding="utf-8"))
    data["paper"] = {
        k: ref[k] for k in ("turns", "overhead_pct", "success", "efficiency")
    }
    data["paper_source"] = ref["source"]
    return data


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--tasks", type=int, default=30, help="problems per architecture")
    ap.add_argument("--seed", type=int, default=20261128)
    ap.add_argument("--steps-min", type=int, default=6)
    ap.add_argument("--steps-max", type=int, default=10)
    ap.add_argument(
        "--difficulty",
        type=int,
        default=0,
        choices=(0, 1),
        help="0 = plain steps, 1 = adds last-four-digits products, remainders and back-references",
    )
    ap.add_argument("--n", type=int, default=RealParams.n)
    ap.add_argument("--k", type=int, default=RealParams.k)
    ap.add_argument("--rounds", type=int, default=RealParams.orch_rounds)
    ap.add_argument("--debate-rounds", type=int, default=RealParams.debate_rounds)
    ap.add_argument("--concurrency", type=int, default=RealParams.concurrency)
    ap.add_argument("--rpm", type=int, default=25, help="requests per minute cap")
    ap.add_argument(
        "--tpm", type=int, default=7000, help="tokens per minute cap (0 = off)"
    )
    ap.add_argument("--max-tokens", type=int, default=1500, help="reply cap per call")
    ap.add_argument(
        "--budget-tokens",
        type=int,
        default=0,
        help="stop (and keep finished tasks) after this many tokens, 0 = no cap",
    )
    ap.add_argument(
        "--mock", action="store_true", help="free dry run with a fake model"
    )
    ap.add_argument("--mock-accuracy", type=float, default=0.8)
    ap.add_argument(
        "--calibrate",
        action="store_true",
        help="run only the single agent, to pick a task difficulty (writes nothing)",
    )
    ap.add_argument(
        "--fresh", action="store_true", help="ignore the call log, start over"
    )
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()

    P = RealParams(
        n=args.n,
        k=args.k,
        orch_rounds=args.rounds,
        debate_rounds=args.debate_rounds,
        concurrency=args.concurrency,
    )
    problems = make_problems(
        args.tasks, args.seed, args.steps_min, args.steps_max, args.difficulty
    )
    out: Path = args.out
    log = (
        out.with_suffix(".mock.jsonl")
        if args.mock
        else out.with_name("llm_calls.jsonl")
    )
    if args.fresh and log.exists():
        log.unlink()

    if args.mock:
        inner = MockLlm(problems, args.mock_accuracy)
        model = "mock (dry run, not a real model)"
    else:
        inner = GroqLlm(max_tokens=args.max_tokens, rpm=args.rpm, tpm=args.tpm)
        model = inner.model
    llm = CachedLlm(inner, log, args.budget_tokens)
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

    if args.calibrate:
        ok = tokens = 0
        for prob in problems:
            r = RUNNERS["sas"](P, llm, prob)
            ok += r.correct
            tokens += r.tokens
            print(
                f"task {prob.id + 1}/{len(problems)}  {'right' if r.correct else 'WRONG'}"
            )
        print(
            f"\nSingle agent solved {ok}/{len(problems)} "
            f"({ok / len(problems):.0%}) at {args.steps_min}-{args.steps_max} steps (difficulty {args.difficulty}), "
            f"{tokens / len(problems):.0f} tokens per task."
            "\nAim for 40% to 75%: below that the tasks are too hard, above it too easy "
            "to show any difference between designs."
        )
        return

    done: list[dict[str, TaskResult]] = []
    t0 = time.perf_counter()
    stopped = ""

    def spent() -> dict:
        return {
            "fresh_calls": llm.fresh_calls,
            "replayed_calls": llm.cached_calls,
            "tokens_this_session": llm.spent,
            "wall_seconds": round(time.perf_counter() - t0, 1),
        }

    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        for prob in problems:
            row = {a: RUNNERS[a](P, llm, prob) for a in ARCH_IDS}
            done.append(row)
            hit = " ".join(
                f"{a[:3]}={'Y' if row[a].correct else 'n'}" for a in ARCH_IDS
            )
            print(
                f"task {prob.id + 1}/{len(problems)}  {hit}  tokens so far {llm.spent}"
            )
            out.write_text(
                json.dumps(build(done, problems, P, meta, spent(), False), indent=2),
                encoding="utf-8",
            )
    except BudgetExhausted as exc:
        stopped = str(exc)
    except KeyboardInterrupt:
        stopped = "stopped by you"
    except Exception as exc:  # noqa: BLE001  a call that kept failing: keep what finished
        stopped = f"{type(exc).__name__}: {str(exc)[:200]}"

    complete = len(done) == len(problems)
    data = build(done, problems, P, meta, spent(), complete)
    if stopped:
        data["stopped_because"] = stopped
    out.write_text(json.dumps(data, indent=2), encoding="utf-8")
    print(f"\nwrote {out}  ({len(done)}/{len(problems)} tasks finished)")
    if stopped:
        print(
            f"Stopped: {stopped}\nRun the same command again to continue from the call log."
        )
    if done:
        print(f"\n{'design':<20}{'success':>9}{'calls':>8}{'O%':>8}{'tokens':>9}")
        for a in ARCH_IDS:
            s = data["summary"][a]
            print(
                f"{LABELS[a]:<20}{s['success']:>9.2f}{s['turns']:>8.1f}"
                f"{s['overhead_pct']:>8.0f}{s['tokens']:>9.0f}"
            )


if __name__ == "__main__":
    main()
