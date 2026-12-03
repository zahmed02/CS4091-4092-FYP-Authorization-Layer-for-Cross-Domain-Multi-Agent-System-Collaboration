"""Build the research comparison: their five architectures (run here) vs ours (measured).

Run from the backend folder:   python -m app.benchmarks.research.compare
Writes <repo>/benchmarks/results/research/comparison.json, which the dashboard
reads on the Benchmarks page. No FYP backend code is touched or imported.
"""

from __future__ import annotations

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path

from app.benchmarks.research import metrics, ours
from app.benchmarks.research.architectures import (
    ARCH_IDS,
    COMPLEXITY,
    LABELS,
    SimParams,
    run_architecture,
)

OUT = ours.REPO_ROOT / "benchmarks" / "results" / "research" / "comparison.json"
REFERENCE = Path(__file__).with_name("reference_kim2025.json")

METHODS = [
    {"id": "ours", "label": "This project (capability tokens)", "kind": "measured"}
] + [{"id": a, "label": LABELS[a], "kind": "simulated"} for a in ARCH_IDS]


def cell(
    display: str,
    value: float | None = None,
    source: str = "simulated",
    note: str | None = None,
) -> dict:
    c: dict = {"display": display, "value": value, "source": source}
    if note:
        c["note"] = note
    return c


def na(why: str) -> dict:
    return cell("n/a", None, "none", why)


def pm(x: float, sd: float, d: int = 1) -> str:
    return f"{x:.{d}f} ± {sd:.{d}f}"


def build(P: SimParams, with_ours: bool = True) -> dict:
    results = {a: run_architecture(a, P) for a in ARCH_IDS}
    S = metrics.summarize(results)
    scale = metrics.power_law(P)
    sens = metrics.verifier_sensitivity(P)
    O = ours.load() if with_ours else None

    rows: list[dict] = []

    def add(
        group: str,
        rid: str,
        attribute: str,
        formula: str,
        unit: str,
        better: str,
        ours_cell: dict,
        theirs: dict[str, dict],
    ) -> None:
        rows.append(
            {
                "group": group,
                "id": rid,
                "attribute": attribute,
                "formula": formula,
                "unit": unit,
                "better": better,
                "values": {"ours": ours_cell, **theirs},
            }
        )

    each = lambda f: {a: f(a, S[a]) for a in ARCH_IDS}

    # ---------------- A. What each design is --------------------------------
    g = "What the design is"
    add(
        g,
        "interaction",
        "Interaction type",
        "Kim et al., Table 2",
        "",
        "none",
        cell(
            "Orchestrated tasks; every domain boundary checks a signed token",
            None,
            "design",
        ),
        {
            "sas": cell("One agent, one loop"),
            "independent": cell("Parallel agents, answers joined"),
            "decentralized": cell("All-to-all debate, then vote"),
            "centralized": cell("Orchestrator and sub-agents"),
            "hybrid": cell("Orchestrator plus peer exchange"),
        },
    )
    add(
        g,
        "problem",
        "Problem the design solves",
        "",
        "",
        "none",
        cell("Who may act, in which domain, until when", None, "design"),
        {a: cell("How to split reasoning work between agents") for a in ARCH_IDS},
    )

    # ---------------- B. Complexity classes (Table 2) -----------------------
    g = "Complexity class (Kim et al., Table 2)"
    add(
        g,
        "calls_class",
        "LLM calls",
        "k = iterations, n = agents, r, d, p = rounds",
        "",
        "none",
        cell("O(0): the check uses no LLM", None, "design"),
        each(lambda a, s: cell(COMPLEXITY[a]["calls"])),
    )
    add(
        g,
        "memory_class",
        "Memory held to coordinate",
        "",
        "",
        "none",
        cell("O(1) in agents: the token carries the state", None, "design"),
        each(lambda a, s: cell(COMPLEXITY[a]["memory"])),
    )
    add(
        g,
        "depth_class",
        "Sequential depth",
        "",
        "",
        "none",
        cell("1: one check per request", None, "design"),
        each(lambda a, s: cell(COMPLEXITY[a]["depth"])),
    )
    add(
        g,
        "comm_class",
        "Communication overhead",
        "messages between agents",
        "",
        "none",
        cell("0 between agents (each agent talks to the domain)", None, "design"),
        each(lambda a, s: cell(COMPLEXITY[a]["overhead"])),
    )

    # ---------------- C. Values produced by running them --------------------
    g = "Values measured by running each design"
    add(
        g,
        "calls",
        "LLM calls per task",
        "count of reasoning turns",
        "calls",
        "low",
        cell(
            "0",
            0.0,
            "measured",
            f"LLM tokens used by the authorization benchmarks: {O['llm_tokens_used']}",
        )
        if O
        else na("no results"),
        each(lambda a, s: cell(pm(s["turns"], s["turns_sd"]), s["turns"])),
    )
    add(
        g,
        "depth",
        "Sequential depth (rounds)",
        "coordination rounds on the longest path",
        "rounds",
        "low",
        cell("1", 1.0, "design"),
        each(lambda a, s: cell(f"{s['depth_rounds']:.1f}", s["depth_rounds"])),
    )
    add(
        g,
        "messages",
        "Messages between agents",
        "text transfers per task",
        "messages",
        "low",
        cell("0", 0.0, "design", "Agents never message each other to be authorized"),
        each(lambda a, s: cell(f"{s['messages']:.1f}", s["messages"])),
    )
    add(
        g,
        "parallel",
        "Agents working in parallel",
        "parallelization factor",
        "agents",
        "none",
        cell(
            "any number",
            None,
            "design",
            "A domain keeps no per-agent state, so checks do not wait for each other",
        ),
        each(lambda a, s: cell(str(s["parallel_factor"]), float(s["parallel_factor"]))),
    )
    add(
        g,
        "memory",
        "Memory held per agent",
        "bytes kept by the coordinating system",
        "bytes",
        "low",
        cell(
            f"≤ {O['memory_upper_bound_bytes_per_agent']:,.0f}",
            O["memory_upper_bound_bytes_per_agent"],
            "measured",
            f"Upper bound from the 500-agent run (process memory, 4 KiB pages). A per-agent registry would hold about {O['registry_model_bytes_per_agent']:,.0f} bytes per agent.",
        )
        if O
        else na("no results"),
        each(
            lambda a, s: cell(
                f"{s['memory_bytes_per_agent']:,.0f}", s["memory_bytes_per_agent"]
            )
        ),
    )
    add(
        g,
        "tokens",
        "LLM tokens per task",
        "prompt + completion tokens",
        "tokens",
        "low",
        cell("0", 0.0, "measured", "The seven checks run in code, not in a model")
        if O
        else na("no results"),
        each(lambda a, s: cell(f"{s['tokens']:,.0f}", s["tokens"])),
    )
    add(
        g,
        "overhead",
        "Coordination overhead O%",
        "(T_with − T_without) / T_without × 100",
        "%",
        "low",
        cell(
            f"{O['overhead_kim_pct']:.1f}",
            O["overhead_kim_pct"],
            "derived",
            "Same formula, but T is time, not turns: T_without is the request time with the verification step taken out",
        )
        if O
        else na("no results"),
        each(lambda a, s: cell(f"{s['overhead_pct']:.0f}", s["overhead_pct"])),
    )
    add(
        g,
        "density",
        "Message density c",
        "messages per reasoning turn",
        "msg/turn",
        "none",
        cell("0.00", 0.0, "design"),
        each(lambda a, s: cell(f"{s['message_density']:.2f}", s["message_density"])),
    )
    add(
        g,
        "redundancy",
        "Redundancy R",
        "mean cosine similarity of agent outputs",
        "",
        "none",
        na("One token per agent; no duplicated reasoning to compare"),
        each(
            lambda a, s: cell(
                pm(s["redundancy"], s["redundancy_sd"], 2), s["redundancy"]
            )
        ),
    )
    add(
        g,
        "success",
        "Success rate S",
        "share of tasks solved",
        "",
        "none",
        na("Authorization does not change how right an answer is"),
        each(
            lambda a, s: cell(
                f"{s['success']:.3f}",
                s["success"],
                "simulated",
                "Depends on the assumed step accuracy and review quality (see sensitivity)",
            )
        ),
    )
    add(
        g,
        "efficiency",
        "Coordination efficiency Ec",
        "S / (T / T_SAS)",
        "",
        "none",
        na("Defined on task success"),
        each(lambda a, s: cell(f"{s['efficiency']:.3f}", s["efficiency"])),
    )
    add(
        g,
        "amp_task",
        "Error amplification A_task",
        "E_MAS / E_SAS, E = 1 − S",
        "×",
        "none",
        na("Defined on task success"),
        each(lambda a, s: cell(f"{s['error_amp_task']:.2f}", s["error_amp_task"])),
    )
    add(
        g,
        "amp_trace",
        "Error amplification A_trace",
        "wrong-work calls / wrong-work calls of SAS",
        "×",
        "none",
        na("Defined on task success"),
        each(
            lambda a, s: cell(
                f"{s['error_amp_trace']:.2f}",
                s["error_amp_trace"],
                "simulated",
                "Our estimator; the paper does not give a formula",
            )
        ),
    )
    add(
        g,
        "yield",
        "Success per million tokens",
        "S / tokens × 10^6",
        "",
        "none",
        na("Defined on task success"),
        each(
            lambda a, s: cell(
                f"{s['success_per_million_tokens']:.0f}",
                s["success_per_million_tokens"],
            )
        ),
    )
    b = scale["by_architecture"]
    add(
        g,
        "exponent",
        "Growth of work with agents (exponent b)",
        "work ∝ (n + 0.5)^b, fitted for n = 2 to 8",
        "",
        "none",
        cell(
            f"{O['request_exponent']:.2f} requests; {O['wall_time_exponent']:.2f} time",
            O["wall_time_exponent"],
            "measured",
            f"Requests grow linearly by design. Wall time was fitted over {O['agent_counts'][0]} to {O['agent_counts'][-1]} agents (R² {O['wall_time_exponent_r2']:.2f}).",
        )
        if O
        else na("no results"),
        {"sas": cell("1 agent", None, "simulated")}
        | {a: cell(f"{b[a]['b']:.2f}", b[a]["b"]) for a in ARCH_IDS[1:]},
    )

    # ---------------- D. What the five designs do not have ------------------
    g = "Security properties (not part of the five designs)"
    none = {a: cell("Not part of the design", None, "none") for a in ARCH_IDS}
    add(
        g,
        "check",
        "Authorization check per request",
        "",
        "",
        "none",
        cell("Seven ordered checks, reason code on every refusal", None, "design"),
        none,
    )
    add(
        g,
        "verify_ms",
        "Time of the seven checks",
        "mean per request",
        "ms",
        "low",
        cell(f"{O['verification_ms']:.2f}", O["verification_ms"], "measured")
        if O
        else na("no results"),
        none,
    )
    add(
        g,
        "token",
        "Credential size and issue time",
        "",
        "",
        "none",
        cell(
            f"{O['token_bytes']} bytes; {O['token_issue_ms']:.1f} ms",
            O["token_bytes"],
            "measured",
        )
        if O
        else na("no results"),
        none,
    )
    add(
        g,
        "revoke",
        "Cancel a credential before it expires",
        "",
        "",
        "none",
        cell("Yes: blocked locally at once, signed notice to peers", None, "design"),
        none,
    )
    add(
        g,
        "trust",
        "Cross-domain trust without a central registry",
        "",
        "",
        "none",
        cell("Yes: each domain stores peers' public keys", None, "design"),
        none,
    )
    add(
        g,
        "failure",
        "If the revocation store is down",
        "",
        "",
        "none",
        cell("Deny (fail closed)", None, "design"),
        none,
    )
    add(
        g,
        "join",
        "Join latency, worst P95",
        "",
        "ms",
        "low",
        cell(f"{O['join_worst_p95_ms']:.1f}", O["join_worst_p95_ms"], "measured")
        if O
        else na("no results"),
        none,
    )
    add(
        g,
        "drop",
        "Throughput drop beyond 100 agents",
        "(rps_100 − rps_n) / rps_100",
        "%",
        "low",
        cell(
            f"{O['throughput_worst_drop_pct']:.1f}",
            O["throughput_worst_drop_pct"],
            "measured",
            f"Target was under 20%. {'Met' if O['throughput_pass'] else 'Not met'} with {O['throughput_setup']}"
            f" (one worker: {O['throughput_one_worker_drop_pct']:.1f}%).",
        )
        if O
        else na("no results"),
        none,
    )

    reference = json.loads(REFERENCE.read_text(encoding="utf-8"))
    validation = []
    for key, label, digits in (
        ("turns", "LLM calls per task", 1),
        ("overhead_pct", "Coordination overhead O% (turns)", 0),
        ("message_density", "Message density c", 2),
        ("redundancy", "Redundancy R", 2),
        ("success", "Success rate S", 3),
        ("efficiency", "Coordination efficiency Ec", 3),
        ("error_amp_trace", "Error amplification A_trace", 1),
    ):
        mine_key = {
            "turns": "turns",
            "overhead_pct": "overhead_pct",
            "message_density": "message_density",
            "redundancy": "redundancy",
            "success": "success",
            "efficiency": "efficiency",
            "error_amp_trace": "error_amp_trace",
        }[key]
        validation.append(
            {
                "metric": label,
                "digits": digits,
                "paper": reference[key],
                "ours": {a: S[a][mine_key] for a in ARCH_IDS},
            }
        )

    return {
        "generated_utc": datetime.now(UTC).isoformat(),
        "params": P.as_dict(),
        "methods": METHODS,
        "rows": rows,
        "scaling": scale,
        "verifier_sensitivity": sens,
        "validation": validation,
        "validation_source": reference["source"],
        "validation_power_law": {
            "paper": reference["power_law"],
            "ours": scale["multi_agent_average"],
        },
        "ours_raw": O,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--tasks",
        type=int,
        default=SimParams.tasks,
        help="simulated tasks per architecture",
    )
    ap.add_argument("--seed", type=int, default=SimParams.seed)
    args = ap.parse_args()
    P = SimParams(tasks=args.tasks, seed=args.seed)
    try:
        data = build(P)
    except ours.MissingResults as exc:
        raise SystemExit(str(exc)) from exc
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=2), encoding="utf-8")
    print(f"wrote {OUT}")
    for row in data["rows"]:
        if row["group"].startswith("Values"):
            v = row["values"]
            print(
                f"{row['attribute']:<40}"
                + " | ".join(f"{v[m['id']]['display']:>14}" for m in METHODS)
            )


if __name__ == "__main__":
    main()
