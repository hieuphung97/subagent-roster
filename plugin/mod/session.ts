// The session's lease and end (decision 0002 §8; plan M2b Task 4).
//
// - Heartbeat. While the session has live Roster agents, `$.clock.every(HEARTBEAT_MS, …)` sends one
//   session-authenticated `GET /agents/{id}` (never `/health`, which neither authenticates nor
//   renews): one third of the broker's fixed 90 s lease, which no contract field exposes. It runs
//   on its own timer, so a pending card does not hold it up. Once no live agent is
//   left it cancels itself. A read that answers `ended` records the agent's end, as a resume's read
//   does (`recordStateEnd`; Task 5h.C2). A 401 is a broker that forgot the session (it
//   restarted): the agents are marked, so their next spawn or resume reads their end (Task 1's
//   restart path), and `ensure` runs again.
// - Session end. Within `session.end`'s one short bound (1.5 s), the hook first cancels the
//   heartbeat, then posts `POST /sessions/end` (bounded at 1 s), then writes the event-log marker.
//   It never runs `ensure`: a failure is logged, and the broker's lease covers it. A create or turn
//   the broker takes afterwards (a `/clear` goes on under a new session id with no
//   `session.start`) starts the heartbeat again.
// - Known limit: leftovers after `session.end`, a lease expiry or a shutdown reach only the
//   broker's ledger (decision 0002, owner decision 2).
// - `/clear`, a plugin reload (`unload`) and a continuation end the session's Roster agents through
//   EndSession, as any other `session.end` does (V2, Task 1: the hand-over family, the carry across
//   `/clear` and the reload carry are gone). The process's own end, the lease and the broker's
//   shutdown still end every agent (decision 0002 §7).
// - Interactive (claude-pool step 2, Task 7): `isInteractiveSession` tells whether a pooled agent may
//   wait at a usage limit, as native's Workflow waits only in an interactive session. It reads this
//   instance's `session.start` (`isInteractive: true`; a reload replays it), and in an instance that
//   read none, whether `$.session.surfaces()` names `terminal` (a read that throws: not interactive).

import type { EngineInterface, Timer } from 'claude-code'

import { agents, eventLog, logAgentRecords, logCall, markBrokerRestarted } from './agent'
import { call } from './broker'
import { SHAPES, type AgentState, type SessionEnded } from './contract.gen'
import { mismatch } from './ensure'
import { writeLine } from './eventlog'
import { currentLink, reEnsure, retryUnreachedTold } from './link'
import { recordStateEnd } from './stop'
import { brokerEnd } from './agentline'

/** The heartbeat's period: one third of the broker's fixed 90 s lease (§8). */
export const HEARTBEAT_MS = 30_000
/** How long `session.end` waits for `POST /sessions/end`, inside its 1.5 s bound. */
export const SESSION_END_POST_MS = 1_000

type Options = Readonly<Record<string, unknown>>

let heartbeat: Timer | undefined
let isSessionEnded = false

/** Whether `session.end` ran: no heartbeat and no `ensure` after it. */
export function hasSessionEnded(): boolean {
  return isSessionEnded
}

// What this mod instance read of its surface (Task 4b): `session.start`'s surface and whether a
// person is at the prompt.
let startSurface: string | null | undefined
let isStartInteractive = false

/** `session.start`: the surface it names and whether it is interactive (`terminal` and true under the CLI's REPL). */
export function noteSessionStart(e: { surface?: unknown; isInteractive?: unknown; cwd?: unknown }): void {
  startSurface = typeof e.surface === 'string' ? e.surface : null
  isStartInteractive = e.isInteractive === true
  if (typeof e.cwd === 'string' && e.cwd.startsWith('/')) startCwd = e.cwd
}

/** The directory this session started in (`session.start`'s `cwd`), the project root Claude Code reads project and local settings from (M2c Task 7h, A4); undefined until a start was read. */
let startCwd: string | undefined
export function sessionStartCwd(): string | undefined {
  return startCwd
}

/** Whether this mod instance saw a `session.start` (plan M2c Task 5: a reload replays one into the new instance). */
export function sawSessionStart(): boolean {
  return startSurface !== undefined
}

/**
 * Whether the session is interactive (claude-pool step 2, Task 7): the `isInteractive` this instance's
 * `session.start` read; in an instance that read none (one that `/clear` continues under a new session
 * id), whether `$.session.surfaces()` names `terminal`. A read that throws, or an answer that is not a
 * list, is not interactive.
 */
export async function isInteractiveSession($: EngineInterface): Promise<boolean> {
  if (sawSessionStart()) return isStartInteractive
  try {
    const read: unknown = await $.session.surfaces()
    return Array.isArray(read) && read.includes('terminal')
  } catch {
    return false
  }
}

/**
 * How many `session.end`s this instance has begun (M2c Task 7e: a create compares it across its
 * flight). A count, not a flag: a `/clear` ends a session and the process goes on.
 */
let sessionEnds = 0

/** How many times this instance's session end began. */
export function sessionEndCount(): number {
  return sessionEnds
}

/** The `session.end` hook's first act (any reason). */
export function noteSessionEndBegun(): void {
  sessionEnds++
}

/**
 * Starts the heartbeat if it is not running. Called once the broker has taken a create or a turn,
 * which shows the session is live again: after a `/clear`, `session.end` fires but the process goes
 * on under a new session id with no `session.start`, and its new agents need the lease kept too.
 */
export function startHeartbeat($: EngineInterface, options: Options): void {
  isSessionEnded = false
  if (heartbeat !== undefined && !isHeartbeatCut) return
  runHeartbeat($, options)
}

/** Set when a heartbeat's call came back cut by its own dispatch's abort: every later call of it would be too. */
let isHeartbeatCut = false

function runHeartbeat($: EngineInterface, options: Options): void {
  heartbeat?.cancel()
  isHeartbeatCut = false
  heartbeat = $.clock.every(HEARTBEAT_MS, () => {
    void beat($, options)
  })
}

/**
 * The heartbeat keeps the `$` of the step that started it, and every call of a dispatch a person's
 * stop cut fails (M2c Task 7j, the class of the Task 7i review's LC7i-1). At an aborted turn's end,
 * or once a beat came back cut, a running heartbeat moves to `$`, the live `turn.complete` dispatch,
 * so the lease is still renewed; a session that ended, and no heartbeat, are left alone. Moving a
 * heartbeat whose own dispatch was not the cut one changes nothing but the `$` it calls through.
 */
export function moveHeartbeatOffCut($: EngineInterface, options: Options, isAborted: boolean): void {
  if (isSessionEnded || heartbeat === undefined || (!isAborted && !isHeartbeatCut)) return
  runHeartbeat($, options)
}

/** Cancels the heartbeat. */
export function stopHeartbeat(): void {
  heartbeat?.cancel()
  heartbeat = undefined
}

/** Whether the heartbeat is running (tests). */
export function isHeartbeatRunning(): boolean {
  return heartbeat !== undefined
}

/** One heartbeat: a session-authenticated read of a live agent. Never throws. */
async function beat($: EngineInterface, options: Options): Promise<void> {
  try {
    if (isSessionEnded) return stopHeartbeat()
    // The event log's `agentRecord` line first (V2 Task 1).
    await logAgentRecords($, 'heartbeat')
    const a = [...agents.values()].find((x) => x.brokerId !== undefined && !x.isEnded)
    if (a === undefined) return stopHeartbeat()
    const link = currentLink()
    if (link === undefined) return
    // A broker that ended idle is started again and the read sent once more (Install, C2). An
    // `ensure` that started a new broker marks each live Claude agent for a claim (`ensure.ts` `ensure`).
    const { reply: r, ensured } = await retryUnreachedTold($, options.brokerPath, link, (at) => call<AgentState>($, at, 'GET', `/agents/${a.brokerId}`))
    if (r.kind === 'down' && r.cut === true) isHeartbeatCut = true
    await logCall($, a, 'Heartbeat', r, r.kind === 'ok' ? { state: r.body.status } : {})
    if (r.kind === 'ok' && r.body.status === 'ended') {
      // Recorded as a resume's read is (Task 5h.C2): a later final names no command as running,
      // and a later TaskStop names this end. A reply outside the contract only marks the end.
      // The line under its Agent row ends too (desktop plan, Task K1): the broker's end, mapped once.
      if (mismatch(SHAPES.AgentState, r.body) === undefined) {
        recordStateEnd(a, r.body)
        brokerEnd($, a, r.body.endStatus)
      } else {
        a.isEnded = true
        brokerEnd($, a)
      }
    } else if (r.kind === 'http' && r.status === 404) {
      a.isEnded = true
      brokerEnd($, a)
    }
    else if (r.kind === 'unauthorized' && !isSessionEnded) {
      // The broker restarted: every agent's next turn reads its end, and the session registers again.
      markBrokerRestarted()
      // The read's own `ensure` ran already (Install, C2): no second one.
      if (ensured === undefined) await reEnsure($, options.brokerPath)
    }
  } catch {
    // A failed heartbeat is retried at the next period; the lease is 90 s.
  }
}

/**
 * The session ends: cancel the heartbeat, post `POST /sessions/end` (bounded), write the marker.
 * Never runs `ensure`, and never throws.
 */
export async function endSession($: EngineInterface, reason: string): Promise<void> {
  isSessionEnded = true
  stopHeartbeat()
  let outcome = 'no broker'
  const link = currentLink()
  if (link !== undefined) {
    let timer: Timer | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = $.clock.after(SESSION_END_POST_MS, () => resolve('late'))
    })
    try {
      const r = await Promise.race([call<SessionEnded>($, link, 'POST', '/sessions/end'), late])
      if (r === 'late') {
        outcome = 'timeout'
        await writeLine($, eventLog, { t: 'call', route: 'EndSession', outcome: 'timeout', boundMs: SESSION_END_POST_MS })
      } else {
        outcome = r.kind
        await logCall($, undefined, 'EndSession', r, r.kind === 'ok' ? { agents: Array.isArray(r.body.agents) ? r.body.agents.length : null } : {})
      }
    } catch {
      outcome = 'failed'
    } finally {
      timer?.cancel()
    }
  }
  await writeLine($, eventLog, { t: 'session.end', reason, outcome })
}
