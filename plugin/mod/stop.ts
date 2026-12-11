// Stopping a Roster agent (decision 0002 §7, §13; plan M2b Task 4).
//
// - TaskStop. A `tool.call` hook on `TaskStop` resolves `task_id` (or the deprecated `shell_id`),
//   by agentId or by name as SendMessage does (`resolveTarget`), to a Roster agent. Anything else
//   goes on untouched; a name several agents hold is refused, naming their agentIds.
// - Every kill parks (M2c Task 4; decision 0003 §4, owner decision 18 as amended): the Codex agent
//   of a live Roster agent is parked in place of today's final stop (`parkAgent`: `POST
//   /agents/{id}/park`, then its events until `agent/parked`, bounded as a stop is). Its processes
//   end, its thread is kept, and Claude Code decides who may resume it. A stop that reaches the mod
//   for an agent already parked leaves it parked (core answers a TaskStop of it itself). A create in
//   flight is still stopped once it lands, as below. The text below says "stop" for the park too.
// - Order (Task 5f.3, rows 114, 115; decision 0002 §13). For a live Roster agent the hook:
//   1. records "stop in flight" (`markStopInFlight`), so the abort core's kill raises (`turn.complete`
//      'aborted') sends no Interrupt;
//   2. calls `next(e)`, so Claude Code stops its own task while it is still running (before, the
//      carrier saw the Codex turn end first and core answered "is not running");
//   3. stops the Codex agent: `POST /agents/{id}/stop`, then a long-poll of the agent's events until
//      `agent/ended`, bounded at about 25 s (5 s interrupt, 5 s archive, 10 s rounds, margin). A stop
//      404 or an events 404 reads `GET /agents/{id}` for the recorded end; past the bound, one
//      `GET /agents/{id}` read says the agent is still ending, with its leftovers and
//      `inconclusive`. The stop reply's own `leftovers` is never the outcome: it is empty while the
//      end procedure runs;
//   4. appends the outcome to what core answered.
// - Core's answer decides step 3 (Task 5f.3 review, finding 1). Only a deny from beneath means "do
//   not stop": it clears the in-flight record, sends no stop, and the deny says the Codex agent was
//   not stopped. Every other answer stops the Codex agent and appends the outcome: a success, core's
//   "is not running" error (an idle agent: parity, row 115), or any other error. The person asked for
//   a stop; core's wording is never matched.
// - A create in flight (review P1): the stop waits for it, then stops the new Codex agent and the
//   step follows no turn. A create not yet sent is never sent (`postCreate`, `roster.ts`).
//   - A profile-mismatch recreate is a create in flight from its stop of the old agent on (Task
//     5f.3b, re-review R1): the stop leaves the old agent to the recreate, its decision abandons the
//     new create (or stops the new agent once it lands), and the result never reports the old end
//     as this agent's: an abandoned recreate's result quotes the recreate's own stop of the old
//     agent as it came out, and so does a later TaskStop (remediation, finding 2).
//   - The wait on a create has the mod's own bound, `STOP_WAIT_MS` (re-review R2). Past it the
//     result says the create has not landed, and the create's own path stops the agent if it lands.
//     The hand-over is kept on the creation, so neither a resume's reset nor a later TaskStop's
//     deny drops it (remediation, findings 1, 3).
// - A failure after `next(e)` is not silent: the `.catch` appends a retry note to core's answer.
// - The end is kept on the record (`agent/ended`, or `GetAgent`'s recorded end), so a second TaskStop
//   still names its status, tier and leftovers.
// - An agent another process started (`isForeign`, `roster.ts`) is not reachable: core stops its
//   task, and the result says no stop could be sent.
// - The same stop and wait end an agent the mod recreates on profile-mismatch (`roster.ts`), and an
//   agent whose aborted turn Claude Code reports `killed` (`turn.complete`, Task 5h.B). A TaskStop
//   while that stop runs waits on it and names its end; it posts no second stop.

import type { EngineInterface, Timer } from 'claude-code'

import { noteFoldedOf } from './accountline'
import { eventLog, logCall, markStopInFlight, resolveAgent, wordsOf, type Creation, type RosterAgent } from './agent'
import { call, describe, type BrokerLink, type Reply } from './broker'
import { MAX_WAIT_SECS, SHAPES, type AgentEnded, type AgentEventsPage, type AgentParked, type AgentState } from './contract.gen'
import { mismatch } from './ensure'
import { resolveLost } from './created'
import { writeLine } from './eventlog'
import { currentLink, reEnsure, retryUnreached, retryUnreachedTold } from './link'
import { canAct } from './capability'
import { endAs } from './agentline'
import { ambiguityText, hasCodexAgent, resolveTarget } from './steer'
import { CODEX_WORDS, describeLeftovers, ingest, isCleanPark, parkDoubt, type Words } from './transcript'
import { noteFacts } from './facts'

/** How long a stop waits for `agent/ended`: 5 s interrupt, 5 s archive, 10 s rounds, and margin. */
export const STOP_WAIT_MS = 25_000
/** The most events polls one stop makes, whatever the clock says (a broker that answers at once). */
export const STOP_POLLS = 50

const PREFIX = 'Subagent Roster'

/**
 * A stop's outcome, in words, and whether the agent is still ending. `isLive`: the stop did not
 * complete because the broker still reports the agent live (Task 5h.C2, re-review R5), so its
 * commands are still running, not of unknown state.
 */
export type StopOutcome = { text: string; isEnding: boolean; isLive?: boolean; isParked?: boolean }

type Options = Readonly<Record<string, unknown>>

/** `agent/ended` in words; `w` names the agent (claude-pool step 5, Task 3: every outcome below takes `w.agent`). */
export function endedText(ev: AgentEnded, w: Words): string {
  return `the ${w.agent} ended (${ev.status}/${ev.reason}, ${ev.tier}); ${describeLeftovers(ev)}`
}

function isAgentEnded(x: unknown): x is AgentEnded {
  return typeof x === 'object' && x !== null && (x as { type?: unknown }).type === 'agent/ended' && mismatch(SHAPES.AgentEnded, x) === undefined
}

/**
 * Records an ended agent's end as `GET /agents/{id}` read it, in words, so a later TaskStop names it
 * (Task 5f.3). The stop's own read, a resume's (`endFromState`, `roster.ts`) and the heartbeat's
 * (`session.ts`) all record it, and mark it read (`isEndRead`, Task 5h.C2).
 */
export function recordStateEnd(a: RosterAgent, s: AgentState): string {
  a.isEnded = true
  a.isEndRead = true
  a.abandonedRecreate = undefined
  a.recordedEnd = `the ${wordsOf(a).agent} ended (${s.endStatus ?? 'ended'}/${s.endReason ?? 'unknown'}, ${s.tier}); ${describeLeftovers(s)}`
  return a.recordedEnd
}

/** Records that the broker has no record of the agent (a 404 on its read), in words. */
export function recordNoRecord(a: RosterAgent, r: Exclude<Reply, { kind: 'ok' }>): string {
  a.isEnded = true
  a.abandonedRecreate = undefined
  a.recordedEnd = `the broker has no record of the ${wordsOf(a).agent} (${describe(r)}); leftovers unknown`
  return a.recordedEnd
}

/** Why the wait for `agent/ended` ended without it: the 25 s bound, or the poll cap (M2b Task 4 review, M-6). */
type WaitEnd = 'bound' | 'polls'

/**
 * One `GET /agents/{id}` read, in words; `waited` says how the wait for `agent/ended` ran out, if it
 * did. A read no broker ran (a broker that ended idle) is sent once more after one `ensure` (Install,
 * C2), with the `brokerPath` option `configured`.
 */
async function readEnd($: EngineInterface, a: RosterAgent, link: BrokerLink, configured: unknown, waited?: WaitEnd): Promise<StopOutcome> {
  const w = wordsOf(a)
  const r = await retryUnreached($, configured, link, (at) => call<AgentState>($, at, 'GET', `/agents/${a.brokerId}`))
  await logCall($, a, 'GetAgent', r, { why: 'stop', ...(r.kind === 'ok' ? { state: r.body.status, endStatus: r.body.endStatus ?? null, endReason: r.body.endReason ?? null } : {}) })
  if (r.kind === 'ok') {
    const s = r.body
    const wrong = mismatch(SHAPES.AgentState, s)
    if (wrong !== undefined) return { text: `the broker's agent reply is outside the contract (${wrong}); leftovers unknown`, isEnding: false }
    if (s.status === 'ended') return { text: recordStateEnd(a, s), isEnding: false }
    if (s.status === 'ending') {
      const when = waited === 'bound' ? ` after ${Math.round(STOP_WAIT_MS / 1000)} s` : waited === 'polls' ? ` after ${STOP_POLLS} event polls without agent/ended` : ''
      const left = s.leftovers.length === 0 ? 'no leftovers listed yet' : describeLeftovers({ leftovers: s.leftovers, inconclusive: false })
      return { text: `the ${w.agent} is still ending${when} (${s.tier}); so far ${left}; inconclusive: ${s.inconclusive}`, isEnding: true }
    }
    return { text: `the broker still reports the ${w.agent} ${s.status}; leftovers unknown`, isEnding: false, isLive: true }
  }
  if (r.kind === 'http' && r.status === 404) return { text: recordNoRecord(a, r), isEnding: false }
  return { text: `reading the ${w.agent}'s end failed (${describe(r)}); leftovers unknown`, isEnding: false }
}

/**
 * Stops the agent's Codex agent and waits a bounded time for its end. Records "stop in flight"
 * first. Never throws for a broker failure: the outcome says what is known.
 */
export async function stopAgent($: EngineInterface, options: Options, a: RosterAgent): Promise<StopOutcome> {
  markStopInFlight(a)
  const link = currentLink() ?? (await reEnsure($, options.brokerPath))
  if (link === undefined) return { text: 'the broker is unavailable, so the stop was not sent; leftovers unknown', isEnding: false }
  // A broker that ended idle is started again and the stop sent once more (Install, C2): that
  // `ensure` is the stop's one, and the fallback below runs no other.
  const { reply: r, ensured } = await retryUnreachedTold($, options.brokerPath, link, (at) => call<AgentState>($, at, 'POST', `/agents/${a.brokerId}/stop`))
  await logCall($, a, 'StopAgent', r, r.kind === 'ok' ? { state: r.body.status } : {})
  if (r.kind === 'http' && r.status === 404) return readEnd($, a, currentLink() ?? link, options.brokerPath)
  if (r.kind === 'down' || r.kind === 'unauthorized') {
    // A broker that restarted reconciles the agent itself; the new one has its record.
    const again = ensured !== undefined ? ensured.fresh : await reEnsure($, options.brokerPath)
    if (again === undefined) return { text: `the stop failed (${describe(r)}) and the broker is unavailable; leftovers unknown`, isEnding: false }
    return readEnd($, a, again, options.brokerPath)
  }
  if (r.kind !== 'ok') return { text: `the stop failed (${describe(r)}); leftovers unknown`, isEnding: false }
  return awaitEnd($, a, currentLink() ?? link, options)
}

/**
 * Waits a bounded time for the agent's `agent/ended` (`STOP_WAIT_MS`, `STOP_POLLS`), as a stop does,
 * with no stop posted: a stop's, and a resume's of a parked agent whose end began (the M2c Task 4
 * remediation, R5). Never throws for a broker failure.
 */
export async function awaitEnd($: EngineInterface, a: RosterAgent, link: BrokerLink, options: Options = {}): Promise<StopOutcome> {
  // The reply's leftovers are not the outcome: wait for `agent/ended`. The agent's own cursor is
  // left alone, so its carrier still reads every event; an `agent/ended` its carrier read first is
  // taken from the record (the stop's own poll would start past it).
  const deadline = (await $.clock.now()) + STOP_WAIT_MS
  let cursor = a.transcript.cursor
  const ended = async (ev: AgentEnded): Promise<StopOutcome> => {
    a.isEnded = true
    // Kept, so a second TaskStop still names the end (its status, tier and leftovers).
    a.transcript.agentEnded ??= ev
    await writeLine($, eventLog, { t: 'stopEnded', agentId: a.agentId, brokerId: a.brokerId, status: ev.status, reason: ev.reason, leftovers: ev.leftovers.length, inconclusive: ev.inconclusive })
    return { text: endedText(ev, wordsOf(a)), isEnding: false }
  }
  for (let i = 0; i < STOP_POLLS; i++) {
    const now = await $.clock.now()
    if (now >= deadline) break
    const read = a.transcript.agentEnded
    if (read !== undefined) return ended(read)
    const wait = Math.max(1, Math.min(MAX_WAIT_SECS, Math.ceil((deadline - now) / 1000)))
    const p = await call<AgentEventsPage>($, link, 'GET', `/agents/${a.brokerId}/events?after=${cursor}&wait=${wait}`)
    if (p.kind === 'ok' && mismatch(SHAPES.AgentEventsPage, p.body) === undefined) {
      // A4 (feature fix round 2, F4): the broker drops what this poll passes, and no reader may come
      // after the end, so the page's facts are noted before the end is taken.
      noteFacts(a, p.body.events, cursor)
      const ev = p.body.events.map((x) => x.data).find(isAgentEnded)
      if (ev !== undefined) return ended(ev)
      const c = Number(p.body.cursor)
      if (Number.isSafeInteger(c) && c > cursor) cursor = c
      continue
    }
    // An events 404 is an agent already evicted: its end is recorded. Any other failure: one read.
    return readEnd($, a, link, options.brokerPath)
  }
  return readEnd($, a, link, options.brokerPath, (await $.clock.now()) >= deadline ? 'bound' : 'polls')
}

/**
 * `agent/parked` in words (M2c Task 4; decision 0003 §4). Only a clean park (conclusive, no
 * leftovers, its interrupt confirmed) says the processes were ended; any other names what is known
 * (the M2c Task 4 remediation, R6). A Workflow agent's promises no resume: nothing resumes one
 * (claude-pool step 5, Task 5).
 */
export function parkedText(ev: Pick<AgentParked, 'tier' | 'leftovers' | 'inconclusive' | 'interruptConfirmed'>, w: Words, isWorkflow = false): string {
  const resumes = isWorkflow ? '' : ', so a resume continues it on the same thread'
  if (isCleanPark(ev)) return `the ${w.agent} was parked (${ev.tier}): its processes were ended and its thread is kept${resumes}; ${describeLeftovers(ev)}`
  return `the ${w.agent} was parked (${ev.tier}) and its thread is kept${resumes}, but the park could not confirm that its processes ended: ${parkDoubt(ev, w)}`
}

function isAgentParked(x: unknown): x is AgentParked {
  return typeof x === 'object' && x !== null && (x as { type?: unknown }).type === 'agent/parked' && mismatch(SHAPES.AgentParked, x) === undefined
}

/** Records the park on the agent: no Codex turn is active from now on (`isTurnActive`), and a later TaskStop names it. */
function markParked(a: RosterAgent, text: string): string {
  a.isParked = true
  a.parkedText = text
  return text
}

/**
 * Parks the agent's Codex agent (M2c Task 4; decision 0003 §4): `POST /agents/{id}/park`, then the
 * agent's events, from a cursor of its own, until `agent/parked`, bounded as a stop is
 * (`STOP_WAIT_MS`, `STOP_POLLS`). The agent counts as parked from the park's reply on, so no
 * Codex turn is active by the mod's record while the park runs. An `agent/ended` meanwhile (the
 * session's end, the lease) is the agent's end. Records "stop in flight" first, as a stop does, so
 * the abort a TaskStop's kill raises sends no Interrupt. Never throws for a broker failure.
 *
 * `post === false` (claude-pool step 2, Task 4): the broker has parked the agent, or is parking it,
 * at a usage-limit refusal, as an answer of the continue route proved. Nothing is posted: the
 * agent counts as parked (while this park is current, until a read finds it live) and only the wait
 * runs. While a refused Claude turn's chain counts its parks (`parksDue`), the wait, in both modes,
 * resolves on a read `agent/parked` only once no counted park is due, and a page's own
 * `agent/parked` counts only through `ingest`. With `parksDue` unset (every Codex agent) the wait is
 * as it always was.
 *
 * The park at rest (claude-pool step 2, Task 7): a Claude agent whose last continue answer proved it
 * `Parked` with no park of its own to come (`parkedAtRest`: a 409 `folder-busy` or a wait taken),
 * with no counted park due, keeps the `agent/parked` already read. The POST still goes (it clears the
 * refusal in the broker), and the wait resolves at once on that park, with no 25 s wait for a park
 * that never comes. `parkedAtRest` is cleared after the POST. A Codex agent never sets it.
 */
export async function parkAgent($: EngineInterface, options: Options, a: RosterAgent, post = true): Promise<StopOutcome> {
  markStopInFlight(a)
  // A resume that comes while this park runs supersedes it (the M2c Task 4 remediation, R4): its
  // turn is not parked, so this park marks nothing once a resume came (`resumeParked` counts it).
  const generation = (a.parkGeneration ?? 0) + 1
  a.parkGeneration = generation
  const isCurrent = () => a.parkGeneration === generation
  const recordParked = (text: string): string => (isCurrent() ? markParked(a, text) : text)
  const link = currentLink() ?? (await reEnsure($, options.brokerPath))
  if (link === undefined) return { text: 'the broker is unavailable, so the park was not sent; leftovers unknown', isEnding: false }
  const t = a.transcript
  if (post) {
    // The park reads the agent's events from the transcript's own cursor and feeds what it reads into
    // the transcript (only what is past that cursor, so a carrier still following the turn reads
    // nothing twice): the turn's end and the park itself are the agent's record for its next turn,
    // which would otherwise read the events this poll took past as dropped. An `agent/parked` the
    // carrier read first is taken from the record (`agentParked`), cleared here for this park.
    // A Claude agent parked at rest (claude-pool step 2, Task 7): no park of its own is still to come,
    // so the `agent/parked` already read, the refusal's own park, is the one this park resolves on.
    if (!(a.parkedAtRest === true && t.parksDue === 0)) t.agentParked = undefined
    // That `ensure` is the park's one (Install, C2): the fallback below runs no other.
    const { reply: r, ensured } = await retryUnreachedTold($, options.brokerPath, link, (at) => call<AgentState>($, at, 'POST', `/agents/${a.brokerId}/park`))
    a.parkedAtRest = undefined
    await logCall($, a, 'ParkAgent', r, r.kind === 'ok' ? { state: r.body.status } : {})
    if ((r.kind === 'http' && (r.status === 404 || (r.status === 409 && r.code === 'agent-ended'))) || r.kind === 'down' || r.kind === 'unauthorized') {
      const at = r.kind === 'http' ? (currentLink() ?? link) : ensured !== undefined ? ensured.fresh : await reEnsure($, options.brokerPath)
      if (at === undefined) return { text: `the park failed (${describe(r)}) and the broker is unavailable; leftovers unknown`, isEnding: false }
      return readEnd($, a, at, options.brokerPath)
    }
    if (r.kind !== 'ok') return { text: `the park failed (${describe(r)}); leftovers unknown`, isEnding: false }
    // An agent still booting (a continue's boot) records this park and runs it when the boot ends:
    // one more `agent/parked` is due (claude-pool step 2, Task 4).
    if (t.parksDue !== undefined && r.body.status === 'active') t.parksDue += 1
  }
  if (isCurrent()) a.isParked = true
  // A park that posted nothing counted the agent parked on the continue's answer alone: a read that
  // finds it live undoes that (claude-pool step 2, Task 4).
  const readLive = async (o: Promise<StopOutcome>): Promise<StopOutcome> => {
    const end = await o
    if (!post && end.isLive === true && isCurrent()) a.isParked = undefined
    return end
  }
  const deadline = (await $.clock.now()) + STOP_WAIT_MS
  const parkedOf = async (parked: AgentParked): Promise<StopOutcome> => {
    await writeLine($, eventLog, { t: 'parked', agentId: a.agentId, brokerId: a.brokerId, leftovers: parked.leftovers.length, inconclusive: parked.inconclusive, interruptConfirmed: parked.interruptConfirmed, superseded: !isCurrent() })
    return { text: recordParked(parkedText(parked, wordsOf(a), a.workflow !== undefined)), isEnding: false, isParked: true }
  }
  for (let i = 0; i < STOP_POLLS; i++) {
    const now = await $.clock.now()
    if (now >= deadline) break
    const read = t.agentParked
    // A refused Claude turn's chain (claude-pool step 2, Task 4): only once no counted park is due.
    if (read !== undefined && (t.parksDue === undefined || t.parksDue === 0)) return parkedOf(read)
    const wait = Math.max(1, Math.min(MAX_WAIT_SECS, Math.ceil((deadline - now) / 1000)))
    const after = a.transcript.cursor
    const p = await call<AgentEventsPage>($, link, 'GET', `/agents/${a.brokerId}/events?after=${after}&wait=${wait}`)
    if (p.kind === 'ok' && mismatch(SHAPES.AgentEventsPage, p.body) === undefined) {
      const fresh = p.body.events.filter((x) => Number(x.seq) > a.transcript.cursor)
      if (fresh.length > 0) {
        const from = Math.max(after, a.transcript.cursor)
        // A4 (feature fix round 1, I2): the next carrier reads after these events, so their facts are noted here.
        noteFacts(a, fresh, from)
        ingest(a.transcript, from, fresh, wordsOf(a), a.workflow !== undefined)
      }
      // A move or a skip this page told (claude-pool step 2, Task 5): a toast, never a line. A5a Task
      // 10 (fix round 1, T10-2): its blocks first, in this step, for the call that serves now.
      await noteFoldedOf($, a)
      const data = p.body.events.map((x) => x.data)
      const ended = data.find(isAgentEnded)
      if (ended !== undefined) {
        a.isEnded = true
        a.isParked = undefined
        a.transcript.agentEnded ??= ended
        return { text: endedText(ended, wordsOf(a)), isEnding: false }
      }
      // In a refused Claude turn's chain a page's park counts only through `ingest` (Task 4).
      const parked = t.parksDue === undefined ? data.find(isAgentParked) : undefined
      if (parked !== undefined) return parkedOf(parked)
      continue
    }
    return readLive(readEnd($, a, link, options.brokerPath))
  }
  // Past the bound: one read. A parked state is still a park (it may not have completed).
  const s = await retryUnreached($, options.brokerPath, link, (at) => call<AgentState>($, at, 'GET', `/agents/${a.brokerId}`))
  await logCall($, a, 'GetAgent', s, { why: 'park', ...(s.kind === 'ok' ? { state: s.body.status } : {}) })
  if (s.kind === 'ok' && mismatch(SHAPES.AgentState, s.body) === undefined && s.body.status === 'parked') {
    const when = (await $.clock.now()) >= deadline ? ` after ${Math.round(STOP_WAIT_MS / 1000)} s` : ` after ${STOP_POLLS} event polls without agent/parked`
    return { text: recordParked(`the ${wordsOf(a).agent} is still being parked${when} (${s.body.tier}); its thread is kept`), isEnding: false, isParked: true }
  }
  return readLive(readEnd($, a, link, options.brokerPath, (await $.clock.now()) >= deadline ? 'bound' : 'polls'))
}

/** Appends the outcome to what Claude Code's own TaskStop answered. */
function appendOutcome<R>(r: R, text: string): R {
  const x = r as { deny?: unknown; result?: unknown; isError?: unknown; context?: readonly string[] }
  if (typeof x.deny === 'string') return { deny: `${x.deny}\n\n${text}` } as R
  const result = typeof x.result === 'object' && x.result !== null ? (x.result as Record<string, unknown>) : undefined
  if (result !== undefined && typeof result.message === 'string' && x.isError !== true) {
    return { result: { ...result, message: `${result.message}\n\n${text}` } } as R
  }
  return { ...(r as object), context: [...(x.context ?? []), text] } as R
}

type StopEvent = { tool: string; task_id?: unknown; shell_id?: unknown }

function taskIdOf(e: StopEvent): string | undefined {
  return typeof e.task_id === 'string' ? e.task_id : typeof e.shell_id === 'string' ? e.shell_id : undefined
}

/** Core's TaskStop answer, as far as the stop needs it. */
type CoreStop = 'stopped' | 'error' | 'denied'

/**
 * What core's TaskStop answered: a deny from beneath (the one answer that keeps the Codex agent
 * running), an error (its "is not running" for an idle agent, row 115, or any other), or a success.
 * Core's wording is never matched: every answer but a deny stops the Codex agent (review finding 1).
 */
function coreStop(r: unknown): CoreStop {
  const x = r as { deny?: unknown; isError?: unknown } | undefined
  if (x === undefined || x === null || typeof x !== 'object') return 'stopped'
  if (typeof x.deny === 'string') return 'denied'
  return x.isError === true ? 'error' : 'stopped'
}

/** What a deny from beneath carries: the Codex agent was not stopped (its state was not read). */
const NOT_STOPPED = (w: Words): string => `${PREFIX}: TaskStop was denied, so the ${w.agent} was not stopped.`
/** What a deny adds when an earlier TaskStop handed its stop over to a create still in flight (remediation, finding 3). */
const HANDED_OVER_HOLDS = (w: Words): string => `An earlier TaskStop's stop still holds: no turn will be followed, and once the create lands its ${w.agent} is stopped.`

/** A recreate's own stop of its old Codex agent, quoted as it came out (Task 5f.3b remediation, finding 2). */
export function recreateStopText(oldEnd: string | undefined): string {
  return `the recreate's stop of the old Codex agent: ${oldEnd ?? 'its outcome is unknown'}`
}

/**
 * What a later TaskStop names of an agent whose recreate was abandoned before its new create was
 * sent: by a TaskStop (Task 5f.3b remediation, finding 2), or by Claude Code's kill (Task 5h.B
 * review, finding 2).
 */
export function abandonedRecreateText(oldEnd: string | undefined, by: 'TaskStop' | 'killed' = 'TaskStop'): string {
  const who = by === 'killed' ? 'Claude Code killed this agent' : 'a TaskStop stopped its recreate'
  return `${who} before the new Codex agent was created; ${recreateStopText(oldEnd)}`
}

/** What a second TaskStop says of an agent whose end the mod already read. */
function alreadyEnded(a: RosterAgent): string {
  // An abandoned recreate first: the transcript's `agent/ended` is the old agent's (finding 2).
  const w = wordsOf(a)
  if (a.abandonedRecreate !== undefined) return `the ${w.agent} had already ended: ${a.abandonedRecreate}`
  const ended = a.transcript.agentEnded
  if (ended !== undefined) return `the ${w.agent} had already ended: ${endedText(ended, w)}`
  if (a.recordedEnd !== undefined) return `the ${w.agent} had already ended: ${a.recordedEnd}`
  return `the ${w.agent} had already ended`
}

/**
 * `TaskStop` of a Roster agent (Task 5f.3): Claude Code stops its own task first, then the Codex
 * agent is stopped through the broker and its end waited for, and the outcome is appended.
 */
export async function serveTaskStop<R>($: EngineInterface, e: StopEvent, next: (e: StopEvent) => Promise<R>, options: Options): Promise<R | { deny: string }> {
  const id = taskIdOf(e)
  if (id === undefined) return next(e)
  const target = await resolveTarget($, id)
  if (target.kind === 'other') return next(e)
  if (target.kind === 'ambiguous') {
    await writeLine($, eventLog, { t: 'stop', to: id, outcome: 'ambiguous', ids: target.ids })
    return { deny: ambiguityText(id, target.ids, 'stop', hasCodexAgent(target.ids)) }
  }
  const a = target.a
  const log = (outcome: string, core: CoreStop) => writeLine($, eventLog, { t: 'stop', agentId: a.agentId, brokerId: a.brokerId ?? null, core, outcome })
  // A recreate in flight is not an ended agent, though its old Codex agent may have ended (re-review R1).
  if (a.isForeign === true || (a.isEnded && a.creating === undefined)) {
    // A claim in flight for this agent (M2c Task 5) is cut off: one that lands after this TaskStop
    // is not followed, and its Codex agent is parked (the Task 5 remediation, R4, as amended: `claimStep`).
    if (a.claiming !== undefined) a.claiming.cut ??= 'a TaskStop of this agent came first'
    // Nothing to stop through the broker: core stops its task, and the result says why.
    const r = await next(e)
    const outcome =
      a.claiming !== undefined
        ? "this Claude Code process was still claiming this agent's Codex agent from the earlier process of this conversation; if the claim lands, this process parks it (its thread kept, so a later resume starts a turn on it)"
        : a.isForeign === true
        ? "this Claude Code process has no record of this agent's Codex agent (another process of this conversation started it), so no stop could be sent; it ends when that earlier session ends or within about 90 s of its last heartbeat, or, when that session handed it over at a continuation and no process claimed it, when the hand-over's window passes, about 160 s after the hand-over"
        : a.brokerId === undefined
          ? `no ${wordsOf(a).agent} was running for this agent (its create failed, or was never sent)`
          : alreadyEnded(a)
    await log(outcome, coreStop(r))
    return appendOutcome(r, `${PREFIX}: ${outcome}.`)
  }

  // An agent already parked (M2c Task 4; decision 0003 §4): Claude Code answers a TaskStop of it
  // itself (it is not running), so this is defensive. The Codex agent stays parked with its thread,
  // and nothing is sent.
  if (a.isParked === true && a.endingStop === undefined && a.creating === undefined) {
    const r = await next(e)
    const outcome = `the ${wordsOf(a).agent} was already parked, so nothing more was sent; its thread is kept (${a.parkedText ?? 'its park is in progress'})`
    await log(outcome, coreStop(r))
    return appendOutcome(r, `${PREFIX}: ${outcome}.`)
  }

  // 1. A stop is in flight: the abort core's kill raises sends no Interrupt, and a create not yet
  //    sent is never sent (`postCreate`, `roster.ts`).
  markStopInFlight(a)
  a.stopsActive = (a.stopsActive ?? 0) + 1
  try {
    return await stopInProgress($, e, next, options, a, log)
  } finally {
    a.stopsActive = Math.max(0, (a.stopsActive ?? 1) - 1)
  }
}

/** Waits for a create in flight, at most `ms`: whether it settled. */
async function settledWithin($: EngineInterface, c: Creation, ms: number): Promise<boolean> {
  let timer: Timer | undefined
  const bound = new Promise<false>((resolve) => {
    timer = $.clock.after(ms, () => resolve(false))
  })
  try {
    return await Promise.race([c.settled.then(() => true as const), bound])
  } finally {
    timer?.cancel()
  }
}

/** The outcome of a TaskStop whose decision is to stop, once any create in flight is settled or waited for. */
async function stopOutcome($: EngineInterface, options: Options, a: RosterAgent, pending: Creation | undefined, wasCreating = false): Promise<string> {
  const w = wordsOf(a)
  if (pending !== undefined) {
    // The wait on a create in flight has the mod's own bound (re-review R2): the broker bounds
    // neither `thread/start` nor this call.
    if (!(await settledWithin($, pending, STOP_WAIT_MS))) {
      // A create that settled meanwhile is handled below (its outcome is read here, not assumed), so the agent is
      // stopped once, by this TaskStop or by the create's own path.
      if (pending.outcome === undefined) {
        pending.isStopHandedOver = true
        return `its ${w.agent}'s ${pending.isRecreate ? 're' : ''}create had not landed after ${Math.round(STOP_WAIT_MS / 1000)} s; no turn will be followed, and once the create lands its ${w.agent} is stopped`
      }
    }
    if (pending.outcome === 'abandoned') {
      // The recreate's own stop of the old agent is quoted as it came out, never claimed (finding 2).
      // A recreate is a Codex agent's only: a Claude agent runs in bypassPermissions only.
      return pending.isRecreate
        ? `its Codex agent was being recreated for a sandboxed mode, and the new one was never created; ${recreateStopText(pending.oldEnd)}`
        : `no ${w.agent} was running for this agent; none was created for this turn`
    }
    if (pending.outcome === 'failed') return `no ${w.agent} was running for this agent (its ${pending.isRecreate ? 're' : ''}create failed)`
    // A create whose reply was cut (create-cut-broker/R1, M2c Task 7g): looked for, and what it made
    // is stopped here, never read as an end it never had.
    if (pending.outcome === 'lost') {
      if (!(await resolveLost($, a, currentLink()))) {
        return a.lostCreate === undefined
          ? `no ${w.agent} was running for this agent (its create was cut, and the broker created none)`
          : `whether its ${w.agent} was created could not be read (the create's reply was cut); the end of this Claude Code session ends it, should it exist`
      }
      const stopped = (await stopAgent($, options, a)).text
      return `its ${w.agent}'s create reply was cut, and the agent it made was found and stopped: ${stopped}`
    }
    // Landed after Claude Code killed the agent: the create's own path stops it (Task 5h.B).
    const killed = await killedStop($, options, a)
    if (killed !== undefined) return killed
    // Landed: the new Codex agent is stopped here.
    if (a.isEnded) return alreadyEnded(a)
    const stopped = (await stopAgent($, options, a)).text
    return `its ${w.agent} was created while the stop was in flight, and was stopped once the create landed: ${stopped}`
  }
  if (a.brokerId === undefined) {
    // Ended here: the create failed while core answered. Not ended: the create is abandoned.
    return a.isEnded ? `no ${w.agent} was running for this agent (its create failed, or was never sent)` : `no ${w.agent} was running for this agent; none will be created for this turn`
  }
  // A park (or a create's stop) an abort Claude Code reported `killed` started (Task 5h.B): its
  // outcome, and no second call.
  const killed = await killedStop($, options, a)
  if (killed !== undefined) return killed
  if (a.isEnded) return alreadyEnded(a)
  // Every kill parks, a model's TaskStop included (M2c Task 4; owner decision 18 as amended), while
  // the park can act (a cost capability: off only once failed, decision 0003 §3). A create that was
  // in flight when this TaskStop began and landed before core answered is stopped, as a create in
  // flight is (step 0 then says so: `postCreate`, `roster.ts`).
  return (await (canAct('park') && !wasCreating ? parkAgent($, options, a) : stopAgent($, options, a))).text
}

/**
 * A stop an abort Claude Code reported `killed` started (Task 5h.B), once it settled: what the
 * TaskStop says of it, with no second stop. Undefined when there is none. One that did not
 * complete (the agent neither ended nor ending) is tried again here (review finding 3), and its
 * outcome replaces the failed one on the agent (`endingStop`), so a later resume or TaskStop names it.
 * The one a Claude turn's end started (`parkCause`; claude-pool step 5, Task 5) is named by that end.
 */
async function killedStop($: EngineInterface, options: Options, a: RosterAgent): Promise<string | undefined> {
  if (a.endingStop === undefined) return undefined
  const isPark = a.endingKind === 'park'
  const isTurnEnd = a.parkCause === 'turnEnd'
  const when = isTurnEnd ? 'its last turn ended' : 'it was killed'
  const o = await a.endingStop
  const w = wordsOf(a)
  if (isPark && o.isParked === true) return isTurnEnd ? `the ${w.agent} was already parked when this agent's last turn ended: ${o.text}` : `the ${w.agent} was parked when it was killed: ${o.text}`
  if (a.isEnded || o.isEnding) return `the ${w.agent} was stopped when ${when}: ${o.text}`
  const again = (isPark ? parkAgent($, options, a) : stopAgent($, options, a)).catch((x: unknown) => ({ text: `the ${isPark ? 'park' : 'stop'} failed (${x instanceof Error ? x.message : String(x)}); leftovers unknown`, isEnding: false }))
  a.endingStop = again
  const end = await again
  return isPark
    ? `the ${w.agent}'s park when ${when} did not complete (${o.text}); this TaskStop tried the park again: ${end.text}`
    : `the ${w.agent}'s stop when ${when} did not complete (${o.text}); this TaskStop tried the stop again: ${end.text}`
}

/** Steps 2-4 of a TaskStop of a live Roster agent, once the stop is marked in flight. */
async function stopInProgress<R>(
  $: EngineInterface,
  e: StopEvent,
  next: (e: StopEvent) => Promise<R>,
  options: Options,
  a: RosterAgent,
  log: (outcome: string, core: CoreStop) => Promise<void>,
): Promise<R | { deny: string }> {
  // A create in flight when the TaskStop began: its Codex agent is stopped, never parked (M2c Task 4).
  const wasCreating = a.creating !== undefined
  let decide!: (stop: boolean) => void
  const decision = new Promise<boolean>((resolve) => (decide = resolve))
  a.stopDecision = decision
  const keep = () => {
    if (a.stopDecision === decision) a.stopDecision = undefined
    decide(false)
  }
  // 2. Core stops its own task while it is still running.
  let r: R
  try {
    r = await next(e)
  } catch (x) {
    keep()
    throw x
  }
  const core = coreStop(r)
  if (core === 'denied') {
    // The one answer that means "do not stop": nor is Codex stopped, and a later abort interrupts.
    a.stopInFlight = undefined
    keep()
    // A stop an earlier TaskStop handed over to the create still holds (`postCreate` reads it from the
    // creation), so the deny says so rather than contradict it (remediation, finding 3).
    const held = a.creating?.isStopHandedOver === true
    await log(held ? "not stopped: TaskStop was denied; an earlier TaskStop's stop still holds" : 'not stopped: TaskStop was denied', core)
    const w = wordsOf(a)
    return appendOutcome(r, held ? `${NOT_STOPPED(w)} ${HANDED_OVER_HOLDS(w)}` : NOT_STOPPED(w))
  }
  // 3. The Codex agent, with the bounded wait for its end. A create in flight (a first create, or a
  //    recreate from its stop of the old agent on) is waited for first, at most `STOP_WAIT_MS`
  //    (review P1, re-review R1, R2): once it lands, the new Codex agent is stopped. A create not yet
  //    sent reads this decision itself before it is sent, and is abandoned (`postCreate`, `roster.ts`;
  //    M2c Task 7h: no tick between the two is needed).
  decide(true)
  // The line under the Agent row (desktop plan, Task K1, E3 and E4): a TaskStop's stop or park.
  void endAs($, a, 'stopped')
  const outcome = await stopOutcome($, options, a, a.creating, wasCreating)
  await log(outcome, core)
  // 4. The outcome, on what core answered.
  return appendOutcome(r, `${PREFIX}: ${outcome}.`)
}

/** The note a stop that failed after core's TaskStop ran carries (Task 5f.3): never core's answer alone. */
export function stopRetry(w: Words): string {
  return `${PREFIX}: the ${w.agent}'s stop did not complete; try TaskStop again.`
}
/** A Codex agent's retry note: today's text. */
export const STOP_RETRY = stopRetry(CODEX_WORDS)

/**
 * The TaskStop hook's `.catch`. A Roster agent's stop that failed before `next(e)` is refused (the
 * model can retry). One that failed after it (core stopped its task, the broker stop did not
 * complete) answers what core answered with the retry note, and the stop is no longer in flight.
 * Any other goes on.
 */
export function stopCaught<R>(e: StopEvent, next: ((e: StopEvent) => Promise<R>) & { readonly called?: boolean }): Promise<R> | { deny: string } {
  const id = taskIdOf(e)
  const a = id === undefined ? undefined : resolveAgent(id)
  if (a === undefined) return next(e)
  if (next.called === true) {
    if (a.isEnded || a.isForeign === true) return next(e)
    a.stopInFlight = undefined
    return next(e).then((r) => appendOutcome(r, stopRetry(wordsOf(a))))
  }
  return { deny: `${PREFIX}: the stop hook failed, so the ${wordsOf(a).agent} was not stopped; try TaskStop again.` }
}
