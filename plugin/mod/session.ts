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
// - A superseded instance (E2, #135; `succession.ts` `fateOf`): its conversation went on in
//   another process, which no event tells. Each beat looks first: such an instance renews nothing,
//   tells the broker once (`broker.ts` `giveUp`), and its heartbeat stops. It never runs `ensure`. Nor
//   does one a reload replaced (#131; `loaded.ts`): the broker ends what it left. A look that cannot
//   tell decides nothing (design 13.7 (2)): the beat renews as before, and the next one looks again.
// - One heartbeat is one session's (E2, fix round 1; `broker.ts`). The end of a session, and what the
//   broker answers it late, stop that session's heartbeat and no other's.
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
import { call, callFrom, giveUp, holdNext, leaveSession, originOf, sessionOf, type BrokerLink, type Hold, type Origin, type Session } from './broker'
import { SHAPES, type AgentState, type SessionEnded } from './contract.gen'
import { mismatch } from './ensure'
import { writeLine } from './eventlog'
import { currentLink, isSupersededSaid, isUnreached, reEnsure, retryUnreachedTold } from './link'
import { decideFork, endForkCall } from './fork'
import { keepPulse } from './loaded'
import { fateOf, goneAs, noteDrawn } from './succession'
import { recordStateEnd } from './stop'
import { brokerEnd } from './agentline'

/** The heartbeat's period: one third of the broker's fixed 90 s lease (§8). */
export const HEARTBEAT_MS = 30_000
/** How long `session.end` waits for `POST /sessions/end`, inside its 1.5 s bound. */
export const SESSION_END_POST_MS = 1_000

type Options = Readonly<Record<string, unknown>>

/** The running heartbeat: its timer, and the session it keeps, that of the event that started it. */
type Heartbeat = { readonly from: Origin; timer?: Timer }
let heartbeat: Heartbeat | undefined
let isSessionEnded = false

/**
 * Whether `session.end` ran: no heartbeat and no `ensure` after it. For an agent whose session is
 * known, whether that one is over (E2, T3-04): the end of another session says nothing of it.
 */
export function hasSessionEnded(a?: { readonly from?: Origin; readonly hadEndedSession?: boolean }): boolean {
  return a?.from === undefined ? isSessionEnded : a.from.session.left !== undefined || (isSessionEnded && a.hadEndedSession === true)
}

// What this mod instance read of its surface (Task 4b): `session.start`'s surface and whether a
// person is at the prompt.
let startSurface: string | null | undefined
let isStartInteractive = false

/** `session.start`: the surface it names and whether it is interactive (`terminal` and true under the CLI's REPL). */
export function noteSessionStart(e: { surface?: unknown; isInteractive?: unknown; cwd?: unknown }): void {
  startSurface = typeof e.surface === 'string' ? e.surface : null
  isStartInteractive = e.isInteractive === true
  if (isStartInteractive) noteDrawn()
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

/** How many times the end of this instance's current session began: the late end of an earlier one counts nothing (E2, T3-04). */
export function sessionEndCount(): number {
  return sessionEnds
}

/** The `session.end` of the current session (any reason), before anything is awaited. */
export function noteSessionEndBegun(): void {
  sessionEnds++
}

/**
 * Starts the heartbeat if it is not running. Called once the broker has taken a create or a turn,
 * which shows the session is live again: after a `/clear`, `session.end` fires but the process goes
 * on under a new session id with no `session.start`, and its new agents need the lease kept too.
 * `from`: the event that create or turn came from.
 */
export function startHeartbeat($: EngineInterface, options: Options, from: Origin = originOf($)): void {
  // E2: an earlier session's late work shows nothing of the one that is live now.
  if (from.session.left !== undefined) return
  isSessionEnded = false
  if (heartbeat !== undefined && !isHeartbeatCut && heartbeat.from.session.left === undefined) return
  runHeartbeat($, options, from)
}

/** Set when a heartbeat's call came back cut by its own dispatch's abort: every later call of it would be too. */
let isHeartbeatCut = false

function runHeartbeat($: EngineInterface, options: Options, from: Origin): void {
  heartbeat?.timer?.cancel()
  isHeartbeatCut = false
  const mine: Heartbeat = { from }
  mine.timer = $.clock.every(HEARTBEAT_MS, () => {
    void beat($, options, mine)
  })
  heartbeat = mine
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
  runHeartbeat($, options, heartbeat.from)
}

/** Cancels the heartbeat; with `only`, that one alone, whatever runs by now. */
export function stopHeartbeat(only?: Heartbeat): void {
  if (only !== undefined && heartbeat !== only) return only.timer?.cancel()
  heartbeat?.timer?.cancel()
  heartbeat = undefined
}

/** Whether the heartbeat is running (tests). */
export function isHeartbeatRunning(): boolean {
  return heartbeat !== undefined
}

/**
 * The session is over for this instance (E2, #135; `goneAs`): the broker is told, and the heartbeat
 * stops. Only an answer that may mean the broker did not take it (a 500, a lost reply) leaves the
 * heartbeat on, for the next beat to tell it again; that beat renews nothing either.
 */
async function declareGone($: EngineInterface, link: BrokerLink, s: Session, mine: Heartbeat, hold: Hold): Promise<void> {
  // Never after its time, nor after the session's own end: a later session's call may have left.
  const r = await giveUp($, link, s, () => hold.isOpen() && s.left !== 'end')
  if (r.kind === 'down' && r.cut === true && heartbeat === mine) isHeartbeatCut = true
  await logCall($, undefined, 'SessionSucceeded', r)
  if ((r.kind === 'down' && !isUnreached(r)) || (r.kind === 'http' && r.status >= 500 && !isUnreached(r))) return
  stopHeartbeat(mine)
}

/** One heartbeat: a session-authenticated read of a live agent. Never throws. */
async function beat($: EngineInterface, options: Options, mine: Heartbeat): Promise<void> {
  try {
    if (heartbeat !== mine || isSessionEnded) return stopHeartbeat(mine)
    // The event log's `agentRecord` line first (V2 Task 1).
    await logAgentRecords($, 'heartbeat')
    const a = [...agents.values()].find((x) => x.brokerId !== undefined && !x.isEnded)
    if (a === undefined) return stopHeartbeat(mine)
    const link = currentLink()
    if (link === undefined) return
    keepPulse()
    const s = await sessionOf($, mine.from)
    // A session that is over by now has nothing to declare: a later one's calls may have left.
    if (s === undefined || s.left !== undefined) return stopHeartbeat(mine)
    // E2 (T3-05): from this look on, no call of a later session leaves before the look found nothing,
    // or the declaration was answered or failed. A look that takes too long lets the later session go
    // on. A row found is declared all the same while its session is still the current one, in a
    // sending window of its own, however long the look took (design 13.7 (2), T3-06). Once a later
    // session began and this look's window passed, its calls may have left: nothing of this one
    // follows them (T3-05).
    const looking = holdNext($, s)
    let hold = looking
    try {
      await fateOf($)
      if (goneAs(s.id) !== undefined) {
        if (s.left !== undefined && !looking.isOpen()) return stopHeartbeat(mine)
        hold = holdNext($, s)
        looking.release()
        return await declareGone($, link, s, mine, hold)
      }
    } finally {
      looking.release()
      hold.release()
    }
    // A broker that ended idle is started again and the read sent once more (Install, C2). An
    // `ensure` that started a new broker marks each live Claude agent for a claim (`ensure.ts` `ensure`).
    const { reply: r, ensured } = await retryUnreachedTold($, options.brokerPath, link, (at) => call<AgentState>($, at, 'GET', `/agents/${a.brokerId}`, undefined, mine.from))
    if (r.kind === 'down' && r.cut === true && heartbeat === mine) isHeartbeatCut = true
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
    else if (r.kind === 'http' && (r.code === 'session-succeeded' || r.code === 'stale-session')) stopHeartbeat(mine)
    else if (r.kind === 'unauthorized' && heartbeat === mine && !isSessionEnded) {
      // A superseded instance's late 401 is no restart to recover from (E2): it keeps nothing.
      // So only one that proves it is the current instance goes on (T3-06).
      if (s.left !== undefined || (await isSupersededSaid($, mine.from))) return stopHeartbeat(mine)
      // The broker restarted: every agent's next turn reads its end, and the session registers again.
      markBrokerRestarted()
      // The read's own `ensure` ran already (Install, C2): no second one.
      if (ensured === undefined) await reEnsure($, options.brokerPath)
    }
  } catch {
    // A failed heartbeat is retried at the next period; the lease is 90 s.
  }
}

/** A session that ends: what its end is sent as, and what the next session's calls wait for. */
export type Ending = { readonly session: Session; readonly isCurrent: boolean; readonly hold: Hold }

/**
 * `session.end`'s entry, before it awaits anything (E2, T3-04): the session named `id` is over, its
 * heartbeat stops, and the next session's calls wait for `hold`. The late end of a session
 * this instance left already touches nothing of the current one. A fork's start of that session that is
 * still open ends with it (F1, design 8.1); one whose step 0 has not come is the current session's.
 */
export function beginSessionEnd($: EngineInterface, id?: string): Ending {
  const { session, isCurrent } = leaveSession(id)
  if (isCurrent) {
    isSessionEnded = true
    stopHeartbeat()
  }
  for (const a of agents.values()) {
    if (a.from === undefined ? !isCurrent : a.from.session !== session) continue
    endForkCall(a)
    if (a.fork !== undefined && decideFork(a.fork, 'ended')) a.fork.isSessionOver = true
  }
  return { session, isCurrent, hold: holdNext($, session) }
}

/**
 * The session ends: post `POST /sessions/end` as that session (bounded), write the marker. Never runs
 * `ensure`, and never throws.
 */
export async function endSession($: EngineInterface, reason: string, ending: Ending = beginSessionEnd($)): Promise<void> {
  let outcome = 'no broker'
  const link = currentLink()
  if (link !== undefined) {
    let timer: Timer | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = $.clock.after(SESSION_END_POST_MS, () => resolve('late'))
    })
    try {
      const r = await Promise.race([callFrom<SessionEnded>($, link, ending.session, 'POST', '/sessions/end', undefined, ending.hold.isOpen), late])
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
  ending.hold.release()
  await writeLine($, eventLog, { t: 'session.end', reason, outcome })
}
