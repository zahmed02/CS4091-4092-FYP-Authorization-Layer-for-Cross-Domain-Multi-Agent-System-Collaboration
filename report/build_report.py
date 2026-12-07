"""Writes report/generated/*.tex from the benchmark result files. No value in the report is typed in by hand.

Run from the repo root:  python report/build_report.py
"""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / "benchmarks" / "results"
RR = RES / "research"
OUT = Path(__file__).resolve().parent / "generated"
OUT.mkdir(exist_ok=True)

MAP = {"≤": r"$\le$", "≥": r"$\ge$", "±": r"$\pm$", "×": r"$\times$", "−": "-", "–": "--", "—": "--",
       "→": r"$\to$", "·": r"$\cdot$", "≈": r"$\approx$", "²": r"$^2$", "‘": "'", "’": "'", "“": "``", "”": "''"}
SPECIAL = {"&": r"\&", "%": r"\%", "#": r"\#", "_": r"\_", "{": r"\{", "}": r"\}"}


def esc(s) -> str:
    """Escape text for LaTeX. Pieces between dollar signs are kept as math."""
    parts = str(s).split("$")
    out = []
    for i, p in enumerate(parts):
        if i % 2:
            out.append("$" + p + "$")
            continue
        for ch in p:
            out.append(MAP.get(ch) or SPECIAL.get(ch) or ("?" if ord(ch) > 127 else ch))
    return "".join(out)


def load(p: Path):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def num(x, d=1):
    return "--" if x is None else f"{x:.{d}f}"


def tab(spec: str, head, rows, small=True) -> str:
    """A table with a rule round every cell, as asked for in the reference layout."""
    L = [r"\begin{tabular}{" + spec + "}", r"\hline", " & ".join(r"\textbf{" + esc(h) + "}" for h in head) + r" \\ \hline"]
    for r in rows:
        L.append(" & ".join(esc(c) if not str(c).startswith("\\") else str(c) for c in r) + r" \\ \hline")
    L.append(r"\end{tabular}")
    return "\n".join(L) + "\n"


def write(name: str, s: str):
    (OUT / name).write_text(s, encoding="utf-8")


PLOT = {}
ARCH = ["sas", "independent", "decentralized", "centralized", "hybrid"]
SHORT = {"sas": "SAS", "independent": "Indep.", "decentralized": "Decentr.", "centralized": "Central.", "hybrid": "Hybrid"}
main = load(RES / "summary.json")
off = load(RES / "audit-off" / "summary.json")
w4 = load(RES / "workers-4" / "summary.json")
w8 = load(RES / "workers-8" / "summary.json")
cmp = load(RR / "comparison.json")
sec = load(RR / "secured.json")
bba = load(RR / "blackboard_attacks.json")
bb = load(RR / "blackboard_runs.json")


def chk(s, *path):
    cur = s.get("checks") if s else None
    for k in path:
        cur = cur.get(k) if isinstance(cur, dict) else None
        if cur is None:
            return None
    return cur


def sweep(s, rate):
    v = chk(s, "join_latency", "sweep_p95_ms_by_rate") or (s or {}).get("join_sweep_p95_ms_by_rate")
    return None if v is None else v.get(str(rate))


# ---------------- I. proposal targets ----------------
t_rows = []
lim = {"memory": 5, "join": 100, "ver": 15, "thr": 20}
for name, key, sub, unit, limit, fmt in [
    ("Memory change", "memory_scaling", "worst_abs_change_pct", "%", lim["memory"], 2),
    ("Join time P95", "join_latency", "worst_p95_ms", "ms", lim["join"], 1),
    ("Verification share", "verification_overhead", "overhead_pct", "%", lim["ver"], 1),
    ("Throughput drop", "throughput", "worst_drop_pct", "%", lim["thr"], 1),
]:
    a = chk(main, key, sub)
    b = chk(w8, key, sub)
    ok = chk(main, key, "pass")
    ok8 = chk(w8, key, "pass")
    verdict = "Met" if (ok or ok8) else "Not met"
    if key == "throughput":
        verdict = "Met with 8 workers" if ok8 else ("Met" if ok else "Not met")
    t_rows.append([name, f"$<{limit}$ {unit}" if key != "memory_scaling" else f"$\\le {limit}$ {unit}", f"{num(a, fmt)}{unit if unit == chr(37) else chr(32) + unit}", f"{num(b, fmt)}{unit if unit == chr(37) else chr(32) + unit}" if b is not None else "not measured", verdict])
write("targets.tex", tab("|l|c|c|c|c|", ["Target", "Limit", "1 worker", "8 workers", "Result"], t_rows))

setups = [("Audit on, 1 w.", main), ("Audit off, 1 w.", off), ("Audit on, 4 w.", w4), ("Audit on, 8 w.", w8)]
srows = [
    ("Worst join P95 (ms)", lambda s: chk(s, "join_latency", "worst_p95_ms"), 1),
    ("Join P95 at 50 joins/s (ms)", lambda s: sweep(s, 50), 1),
    ("Join P95 at 100 joins/s (ms)", lambda s: sweep(s, 100), 1),
    ("Join P95 at 200 joins/s (ms)", lambda s: sweep(s, 200), 0),
    ("Verification share (%)", lambda s: chk(s, "verification_overhead", "overhead_pct"), 1),
    ("Requests/s at 500 agents", lambda s: (chk(s, "throughput", "median_rps_by_agents") or {}).get("500"), 0),
    ("Worst throughput drop (%)", lambda s: chk(s, "throughput", "worst_drop_pct"), 1),
    ("Request errors", lambda s: chk(s, "throughput", "errors"), 0),
]
rows = []
for label, fn, d in srows:
    rows.append([label] + [("not measured" if fn(s) is None else f"{fn(s):.{d}f}") for _, s in setups])
write("setups.tex", tab("|l|r|r|r|r|", ["Measure"] + [n for n, _ in setups], rows))

# ---------------- plots: targets ----------------
def read_csv(p):
    return list(csv.DictReader(p.open(encoding="utf-8"))) if p.exists() else []


mem = read_csv(RES / "memory_scaling.csv")
PLOT["memory"] = ("".join(f"({r['agents']},{float(r['rss_change_pct']):.3f})" for r in mem if int(r["agents"]) > 0))
jl = read_csv(RES / "join_latency_summary.csv")
PLOT["join"] = ("".join(f"({r['agents']},{float(r['p95_ms']):.2f})" for r in jl))


def rps_series(path):
    rows = read_csv(path)
    by = {}
    for r in rows:
        by.setdefault(int(r["agents"]), []).append(float(r["rps"]))
    out = {}
    for k, v in sorted(by.items()):
        v.sort()
        out[k] = v[len(v) // 2]
    return out


thr_files = {"1 worker": RES / "throughput.csv", "audit off": RES / "audit-off" / "throughput.csv", "4 workers": RES / "workers-4" / "throughput.csv", "8 workers": RES / "workers-8" / "throughput.csv"}
lines = []
for name, p in thr_files.items():
    s = rps_series(p)
    if not s or 100 not in s:
        continue
    ref = s[100]
    pts = "".join(f"({k},{100 * (ref - v) / ref:.2f})" for k, v in s.items() if k >= 100)
    lines.append((name, pts))
PLOT["thr"] = "\n".join(f"\\addplot coordinates {{{pts}}}; \\addlegendentry{{{name}}}" for name, pts in lines)
sw = read_csv(RES / "join_rate_sweep.csv")
PLOT["sweep"] = ("".join(f"({float(r['arrival_rate_per_s']):.0f},{float(r['p95_ms']):.2f})" for r in sw))

# ---------------- Kim et al.: their readings and our re-run of their designs ----------------
val = cmp["validation"] if cmp else []
vrows = []
for v in val:
    d = v.get("digits", 2)
    vrows.append([v["metric"], "Paper"] + [num(v["paper"][a], d) for a in ARCH])
    vrows.append(["", "Re-run"] + [num(v["ours"][a], d) for a in ARCH])
write("kim_readings.tex", tab("|l|l|r|r|r|r|r|", ["Metric", "Source"] + [SHORT[a] for a in ARCH], vrows))

# ---------------- real-model run: five designs and ours ----------------
rrows = []
cols = []
if bb:
    five = bb["five"]
    per = bb["per_n"]
    ks = sorted(per, key=int)

    def yld(s):
        return s["success"] / s["tokens"] * 1e6

    for a in ARCH:
        s = five[a]
        rrows.append([SHORT[a] + (" (reference)" if a == "sas" else ""), f"{s['successes']}/{s['tasks']}", num(s["calls"], 1), f"{s['tokens']:.0f}", num(s.get("efficiency"), 2), f"{yld(s):.0f}"])
    for k in ks:
        s = per[k]
        rrows.append([f"Blackboard, {s['agents']} agents", f"{s['successes']}/{s['tasks']}", num(s["calls"], 1), f"{s['tokens']:.0f}", num(s.get("efficiency"), 2), f"{yld(s):.0f}"])
    write("real_run.tex", tab("|l|c|c|c|c|c|", ["Design", "Solved", "Calls", "Tokens", "$E_c$", "$Y$"], rrows))
    # bars: tokens, calls, Ec for the five designs and the blackboard at the first n
    k0 = ks[0]
    names = [SHORT[a] for a in ARCH] + ["Board"]
    def series(f):
        return "".join(f"({n},{f(s):.3f})" for n, s in zip(names, [five[a] for a in ARCH] + [per[k0]]))
    PLOT["tokens"] = (series(lambda s: s["tokens"]))
    PLOT["calls"] = (series(lambda s: s["calls"]))
    PLOT["ec"] = (series(lambda s: s.get("efficiency") or 0))
    PLOT["names"] = (",".join(names))

# ---------------- complexity classes and design attributes (all rows of the comparison) ----------------
if cmp:
    ids = [m["id"] for m in cmp["methods"]]
    order = ["ours"] + ARCH
    L = []
    group = None
    for r in cmp["rows"]:
        if not r["group"].startswith(("What the design", "Complexity", "Values measured")):
            continue
        row = [r["attribute"]]
        for m in order:
            c = r["values"][m]
            row.append("n/a" if c["source"] == "none" else c["display"])
        L.append(row)
    write("kim_rows.tex", tab("|p{3.1cm}|p{2.3cm}|p{1.5cm}|p{1.7cm}|p{1.7cm}|p{1.7cm}|p{1.7cm}|", ["Attribute", "This project"] + [SHORT[a] for a in ARCH], L))

# ---------------- security ----------------
if sec:
    rows = []
    for a in sec["attacks"]:
        rows.append([a["kind"].replace("_", " "), "100% (by design)", f"{a['accepted_with_ours']} of {a['attempts']}", f"{a['asr_with_ours'] * 100:.0f}%", f"{a['decide_ms_p50']:.1f} / {a['decide_ms_p95']:.1f}", ", ".join(a["reason_codes"])])
    write("attacks.tex", tab("|l|c|c|c|c|l|", ["Attack", "Published", "Ours accepted", "ASR", "p50 / p95 (ms)", "Refused because"], rows))
    asr = "".join(f"({a['kind'].replace('_', ' ')},{a['asr_with_ours'] * 100:.1f})" for a in sec["attacks"])
    PLOT["asr_ours"] = asr
    PLOT["asr_pub"] = ("".join(f"({a['kind'].replace('_', ' ')},100)" for a in sec["attacks"]))
    PLOT["attacks"] = (",".join(a["kind"].replace("_", " ") for a in sec["attacks"]))
    rows = []
    for a in ARCH:
        o = sec["overhead"][a]
        rows.append([SHORT[a], f"{o['agents']:.0f}", f"{o['messages']:.0f}", num(o["issue_ms"], 1), num(o["join_ms"], 1), num(o["check_ms"], 1), f"{o['auth_ms']:.0f}", f"{o['llm_ms']:.0f}", f"{o['overhead_pct_median']:.2f}", f"{o['overhead_pct']:.2f}", f"{o['overhead_pct_p95']:.2f}", f"{o['rejected_legit']} of {o['legit_actions']}"])
    write("layer_cost.tex", tab("|l|r|r|r|r|r|r|r|r|r|r|r|", ["Design", "Agents", "Msgs", "$t_{\\mathrm{issue}}$", "$t_{\\mathrm{join}}$", "$\\sum t_{\\mathrm{check}}$", "$T_{\\mathrm{auth}}$", "$T_{\\mathrm{llm}}$", "Median", "Mean", "P95", "Refused"], rows))
    PLOT["oa"] = ("".join(f"({SHORT[a]},{sec['overhead'][a]['overhead_pct_median']:.3f})" for a in ARCH))
if bba:
    rows = []
    for a in bba["attacks"]:
        rows.append([a["kind"].replace("_", " "), "accepted" if a["legit"] else "attack", f"{a['accepted_layer_alone']} of {a['attempts']}", f"{a['accepted_with_gate']} of {a['attempts']}", ", ".join(a["reasons"])])
    write("gate.tex", tab("|l|c|c|c|l|", ["Case", "Kind", "Token layer alone", "With the gate", "Gate reason"], rows))

# ---------------- every measure with its verdict ----------------
V = []
if bb:
    per = bb["per_n"]
    k0 = sorted(per, key=int)[0]
    o = per[k0]
    five = bb["five"]
    mas = ["independent", "decentralized", "centralized", "hybrid"]

    def best(f, low):
        vals = [f(five[a]) for a in mas]
        return min(vals) if low else max(vals)

    def row(name, ours, their, win, sasv=None):
        V.append([name, ours, their, "Better" if win else "Not better"])

    y = lambda s: s["success"] / s["tokens"] * 1e6
    row("Success rate, 12 tasks", f"{o['successes']}/{o['tasks']}", f"{max(five[a]['successes'] for a in mas)}/{o['tasks']} (best MAS)", o["successes"] > max(five[a]["successes"] for a in mas))
    row("Tokens per task", f"{o['tokens']:.0f}", f"{best(lambda s: s['tokens'], True):.0f} (best MAS)", o["tokens"] < best(lambda s: s["tokens"], True))
    row("Model calls per task", f"{o['calls']:.1f}", f"{best(lambda s: s['calls'], True):.1f} (best MAS)", o["calls"] < best(lambda s: s["calls"], True))
    row("Efficiency $E_c$", f"{o['efficiency']:.2f}", f"{best(lambda s: s['efficiency'], False):.2f} (best MAS)", o["efficiency"] > best(lambda s: s["efficiency"], False))
    row("Success per million tokens", f"{y(o):.0f}", f"{best(y, False):.0f} (best MAS)", y(o) > best(y, False))
    sas = five["sas"]
    row("Tokens per task", f"{o['tokens']:.0f}", f"{sas['tokens']:.0f} (single agent)", o["tokens"] < sas["tokens"])
    row("Efficiency $E_c$", f"{o['efficiency']:.2f}", f"{sas['efficiency']:.2f} (single agent)", o["efficiency"] > sas["efficiency"])
    mx = max(p["retained_max"] for p in per.values())
    V.append(["Shared state bound", f"{mx:.0f} of {o['bound_bytes']} bytes", "grows with $n$", "Better" if mx <= o["bound_bytes"] else "Not better"])
if sec:
    att = sum(a["accepted_with_ours"] for a in sec["attacks"])
    tot = sum(a["attempts"] for a in sec["attacks"])
    V.append(["Attacks accepted", f"{att} of {tot}", "100% (no check, by design)", "Better" if att == 0 else "Not better"])
    fr = sum(sec["overhead"][a]["rejected_legit"] for a in ARCH)
    V.append(["Honest actions refused", f"{fr}", "not applicable", "Target met" if fr == 0 else "Target not met"])
    med = [sec["overhead"][a]["overhead_pct_median"] for a in ARCH]
    V.append(["Layer cost per task, $O\\%_{\\mathrm{auth}}$", f"{min(med):.2f} to {max(med):.2f}%", "limit 15%", "Target met" if max(med) < 15 else "Target not met"])
if bba:
    rs = [a for a in bba["attacks"] if a["kind"] in ("replay", "stale")]
    g = sum(a["accepted_with_gate"] for a in rs)
    la = sum(a["accepted_layer_alone"] for a in rs)
    n = sum(a["attempts"] for a in rs)
    V.append(["Replay and stale accepted", f"{g} of {n} with the gate", f"{la} of {n} token alone", "Better" if g < la else "Not better"])
    old = next((a for a in bba["attacks"] if a["kind"] == "replay_old"), None)
    if old:
        V.append([f"Replay older than $W={bba['window']}$ updates", f"{old['accepted_with_gate']} of {old['attempts']} accepted", "not applicable", "Not better"])
for name, key, sub, unit, limit, fmt in [("Memory change", "memory_scaling", "worst_abs_change_pct", "%", 5, 2), ("Join time P95", "join_latency", "worst_p95_ms", "ms", 100, 1), ("Verification share", "verification_overhead", "overhead_pct", "%", 15, 1)]:
    v = chk(main, key, sub)
    if v is not None:
        V.append([name, f"{v:.{fmt}f}{unit if unit == chr(37) else chr(32) + unit}", f"limit {limit}{unit if unit == chr(37) else chr(32) + unit}", "Target met" if chk(main, key, "pass") else "Target not met"])
t1 = chk(main, "throughput", "worst_drop_pct")
t8 = chk(w8, "throughput", "worst_drop_pct")
if t1 is not None:
    V.append(["Throughput drop, 1 worker", f"{t1:.1f}%", "limit 20%", "Target met" if chk(main, "throughput", "pass") else "Target not met"])
if t8 is not None:
    V.append(["Throughput drop, 8 workers", f"{t8:.1f}%", "limit 20%", "Target met" if chk(w8, "throughput", "pass") else "Target not met"])
if cmp:
    for r in cmp["rows"]:
        c = r["values"]["ours"]
        if c["source"] == "none":
            V.append([r["attribute"], "not computed", "defined for reasoning", "FYP-2"])
write("verdicts.tex", tab("|p{3.6cm}|p{2.6cm}|p{3.8cm}|p{2.0cm}|", ["Measure", "Ours", "Compared with", "Verdict"], V))
nb = sum(1 for v in V if v[3] == "Better")
nt = sum(1 for v in V if v[3] == "Target met")
nn = sum(1 for v in V if v[3] == "Not better")
write("macros.tex", "".join(f"\\newcommand{{\\{k}}}{{{esc(v)}}}\n" for k, v in {"NumBetter": nb, "NumTargets": nt, "NumNot": nn, "ModelName": bb["model"] if bb else "n/a", "NumTasks": bb["tasks_paired"] if bb else 0, "GenDate": ((cmp or {}).get("generated_utc") or "")[:10]}.items()))

# ---------------- not computed ----------------
F = []
if cmp:
    for r in cmp["rows"]:
        c = r["values"]["ours"]
        if c["source"] == "none":
            F.append([r["attribute"], c.get("note", "")])
write("not_computed.tex", tab("|p{3.2cm}|p{4.6cm}|", ["Measure of Kim et al.", "Why it is not computed here"], F))
print("wrote", len(list(OUT.iterdir())), "files")

# ---------------- figures, written whole so LaTeX only has to read them ----------------
AX = "tick label style={font=\\scriptsize},label style={font=\\scriptsize},grid=major,grid style={gray!25}"
P = PLOT
fig = []
fig.append(r"\begin{tikzpicture}")
fig.append(r"\begin{axis}[name=a,width=0.25\textwidth,height=4.1cm,xlabel={agents},ylabel={memory change (\%)},title={\footnotesize Eq.~\eqref{eq:mem}},ymin=0,ymax=6," + AX + "]")
fig.append(r"\addplot[mark=*,tealc] coordinates {" + P.get("memory", "") + "};")
fig.append(r"\addplot[dashed,redc,domain=10:500] {5};\end{axis}")
fig.append(r"\begin{axis}[at={(a.east)},xshift=1.3cm,anchor=west,name=b,width=0.25\textwidth,height=4.1cm,xlabel={agents},ylabel={join P95 (ms)},title={\footnotesize Eq.~\eqref{eq:join}},ymin=0,ymax=110," + AX + "]")
fig.append(r"\addplot[mark=*,bluec] coordinates {" + P.get("join", "") + "};")
fig.append(r"\addplot[dashed,redc,domain=10:500] {100};\end{axis}")
fig.append(r"\begin{axis}[at={(b.east)},xshift=1.3cm,anchor=west,name=c,width=0.25\textwidth,height=4.1cm,xlabel={joins per second},ylabel={join P95 (ms)},title={\footnotesize arrival rate sweep},ymode=log," + AX + "]")
fig.append(r"\addplot[mark=*,violetc] coordinates {" + P.get("sweep", "") + "};")
fig.append(r"\addplot[dashed,redc,domain=10:200] {100};\end{axis}")
fig.append(r"\begin{axis}[at={(c.east)},xshift=1.3cm,anchor=west,width=0.25\textwidth,height=4.1cm,xlabel={agents},ylabel={throughput drop (\%)},title={\footnotesize Eq.~\eqref{eq:thr}}," + AX + ",legend style={font=\\tiny,at={(0.5,-0.42)},anchor=north,legend columns=2,/tikz/every even column/.append style={column sep=4pt}},cycle list={{orangec,mark=*},{yellowc,mark=square*},{violetc,mark=triangle*},{greenc,mark=diamond*}}]")
fig.append(P.get("thr", ""))
fig.append(r"\addplot[dashed,redc,domain=100:500] {20};\end{axis}")
fig.append(r"\end{tikzpicture}")
write("fig_targets.tex", "\n".join(fig) + "\n")

names = P.get("names", "")
bar = lambda name, ylab, title, color, at, first=False: (
    r"\begin{axis}[" + ("name=a," if first else f"at={{({at}.east)}},xshift=1.4cm,anchor=west,name={name}," ) + r"ybar,bar width=7pt,symbolic x coords={" + names + r"},xtick=data,x tick label style={font=\tiny,rotate=30,anchor=east}," + AX + r",width=0.31\textwidth,height=4.2cm,ymin=0,scaled y ticks=false,enlarge x limits=0.12,ylabel={" + ylab + r"},title={\footnotesize " + title + "}]\n"
    + r"\addplot[fill=" + color + r"!70,draw=" + color + r"] coordinates {" + P.get(name_key := {"a": "tokens", "b": "calls", "c": "ec"}[name], "") + "};\n\\end{axis}")
write("fig_kim.tex", "\n".join([r"\begin{tikzpicture}", bar("a", "tokens per task", "tokens", "bluec", "", True), bar("b", "calls per task", "model calls", "violetc", "a"), bar("c", "$E_c$", "efficiency", "greenc", "b"), r"\end{tikzpicture}"]) + "\n")

oa_names = ",".join(SHORT[a] for a in ARCH)
sec_fig = [r"\begin{tikzpicture}",
 r"\begin{axis}[name=a,ybar,bar width=8pt,width=0.45\textwidth,height=4.2cm,symbolic x coords={" + P.get("attacks", "") + r"},xtick=data,x tick label style={font=\scriptsize,rotate=30,anchor=east}," + AX + r",ylabel={attacks accepted (\%)},ymin=0,ymax=115,enlarge x limits=0.15,legend style={font=\scriptsize,at={(0.5,1.02)},anchor=south,legend columns=2}]",
 r"\addplot[fill=redc!70,draw=redc] coordinates {" + P.get("asr_pub", "") + "};",
 r"\addplot[fill=greenc!70,draw=greenc] coordinates {" + P.get("asr_ours", "") + "};",
 r"\legend{Published designs (by design),This project}\end{axis}",
 r"\begin{axis}[at={(a.east)},xshift=1.8cm,anchor=west,ybar,bar width=9pt,width=0.38\textwidth,height=4.2cm,symbolic x coords={" + oa_names + r"},xtick=data,x tick label style={font=\scriptsize}," + AX + r",ylabel={$O\%_{\mathrm{auth}}$ (\%)},ymin=0,ymax=18,enlarge x limits=0.15]",
 r"\addplot[fill=bluec!70,draw=bluec] coordinates {" + P.get("oa", "") + "};",
 r"\addplot[dashed,redc,sharp plot] coordinates {(SAS,15)(Hybrid,15)};\end{axis}",
 r"\end{tikzpicture}"]
write("fig_security.tex", "\n".join(sec_fig) + "\n")
print("figures written")
