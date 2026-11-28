"""Metric definitions from Kim et al. (2025), Section 4.1, applied to simulated traces.

  Coordination overhead   O% = (T_MAS - T_SAS) / T_SAS * 100
  Message density         c  = inter-agent messages per reasoning turn
  Redundancy              R  = mean cosine similarity of agent output embeddings
  Coordination efficiency Ec = S / (T / T_SAS)
  Task error amplification A_task = E_MAS / E_SAS, with E = 1 - S
  Turn growth             T  = a * (n + 0.5) ** b   (the paper fits b = 1.724)

Trace-level error amplification A_trace is described in the paper only as
"estimated from execution-trace token analysis". Our estimator is: calls that
produce or consume a wrong intermediate result in the architecture, divided by
the same count for the single agent. It is 1.0 for SAS by construction, like the
paper's table.
"""

from __future__ import annotations

import math

import numpy as np

from app.benchmarks.research.architectures import (
    ARCH_IDS,
    SimParams,
    TaskResult,
    run_architecture,
)


def _mean_sd(xs: list[float]) -> tuple[float, float]:
    a = np.asarray(xs, dtype=float)
    return float(a.mean()), float(a.std(ddof=1)) if len(a) > 1 else 0.0


def summarize(results: dict[str, list[TaskResult]]) -> dict[str, dict]:
    sas = results["sas"]
    s_sas = float(np.mean([r.correct for r in sas]))
    t_sas = float(np.mean([r.calls for r in sas]))
    tainted_sas = float(np.mean([r.tainted_calls for r in sas]))
    out: dict[str, dict] = {}
    for arch in ARCH_IDS:
        rs = results[arch]
        s = float(np.mean([r.correct for r in rs]))
        n = len(rs)
        s_ci = 1.96 * math.sqrt(max(s * (1 - s), 0) / n)
        t, t_sd = _mean_sd([r.calls for r in rs])
        msgs = float(np.mean([r.messages for r in rs]))
        red, red_sd = _mean_sd([r.redundancy for r in rs])
        tok, tok_sd = _mean_sd([r.tokens for r in rs])
        mem = float(np.mean([r.memory_bytes for r in rs]))
        agents = rs[0].agents
        rel_turns = t / t_sas
        out[arch] = {
            "tasks": n,
            "agents": agents,
            "success": s,
            "success_ci95": s_ci,
            "turns": t,
            "turns_sd": t_sd,
            "overhead_pct": (t - t_sas) / t_sas * 100.0,
            "messages": msgs,
            "message_density": msgs / t if t else 0.0,
            "redundancy": red,
            "redundancy_sd": red_sd,
            "efficiency": s / rel_turns,
            "error_amp_task": (1 - s) / (1 - s_sas) if s_sas < 1 else float("nan"),
            "error_amp_trace": float(np.mean([r.tainted_calls for r in rs]))
            / tainted_sas
            if tainted_sas
            else float("nan"),
            "tokens": tok,
            "tokens_sd": tok_sd,
            "success_per_million_tokens": s / tok * 1e6 if tok else 0.0,
            "depth_rounds": float(np.mean([r.rounds for r in rs])),
            "depth_critical_path": float(np.mean([r.depth for r in rs])),
            "memory_bytes": mem,
            "memory_bytes_per_agent": mem / agents,
            "parallel_factor": agents,
        }
    return out


def power_law(
    P: SimParams, ns: tuple[int, ...] = (2, 3, 4, 5, 6, 7, 8), tasks: int = 400
) -> dict:
    """Fit T = a * (n + 0.5) ** b, per architecture and for the multi-agent average."""
    means: dict[str, list[float]] = {}
    for arch in ARCH_IDS[1:]:
        means[arch] = [
            float(np.mean([r.calls for r in run_architecture(arch, P, tasks, n)]))
            for n in ns
        ]
    avg = [float(np.mean([means[a][i] for a in means])) for i in range(len(ns))]

    def fit(ys: list[float]) -> dict:
        x = np.log(np.asarray(ns) + 0.5)
        y = np.log(np.asarray(ys))
        b, ln_a = np.polyfit(x, y, 1)
        pred = ln_a + b * x
        ss_res = float(((y - pred) ** 2).sum())
        ss_tot = float(((y - y.mean()) ** 2).sum())
        return {
            "a": float(math.exp(ln_a)),
            "b": float(b),
            "r2": 1 - ss_res / ss_tot if ss_tot else 1.0,
        }

    return {
        "ns": list(ns),
        "turns": means,
        "by_architecture": {a: fit(means[a]) for a in means},
        "multi_agent_average": fit(avg),
    }


def verifier_sensitivity(
    P: SimParams, recalls: tuple[float, ...] = (0.0, 0.3, 0.7), tasks: int = 800
) -> list[dict]:
    """How much the multi-agent success rates depend on the quality of the orchestrator's review."""
    rows = []
    for rec in recalls:
        q = SimParams(**{**P.as_dict(), "judge_recall": rec, "tasks": tasks})
        row = {"judge_recall": rec}
        for arch in ("sas", "centralized", "hybrid"):
            row[arch] = float(
                np.mean([r.correct for r in run_architecture(arch, q, tasks)])
            )
        rows.append(row)
    return rows
