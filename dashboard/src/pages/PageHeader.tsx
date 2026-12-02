import { motion } from 'framer-motion'
import type { LucideIcon } from 'lucide-react'
import { Panel } from '../ui/Panel'
import { TerminalSquare } from 'lucide-react'

export function PageHeader({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      <h1 className="flex items-center gap-2 text-2xl font-extrabold">
        <Icon className="text-accent" /> {title}
      </h1>
      <p className="mt-1 max-w-3xl text-sm text-dim">{text}</p>
    </motion.div>
  )
}

export function MockNote({ mock }: { mock: boolean }) {
  if (!mock) return null
  return <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">Some numbers on this page come from a fake-model dry run. Do not use them in the report.</p>
}

export function NoData({ what, command }: { what: string; command: string }) {
  return (
    <Panel title={`No ${what} yet`} icon={<TerminalSquare size={16} />}>
      <p className="mb-3 text-sm text-dim">Run this once from the backend folder. This page reads the file it writes to the benchmarks/results/research folder.</p>
      <code className="block rounded-lg border border-line bg-raised px-3 py-2 font-mono text-sm">{command}</code>
    </Panel>
  )
}
