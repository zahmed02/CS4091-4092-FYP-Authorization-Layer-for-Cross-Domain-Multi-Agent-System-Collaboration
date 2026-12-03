"""Our system's values, read from what the real benchmark harness wrote.

Nothing is typed in: change the files in benchmarks/results and these numbers change.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parents[4]
RESULTS_DIR = REPO_ROOT / "benchmarks" / "results"


class MissingResults(RuntimeError):
    pass


def _csv(name: str, results: Path) -> pd.DataFrame:
    path = results / name
    if not path.exists():
        raise MissingResults(f"{path} not found. Run: python -m app.benchmarks.run")
    return pd.read_csv(path)


def _exponent(x: list[float], y: list[float]) -> tuple[float, float]:
    lx, ly = np.log(np.asarray(x, float)), np.log(np.asarray(y, float))
    b, _ = np.polyfit(lx, ly, 1)
    pred = np.polyval(np.polyfit(lx, ly, 1), lx)
    ss_tot = float(((ly - ly.mean()) ** 2).sum())
    r2 = 1 - float(((ly - pred) ** 2).sum()) / ss_tot if ss_tot else 1.0
    return float(b), r2


def load(results: Path = RESULTS_DIR) -> dict:
    summary_path = results / "summary.json"
    if not summary_path.exists():
        raise MissingResults(
            f"{summary_path} not found. Run: python -m app.benchmarks.run"
        )
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    checks = summary["checks"]

    ovh = _csv("verification_overhead.csv", results)
    join = ovh[ovh.kind == "join"]
    ver = float(join.verification_ms.mean())
    rt = float(join.round_trip_ms.mean())
    # Kim et al.: O% = (T_with - T_without) / T_without * 100. Here T_without is the
    # round trip with the verification step removed.
    overhead_kim = ver / (rt - ver) * 100.0

    mem = _csv("memory_scaling.csv", results)
    slope = float(np.polyfit(mem.agents, mem.rss_delta_bytes, 1)[0])
    top = mem[mem.agents == mem.agents.max()].iloc[0]
    registry_per_agent = float(top.baseline_model_bytes) / float(top.agents)
    worst_per_agent = float(mem.rss_delta_bytes.abs().max()) / float(mem.agents.max())

    thr = _csv("throughput.csv", results)
    med = (
        thr.groupby("agents")
        .agg(wall_s=("wall_s", "median"), requests=("requests", "median"))
        .reset_index()
    )
    wall_b, wall_r2 = _exponent(med.agents.tolist(), med.wall_s.tolist())
    req_b, req_r2 = _exponent(med.agents.tolist(), med.requests.tolist())

    # The throughput target is judged on the set-up built to carry the load: the
    # 8-worker run when its result folder exists, otherwise the main run.
    thr_check = checks["throughput"]
    setup = "1 server worker"
    wpath = results / "workers-8" / "summary.json"
    if wpath.exists():
        w8 = json.loads(wpath.read_text(encoding="utf-8"))
        if w8.get("checks", {}).get("throughput"):
            thr_check = w8["checks"]["throughput"]
            setup = f"{w8['server_domain_b'].get('workers_seen', 8)} server workers"

    env = summary.get("environment", {})
    return {
        "llm_tokens_used": int(env.get("llm_tokens_used", 0) or 0),
        "verification_ms": ver,
        "round_trip_ms": rt,
        "overhead_kim_pct": overhead_kim,
        "overhead_share_pct": float(checks["verification_overhead"]["overhead_pct"]),
        "memory_slope_bytes_per_agent": slope,
        "memory_upper_bound_bytes_per_agent": worst_per_agent,
        "memory_worst_change_pct": float(
            checks["memory_scaling"]["worst_abs_change_pct"]
        ),
        "registry_model_bytes_per_agent": registry_per_agent,
        "wall_time_exponent": wall_b,
        "wall_time_exponent_r2": wall_r2,
        "request_exponent": req_b,
        "request_exponent_r2": req_r2,
        "token_bytes": int(summary.get("token_size_bytes", 0)),
        "token_issue_ms": float(summary.get("token_issue_ms_mean", 0.0)),
        "join_worst_p95_ms": float(checks["join_latency"]["worst_p95_ms"]),
        "join_p95_by_rate": checks["join_latency"].get("sweep_p95_ms_by_rate", {}),
        "throughput_worst_drop_pct": float(thr_check["worst_drop_pct"]),
        "throughput_errors": int(thr_check.get("errors", 0)),
        "throughput_pass": bool(thr_check["pass"]),
        "throughput_setup": setup,
        "throughput_one_worker_drop_pct": float(checks["throughput"]["worst_drop_pct"]),
        "agent_counts": [int(a) for a in med.agents.tolist()],
        "run_timestamp": env.get("timestamp_utc"),
        "cpu_count": env.get("cpu_count"),
    }
