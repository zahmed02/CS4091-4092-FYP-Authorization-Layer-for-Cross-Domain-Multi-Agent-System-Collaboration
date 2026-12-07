# Authorization Layer for Cross-Domain Multi-Agent-System (MAS) Collaboration

## **Course:** CS4091/CS4092 Final Year Project (FYP)

## **Type:** Research & Development (R&D)

## **Advisor:** Dr. Sobia Iftikhar

## **Team:** Zubair Ahmed (23K-0907), Arsh Omar Mufti (23K-0648), Huzaifa bin Kashif (23K-0645)

When agents of one organization call agents and tools of another, the receiving side needs a clear answer to one question: **who may do what?** This project is a capability-token authorization layer for that problem. Each agent carries a short-lived token signed by its home trust domain with **Ed25519 (EdDSA)**. The other domain checks the token locally, in seven ordered steps, with no central server in the path. A token can be cancelled before it expires, and every decision is written to an audit log.

The layer is measured against four proposal targets and against the readings of the base paper, Kim et al., [*Towards a Science of Scaling Agent Systems*](https://arxiv.org/abs/2512.08296) (arXiv:2512.08296v3). The full write-up is the research comparison report in [`report/main.pdf`](report/main.pdf).

## Key Features

- **Capability tokens (EdDSA JWT):** about 457 bytes, with claims `iss`, `sub` (team id), `aud`, `jti`, `iat`, `exp`, `role` and `permitted_actions`. The header `kid` is the issuing trust domain. Only EdDSA is accepted, so algorithm-confusion tokens are rejected.
- **Seven ordered checks that fail closed:** format, issuer key, signature, expiry, audience, scope, revocation. The first failure stops the request and returns a reason code. If the revocation store cannot answer, the request is denied.
- **Two trust domains from one codebase:** Domain A (port 9001) and Domain B (port 9002) run the same app, selected by `APP_ENV_FILE`. Each has its own PostgreSQL and Redis. Peers register each other's public key once.
- **Cross-domain revocation:** a signed notice is blocked locally at once and sent to the peers. A domain can revoke only tokens it issued.
- **Audit log:** one database row per decision, with the reason code.
- **Bounded blackboard with a gate:** agents post to one shared board that keeps at most $K$ answers. A gate rejects replayed and stale updates. This is benchmark-side code; the backend is unchanged.
- **Benchmark suite:** the proposal targets, the five designs of Kim et al., our blackboard, a real-model run and 100 attacks, all written to result files that the dashboard and the report read.
- **Dashboard:** React app with 8 pages for the live demo, tokens, audit log, benchmarks, research comparison, security and blackboard results.

## Architecture

### System overview: one request across two domains

```mermaid
flowchart LR
    AG[Agent]
    DA[Domain A<br/>signs token<br/>Ed25519]
    DB[Domain B<br/>seven ordered checks]
    RS[Resource]
    RF[Refused<br/>reason code]
    RV[(Redis<br/>revocations)]
    AU[(PostgreSQL<br/>audit log)]

    AG -- "1 ask" --> DA
    DA -- "2 signed token" --> AG
    AG -- "3 request and token" --> DB
    DB -- allowed --> RS
    DB -- "a check fails" --> RF
    DB -.-> RV
    DB -.-> AU
```

Domain B holds the public key of Domain A, so no central registry is in the path. The audit write is the largest throughput cost (see Results).

![System overview](report/figures/fig1_system_overview.png)

### The seven checks (Domain B)

```mermaid
flowchart TD
    T[Request and token] --> C1{1 format}
    C1 -->|ok| C2{2 issuer key known}
    C2 -->|ok| C3{3 EdDSA signature}
    C3 -->|ok| C4{4 not expired<br/>5 s clock skew}
    C4 -->|ok| C5{5 audience is this domain}
    C5 -->|ok| C6{6 action in permitted_actions}
    C6 -->|ok| C7{7 jti not revoked}
    C7 -->|ok| OK[Allowed]
    C1 -->|fail| X[Refused with reason code]
    C2 -->|fail| X
    C3 -->|fail| X
    C4 -->|fail| X
    C5 -->|fail| X
    C6 -->|fail| X
    C7 -->|fail| X
    C7 -->|store down| X
    OK --> L[(Audit row)]
    X --> L
```

Reason codes include `MALFORMED_TOKEN`, `INVALID_SIGNATURE` and `REVOCATION_CHECK_UNAVAILABLE`. Token life defaults to 900 s (maximum 3600 s).

### Cross-domain revocation

```mermaid
sequenceDiagram
    participant Admin
    participant A as Domain A (issuer)
    participant RA as Redis A
    participant B as Domain B (peer)
    participant RB as Redis B

    Admin->>A: POST /tokens/{jti}/revoke
    A->>RA: block jti, TTL = remaining life + 5 s
    A->>B: POST /revocations/sync (signed notice, valid 300 s, 3 s timeout)
    B->>B: verify notice with A's public key
    B->>RB: block jti
    Note over B: later request with this token fails at check 7
```

### Blackboard with a gate

```mermaid
flowchart LR
    N[Agents 1..n] --> TK[Token check<br/>seven checks]
    TK --> GT[Gate<br/>version and id]
    GT --> BD[Board<br/>at most K answers]
    TK -. fail .-> R1[Refused<br/>token reason code]
    GT -. fail .-> R2[Refused<br/>DUPLICATE or STALE]
    BD --> SZ[Size bound<br/>at most B bytes]
```

In the published designs every agent keeps the history of the others, so memory grows with the number of agents. Here the board keeps $K$ answers, so its size does not contain $n$.

![Blackboard against peer messaging](report/figures/fig2_blackboard.png)

### Benchmark path

```mermaid
flowchart LR
    TS[Tasks<br/>fixed seed] --> DS[Six designs<br/>five published, ours]
    DS --> MD[Model<br/>real calls, recorded]
    MD --> LG[(Call log)]
    DS --> LV[Domains A and B<br/>measured live]
    LG --> RF[(Result files<br/>CSV and JSON)]
    LV --> RF
    RF --> DB[Dashboard and report]
```

Nothing in the tables or graphs is typed by hand. [`report/build_report.py`](report/build_report.py) writes the LaTeX tables and plots from `benchmarks/results`.

![Benchmark path](report/figures/fig3_benchmark_path.png)

**Databases and storage**

| Store | What it holds | Location |
| :--- | :--- | :--- |
| PostgreSQL 17 (per domain) | Trust domains, teams, token issuances, revocation entries, audit events, benchmark runs | Docker volumes `pg_a_data`, `pg_b_data` (ports 5432, 5433) |
| Redis 7.4 (per domain) | Revocation entries, expire with the token | Docker volumes `redis_a_data`, `redis_b_data` (ports 6379, 6380) |
| PEM key files | Domain private and public keys | `backend/keys/` (git-ignored) |
| Benchmark results | CSV and JSON written by the benchmark runs | `benchmarks/results/` |
| Charts | PNG charts made from the results | `benchmarks/charts/` |
| Report figures | PNG copies of report Figures 1 to 6 | `report/figures/` |

## Formulas

GitHub renders these directly. Equation numbers are those of the report.

**Proposal targets** (Eq. 1 to 4). $n$ is the number of agents, $M(n)$ the resident memory of the verifying server, $t_{\mathrm{join}}$ the time of one join, $\rho_n$ the requests served per second with $n$ agents.

$$\max_n \left|\frac{M(n)-M(0)}{M(0)}\right|\times 100 \le 5 \qquad (1)$$

$$P_{95}(t_{\mathrm{join}}) < 100\ \mathrm{ms} \qquad (2)$$

$$V\% = \frac{t_{\mathrm{verify}}}{t_{\mathrm{request}}}\times 100 < 15 \qquad (3)$$

$$D = \max_{n>100}\frac{\rho_{100}-\rho_n}{\rho_{100}}\times 100 < 20 \qquad (4)$$

**Taken from the base paper** (Eq. 5 and 6, Kim et al.): coordination overhead and efficiency, with $S$ the success rate, $T$ the model calls and SAS the single agent.

$$O\% = \frac{T_{\mathrm{MAS}}-T_{\mathrm{SAS}}}{T_{\mathrm{SAS}}}\times 100 \qquad (5)$$

$$E_c = \frac{S}{T/T_{\mathrm{SAS}}} \qquad (6)$$

**New in this project** (Eq. 7 to 12):

$$O\%_{\mathrm{auth}} = \frac{T_{\mathrm{auth}}}{T_{\mathrm{llm}}}\times 100 \qquad (7)$$

$$T_{\mathrm{auth}} = t_{\mathrm{issue}} + t_{\mathrm{join}} + \sum_m t_{\mathrm{check}}(m) \qquad (8)$$

$$\mathrm{ASR} = \frac{a_{\mathrm{acc}}}{a_{\mathrm{att}}} \qquad (9)$$

$$B = G + 200 + K(42+4C) + 40\,W \qquad (10)$$

$$\mathrm{accept}(u,v) \iff v = v_t \ \wedge\ u \notin \mathcal{W}_t \qquad (11)$$

$$Y = \frac{S}{\tau}\times 10^{6} \qquad (12)$$

| Symbol | Meaning |
| :--- | :--- |
| $T_{\mathrm{llm}}$ | Recorded model time of the same task |
| $a_{\mathrm{acc}}$, $a_{\mathrm{att}}$ | Attacks accepted and attempted |
| $K$, $C$ | Answers kept on the board, characters kept per answer |
| $W$, $G$ | Update ids the gate remembers, fixed part of the bound |
| $u$, $v$, $v_t$, $\mathcal{W}_t$ | Update id, version it was made for, current version, last $W$ accepted ids |
| $\tau$ | Tokens used by a task |

Eq. 7 is an upper bound, because it adds the checks one after another while a real design runs many at once. $B$ does not contain $n$. With $K=3$, $C=400$, $W=16$ the bound is 5966 bytes against 1584 bytes used.

**Where each formula comes from.** Eq. 1 to 4 are the four targets of our proposal. Eq. 5 and 6 are copied from Kim et al. Eq. 7 and 8 reuse the form of Eq. 5 for authorization time. Eq. 9 to 12 are our own.

## Results

All figures are from `benchmarks/results` (one Windows machine, both domains, PostgreSQL and Redis on the same host, so network time is not included).

| Target | Limit | Measured | Verdict |
| :--- | :--- | :--- | :--- |
| Memory change, 10 to 500 agents | within 5% | 1.45% | Met |
| Join P95 at 20 joins per second | below 100 ms | 26.4 ms | Met |
| Verification share of a protected request | below 15% | 6.4% (0.63 of 9.85 ms) | Met |
| Throughput drop beyond 100 agents | below 20% | 59.0% with 1 worker, audit on | **Not met** |
| | | 33.9% with audit logging off | Not met |
| | | 40.8% with 4 workers | Not met |
| | | 7.4% with 8 workers | Met |

Requests per second at 500 agents are 110 (1 worker), 564 (audit off), 426 (4 workers) and 340 (8 workers). Failed requests at 500 agents are 0, 0, 49 and 6. Join P95 at 10, 25, 50, 100 and 200 joins per second is 21.1, 26.0, 43.3, 69.8 and 159 ms, so the 100 ms limit holds up to 100 joins per second.

![The four targets](report/figures/fig4_targets.png)

**Security.** 0 of 100 attacks from a compromised agent were accepted (5 kinds, 20 trials each: forged, out of scope, wrong audience, revoked, malformed). The layer costs 0.66 to 3.41% of task time ($O\%_{\mathrm{auth}}$, median, limit 15%). The gate stops replay and stale updates: 20 of 20 are accepted by the token layer alone and 0 of 20 with the gate. A replay older than the window $W=16$ is still accepted (20 of 20); this is a known limit.

![Attacks and authorization cost](report/figures/fig6_security.png)

**Comparison with the published designs.** The single agent is a reference. The real-model run used `openai/gpt-oss-20b` on 12 tasks.

![Published designs against the blackboard](report/figures/fig5_published_designs.png)

**Original benchmark charts** (made by `python -m app.benchmarks.run`):

| Memory against agents | Join latency |
| :---: | :---: |
| ![Memory scaling](benchmarks/charts/01_memory_scaling.png) | ![Join latency](benchmarks/charts/03_join_latency.png) |

| Verification overhead | Join rate sweep |
| :---: | :---: |
| ![Verification overhead](benchmarks/charts/04_verification_overhead.png) | ![Join rate sweep](benchmarks/charts/06_join_rate_sweep.png) |

![Throughput comparison across Domain B set-ups](benchmarks/charts/07_throughput_comparison.png)

Charts 02 (complexity overlay) and 05 (throughput) are in the same folder, and the audit-off set is in `benchmarks/charts/audit-off/`.

**Not done.** Table 6 and Table 7 of the report are a simulation (2000 tasks, a stand-in model, step accuracy 0.9, the paper settings, seed 20261125). No revocation propagation benchmark has been run. The numbers are from one machine and do not show behaviour over a real network.

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| Backend / API | Python 3.13, FastAPI, Uvicorn, Pydantic v2, SQLAlchemy 2 (async), Alembic |
| Tokens | PyJWT and `cryptography`, Ed25519 (EdDSA) only |
| Databases | PostgreSQL 17 (asyncpg), Redis 7.4 |
| Infrastructure | Docker Compose |
| Agents and models | CrewAI demo agents, Groq API (`openai/gpt-oss-20b`) for the real-model run |
| Dashboard | React, TypeScript, Vite, Tailwind CSS |
| Benchmarks and charts | `httpx`, `psutil`, `pandas`, `matplotlib` |
| Report | LaTeX (TikZ and pgfplots), generated from result files |
| Testing and lint | pytest, pytest-asyncio, ruff, mypy, ESLint |
| Base paper | Kim et al., arXiv:2512.08296v3 (260 configurations, five designs, six benchmarks) |

## Project Structure

```text
CS4091-4092-FYP-Authorization-Layer-for-Cross-Domain-Multi-Agent-System-Collaboration/
├── backend/
│   ├── app/
│   │   ├── agents/          # Demo agents and the scripted scenario
│   │   ├── api/v1/routers/  # trust, teams, tokens, verify, revocations, collab, audit, metrics, scenarios
│   │   ├── benchmarks/      # Target benchmarks, multi-worker run, charts
│   │   │   └── research/    # Five published designs, blackboard, attacks, real-model run
│   │   ├── core/            # Settings, EdDSA signing and verification, Redis client
│   │   ├── db/              # Session and Alembic migrations
│   │   ├── models/          # SQLAlchemy tables
│   │   ├── schemas/         # Pydantic models
│   │   ├── services/        # issuance, verification, revocation, sync, trust, audit
│   │   └── main.py          # App factory, one app for both domains
│   ├── tests/unit/          # pytest tests
│   ├── alembic.ini
│   ├── requirements.txt
│   └── ruff.toml
├── benchmarks/
│   ├── charts/              # PNG charts (audit-off/ holds the second set)
│   └── results/             # CSV and JSON written by the benchmarks (research/, workers-4/, workers-8/, audit-off/)
├── dashboard/               # React dashboard
├── report/
│   ├── main.tex             # Research comparison report (source)
│   ├── main.pdf             # Compiled report
│   ├── build_report.py      # Writes generated/*.tex from benchmarks/results
│   ├── generated/           # Tables and plots read by main.tex
│   └── figures/             # PNG copies of report Figures 1 to 6, used by this README
├── infra/docker/            # Per-domain .env files (git-ignored)
├── .env.example             # Template for the per-domain settings
├── docker-compose.yml       # PostgreSQL and Redis for both domains
└── LICENSE
```

## Prerequisites

| Tool | Notes |
| :--- | :--- |
| Git | To clone the repo |
| Python 3.13 | Version the project was built and tested with |
| Node.js 20 or newer | Includes npm, for the dashboard |
| Docker Desktop | Runs the four containers. Must be open before `docker compose` |
| Groq API key | Only for the real-model run (`run_llm`). Free, from console.groq.com |
| LaTeX (TeX Live or MiKTeX) | Only to rebuild `report/main.pdf` |

Commands below are for **Windows PowerShell**. On macOS or Linux, use `/` instead of `\` in paths.

## Setup

### 1. Clone the repository

```powershell
# Downloads the repo
git clone https://github.com/zahmed02/CS4091-4092-FYP-Authorization-Layer-for-Cross-Domain-Multi-Agent-System-Collaboration.git
cd CS4091-4092-FYP-Authorization-Layer-for-Cross-Domain-Multi-Agent-System-Collaboration
```

### 2. Start the databases (project root)

```powershell
# Starts PostgreSQL and Redis for both domains in the background
docker compose up -d
```

### 3. Install backend dependencies (inside `backend`)

```powershell
cd backend
# Updates pip itself
python -m pip install --upgrade pip
# Installs every Python package listed in requirements.txt
pip install -r requirements.txt
```

### 4. Create the signing keys (inside `backend`)

The `.pem` files are git-ignored, so a fresh clone has none. Create one Ed25519 pair for each domain. Skip this step if you already have them in `backend\keys`.

```powershell
# Writes keys\domain-a-private.pem, keys\domain-a-public.pem, and the same for domain-b
python -c "from pathlib import Path; from cryptography.hazmat.primitives import serialization as s; from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey as K; Path('keys').mkdir(exist_ok=True); [(Path(f'keys/{d}-private.pem').write_bytes((k:=K.generate()).private_bytes(s.Encoding.PEM, s.PrivateFormat.PKCS8, s.NoEncryption())), Path(f'keys/{d}-public.pem').write_bytes(k.public_key().public_bytes(s.Encoding.PEM, s.PublicFormat.SubjectPublicKeyInfo))) for d in ('domain-a','domain-b')]"
```

### 5. Create the two domain settings files

Copy `.env.example` twice into `infra\docker\domain-a.env` and `infra\docker\domain-b.env` (both git-ignored). Create them in a text editor. Do not create them with `Set-Content` in Windows PowerShell 5.1, which can add an invisible BOM.

| Setting | Domain A | Domain B |
| :--- | :--- | :--- |
| `TRUST_DOMAIN_ID` | `domain-a` | `domain-b` |
| `DATABASE_URL` | `postgresql+asyncpg://authlayer:changeme_a@localhost:5432/authlayer_domain_a` | `postgresql+asyncpg://authlayer:changeme_b@localhost:5433/authlayer_domain_b` |
| `REDIS_URL` | `redis://localhost:6379/0` | `redis://localhost:6380/0` |
| `JWT_ALGORITHM` | `EdDSA` | `EdDSA` |
| `JWT_PRIVATE_KEY_PATH` | `./keys/domain-a-private.pem` | `./keys/domain-b-private.pem` |
| `JWT_PUBLIC_KEY_PATH` | `./keys/domain-a-public.pem` | `./keys/domain-b-public.pem` |
| `ADMIN_API_KEY` | your own secret | a different secret |
| `PEER_ENDPOINTS` | `domain-b=http://127.0.0.1:9002` | `domain-a=http://127.0.0.1:9001` |
| `APP_PORT` | `9001` | `9002` |

The hostnames differ from `.env.example` because the backends run on your machine and reach the containers through `localhost`. Passwords must match `docker-compose.yml`. Other settings and their defaults are in [`backend/app/core/config.py`](backend/app/core/config.py): token life 900 s, maximum 3600 s, clock skew 5 s, peer timeout 3 s, notice validity 300 s, `AUDIT_VERIFICATIONS` true.

### 6. Create the tables (inside `backend`)

```powershell
# Domain A: points the migration at domain-a settings, then creates the tables
$env:APP_ENV_FILE = "..\infra\docker\domain-a.env"
alembic upgrade head
# Domain B: same, with domain-b settings
$env:APP_ENV_FILE = "..\infra\docker\domain-b.env"
alembic upgrade head
```

### 7. Install dashboard dependencies (inside `dashboard`)

```powershell
cd ..\dashboard
# Installs everything listed in package.json
npm install
```

Create `dashboard\.env.local` with the two admin keys. The Vite dev server adds them as the `X-Admin-Key` header, so they are never shipped in the browser bundle:

```env
ADMIN_KEY_A=the_admin_key_of_domain_a
ADMIN_KEY_B=the_admin_key_of_domain_b
```

### 8. Register the domains with each other (once)

Each domain must hold the other's public key. Use the interactive API docs of each domain (`/docs`, with the `X-Admin-Key` header) and call `POST /api/v1/trust-domains` on Domain A with the body `{"name": "domain-b", "public_key": "<PEM text of Domain B>"}`, and the reverse on Domain B with `domain-a`. The PEM text is the content of the public key file, and `GET /api/v1/trust-domains/self` also returns it.

## Run the project

Open **3 PowerShell windows** (Docker Desktop must be running):

| Window | Folder | Command | What it does |
| :--- | :--- | :--- | :--- |
| 1 | `backend` | `$env:APP_ENV_FILE = "..\infra\docker\domain-a.env"; uvicorn app.main:app --port 9001` | Domain A |
| 2 | `backend` | `$env:APP_ENV_FILE = "..\infra\docker\domain-b.env"; uvicorn app.main:app --port 9002` | Domain B |
| 3 | `dashboard` | `npm run dev` | Dashboard |

Then open the address that `npm run dev` prints (Vite default: **http://localhost:5173**).

| Port | Service |
| :--- | :--- |
| 5173 | Dashboard (Vite default) |
| 9001 | Domain A API (docs at `/docs`) |
| 9002 | Domain B API (docs at `/docs`) |
| 5432, 5433 | PostgreSQL of Domain A, Domain B |
| 6379, 6380 | Redis of Domain A, Domain B |

```powershell
# Stop: press Ctrl+C in each window, then (from the project root):
docker compose stop     # stops the containers, keeps data
docker compose down     # removes the containers, data volumes stay
```

## Frontend Pages

The dashboard has these pages (routes from `dashboard/src/App.tsx`):

| Route | Purpose |
| :--- | :--- |
| `/` | Overview of both domains |
| `/collaboration` | Live demo: agents of one domain join and act on the other |
| `/tokens` | Issue, list and revoke tokens |
| `/audit` | Audit log with reason codes |
| `/benchmarks` | The four proposal targets and the Domain B set-ups |
| `/research` | Five published designs against the blackboard, with the formulas |
| `/security` | Attack results and authorization cost |
| `/blackboard` | Gate and size-bound results |

## API Endpoints

All paths start with `/api/v1`. Endpoints marked admin need the `X-Admin-Key` header.

| Method | Path | Purpose |
| :--- | :--- | :--- |
| GET | `/trust-domains/self` | Identity and public key of this domain |
| GET, POST | `/trust-domains` | List peers, register a peer (admin) |
| GET, POST | `/teams` | List and create teams (admin) |
| POST | `/tokens/issue` | Issue a token (admin) |
| GET | `/tokens` | List issued tokens (admin) |
| POST | `/tokens/{jti}/revoke` | Revoke and notify peers (admin) |
| POST | `/verify` | Run the seven checks |
| POST | `/revocations/sync` | Receive a signed revocation notice from a peer |
| POST | `/revocations/resync` | Pull missed notices (admin) |
| POST | `/collab/join`, `/collab/contribute` | Join a task and contribute with a token |
| GET | `/collab/{task_id}/contributions` | Read contributions (admin) |
| GET | `/audit-events` | Audit log (admin) |
| GET | `/metrics/process` | Process memory, used by the benchmarks |
| GET, POST | `/scenarios/config`, `/scenarios/run`, `/scenarios/runs`, `/scenarios/runs/{id}` | Scripted demo scenario (admin) |
| GET | `/demo/protected` | A resource that needs a valid token |

## Benchmarks (inside `backend`, both domains running)

```powershell
# Full run: agent counts 10, 50, 100, 250, 500, three repeats. Writes benchmarks\results and benchmarks\charts
python -m app.benchmarks.run
# Quick dry run: 10, 50, 100 agents, one repeat
python -m app.benchmarks.run --quick
# Redraw the charts from existing results
python -m app.benchmarks.run --charts-only
# Same run for the audit-off set-up (start Domain B with AUDIT_VERIFICATIONS=false), results in a sub folder
python -m app.benchmarks.run --tag audit-off
# Throughput with N server workers, with the join rate sweep
python -m app.benchmarks.multiworker --workers 4 --join-sweep
# Compare the set-ups
python -m app.benchmarks.multiworker --compare
```

Research comparison (writes into `benchmarks\results\research`, which the dashboard reads):

```powershell
# Real Groq calls for the five published designs (needs GROQ_API_KEY). Add --mock for a free dry run
python -m app.benchmarks.research.run_llm --tasks 30
# Blackboard on the same tasks and call log
python -m app.benchmarks.research.run_blackboard --tasks 12 --difficulty 1
# Layer cost under each design, from the recorded run
python -m app.benchmarks.research.secured
# Replay and stale attacks against the gate (needs both domains running)
python -m app.benchmarks.research.blackboard_attacks --trials 20
# Merge everything for the Research page
python -m app.benchmarks.research.compare
```

| Output | Where |
| :--- | :--- |
| Target results | `benchmarks\results\summary.json` and CSV files |
| Charts | `benchmarks\charts\` |
| Research results | `benchmarks\results\research\*.json` |

## Rebuild the report (project root)

```powershell
# 1. Writes report\generated\*.tex from benchmarks\results (no value is typed by hand)
python report\build_report.py
# 2. Compiles the PDF (run twice so the references resolve)
cd report
pdflatex main.tex
pdflatex main.tex
cd ..
```

The PNG files in `report\figures\` are copies of Figures 1 to 6 for this README. They are not rebuilt by `build_report.py`. If a figure changes in the report, export it again and replace the file.

## Testing

```powershell
# Inside backend: unit tests for the agents, the five designs, the blackboard and the layer cost
pytest -q

# Inside backend: lint and type check
ruff check .
mypy app

# Inside dashboard: type check, lint and build
npm run lint
npm run build
```

## Troubleshooting

- **Dashboard pages show 401:** `dashboard\.env.local` is missing or has the wrong `ADMIN_KEY_A` or `ADMIN_KEY_B`. Restart `npm run dev` after editing it.
- **"Both backends must be running (ports 9001 and 9002)":** start both domains before any benchmark or scenario.
- **Every request is refused with an issuer key error:** the domains were not registered with each other (Setup step 8).
- **`REVOCATION_CHECK_UNAVAILABLE`:** Redis is not reachable. The layer fails closed by design. Check `docker compose ps`.
- **Database connection refused:** Docker Desktop is not running, or the containers are still starting.
- **Port already in use:** find the process with `netstat -ano | findstr :9001`, or start a domain on another port and set `DOMAIN_A_PORT` or `DOMAIN_B_PORT` in `dashboard\.env.local`.
- **Results differ from the table above:** the benchmarks depend on the machine. Compare the shape, not the exact milliseconds.

## Limitations

- The throughput target is **not met** with one worker and audit logging on (59.0% drop). It is met only with 8 workers (7.4%).
- All numbers come from one machine with both domains on the same host, so network time is not included.
- Table 6 and Table 7 of the report are a simulation, not a re-run of the base paper's real models.
- No revocation propagation benchmark has been run.
- The gate does not stop a replay older than its window $W=16$.
- The single agent (SAS) is a reference. The comparison with the base paper does not claim better task success.
- The blackboard and its gate are benchmark-side code and are not part of the backend.
- The admin key header is a stand-in for real team manager authentication.
- Research prototype, not for production use.
