import { create } from 'zustand'
import { api, describeError, RUNNER } from '../api/client'
import { isLiveOpen } from '../live/store'
import type { LiveMessage, LiveRunState } from '../live/types'
import type { Pace, RunStatus, RunSummary, ScenarioEvent, ScenarioName, ScenarioRun } from '../api/types'

type UiStatus = 'idle' | 'starting' | RunStatus

interface ReplayState {
  runId: string
  speed: number
  playing: boolean
  duration: number
  position: number
}

interface ScenarioState {
  scenario: ScenarioName
  revokeAfter: number
  /** swarm only: how many agents take part */
  agents: number
  topic: string
  pace: Pace
  runId: string | null
  startedAt: number | null
  status: UiStatus
  exitCode: number | null
  error: string | null
  events: ScenarioEvent[]
  waiting: string | null
  replay: ReplayState | null
  setScenario: (s: ScenarioName) => void
  setRevokeAfter: (n: number) => void
  setAgents: (n: number) => void
  setTopic: (t: string) => void
  setPace: (p: Pace) => Promise<void>
  start: () => Promise<void>
  next: () => Promise<void>
  revoke: (role: string) => Promise<void>
  reset: () => void
  playReplay: (runId: string) => Promise<void>
  setReplaySpeed: (speed: number) => void
  toggleReplay: () => void
  /** On (re)connect with nothing on screen, pick up a run already in progress. */
  adoptActive: () => Promise<void>
  /** Fetch any events this view has not seen yet (after a reconnect or a gap). */
  syncRun: () => Promise<void>
  /** Apply a scenario message pushed over the live socket. */
  applyLive: (msg: LiveMessage) => void
}

let generation = 0
let replayTimer: ReturnType<typeof setInterval> | null = null
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const lastSeq = (events: ScenarioEvent[]) => (events.length ? events[events.length - 1].seq : -1)
let syncing: Promise<void> | null = null

// Pushed run events are applied in small batches: a 100-agent swarm emits
// several hundred in a few seconds, and one store update per event would
// re-render the page for each of them.
const FLUSH_MS = 100
let inbox: { ev: ScenarioEvent; state: LiveRunState }[] = []
let inboxTimer: ReturnType<typeof setTimeout> | null = null

function stateFields(st: LiveRunState) {
  return { status: st.status, exitCode: st.exit_code, error: st.error, waiting: st.waiting, pace: st.mode }
}

/**
 * Follows a live run until it ends. With the socket open, events arrive by
 * push and this loop only waits; while the socket is down it polls, so a run
 * never stalls on screen because of a dropped connection.
 */
async function follow(gen: number, get: () => ScenarioState) {
  while (gen === generation && get().status === 'running' && !get().replay) {
    if (!isLiveOpen(RUNNER)) await get().syncRun()
    await sleep(isLiveOpen(RUNNER) ? 1000 : 300)
  }
}

function stopTimer() {
  if (replayTimer) clearInterval(replayTimer)
  replayTimer = null
}

// The run lives in this store, not in the page, so navigating away does not stop it.
export const useScenario = create<ScenarioState>((set, get) => ({
  scenario: 'team',
  revokeAfter: 1,
  agents: 100,
  topic: '',
  pace: 'slow',
  runId: null,
  startedAt: null,
  status: 'idle',
  exitCode: null,
  error: null,
  events: [],
  waiting: null,
  replay: null,
  setScenario: (scenario) => set({ scenario }),
  setRevokeAfter: (revokeAfter) => set({ revokeAfter }),
  setAgents: (agents) => set({ agents }),
  setTopic: (topic) => set({ topic }),

  setPace: async (pace) => {
    set({ pace })
    const { runId, status, replay } = get()
    if (replay || !runId || status !== 'running') return
    try {
      await api[RUNNER].post(`/scenarios/runs/${runId}/control`, { mode: pace })
    } catch (err) {
      set({ error: describeError(err) })
    }
  },

  next: async () => {
    const { runId, status } = get()
    if (!runId || status !== 'running') return
    try {
      await api[RUNNER].post(`/scenarios/runs/${runId}/next`)
      set({ waiting: null })
    } catch (err) {
      set({ error: describeError(err) })
    }
  },

  revoke: async (role) => {
    const { runId, status } = get()
    if (!runId || status !== 'running') return
    try {
      await api[RUNNER].post(`/scenarios/runs/${runId}/revoke`, { role })
    } catch (err) {
      set({ error: describeError(err) })
    }
  },

  reset: () => {
    generation += 1
    stopTimer()
    set({
      runId: null,
      startedAt: null,
      status: 'idle',
      exitCode: null,
      error: null,
      events: [],
      waiting: null,
      replay: null,
    })
  },

  start: async () => {
    const gen = ++generation
    stopTimer()
    set({
      status: 'starting',
      error: null,
      events: [],
      exitCode: null,
      runId: null,
      waiting: null,
      replay: null,
    })
    const { scenario, revokeAfter, topic, pace, agents } = get()
    try {
      const started = await api[RUNNER].post<{ run_id: string }>('/scenarios/run', {
        scenario,
        revoke_after: revokeAfter,
        agents,
        topic: topic.trim() || null,
        pace,
      })
      const runId = started.data.run_id
      if (gen !== generation) return
      set({ runId, status: 'running', startedAt: Date.now() })
      // Events pushed before runId was known were ignored; fetch them now.
      await get().syncRun()
      await follow(gen, get)
    } catch (err) {
      if (gen !== generation) return
      set({ status: 'failed', error: describeError(err) })
    }
  },

  // Replays a saved run at its recorded timing, so the jury can watch it again.
  playReplay: async (runId) => {
    const gen = ++generation
    stopTimer()
    set({ status: 'starting', error: null, events: [], waiting: null, replay: null, runId })
    try {
      const res = await api[RUNNER].get<ScenarioRun>(`/scenarios/runs/${runId}`)
      if (gen !== generation) return
      const all = res.data.events
      const duration = all.length ? all[all.length - 1].t : 0
      let position = 0
      let cursor = 0
      set({
        status: 'running',
        scenario: res.data.scenario,
        topic: res.data.topic,
        startedAt: res.data.started_at * 1000,
        replay: { runId, speed: 1, playing: true, duration, position: 0 },
      })
      replayTimer = setInterval(() => {
        const rp = get().replay
        if (!rp || gen !== generation) return stopTimer()
        if (!rp.playing) return
        position += 0.1 * rp.speed
        const fresh: ScenarioEvent[] = []
        while (cursor < all.length && all[cursor].t <= position) fresh.push(all[cursor++])
        const finished = cursor >= all.length
        set((s) => ({
          events: fresh.length ? [...s.events, ...fresh] : s.events,
          replay: { ...rp, position: Math.min(position, duration) },
          ...(finished
            ? { status: res.data.status === 'failed' ? ('failed' as const) : ('completed' as const), exitCode: res.data.exit_code }
            : {}),
        }))
        if (finished) stopTimer()
      }, 100)
    } catch (err) {
      if (gen !== generation) return
      set({ status: 'failed', error: describeError(err) })
    }
  },

  adoptActive: async () => {
    if (get().status !== 'idle' || get().runId) return
    try {
      const res = await api[RUNNER].get<{ runs: RunSummary[] }>('/scenarios/runs')
      const live = res.data.runs.find((r) => r.status === 'running')
      if (!live || get().status !== 'idle' || get().runId) return
      const gen = ++generation
      set({
        runId: live.run_id,
        scenario: live.scenario,
        topic: live.topic,
        status: 'running',
        startedAt: live.started_at * 1000,
        events: [],
        error: null,
        exitCode: null,
        waiting: null,
      })
      await get().syncRun()
      await follow(gen, get)
    } catch {
      // Nothing to resume; the page stays on the scenario picker.
    }
  },

  syncRun: async () => {
    if (syncing) return syncing
    const gen = generation
    syncing = (async () => {
      const { runId, replay, status } = get()
      if (!runId || replay || status === 'idle' || status === 'starting') return
      try {
        const res = await api[RUNNER].get<ScenarioRun>(`/scenarios/runs/${runId}`, {
          params: { after: lastSeq(get().events) },
        })
        if (gen !== generation || get().runId !== runId) return
        set((s) => {
          const last = lastSeq(s.events)
          const fresh = res.data.events.filter((e) => e.seq > last)
          return {
            events: fresh.length ? [...s.events, ...fresh] : s.events,
            status: res.data.status,
            exitCode: res.data.exit_code,
            error: res.data.error,
            waiting: res.data.waiting,
            pace: res.data.mode,
            startedAt: res.data.started_at * 1000,
          }
        })
      } catch (err) {
        if (gen === generation && !isLiveOpen(RUNNER)) set({ error: describeError(err) })
      }
    })().finally(() => {
      syncing = null
    })
    return syncing
  },

  applyLive: (msg) => {
    const s = get()
    if (s.replay) return
    if (msg.type === 'scenario.started') {
      // A run started from another tab or by a teammate: follow it here too,
      // but only when this view is not showing something already.
      if (s.status !== 'idle' || s.runId) return
      const gen = ++generation
      set({
        runId: msg.data.run_id,
        scenario: msg.data.scenario,
        topic: msg.data.topic,
        pace: msg.data.pace,
        status: 'running',
        startedAt: msg.data.started_at * 1000,
        events: [],
        error: null,
        exitCode: null,
        waiting: null,
      })
      void get().syncRun().then(() => follow(gen, get))
      return
    }
    if (msg.type !== 'scenario.event' && msg.type !== 'scenario.state') return
    if (msg.data.run_id !== s.runId) return
    const st = msg.data.state
    if (msg.type === 'scenario.event') {
      inbox.push({ ev: msg.data.event, state: st })
      inboxTimer ??= setTimeout(() => {
        inboxTimer = null
        const batch = inbox.sort((x, y) => x.ev.seq - y.ev.seq)
        inbox = []
        const cur = get()
        let last = lastSeq(cur.events)
        const fresh: ScenarioEvent[] = []
        for (const { ev } of batch) {
          if (ev.seq <= last) continue
          if (ev.seq > last + 1) break // a gap: fetch the missing range instead
          fresh.push(ev)
          last = ev.seq
        }
        if (fresh.length) {
          set({ events: [...cur.events, ...fresh], ...stateFields(batch[batch.length - 1].state) })
        }
        if (batch.length && batch[batch.length - 1].ev.seq > last) void get().syncRun()
      }, FLUSH_MS)
      return
    }
    set(stateFields(st))
    if (st.last_seq > lastSeq(s.events)) void get().syncRun()
  },

  setReplaySpeed: (speed) => set((s) => (s.replay ? { replay: { ...s.replay, speed } } : {})),
  toggleReplay: () =>
    set((s) => (s.replay ? { replay: { ...s.replay, playing: !s.replay.playing } } : {})),
}))
