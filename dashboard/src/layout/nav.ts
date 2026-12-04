import { FlaskConical, Gauge, KeyRound, Layers, LayoutDashboard, Network, ScrollText, ShieldAlert } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavItem {
  path: string
  label: string
  summary: string
  icon: LucideIcon
  color: string
}

export const NAV: NavItem[] = [
  {
    path: '/',
    label: 'Overview',
    summary: 'State of both trust domains and their link',
    icon: LayoutDashboard,
    color: 'var(--color-overview)',
  },
  {
    path: '/collaboration',
    label: 'Collaboration',
    summary: 'Agents from two domains working on one task',
    icon: Network,
    color: 'var(--color-collab)',
  },
  {
    path: '/tokens',
    label: 'Tokens & Trust',
    summary: 'Issue, revoke and verify tokens; keys and sync',
    icon: KeyRound,
    color: 'var(--color-tokens)',
  },
  {
    path: '/audit',
    label: 'Audit',
    summary: 'Every decision both domains recorded',
    icon: ScrollText,
    color: 'var(--color-audit)',
  },
  {
    path: '/benchmarks',
    label: 'Benchmarks',
    summary: 'Measured results against the proposal targets',
    icon: Gauge,
    color: 'var(--color-bench)',
  },
  {
    path: '/research',
    label: 'Research',
    summary: 'Where this project beats Kim et al., with the part of the paper each result answers',
    icon: FlaskConical,
    color: 'var(--color-research)',
  },
  {
    path: '/security',
    label: 'Security',
    summary: 'What the layer adds to a task and which attacks it stops',
    icon: ShieldAlert,
    color: 'var(--color-security)',
  },
  {
    path: '/blackboard',
    label: 'Blackboard',
    summary: 'A bounded shared board with a gate, against the four multi-agent designs',
    icon: Layers,
    color: 'var(--color-blackboard)',
  },
]
