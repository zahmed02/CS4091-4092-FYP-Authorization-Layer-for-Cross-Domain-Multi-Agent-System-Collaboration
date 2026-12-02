import { ShieldCheck } from 'lucide-react'
import { cn } from '../../lib/cn'
import { BBA } from '../../lib/researchData'
import { Panel } from '../../ui/Panel'

/** Replay and stale-update attacks, with the token layer alone and with the blackboard gate. */
export function BlackboardAttacks() {
  const att = BBA
  if (!att)
    return (
      <Panel title="Replay and stale updates" icon={<ShieldCheck size={16} />}>
        <p className="mb-3 text-sm text-dim">Needs both backends running. From the backend folder:</p>
        <code className="block rounded-lg border border-line bg-raised px-3 py-2 font-mono text-sm">python -m app.benchmarks.research.blackboard_attacks</code>
      </Panel>
    )
  return (
    <Panel title="Replay and stale updates" icon={<ShieldCheck size={16} />}>
      <div className="space-y-3 text-sm leading-relaxed text-dim">
        <p>
          A valid token is not enough to stop an agent that sends an old message again, or a message made for an earlier state. Each case was sent {att.trials} times. <span className="font-mono text-xs text-faint">{att.formula}</span>
        </p>
        <p className="text-xs text-faint">{att.note}</p>
      </div>
      <div className="mt-5 overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="bg-raised text-left text-xs text-dim">
              <th className="px-4 py-3 font-semibold">Case</th>
              <th className="px-3 py-3 font-semibold">Token layer alone (real Domain B)</th>
              <th className="px-3 py-3 font-semibold text-accent">Token layer + gate</th>
              <th className="px-3 py-3 font-semibold">Gate reason</th>
            </tr>
          </thead>
          <tbody>
            {att.attacks.map((x) => {
              const bad = !x.legit && x.accepted_with_gate > 0
              const stopped = !x.legit && x.accepted_with_gate === 0
              return (
                <tr key={x.kind} className={cn('border-t border-line align-top', bad ? 'bg-bad/[0.06]' : 'bg-ok/[0.04]')}>
                  <td className="px-4 py-2.5">
                    <p className="font-semibold">{x.kind.replace(/_/g, ' ')}</p>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-faint">{x.what}</p>
                  </td>
                  <td className={cn('px-3 py-2.5 font-mono text-[13px] tabular-nums', !x.legit && x.accepted_layer_alone > 0 ? 'text-bad' : 'text-ok')}>
                    {x.accepted_layer_alone} of {x.attempts} accepted
                  </td>
                  <td className={cn('px-3 py-2.5 font-mono text-[13px] font-semibold tabular-nums', bad ? 'text-bad' : 'text-ok')}>
                    {x.accepted_with_gate} of {x.attempts} accepted {bad ? '(got through)' : stopped ? '(stopped)' : ''}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[12px]">{x.reasons.join(', ')}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
