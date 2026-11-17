import { DOMAIN_KEYS } from '../api/client'
import { KeyRound, LayoutDashboard, Network, ScrollText } from 'lucide-react'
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
    summary: `State of the ${DOMAIN_KEYS.length} trust domains and the links between them`,
    icon: LayoutDashboard,
    color: 'var(--color-overview)',
  },
  {
    path: '/collaboration',
    label: 'Collaboration',
    summary: 'Agents from different domains working on one task',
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
    summary: `Every decision the ${DOMAIN_KEYS.length} domains recorded`,
    icon: ScrollText,
    color: 'var(--color-audit)',
  },
]
