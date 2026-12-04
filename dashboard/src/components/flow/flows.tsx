import { Bot, Cpu, Database, FileJson, Filter, Gauge, KeyRound, Layers, ListChecks, Network, Route, Ruler, ScrollText, Send, Server, ShieldCheck, ShieldX, TriangleAlert, UserX } from 'lucide-react'
import { FlowDiagram } from './FlowDiagram'
import type { FlowEdge, FlowNode, FlowStep } from './FlowDiagram'

const A = '#38bdf8'
const B = '#a78bfa'
const OK = '#34d399'
const BAD = '#fb7185'
const WARN = '#fbbf24'
const ORG = '#fb923c'
const TEAL = '#2dd4bf'

const node = (id: string, x: number, y: number, w: number, title: string, sub: string, icon: FlowNode['icon'], color: string, info: string, dashed = false, h = 66): FlowNode => ({ id, x, y, w, h, title, sub, icon, color, info, dashed })
const edge = (id: string, points: [number, number][], color: string, label?: string, lx = 0, ly = 0, dashed = false, anchor: 'start' | 'middle' | 'end' = 'middle'): FlowEdge => ({ id, points, color, dashed, label: label ? { text: label, x: lx, y: ly, anchor } : undefined })

/* ---------- one authorized request ---------- */
const authNodes = [
  node('agent', 30, 170, 180, 'Agent', 'Wants to act in Domain B', Bot, TEAL, 'An agent that belongs to Domain A. It holds no standing permission: it must carry a signed token for every action it takes in another domain.'),
  node('domA', 300, 40, 210, 'Domain A', 'Signs the token (Ed25519)', KeyRound, A, 'The home domain of the agent. It issues a short-lived capability token that names the agent, the audience domain, the allowed scopes and the expiry, and signs it with its private key.'),
  node('domB', 300, 170, 210, 'Domain B', 'Seven ordered checks', ShieldCheck, B, 'The domain that owns the resource. It already holds the public key of Domain A, so it needs no central registry. It checks: format, issuer key, signature, expiry, audience, scope, revocation.'),
  node('refused', 580, 40, 200, 'Refused', 'Reason code returned', ShieldX, BAD, 'The first failing check stops the request. The reply carries a reason code such as INVALID_SIGNATURE or TOKEN_REVOKED, so the refusal can be audited.'),
  node('revoke', 580, 300, 200, 'Revocation store', 'Redis, fails closed', Database, ORG, 'A signed revocation notice is stored here, so a token can be cancelled before it expires. If the store is down the request is denied (fail closed).', true),
  node('resource', 810, 170, 160, 'Resource', 'The action runs', Server, OK, 'The protected action. It runs only after all seven checks pass.'),
  node('audit', 810, 300, 160, 'Audit log', 'One row per check', ScrollText, WARN, 'PostgreSQL. Every verification writes a row. This write is the main throughput cost: with it off, one worker serves about five times more requests at 500 agents.', true),
]
const authEdges = [
  edge('e1', [[70, 170], [70, 73], [300, 73]], TEAL, 'ask for a token', 185, 64),
  edge('e2', [[400, 106], [400, 138], [170, 138], [170, 170]], A, 'signed token', 290, 130),
  edge('e3', [[210, 203], [300, 203]], TEAL, 'with token', 255, 192),
  edge('e4', [[510, 185], [545, 185], [545, 73], [580, 73]], BAD, 'a check fails', 650, 140, false, 'middle'),
  edge('e5', [[400, 236], [400, 333], [580, 333]], ORG, 'is it revoked?', 490, 325),
  edge('e6', [[510, 215], [810, 215]], OK, 'all seven pass', 660, 207),
  edge('e7', [[470, 236], [470, 272], [790, 272], [790, 333], [810, 333]], WARN, 'one row per check', 640, 264),
]
const authSteps: FlowStep[] = [
  { title: 'Agent asks Domain A for a token', nodes: ['agent', 'domA'], edges: ['e1'], text: 'The agent asks its home domain for a token for one audience and a list of scopes.' },
  { title: 'Domain A signs and returns it', nodes: ['domA', 'agent'], edges: ['e2'], text: 'Domain A signs the token with Ed25519 and returns it. The token is about 457 bytes.' },
  { title: 'Agent sends request and token to Domain B', nodes: ['agent', 'domB'], edges: ['e3'], text: 'The agent calls Domain B with the token. Domain B never calls Domain A during the check, so there is no central server in the path.' },
  { title: 'Seven ordered checks', nodes: ['domB'], edges: [], text: 'Format, issuer key, signature, expiry, audience, scope, revocation. The first failure ends the request. The time of these checks is the verification share V%.' },
  { title: 'Revocation lookup', nodes: ['domB', 'revoke'], edges: ['e5'], text: 'The last check asks the revocation store. If the store cannot answer, the request is denied.' },
  { title: 'Refused with a reason code', nodes: ['domB', 'refused'], edges: ['e4'], text: 'A failed check returns its reason code. None of the 100 attacks in the security run got past this point.' },
  { title: 'Allowed: the action runs', nodes: ['domB', 'resource'], edges: ['e6'], text: 'All seven checks passed, so the action runs.' },
  { title: 'Audit row written', nodes: ['domB', 'audit'], edges: ['e7'], text: 'The verification is recorded. This is the part that can be switched off to see its cost.' },
]
export function AuthFlow({ color }: { color?: string }) {
  return <FlowDiagram title="One authorized request" subtitle="Cross-domain path: Domain A issues, Domain B verifies. Moving dashes show which part is active." icon={<Route size={16} />} size={[1000, 400]} nodes={authNodes} edges={authEdges} steps={authSteps} color={color} />
}

/* ---------- peer messaging against the bounded board ---------- */
const boardNodes = [
  node('pa1', 50, 70, 190, 'Agent 1', 'Keeps the full history', Bot, '#94a3cc', 'In the published designs every agent keeps what the others said. Memory grows with the number of agents, from O(nk) to O((r+p)nk) in Table 2 of Kim et al.'),
  node('pa2', 400, 70, 190, 'Agent 2', 'Keeps the full history', Bot, '#94a3cc', 'Another agent of the same design. Nobody checks who may speak.'),
  node('pa3', 750, 70, 200, 'Delivered', 'Every message, no check', Send, BAD, 'No authorization step exists, so every message is delivered. Their attack acceptance is 100 percent by design, not by measurement.'),
  node('ag', 40, 300, 180, 'Agents 1 to n', 'Any number of agents', Bot, TEAL, 'Agents post structured updates to the board instead of messaging each other. The number of agents does not enter the size bound.'),
  node('tok', 280, 300, 190, 'Token check', 'Seven ordered checks', ShieldCheck, B, 'The same seven checks as in the cross-domain path. A forged, expired or out-of-scope post is refused here.'),
  node('gate', 530, 300, 190, 'Gate', 'Version and duplicate test', Filter, ORG, 'Accepts an update only if it is for the current version and its id is not among the last W ids. This stops replay and stale updates, which a valid token alone does not.'),
  node('board', 780, 300, 190, 'Board', 'At most K answers', Layers, OK, 'The shared state. It keeps at most K answers of C characters and the last W update ids, so it cannot grow past B bytes.'),
  node('rej1', 280, 400, 190, 'Refused', 'Token reason code', ShieldX, BAD, 'Refused with the reason code of the failing check.', true, 56),
  node('rej2', 530, 400, 190, 'Refused', 'Duplicate or stale', ShieldX, BAD, 'Refused by the gate with DUPLICATE or STALE_VERSION. 0 of 40 replayed or stale updates were accepted with the gate; 40 of 40 were accepted by the token layer alone.', true, 56),
  node('bound', 780, 400, 190, 'Size bound', 'At most B bytes', Ruler, OK, 'B = G + 200 + K(42 + 4C) + 40W. It does not contain n, so it holds for any number of agents.', true, 56),
]
const boardEdges = [
  edge('p1', [[240, 103], [400, 103]], '#94a3cc', 'message', 320, 94),
  edge('p2', [[590, 103], [750, 103]], BAD, 'delivered as is', 670, 94),
  edge('b1', [[220, 333], [280, 333]], TEAL),
  edge('b2', [[470, 333], [530, 333]], B),
  edge('b3', [[720, 333], [780, 333]], OK),
  edge('b4', [[375, 366], [375, 400]], BAD),
  edge('b5', [[625, 366], [625, 400]], BAD),
  edge('b6', [[875, 366], [875, 400]], OK),
]
const boardSteps: FlowStep[] = [
  { title: 'Published designs: agents message each other', nodes: ['pa1', 'pa2'], edges: ['p1'], text: 'Kim et al. compare five designs in which agents talk directly and each keeps the history. They model honest mistakes only.' },
  { title: 'Every message is delivered', nodes: ['pa2', 'pa3'], edges: ['p2'], text: 'There is no step that decides who may speak, so an attacker is delivered as well as an honest agent.' },
  { title: 'This project: agents post to a board', nodes: ['ag'], edges: [], text: 'Agents do not message each other. They post structured updates to one shared board.' },
  { title: 'Token check', nodes: ['ag', 'tok'], edges: ['b1'], text: 'Every post carries a token and passes the seven checks first.' },
  { title: 'Gate: version and duplicate test', nodes: ['tok', 'gate'], edges: ['b2'], text: 'A valid token is not enough: a replayed or stale update still carries a valid token. The gate refuses it.' },
  { title: 'Board keeps a bounded state', nodes: ['gate', 'board'], edges: ['b3'], text: 'Only fresh updates reach the board, and it keeps at most K answers.' },
  { title: 'The size is bounded by B', nodes: ['board', 'bound'], edges: ['b6'], text: 'The bound B contains K, C, W and a fixed part G. It does not contain the number of agents.' },
  { title: 'Refusals carry a reason', nodes: ['rej1', 'rej2'], edges: ['b4', 'b5'], text: 'The token layer refuses with its reason codes. The gate refuses with DUPLICATE or STALE_VERSION.' },
]
export function BoardFlow({ color }: { color?: string }) {
  return (
    <FlowDiagram
      title="Peer messaging against the bounded board"
      subtitle="Top: the published designs. Bottom: this project, a token check and a gate in front of a size-bounded board."
      icon={<Layers size={16} />}
      size={[1000, 480]}
      nodes={boardNodes}
      edges={boardEdges}
      groups={[
        { x: 20, y: 20, w: 960, h: 170, label: 'Published designs (Kim et al.): peer messages, no check', color: '#94a3cc' },
        { x: 20, y: 240, w: 960, h: 230, label: 'This project: token check and gate in front of a bounded board', color: B },
      ]}
      steps={boardSteps}
      color={color}
    />
  )
}

/* ---------- attacks ---------- */
const attackNodes = [
  node('rogue', 30, 150, 200, 'Compromised agent', 'Five kinds of attack', UserX, BAD, 'One agent inside a design is controlled by an attacker. It forges a token, asks for a scope it does not have, uses a token meant for another domain, uses a revoked token, or sends garbage.'),
  node('checks', 310, 150, 200, 'Token layer', 'Seven ordered checks', ShieldCheck, B, 'The real Domain B. Each attack is sent 20 times.'),
  node('refused', 580, 40, 230, 'Refused', 'Five reason codes', ShieldX, BAD, 'Reason codes: INVALID_SIGNATURE, INSUFFICIENT_SCOPE, AUDIENCE_MISMATCH, TOKEN_REVOKED, MALFORMED_TOKEN.'),
  node('gate', 580, 150, 200, 'Gate', 'Version and duplicate test', Filter, ORG, 'A replayed message carries a valid token, so it passes the token layer. The gate tests the version and the update id.'),
  node('board', 840, 150, 140, 'Board', 'Fresh updates only', Layers, OK, 'Only fresh updates are accepted.'),
  node('stop', 560, 270, 200, 'Stopped by the gate', 'Duplicate or stale', ShieldX, BAD, 'Replay and stale updates: 0 of 40 accepted with the gate.', true),
  node('limit', 820, 270, 160, 'Known limit', 'Replay beyond window W', TriangleAlert, WARN, 'The gate remembers only the last W update ids. A replay older than that gets through. A per-token counter would close it; this is a target for FYP-2.', true),
]
const attackEdges = [
  edge('a1', [[230, 183], [310, 183]], BAD),
  edge('a2', [[410, 150], [410, 73], [580, 73]], BAD, 'a check fails', 495, 64),
  edge('a3', [[510, 183], [580, 183]], B),
  edge('a4', [[650, 216], [650, 270]], BAD, 'replay or stale', 735, 245, false, 'end'),
  edge('a5', [[780, 183], [840, 183]], OK),
  edge('a6', [[800, 216], [800, 249], [900, 249], [900, 270]], WARN, '', 0, 0, true),
]
const attackSteps: FlowStep[] = [
  { title: 'A compromised agent attacks', nodes: ['rogue'], edges: ['a1'], text: 'Five kinds of attack, each sent 20 times against the real Domain B.' },
  { title: 'The token layer checks', nodes: ['checks'], edges: [], text: 'The seven ordered checks run on every message.' },
  { title: 'Five kinds are refused', nodes: ['checks', 'refused'], edges: ['a2'], text: '0 of 100 attacks were accepted. No honest action was refused.' },
  { title: 'A replay carries a valid token', nodes: ['checks', 'gate'], edges: ['a3'], text: 'An old message sent again is signed and unexpired, so the token layer lets it through.' },
  { title: 'The gate stops replay and stale updates', nodes: ['gate', 'stop'], edges: ['a4'], text: '0 of 40 accepted with the gate, against 40 of 40 with the token alone.' },
  { title: 'Fresh updates reach the board', nodes: ['gate', 'board'], edges: ['a5'], text: 'An honest, fresh update passes both layers.' },
  { title: 'Known limit of the window', nodes: ['gate', 'limit'], edges: ['a6'], text: 'A replay older than the last W updates still gets through. It is reported in the supplementary report and set as a target for FYP-2.' },
]
export function AttackFlow({ color }: { color?: string }) {
  return <FlowDiagram title="Where each attack is stopped" subtitle="A compromised agent against the token layer and the gate." icon={<ShieldX size={16} />} size={[1000, 360]} nodes={attackNodes} edges={attackEdges} steps={attackSteps} color={color} />
}

/* ---------- the benchmark path ---------- */
const harnessNodes = [
  node('tasks', 30, 150, 180, 'Tasks', 'Fixed seed', ListChecks, TEAL, 'The same tasks for every design, generated from one recorded seed.'),
  node('designs', 260, 150, 200, 'Six designs', 'Five published and ours', Network, A, 'The five designs of Kim et al. run as code, and the blackboard.'),
  node('model', 520, 40, 190, 'Model', 'Real calls, recorded', Cpu, B, 'A real model answers. Calls and tokens are counted from the API.'),
  node('log', 520, 150, 190, 'Call log', 'Recorded, then replayed', FileJson, WARN, 'The calls are saved, so the authorization layer can be measured on the same tasks without paying for the model again.', true),
  node('domains', 520, 260, 190, 'Domains A and B', 'Measured live', ShieldCheck, ORG, 'The real backend: tokens are issued, joined and checked live, and the time is measured.'),
  node('results', 770, 150, 200, 'Result files', 'benchmarks/results', Database, OK, 'CSV and JSON files. Nothing on the dashboard is typed in by hand.'),
  node('dash', 770, 260, 200, 'Dashboard', 'Reads the files', Gauge, TEAL, 'This page.'),
]
const harnessEdges = [
  edge('h1', [[210, 183], [260, 183]], TEAL),
  edge('h2', [[460, 165], [490, 165], [490, 73], [520, 73]], B),
  edge('h3', [[460, 183], [520, 183]], WARN),
  edge('h4', [[460, 200], [495, 200], [495, 293], [520, 293]], ORG),
  edge('h5', [[710, 183], [770, 183]], OK),
  edge('h6', [[710, 293], [740, 293], [740, 200], [770, 200]], OK),
  edge('h7', [[870, 216], [870, 260]], TEAL),
]
const harnessSteps: FlowStep[] = [
  { title: 'The same tasks go to every design', nodes: ['tasks', 'designs'], edges: ['h1'], text: 'Same tasks, same seed, same model.' },
  { title: 'The designs call a real model', nodes: ['designs', 'model'], edges: ['h2'], text: 'Calls and tokens come from the model API.' },
  { title: 'The calls are recorded', nodes: ['designs', 'log'], edges: ['h3'], text: 'The log lets the run be replayed.' },
  { title: 'Authorization is measured live', nodes: ['designs', 'domains'], edges: ['h4'], text: 'Each design joins and sends its messages through the real backend, and the time is measured.' },
  { title: 'Results are written to files', nodes: ['log', 'domains', 'results'], edges: ['h5', 'h6'], text: 'One result file per measure.' },
  { title: 'The dashboard reads the files', nodes: ['results', 'dash'], edges: ['h7'], text: 'Every number on the pages is read from these files.' },
]
export function HarnessFlow({ color }: { color?: string }) {
  return <FlowDiagram title="How a benchmark run works" subtitle="From the tasks to the dashboard. Every number is read from the result files." icon={<Network size={16} />} size={[1000, 360]} nodes={harnessNodes} edges={harnessEdges} steps={harnessSteps} color={color} />
}
