// Steer, held messages and interrupt on abort (decision 0002 §5, §13; plan M2b Task 3).
//
// - SendMessage. A `tool.call` hook on the main loop's `SendMessage` resolves `to` to a Roster
//   agent, by agentId or by name: the spawn `name` the mod recorded, or the name `$.agent.list()`
//   gives the agent (the engine names a background agent itself). A Roster agent whose end is
//   recorded no longer holds its name. A name several agents hold is refused, naming their
//   agentIds. Messages to any other agent, to "main", or from inside an agent's loop go on
//   untouched. TaskStop (`stop.ts`) resolves its `task_id` the same way.
//   - While the agent's Codex turn is active by the mod's record, the hook posts
//     `POST /agents/{id}/steer` and answers `{success, message}` itself (row 51).
//   - With no active turn (by the record, or the broker's 409 `no-active-turn`, or a 404 or 403,
//     which #13.4 treats alike), the hook holds the message when the agent's Claude turn has not
//     emitted its final stop yet: in that window Claude Code defers the message and can lose it in
//     `-p` (row 51). It answers `{success: true, message: HELD}`, and the next step 0 sends the
//     held messages with its prompt in the order they were sent: ahead of a resume's prompt, after
//     a create's spawn prompt. Otherwise it calls `next(e)`, so Claude Code's native
//     resume starts the next turn (row 52). When the broker refused the steer because steer, or the
//     whole protocol, is off on the agent's own Codex (`codex-feature-off`, `codex-incompatible`; D2),
//     the held answer adds that reason. Task 1 reports an agent that has ended.
//   - Any other failure of the steer answers `{success: false}` naming it, and never falls through:
//     a native resume would interrupt a Codex turn that may still be running.
//   - A Claude worker takes no steer: the hook posts none, and its message is held
//     (claude-pool step 4, T4). While its current task may still take it (`takesHeld`), the answer
//     says so (`QUEUED`), and `roster.ts` starts one more worker turn with it when the worker turn
//     ends completed, before the final.
//   - A fork whose start is open (F1) takes no message: it may still go on natively, and a held one would be
//     lost then. The sender is told so (`FORK_STARTING`).
// - Interrupt. A `turn.complete` hook that hears a Roster agent's turn end with `reason: 'aborted'`
//   (the person's abort) posts `POST /agents/{id}/interrupt` in its own dispatch, unless a stop
//   (`markStopInFlight`, Task 4) or the agent's end is in flight (`onTurnComplete`, Task 5h.B, in a
//   fixed order): first the deny answers an aborted `approve` call could not send (row 128), then
//   the Interrupt, then the status Claude Code reports. An aborted turn Claude Code reports
//   `killed` (every kill: a person's stop, stop-all, Desktop's Deny, a system interrupt; rows 157,
//   160) also parks the Codex agent (M2c Task 4; decision 0003 §4): its processes end and its thread
//   is kept, without delaying the Interrupt or the turn's end. Claude Code decides who may resume
//   it (owner decision 18 as amended). A killed abort while a create is in flight still stops the
//   new Codex agent. Any other aborted turn interrupts only. Every `turn.complete` of a Roster agent also closes the
//   held-message window: nothing is held past it.
// - The carrier (`roster.ts`) never interrupts: on `next.signal` it starts no new poll and discards
//   an in-flight poll's result (`untilAborted`), so a budget abort, or an abort by a hook above that
//   settled first, leaves the Codex turn running.

import type { EngineInterface } from 'claude-code'

import { agents, eventLog, isGone, logCall, resolveAgent, taskStopStops, wordsOf, type Creation, type RosterAgent } from './agent'
import { decideFork } from './fork'
import { callAgent, describe } from './broker'
import type { Steer } from './contract.gen'
import { writeLine } from './eventlog'
import { currentLink } from './link'
import { flushAnswers } from './relay'
import { canAct, markFailed } from './capability'
import { hasSessionEnded, sessionEndCount } from './session'
import { resolveLost } from './created'

/** The answer to a message the mod holds for the agent's next turn (plan M2b Task 3). */
export const HELD = "held; it starts the agent's next turn"
/**
 * The answer to a message a Claude agent's current task takes (claude-pool step 4, T4; gaps 5 and
 * 19): its worker turn's completed end starts one more turn with it, before the final.
 */
export const QUEUED = "queued for the agent's current task; the agent reads it before its final answer"
/**
 * The answer to a message that reached a running Codex turn, as native's reads (step 4, T6, S-c; a
 * Claude worker takes no steer): Codex reads it at its next sampling boundary.
 */
export const STEERED = 'Message queued for delivery to the agent at its next tool round.'

const PREFIX = 'Subagent Roster'

/** The answer to a message to a fork whose start is open (F1): it is not held. */
export const FORK_STARTING = `${PREFIX}: the message did not reach the fork: it is still starting. Send it again in a moment.`

/** A result an aborted wait resolves to instead of its value. */
export const ABORTED: unique symbol = Symbol('aborted')

/**
 * Resolves with `p`'s value, or with `ABORTED` as soon as `signal` aborts (at once when it already
 * has). A value that arrives after the abort is discarded.
 */
export function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T | typeof ABORTED> {
  if (signal.aborted) return Promise.resolve(ABORTED)
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(ABORTED)
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort)
        resolve(signal.aborted ? ABORTED : v)
      },
      (x: unknown) => {
        signal.removeEventListener('abort', onAbort)
        if (signal.aborted) resolve(ABORTED)
        else reject(x)
      },
    )
  })
}

function clip(s: string, n: number): string {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

/**
 * Whether the agent's Codex turn is active by the mod's own record. Never while the agent is parked
 * or being parked (M2c Task 4; decision 0003 §4): a model's SendMessage then goes through Claude
 * Code's own admission (`next(e)`), never into a steer of the parked Codex agent.
 */
export function isTurnActive(a: RosterAgent): boolean {
  return a.brokerId !== undefined && !a.isEnded && a.isParked !== true && a.transcript.agentEnded === undefined && a.transcript.turnId !== undefined
}

/**
 * The prompt of the agent's next turn with the held messages, oldest first, in the order they were
 * sent: after the spawn prompt for a create (they were sent to the new agent after it), ahead of
 * the prompt for a resume (they predate it) (review T3-2).
 */
export function takeHeld(a: RosterAgent, prompt: string, isResume = true): { prompt: string; count: number } {
  const held = a.held ?? []
  a.held = undefined
  if (held.length === 0) return { prompt, count: 0 }
  const parts = isResume ? [...held, prompt] : [prompt, ...held]
  return { prompt: parts.filter((x) => x !== '').join('\n\n'), count: held.length }
}

export type Target = { kind: 'roster'; a: RosterAgent } | { kind: 'other' } | { kind: 'ambiguous'; ids: string[] }

/** Whether a Roster agent's end is recorded: it is addressed by its agentId only (review T3-4). A fork whose start is open keeps its name, also once its create has failed (F1). */
function hasLostName(a: RosterAgent): boolean {
  return isGone(a) && a.fork?.decision !== 'undecided'
}

/** `hasLostName` by the agent's id. */
function isEndedRoster(id: string): boolean {
  const a = agents.get(id)
  return a !== undefined && hasLostName(a)
}

/**
 * The Roster agent `to` addresses: by agentId, or by name (the recorded spawn name, or the name
 * `$.agent.list()` gives). A Roster agent whose end is recorded no longer holds its name. A name
 * that more than one agent holds, one of them a Roster agent, is ambiguous: the mod cannot tell
 * which one Claude Code would deliver to, and names the agentIds.
 */
export async function resolveTarget($: Pick<EngineInterface, 'agent'>, to: string): Promise<Target> {
  const byId = agents.get(to)
  if (byId !== undefined) return { kind: 'roster', a: byId }
  const ids = new Set<string>()
  try {
    for (const x of await $.agent.list()) if (x.name === to && !isEndedRoster(x.id)) ids.add(x.id)
  } catch {
    // Unreadable: the recorded names still resolve.
  }
  for (const a of agents.values()) if (a.name === to && !hasLostName(a)) ids.add(a.agentId)
  const rosters = [...ids].filter((id) => agents.has(id))
  if (rosters.length === 0) return { kind: 'other' }
  if (ids.size > 1) return { kind: 'ambiguous', ids: [...ids] }
  return { kind: 'roster', a: agents.get(rosters[0]!)! }
}

/**
 * The refusal of a name that several agents hold, naming their agentIds. `hasCodex`: a Codex agent
 * of this process is among them (`hasCodexAgent`); with none, the text names no engine (claude-pool
 * step 5, Task 3, B7).
 */
export function ambiguityText(to: string, ids: readonly string[], verb: string, hasCodex: boolean): string {
  return `${PREFIX}: ${ids.length} agents are named "${clip(to, 80)}" (${ids.join(', ')})${hasCodex ? ', one of them a Codex agent' : ''}; ${verb} it by its agentId.`
}

/** Whether a Codex agent of this process is among `ids` (for `ambiguityText`). */
export function hasCodexAgent(ids: readonly string[]): boolean {
  return ids.some((id) => {
    const a = agents.get(id)
    return a !== undefined && a.engine !== 'claude'
  })
}

type SendEvent = { tool: string; agentId?: string; to?: unknown; message?: unknown; tool_use_id?: string }
type SendAnswer = { result: { success: boolean; message: string } }

/** The main loop's `SendMessage` to a Roster agent: steer, hold, or hand on (Task 3). */
export async function serveSendMessage<R>($: EngineInterface, e: SendEvent, next: (e: SendEvent) => Promise<R>): Promise<R | SendAnswer> {
  // Only the main loop's messages; one from inside an agent's own loop goes on untouched.
  if (e.agentId !== undefined) return next(e)
  const to = typeof e.to === 'string' ? e.to : undefined
  const message = typeof e.message === 'string' ? e.message : undefined
  if (to === undefined || to === 'main' || message === undefined) return next(e)
  const target = await resolveTarget($, to)
  if (target.kind === 'other') return next(e)
  if (target.kind === 'ambiguous') {
    await writeLine($, eventLog, { t: 'sendMessage', to, outcome: 'ambiguous', ids: target.ids })
    return { result: { success: false, message: ambiguityText(to, target.ids, 'address', hasCodexAgent(target.ids)) } }
  }
  const a = target.a
  const w = wordsOf(a)
  // D2: why the agent's own Codex took no steer, said beside the held answer. The broker judges it by
  // that Codex; the health's classes are the system Codex's, and hold nothing here (review WB6).
  let offWhy = ''
  // A Claude agent skips the steer call (claude-pool step 4, T4, gap 5): it takes no steer.
  if (isTurnActive(a) && a.engine !== 'claude') {
    const link = currentLink()
    if (link === undefined) {
      await writeLine($, eventLog, { t: 'sendMessage', agentId: a.agentId, to, outcome: 'unavailable' })
      return { result: { success: false, message: `${PREFIX}: the broker is unavailable, so the message did not reach the ${w.agent}.` } }
    }
    const body: Steer = { text: message }
    const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/steer`, body, a.from)
    await logCall($, a, 'Steer', r, { to })
    if (r.kind === 'ok') {
      a.transcript.lines.push(`A message from the main conversation reached the running ${w.turn}: ${clip(message, 200)}`)
      // Step 4, T6, B-c: the row counts it as queued until the turn's events show it read.
      ;(a.queued ??= []).push(message)
      return { result: { success: true, message: STEERED } }
    }
    const isIdle = r.kind === 'http' && ((r.status === 409 && r.code === 'no-active-turn') || r.status === 404 || r.status === 403)
    if (!isIdle) return { result: { success: false, message: `${PREFIX}: the message did not reach the ${w.agent} (${describe(r)}).` } }
    if (r.kind === 'http' && (r.code === 'codex-feature-off' || r.code === 'codex-incompatible')) offWhy = ` (${describe(r)})`
  }
  // F1: read here, after the last wait and in the step that holds or answers. A fork that went native meanwhile is
  // Claude Code's, and so is its message.
  if (a.fork?.decision === 'native') return next(e)
  if (a.fork?.decision === 'undecided') {
    await writeLine($, eventLog, { t: 'sendMessage', agentId: a.agentId, outcome: 'forkStarting' })
    return { result: { success: false, message: FORK_STARTING } }
  }
  if (!a.finalEmitted) {
    // The Codex turn is over but this agent's Claude turn has not ended: Claude Code would defer
    // the message (row 51). It starts the agent's next turn instead.
    ;(a.held ??= []).push(message)
    await writeLine($, eventLog, { t: 'sendMessage', agentId: a.agentId, to, outcome: 'held', held: a.held.length })
    return { result: { success: true, message: `${takesHeld(a) ? QUEUED : HELD}${offWhy}` } }
  }
  await writeLine($, eventLog, { t: 'sendMessage', agentId: a.agentId, to, outcome: 'native' })
  return next(e)
}

/**
 * Whether the agent's current task may still take its held messages (claude-pool step 4, T4): a Claude
 * agent with no Workflow, in a turn whose settings were recorded (not a woken turn: T4's fix round,
 * F1), in no continue or wait at a usage limit and no restart. `roster.ts` decides at the worker
 * turn's end; a turn that does not complete leaves them held for the next turn.
 */
export function takesHeld(a: RosterAgent): boolean {
  return a.engine === 'claude' && a.workflow === undefined && a.turnSettings !== undefined && a.continuing === undefined && (a.continues ?? 0) === 0 && (a.waits ?? 0) === 0 && a.restart === undefined && !a.brokerRestarted
}

/** The `SendMessage` hook's `.catch`: a Roster agent's message is not delivered; any other goes on. */
export function sendCaught<R>(e: SendEvent, next: ((e: SendEvent) => Promise<R>) & { readonly called?: boolean }): Promise<R> | SendAnswer {
  const to = typeof e.to === 'string' ? e.to : undefined
  const a = to === undefined ? undefined : resolveAgent(to)
  const isRoster = a !== undefined
  if (next.called === true || e.agentId !== undefined || !isRoster) return next(e)
  return { result: { success: false, message: `${PREFIX}: the message hook failed, so the message did not reach the ${wordsOf(a).agent}.` } }
}

type CompleteEvent = { agentId?: string; reason: string; turnId: string }

/** `turn.complete`'s documented reasons (claude-code.d.ts). */
export const TURN_REASONS: readonly string[] = ['answer', 'aborted', 'refusal', 'error']

/** The documented `AgentStatus` values (claude-code.d.ts). */
export const AGENT_STATUSES: readonly string[] = ['pending', 'running', 'waiting', 'idle', 'completed', 'failed', 'killed']

/** The prefix of a status read that is not a documented `AgentStatus`: the killed-status canary's evidence. */
export const UNEXPECTED_STATUS = 'unexpected'

/**
 * The agent's status in `$.agent.list()`; `unknown` when the list throws or does not name it (a
 * continuation, row 163). An entry whose status is not a documented `AgentStatus` reads
 * `unexpected <value>`, never `killed`. Never throws.
 */
async function listStatus($: Pick<EngineInterface, 'agent'>, agentId: string): Promise<string> {
  try {
    const info = (await $.agent.list()).find((x) => x.id === agentId) as { status?: unknown } | undefined
    if (info === undefined) return 'unknown'
    const s = info.status
    if (typeof s === 'string' && AGENT_STATUSES.includes(s)) return s
    let shown: string
    try {
      shown = JSON.stringify(s) ?? String(s)
    } catch {
      shown = typeof s
    }
    return `${UNEXPECTED_STATUS} ${shown.replace(/[^\x20-\x7e]/g, '?').slice(0, 40)}`
  } catch {
    return 'unknown'
  }
}

/**
 * The killed-status canary (decision 0003 §3): after an aborted turn, the status Claude Code reports
 * is a documented `AgentStatus` or absent; anything else moves the stop and kill mapping to
 * `failed` for the process, so a killed agent from then on only has its Codex turn interrupted.
 */
async function statusCanary($: EngineInterface, a: RosterAgent, status: string): Promise<void> {
  if (!status.startsWith(UNEXPECTED_STATUS)) return
  await markFailed($, 'stopKill', 'killedStatusCanary', `after an aborted turn Claude Code reported the status ${status.slice(UNEXPECTED_STATUS.length + 1)}, which is not a documented agent status`, true, a)
}

/** Why a status read after an abort stops the agent, before the agent's own state is read: `killed` only while the kill mapping acts. */
function killWhy(a: RosterAgent, status: string): string {
  if (status !== 'killed') return `status ${status}`
  if (!canAct('stopKill')) return 'stop and kill mapping failed'
  return hasSessionEnded(a) ? 'session ended' : 'killed'
}

/** Whether a TaskStop of the agent is in progress (Task 5f.3, 5f.3b): it, not an abort, stops the agent. */
function isTaskStopActive(a: RosterAgent): boolean {
  return (a.stopsActive ?? 0) > 0 || a.stopDecision !== undefined
}

/**
 * Why an aborted turn stops its Codex agent or only interrupts it (owner decision 15, rows 126,
 * 127): only `killed` stops, and not after the session's end (no `ensure` after `/clear`), nor an
 * agent whose end is read, nor one a stop is already in flight for.
 */
function stopWhy(a: RosterAgent, status: string): string {
  if (status !== 'killed') return `status ${status}`
  // The stop and kill mapping is a cost capability: off once it failed (decision 0003 §3).
  if (!canAct('stopKill')) return 'stop and kill mapping failed'
  if (hasSessionEnded(a)) return 'session ended'
  if (a.isEnded || a.transcript.agentEnded !== undefined) return 'ended'
  if (a.stopInFlight === true) return 'stop in flight'
  if (a.endingStop !== undefined) return 'already stopping'
  if (a.isParked === true) return 'parked'
  return 'killed'
}

/**
 * A create the step settled `lost` and nothing has found since (create-cut-broker/R1). The key alone
 * says it: a create clears it at its start and when it is found (A3c).
 */
function isLostUnread(a: RosterAgent): boolean {
  return a.lostCreate !== undefined && a.creating === undefined
}

/** A creation already settled `lost`, for `afterLostCreate` from a hook that came after the step. */
const LOST_SETTLED: Creation = { settled: Promise.resolve(), outcome: 'lost' }

/**
 * A create in flight at an abort whose reply the abort cut (`lost`; M2c Task 7e, A1): once it
 * settles, it is looked for from this dispatch; what it made is parked (or stopped) when the agent
 * was killed, else its Codex turn is interrupted, as an abort interrupts a running agent's turn.
 * Never throws.
 */
async function afterLostCreate($: EngineInterface, a: RosterAgent, creating: Creation, park: ((how: 'park' | 'stop') => void) | undefined, turnId: string): Promise<void> {
  try {
    await creating.settled
    if (creating.outcome !== 'lost') return
    const link = currentLink()
    const isFound = await resolveLost($, a, link)
    await writeLine($, eventLog, { t: 'lostCreate', agentId: a.agentId, turnId, found: isFound, brokerId: a.brokerId ?? null, then: !isFound ? 'nothing to follow' : park !== undefined ? 'park' : 'interrupt' })
    if (!isFound || link === undefined || a.brokerId === undefined) return
    if (park !== undefined) {
      a.isKilled = true
      park(canAct('park') ? 'park' : 'stop')
      return
    }
    const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/interrupt`, undefined, a.from)
    await logCall($, a, 'Interrupt', r, { reason: 'aborted', turnId })
  } catch {
    // Never throws: an unread landing is left to the session's end and the lease.
  }
}

/** The kill half of an abort that found no Codex agent, then its `abortStatus` line (A2, M2c Task 7g). */
async function finishNoAgent($: EngineInterface, a: RosterAgent, e: CompleteEvent, status: string, why0: string, decision0: string, stopKilled?: (a: RosterAgent, how: 'park' | 'stop') => void): Promise<void> {
  let why = why0
  let decision = decision0
  if (why === 'killed') {
    a.isKilled = true
    decision = 'abandon-create'
    const landing = a.creating
    if (landing !== undefined && !isTaskStopActive(a)) {
      landing.isStopHandedOver = true
      landing.isKilled = true
      decision = 'stop'
    } else if (a.brokerId !== undefined) {
      why = stopWhy(a, status)
      if (why === 'killed' && stopKilled !== undefined) {
        stopKilled(a, 'stop')
        decision = 'stop'
      }
    }
  }
  await writeLine($, eventLog, { t: 'abortStatus', agentId: a.agentId, turnId: e.turnId, status, decision, why })
}

/** How long step 0 holds its create for an abort reading Claude Code's status (A2, M2c Task 7g). */
export const CREATE_HOLD_MS = 2_000

/**
 * Step 0's wait, before it sends its create, for an abort reading Claude Code's status (A2, M2c Task
 * 7g). Bounded at `CREATE_HOLD_MS`: the abort's read is one `$.agent.list()`, which the continuation
 * read bounds at `CONTINUATION_READ_MS` (1 s) beside one event-log write; twice that keeps a read that
 * never answers from holding the create for good, and the abort reads again what went out past it.
 * Loops while a newer abort set a newer hold. Never throws.
 */
export async function awaitCreateHold($: Pick<EngineInterface, 'clock'>, a: RosterAgent): Promise<void> {
  for (let hold = a.createHold; hold !== undefined; hold = a.createHold === hold ? undefined : a.createHold) {
    let timer: { cancel(): void } | undefined
    try {
      await Promise.race([hold, new Promise<void>((resolve) => (timer = $.clock.after(CREATE_HOLD_MS, () => resolve())))])
    } catch {
      await hold
    } finally {
      timer?.cancel()
    }
  }
}

/**
 * How long the continuation read's `$.agent.list()` may take (was `handover.ts` `TRIGGER_READ_MS`): a
 * read that never answers is no continuation (the strict side).
 */
export const CONTINUATION_READ_MS = 1_000

/** What one bounded `$.agent.list()` read answered for an agent (`listEntryOf`). */
type ListEntry = 'absent' | 'listed' | 'unreadable' | 'late'

/**
 * `$.agent.list()` read once for one agent, within `CONTINUATION_READ_MS`: `absent` for an array
 * without the agent, `listed`, `unreadable` for a throw (any text, "no session is bound in this
 * process" included) or an answer that is not a list, `late` past the bound. Never throws.
 */
async function listEntryOf($: Pick<EngineInterface, 'agent' | 'clock'>, agentId: string): Promise<ListEntry> {
  let timer: { cancel(): void } | undefined
  let fire: () => void = () => undefined
  const late = new Promise<'late'>((resolve) => (fire = () => resolve('late')))
  try {
    timer = $.clock.after(CONTINUATION_READ_MS, () => fire())
  } catch {
    // No timer: the read stands unbounded.
  }
  try {
    const l: unknown = await Promise.race([$.agent.list(), late])
    return l === 'late' ? 'late' : !Array.isArray(l) ? 'unreadable' : l.some((x) => (x as { id?: unknown }).id === agentId) ? 'listed' : 'absent'
  } catch {
    return 'unreadable'
  } finally {
    timer?.cancel()
  }
}

/**
 * Whether `$.agent.list()` reads, within `CONTINUATION_READ_MS`, an array without the agent: at a
 * continuation the old process's first read is an empty list (row 163). A throw, an answer that is not
 * a list, and a read past its bound are not. Logs `continuationRead`. Never throws.
 */
async function isUnlistedNow($: EngineInterface, a: RosterAgent, turnId: string | null): Promise<boolean> {
  const read = await listEntryOf($, a.agentId)
  await writeLine($, eventLog, { t: 'continuationRead', agentId: a.agentId, turnId, read })
  return read === 'absent'
}

/**
 * The aborted turn's first read (V2 Task 1, fix round 4; T1-38): f7d9467a read `$.agent.list()` once
 * here, before the deny flush and the Interrupt, for a live Codex agent with nothing else under way
 * (`handover.ts` `handOverOnAbort` and `readTrigger`, f7d9467a lines 398-449, bounded at
 * `TRIGGER_READ_MS`, 1 s). On every version but those of its hand-over, what that read answered
 * handed nothing over and decided nothing: a listed agent, a throw (no throw was held outside 2.1.323
 * and 2.1.325) and a late read went on to today's path, and an absent one too, its hand-over refused
 * for a launcher outside 2.1.323 and 2.1.325. The read is kept, and its answer only logged, so that
 * the status reads below read the host's replies in f7d9467a's order: with the replies running,
 * running and killed, the third, read after the Interrupt, parks the agent. Never throws.
 */
async function firstRead($: EngineInterface, a: RosterAgent, link: unknown, turnId: string | null): Promise<void> {
  const isCandidate =
    link !== undefined &&
    a.brokerId !== undefined &&
    !a.isEnded &&
    a.transcript.agentEnded === undefined &&
    a.isParked !== true &&
    a.isForeign !== true &&
    a.stopInFlight !== true &&
    a.creating === undefined &&
    a.endingStop === undefined &&
    a.isKilled !== true
  if (!isCandidate) return
  const read = await listEntryOf($, a.agentId)
  await writeLine($, eventLog, { t: 'abortFirstRead', agentId: a.agentId, turnId, read })
}

/**
 * A create still in flight when a continuation aborts the agent's turn (the integration review's A2;
 * decision 0003 §4): the old process must never leave the new Codex agent running with nobody
 * following it. Claude Code's list is read now; when it no longer names the agent (a continuation),
 * or `force` says Claude Code no longer lists it and this instance's session end has not begun
 * meanwhile, the landing, whenever it comes, is parked (`park`, the kill's own path: a park, or a
 * stop where the park cannot act). A create that fails leaves nothing to follow. Answers whether it
 * took the landing; the landing's outcome is handled detached, and logged `createAtContinuation`.
 * Since V2 (Task 1) nothing is handed over: this is the path every version the removed hand-over
 * did not list took.
 */
export async function parkAtContinuation($: EngineInterface, a: RosterAgent, creating: Creation, turnId: string | null, park: (how: 'park' | 'stop') => void, force?: string): Promise<boolean> {
  const endsBefore = sessionEndCount()
  const isUnlisted = await isUnlistedNow($, a, turnId)
  // `force` (M2c Task 7e, A2 (b)): the read saw no continuation, but Claude Code no longer lists the
  // agent: the landing is parked, never left running unfollowed. Not where this instance's session
  // end began meanwhile (a removal: the session's end ends it).
  if (!isUnlisted && (force === undefined || sessionEndCount() !== endsBefore || hasSessionEnded(a))) return false
  void (async () => {
    try {
      await creating.settled
      const base = { t: 'createAtContinuation', agentId: a.agentId, turnId, outcome: creating.outcome ?? null, ...(isUnlisted ? {} : { forced: force }) }
      // A1: a create whose reply was lost is looked for from this dispatch, which is not the aborted one.
      const isFound = creating.outcome === 'lost' && (await resolveLost($, a, currentLink()))
      if ((creating.outcome !== 'landed' && !isFound) || a.brokerId === undefined) {
        await writeLine($, eventLog, { ...base, then: 'nothing to follow' })
        return
      }
      // A TaskStop that came meanwhile owns the landing, unless core denied it (the re-review's
      // a2-a4-lifecycle F6, item 3): its decision is waited for, and a denied one leaves the landing here.
      if (a.stopDecision !== undefined && !(await a.stopDecision) && creating.isStopHandedOver !== true) a.stopInFlight = false
      // A kill that came meanwhile owns it too: it is stopped by that path.
      if (creating.isStopHandedOver === true || a.isEnded || a.stopInFlight === true) {
        await writeLine($, eventLog, { ...base, then: 'stopped by its own path' })
        return
      }
      const how = canAct('park') ? 'park' : 'stop'
      a.isKilled = true
      park(how)
      await writeLine($, eventLog, { ...base, then: how })
    } catch {
      // Never throws: an unread landing is left to the session's end and the lease.
    }
  })()
  return true
}

/**
 * A Roster agent's Claude turn ended: nothing is held past it. An aborted turn (Task 3; Task 5h.B,
 * owner decision 15) runs in this fixed order:
 * 0. one bounded `$.agent.list()` read for a live Codex agent with nothing else under way, logged
 *    only (`firstRead`; f7d9467a's hand-over trigger, without the hand-over; V2 Task 1, fix round 4);
 * 1. the guards: a stop in flight, a create in flight, the agent's end, no Codex agent or broker;
 * 2. the unsent deny answers, an answer still in flight among them, all within one bound
 *    (`flushAnswers`; row 128), also on the guards' early returns whenever a broker link exists;
 * 3. `POST /agents/{id}/interrupt`, with a logging-only status read (`statusAtFire`) started beside it;
 * 4. the status Claude Code reports, read once the Interrupt was answered;
 * 5. on `killed` (a person's stop, which Claude Code will not let the model resume, row 126), the
 *    Codex agent's stop through `stopKilled`, which the caller starts detached: neither the
 *    Interrupt nor `next(e)` waits for it;
 * 6. the caller calls `next(e)`.
 * Any other status interrupts only (a continuation reads `unknown`, row 127). A create in flight
 * has nothing to interrupt: on `killed` its landing is stopped (`isStopHandedOver`). With no create
 * sent yet, `killed` sets the agent's kill mark (`isKilled`), so the create is never sent (Task 5h.B
 * review, finding 2). Never throws.
 */
export async function onTurnComplete($: EngineInterface, e: CompleteEvent, stopKilled?: (a: RosterAgent, how: 'park' | 'stop') => void): Promise<void> {
  const a = e.agentId === undefined ? undefined : agents.get(e.agentId)
  if (a === undefined) return
  // F1 (design 8.1): a fork's start that is still open ends with the turn, before anything is awaited.
  if (a.fork !== undefined) decideFork(a.fork, 'ended')
  a.finalEmitted = true
  // The turn is over: a switch to auto mode it recorded is never continued (Task 5j.B review, I2).
  // A switch step still waiting reads this and starts no turn.
  a.autoSwitch = undefined
  // The reason is classified (remediation M4): one outside the documented four fails the stop and
  // kill mapping for the process, and the turn is read as not aborted, as before.
  if (!TURN_REASONS.includes(e.reason)) {
    await markFailed($, 'stopKill', 'turnReasonCanary', `Claude Code ended a Roster agent's turn with the reason ${JSON.stringify(String(e.reason).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40))}, which is not a documented one`, true, a)
    return
  }
  if (e.reason !== 'aborted') {
    // A create whose reply was lost and whose find could not read it (the step's text says it is
    // looked for again once this turn ends; M2c Task 7g, the combined review's create-cut-broker/R1):
    // looked for now, and what it made is parked: nobody follows its turn.
    if (isLostUnread(a) && stopKilled !== undefined) void afterLostCreate($, a, LOST_SETTLED, (how) => stopKilled(a, how), e.turnId)
    return
  }
  const link = currentLink()
  // 0. The first read, as f7d9467a made it, before anything else is read or sent (`firstRead`).
  await firstRead($, a, link, e.turnId)
  const flush = () => (link === undefined ? Promise.resolve() : flushAnswers($, a, 'turn.complete'))
  // 1. The guards. A TaskStop in flight takes precedence: it stops the agent; nothing more is read.
  if (a.stopInFlight === true && !(a.creating !== undefined && !isTaskStopActive(a))) {
    await flush()
    // A create in flight under a TaskStop still waiting on core (M2c Task 7g; the combined review's
    // continuation-lifecycle/F2): a continuation's landing is not left to a stop core may deny. The
    // list is read; on a continuation the landing waits for core's decision, and a denied stop
    // leaves it to the park (`parkAtContinuation`'s F6 (3) read).
    const pending = a.creating
    if (pending !== undefined && stopKilled !== undefined) void parkAtContinuation($, a, pending, e.turnId, (how) => stopKilled(a, how))
    await writeLine($, eventLog, { t: 'abort', agentId: a.agentId, turnId: e.turnId, interrupt: false, why: 'stop in flight' })
    return
  }
  const creating = a.creating
  if (creating !== undefined && !isTaskStopActive(a)) {
    // A create in flight: no Codex agent of this turn to interrupt yet. On `killed`
    // its landing is stopped by the create's own path, as a TaskStop's hand-over is.
    await flush()
    const status = await listStatus($, a.agentId)
    await statusCanary($, a, status)
    const why = killWhy(a, status)
    if (why === 'killed') {
      // The create keeps the hand-over: its landing is stopped (review finding 2).
      a.isKilled = true
      creating.isStopHandedOver = true
      creating.isKilled = true
      // A create that landed while the status was read is past the hand-over's check (`postCreate`
      // reads it in the tick the create settles): its Codex agent is stopped from here (integration
      // review M2; Task 5h.B re-review, FQ1).
      if (creating.outcome === 'landed' && stopWhy(a, status) === 'killed' && stopKilled !== undefined) stopKilled(a, 'stop')
    }
    // Not killed: a continuation's abort (the integration review's A2) parks the landing; it never
    // runs on unfollowed in this process. A status `unknown` the list read did not see as a
    // continuation (a continuation's throw reads unreadable: the re-review's a2-a4-lifecycle F1 (b))
    // parks it too.
    const force = why !== 'killed' && status === 'unknown' ? 'Claude Code no longer lists this agent' : undefined
    const isContinuation = why !== 'killed' && stopKilled !== undefined && (await parkAtContinuation($, a, creating, e.turnId, (how) => stopKilled(a, how), force))
    // A1: a create whose reply this turn's abort cut is looked for from here once it settles, and
    // what it made is parked (killed) or interrupted (another status); a continuation's is handled above.
    if (!isContinuation && stopKilled !== undefined) void afterLostCreate($, a, creating, why === 'killed' ? (how) => stopKilled(a, how) : undefined, e.turnId)
    await writeLine($, eventLog, { t: 'abort', agentId: a.agentId, turnId: e.turnId, interrupt: false, why: 'create in flight' })
    await writeLine($, eventLog, { t: 'abortStatus', agentId: a.agentId, turnId: e.turnId, status, decision: why === 'killed' ? 'stop' : isContinuation ? 'continuation' : 'interrupt-only', why })
    return
  }
  if (a.isEnded || a.transcript.agentEnded !== undefined) {
    await flush()
    // A create whose reply this abort cut, when the step settled it `lost` before this hook read
    // `a.creating` (create-cut-broker/R1, M2c Task 7g): looked for from here, as from the create in
    // flight's branch; killed parks it, anything else interrupts it.
    if (isLostUnread(a) && stopKilled !== undefined) {
      const status = await listStatus($, a.agentId)
      const isPark = killWhy(a, status) === 'killed' || status === 'unknown'
      void afterLostCreate($, a, LOST_SETTLED, isPark ? (how) => stopKilled(a, how) : undefined, e.turnId)
      await writeLine($, eventLog, { t: 'abort', agentId: a.agentId, turnId: e.turnId, interrupt: false, why: 'lost create', status })
      return
    }
    await writeLine($, eventLog, { t: 'abort', agentId: a.agentId, turnId: e.turnId, interrupt: false, why: 'ended' })
    return
  }
  if (a.isParked === true) {
    // Parked (M2c Task 4): no Codex turn runs, so there is nothing to interrupt or park again.
    await flush()
    await writeLine($, eventLog, { t: 'abort', agentId: a.agentId, turnId: e.turnId, interrupt: false, why: 'parked' })
    return
  }
  if (a.brokerId === undefined && a.isForeign !== true) {
    // No Codex agent yet: step 0 has not sent its create (review finding 2). On `killed` the kill
    // mark keeps it from being sent. A create sent while the status was read is handed the stop,
    // and one that landed meanwhile is stopped, so the step and this hook each see the other.
    // A2 (M2c Task 7g; the combined review's continuation-lifecycle/F1): the hold is set before any
    // await, so step 0 sends no create while this reads the status; the check and the mark are one
    // step. Past the hold's bound a create may still go out, and is read again below.
    let release: () => void = () => undefined
    const hold = new Promise<void>((r) => (release = r))
    a.createHold = hold
    try {
      await writeLine($, eventLog, { t: 'abort', agentId: a.agentId, turnId: e.turnId, interrupt: false, why: 'no Codex agent' })
      const status = await listStatus($, a.agentId)
      await statusCanary($, a, status)
      let why = killWhy(a, status)
      let decision = 'interrupt-only'
      // A2 (a) (the re-review's a2-a4-lifecycle F1): Claude Code no longer lists the agent before its
      // create was sent (a continuation, or a list that cannot be read): the create is never sent,
      // so no Codex agent starts in this process with nobody to follow it.
      if (status === 'unknown' && a.creating === undefined && a.brokerId === undefined) {
        a.isContinuedBeforeCreate = 'Claude Code no longer lists this agent'
        decision = 'abandon-create'
      }
      // A create sent past the hold's bound while the status was read (A2, M2c Task 7g): a
      // continuation's landing is parked as a create in flight's is, and one that
      // landed meanwhile is parked; never left to run on unfollowed.
      if (why !== 'killed' && status === 'unknown' && stopKilled !== undefined) {
        // An unsent create needs nothing here: the mark above holds it (and one sent that failed is ended).
        const late = async (): Promise<string | undefined> => {
          const creating = a.creating
          const force = 'Claude Code no longer lists this agent'
          if (creating !== undefined) return (await parkAtContinuation($, a, creating, e.turnId, (how) => stopKilled(a, how), force)) ? 'continuation' : undefined
          if (a.isEnded) return undefined
          if (a.brokerId !== undefined) {
            const how = canAct('park') ? 'park' : 'stop'
            a.isKilled = true
            stopKilled(a, how)
            return how
          }
          return undefined
        }
        if (!isTaskStopActive(a)) decision = (await late()) ?? decision
        else {
          // A TaskStop under way owns the agent only once core lets it stop (M2c Task 7h,
          // lifecycle/REV3). Its decision is waited for detached (core's TaskStop may wait on this
          // very dispatch), and a denied one (or one whose core threw) leaves the landing to the
          // park; one that stops it is the stop's own.
          decision = 'taskstop-pending'
          void taskStopStops(a).then(async (stops) => {
            const outcome = stops === true ? 'the TaskStop stops it' : ((await late()) ?? 'nothing to follow')
            await writeLine($, eventLog, { t: 'abortAfterTaskStop', agentId: a.agentId, turnId: e.turnId, stops: stops ?? null, outcome })
          })
        }
      }
      await finishNoAgent($, a, e, status, why, decision, stopKilled)
    } finally {
      if (a.createHold === hold) a.createHold = undefined
      release()
    }
    return
  }
  if (a.brokerId === undefined || link === undefined) {
    await writeLine($, eventLog, { t: 'abort', agentId: a.agentId, turnId: e.turnId, interrupt: false, why: a.brokerId === undefined ? 'no Codex agent' : 'no broker' })
    return
  }

  // 2. The deny answers the aborted `approve` call could not send (row 128), before the Interrupt.
  await flush()
  // 3. The Interrupt. The status read beside it is logging only: whether Claude Code already
  //    reports the agent `killed` when `turn.complete` fires (row 126).
  const interrupting = callAgent($, link, 'POST', `/agents/${a.brokerId}/interrupt`, undefined, a.from)
  void listStatus($, a.agentId).then((status) => writeLine($, eventLog, { t: 'statusAtFire', agentId: a.agentId, turnId: e.turnId, status }))
  const r = await interrupting
  await logCall($, a, 'Interrupt', r, { reason: 'aborted', turnId: e.turnId })
  // 4. What Claude Code says of the agent once the Interrupt was answered.
  const status = await listStatus($, a.agentId)
  await statusCanary($, a, status)
  // 5. `killed`: the park starts now, detached (M2c Task 4). Re-read here: a TaskStop may have come meanwhile.
  const why = stopWhy(a, status)
  const isPark = why === 'killed' && stopKilled !== undefined
  const how = canAct('park') ? 'park' : 'stop'
  if (isPark) {
    a.isKilled = true
    stopKilled(a, how)
  }
  await writeLine($, eventLog, { t: 'abortStatus', agentId: a.agentId, turnId: e.turnId, status, decision: isPark ? how : 'interrupt-only', why })
  const w = wordsOf(a)
  a.transcript.lines.push(
    r.kind === 'ok'
      ? `The previous ${w.turn} was interrupted when this agent was aborted.`
      : `Interrupting the ${w.turn} when this agent was aborted failed (${describe(r)}); a new turn interrupts it first if it is still running.`,
  )
}
