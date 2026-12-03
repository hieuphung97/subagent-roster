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
// - `/clear` carries the agents across on the CLI (M2c Task 4b; owner decision 36; decision 0003 §4).
//   A `session.end` with reason `clear` ends the conversation, while the process, the mod instance,
//   its broker session and the lease go on (row 184). Claude Code lets a running agent's turn run on
//   across it and admits the model's SendMessage afterwards (row 184, Task 4b's readings), so on the CLI the mod
//   keeps the session's Roster agents: no EndSession, the heartbeat goes on, a running agent runs
//   on and a parked one stays parked, and their later turns are taken under the new session id as
//   any other. That holds only on a Claude Code version where it was measured
//   (`CLEAR_CARRY_VERSIONS`: 2.1.322 and 2.1.323; Task 4b remediation, R1), and only where the
//   surface is the CLI's terminal: this mod instance's
//   `session.start` read an interactive `terminal`, no other surface attached since, and
//   `$.session.surfaces()` at the end reads exactly `terminal` (`clearCarries`). Anywhere else (Desktop,
//   a remote surface, a run with no surface, a read that fails) `/clear` ends them through EndSession,
//   as before: Desktop's half is not measured (the owner's rule), so that is the strict side. The
//   process's own end, the lease and the broker's shutdown still end every agent (decision 0002 §7),
//   a carried one included.
// - Interactive (claude-pool step 2, Task 7): `isInteractiveSession` tells whether a pooled agent may
//   wait at a usage limit, as native's Workflow waits only in an interactive session. It reads this
//   instance's `session.start` (`isInteractive: true`; a reload replays it), and in an instance that
//   read none, whether `$.session.surfaces()` names `terminal` (a read that throws: not interactive).

import type { EngineInterface, Timer } from 'claude-code'

import { agents, eventLog, logCall, markBrokerRestarted } from './agent'
import { call } from './broker'
import { SHAPES, type AgentState, type SessionEnded } from './contract.gen'
import { mismatch } from './ensure'
import { writeLine } from './eventlog'
import { currentEngineVersion, currentLink, reEnsure, retryUnreachedTold } from './link'
import { CLEAR_CARRY_VERSIONS } from './registry'
import { recordStateEnd } from './stop'
import { brokerEnd } from './agentline'
import { isSuperseded, noteClearSeen, persist, stillOwns, takeLate } from './reload'
import { cancelHandOvers, handedForTakeBack, resetTakeBack } from './handover'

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
// person is at the prompt, and whether a surface other than the terminal ever attached.
let startSurface: string | null | undefined
let isStartInteractive = false
let isOtherSurfaceSeen = false

/** `session.start`: the surface it names and whether it is interactive (`terminal` and true under the CLI's REPL). */
export function noteSessionStart(e: { surface?: unknown; isInteractive?: unknown; cwd?: unknown }): void {
  startSurface = typeof e.surface === 'string' ? e.surface : null
  isStartInteractive = e.isInteractive === true
  if (startSurface !== null && startSurface !== 'terminal') isOtherSurfaceSeen = true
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

// What this instance's own `session.start` read of an earlier instance's record in `$.state` (M2c
// Task 5; the Task 5 remediation, R6): `unread` until a read settles, `first` once one read no
// earlier record (a process's first instance: a continuation's new process starts with `$.state`
// empty), `reloaded` once one read another instance's record or could not be read (a reload: the
// record survives it, and the reload replays `session.start` into the new instance; Task 5's reload
// rows). `reloaded` is sticky for the module instance: a later `session.start` that reads this
// instance's own record never clears it.
let instanceRead: 'unread' | 'first' | 'reloaded' = 'unread'

/**
 * Whether the instance record `session.start` read means a reload (M2c Task 5): a record of another
 * tag; none (`null`, never written in this process) is a first start; one that is not a record of
 * this shape counts as a reload (the strict side: no claim).
 */
export function isReloadRecord(prior: unknown, ownTag: string): boolean {
  if (prior === null || prior === undefined) return false
  const tag = (prior as { tag?: unknown }).tag
  return typeof tag !== 'string' || tag !== ownTag
}

/**
 * Records what a `session.start` read of the instance record (`register.tsx`): a reload, or a read
 * that failed, marks the instance reloaded for good; a read of no earlier record makes a first
 * instance of one not yet read, and changes nothing else.
 */
export function noteReloaded(reloaded: boolean): void {
  if (reloaded) instanceRead = 'reloaded'
  else if (instanceRead === 'unread') instanceRead = 'first'
}

/**
 * Whether this mod instance came from a reload (M2c Task 5): a `session.start` of this instance read
 * another instance's record in `$.state`, which survives a reload but not a process change, or could
 * not read it. A reloaded instance takes today's path for an agent it has no record of, with the line
 * saying why (`reload.ts` `reloadLine`), and never claims; it continues the broker session its
 * record names instead (M2c Task 5d).
 */
export function isReloadedInstance(): boolean {
  return instanceRead === 'reloaded'
}

/**
 * Whether this instance may claim a handed-over agent (the Task 5 remediation, R6): only once its own
 * `session.start` read no earlier instance's record, and never after a reload was read. Before that
 * read settles (an `agent.spawn` that comes first, or an instance that saw no `session.start`), it
 * may not: today's answer, with `START_UNREAD_LINE`.
 */
export function mayClaim(): boolean {
  return instanceRead === 'first'
}

/** The instance record's reading, for the `instanceRead` line. */
export function instanceReadState(): 'unread' | 'first' | 'reloaded' {
  return instanceRead
}

/** Unit rows only: a fresh module instance's reading. */
export function resetInstanceReadForTests(): void {
  instanceRead = 'unread'
}

/** `session.attach`: any surface but the terminal (Desktop's `desktop`, a phone) keeps `/clear` ending the agents. */
export function noteSurfaceAttach(surface: unknown): void {
  if (surface !== 'terminal') isOtherSurfaceSeen = true
}

/** What `clearCarries` decided, for the `session.end` line. */
export type ClearCarry = { carry: boolean; why: string; surfaces: readonly string[] | null }

/**
 * Whether this `session.end` carries the session's agents across (owner decision 36): reason
 * `clear` on the CLI's terminal only, else the strict side (EndSession). Never throws.
 */
export async function clearCarries($: Pick<EngineInterface, 'session'>, reason: string): Promise<ClearCarry> {
  if (reason !== 'clear') return { carry: false, why: `reason ${reason}`, surfaces: null }
  let surfaces: readonly string[]
  try {
    const read: unknown = await $.session.surfaces()
    if (!Array.isArray(read) || !read.every((s) => typeof s === 'string')) return { carry: false, why: 'the surfaces could not be read', surfaces: null }
    surfaces = read as string[]
  } catch {
    return { carry: false, why: 'the surfaces could not be read', surfaces: null }
  }
  // Only where it was measured (owner decision 36; decision 0003 §3; Task 4b remediation, R1).
  const v = currentEngineVersion()
  if (!CLEAR_CARRY_VERSIONS.includes(v)) return { carry: false, why: `not measured on this version: carrying the agents across /clear is measured on Claude Code ${CLEAR_CARRY_VERSIONS.join(' and ')} only, not on ${v === '' ? 'an unreadable version' : v}`, surfaces }
  if (startSurface !== 'terminal' || !isStartInteractive) return { carry: false, why: `session.start read ${startSurface === undefined ? 'nothing' : `surface ${String(startSurface)}${isStartInteractive ? '' : ', not interactive'}`}`, surfaces }
  if (isOtherSurfaceSeen) return { carry: false, why: 'a surface other than the terminal attached', surfaces }
  if (surfaces.length !== 1 || surfaces[0] !== 'terminal') return { carry: false, why: `the surfaces read ${JSON.stringify(surfaces)}`, surfaces }
  return { carry: true, why: "the CLI's terminal", surfaces }
}

/**
 * `/clear` on the CLI (owner decision 36): the session's agents are carried across. Nothing is sent
 * to the broker; the heartbeat goes on while a live agent remains, and the marker says so.
 */
export async function carrySession($: EngineInterface, c: ClearCarry): Promise<void> {
  // The store this `/clear` clears after its dispatch (row 207) is this instance's to write again (the
  // Task 5d remediation, R1): no instance that did not read the `/clear` takes a cleared record.
  noteClearSeen()
  const live = [...agents.values()].filter((a) => a.brokerId !== undefined && !a.isEnded)
  await writeLine($, eventLog, { t: 'session.end', reason: 'clear', outcome: 'carried', why: c.why, surfaces: c.surfaces, agents: live.length, parked: live.filter((a) => a.isParked === true).length })
  // `/clear` clears the mod's `$.state` after this dispatch (2.1.323; M2c Task 5d's reading 1): the
  // broker-session record and the instance mark are written again shortly after, under the new
  // session id, so a reload after the carried `/clear` still continues the session (owner decision 38).
  try {
    $.clock.after(CLEAR_REWRITE_MS, () => void persist($, 'clear'))
  } catch {
    // No timer: the next heartbeat or main-loop turn writes them.
  }
}

/** How long after a carried `/clear` the broker-session record is written again. */
export const CLEAR_REWRITE_MS = 2_000

/**
 * Starts the heartbeat if it is not running. Called once the broker has taken a create or a turn,
 * which shows the session is live again: after a `/clear`, `session.end` fires but the process goes
 * on under a new session id with no `session.start`, and its new agents need the lease kept too.
 */
export function startHeartbeat($: EngineInterface, options: Options): void {
  isSessionEnded = false
  resetTakeBack()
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
    // The broker-session record first (M2c Task 5d; `reload.ts`): written again after a `/clear`
    // cleared it, and an instance a reload superseded stops here, renewing nothing (row 185: an old
    // instance's timer may fire once after a reload).
    const wrote = await persist($, 'heartbeat')
    if (isSuperseded()) return stopHeartbeat()
    // A cleared record this instance did not see cleared, or a stale read (M2c Task 7a remediation,
    // R1): nothing is renewed this period, and the next period reads again (a newer instance that
    // cleared it writes it within 2 s, and this one is superseded then).
    if (wrote === 'deferred') return
    // An agent an older instance created after the reload, from its late note (the Task 5d
    // remediation, R3): this instance follows it from here, so no Codex agent runs unfollowed.
    await takeLate($)
    // A handed-over agent belongs to its claimer (M2c Task 5; decision 0003 §5): no heartbeat of it.
    const a = [...agents.values()].find((x) => x.brokerId !== undefined && !x.isEnded && x.isHandedOver !== true)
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
export async function endSession($: EngineInterface, reason: string, carry?: ClearCarry): Promise<void> {
  isSessionEnded = true
  stopHeartbeat()
  // The engine clears the plugin store after a `session.end` (row 207 for `/clear`, row 210 for
  // `/resume`; the 2.1.323 binary's session-end function clears it in its `finally`, whatever the
  // reason), and the process goes on after `clear` and `resume`: the store cleared after this end is
  // this instance's to write again (M2c Task 7a; the Task 5d review's I1). Whatever the reason, a
  // cleared read never supersedes an instance: only a record whose writer is newer does
  // (`reload.ts` `ownership`; M2c Task 7a remediation, R1).
  noteClearSeen()
  // Read afresh (the Task 5d remediation, R1): an instance older than the record's writer ends nothing.
  if (!(await stillOwns($, 'session.end'))) {
    // A reloaded instance continues this broker session (M2c Task 5d): an old instance ends nothing.
    await writeLine($, eventLog, { t: 'session.end', reason, outcome: 'superseded' })
    return
  }
  let outcome = 'no broker'
  const link = currentLink()
  if (link !== undefined) {
    let timer: Timer | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = $.clock.after(SESSION_END_POST_MS, () => resolve('late'))
    })
    // Taking back each hand-over no claim took (owner decision 39): its own route, beside EndSession,
    // which no longer covers a handed-over agent (decision 0003 §5). A HandOver still in flight is
    // waited for (bounded), and one answered after the bound takes itself back (M2c Task 7b, the
    // Task 7a review's M1).
    // Beside EndSession, never before it: the wait does not delay EndSession.
    const cancels = handedForTakeBack($, agents.values(), SESSION_END_POST_MS).then((handed) => (handed.length === 0 ? undefined : cancelHandOvers($, link, handed)))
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
    await Promise.race([cancels, new Promise<void>((resolve) => $.clock.after(SESSION_END_POST_MS, () => resolve()))])
  }
  // A `/clear` that ended the agents says why it did not carry them (Task 4b).
  await writeLine($, eventLog, { t: 'session.end', reason, outcome, ...(carry === undefined || reason !== 'clear' ? {} : { carried: false, why: carry.why, surfaces: carry.surfaces }) })
}
