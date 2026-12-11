// Hand-over by consent (plan M2c Task 5; decision 0003 §5, §8; owner decisions 19 and 21): a
// session continuation moves a running Roster agent's Codex agent to the conversation's new
// Claude Code process, with its turn, commands and pending approvals running on through the gap.
//
// - The old instance (`handOverOnAbort`, from `steer.ts` `onTurnComplete`): at an aborted
//   `turn.complete` of an agent with a live Codex agent, it reads `$.agent.list()` first, before any
//   deny flush or Interrupt. Only when that read holds no entry for the agent (a continuation: the
//   old process's first read there is an empty list, rows 163 and Task 5's continuation rows; every
//   other abort kind reads the agent listed, row 160 and the Task 5 remediation's stop rows, but a
//   person's removal of a continued session from the session list, whose first read throws; an
//   answer that is not a list, every throw and a read past its bound are the strict side) does it send `POST
//   /agents/{id}/handover {claudeAgentId, claudeSessionId, cursor, state}`, and then nothing else:
//   no deny, no Interrupt. The record is marked (`isHandedOver`), so the heartbeat skips it, and the
//   broker's EndSession no longer covers it.
// - The new instance (`claimStep`, from `roster.ts` `resumeStep`): on a resume of a Roster agent it
//   has no record of, in an instance whose own `session.start` read no earlier instance's record in
//   `$.state` (`session.ts` `mayClaim`: a continuation's new process starts with `$.state` empty,
//   while a reload replays `session.start` into the new instance and its `$.state` holds the old
//   instance's record, Task 5's reload rows), it claims the agent: `POST /agents/claim
//   {claudeAgentId, fromSessionId}`, each other session id its messages name as a candidate (row
//   163: the old session's id), retried on 409 `not-handed-over` (each try a long-poll of at most
//   20 s, so the wait costs the hook's budget nothing) until the window (`HANDOVER_WINDOW_MS`) has
//   passed, and no longer once the session ended or the resume was cut off (an abort or a TaskStop
//   of it). A claim re-attaches from the handed-over cursor, puts the pending approvals to this
//   process's own relay (its own capability state applies, row 139: the new process may run another
//   binary), restores the record from `state` (the transcript lines and a final the old instance
//   had read but not yet emitted included), and follows the turn, or delivers the final of a turn
//   that ended before or during the gap. A claim that returns once the session ended or the resume
//   was cut off is not followed: its Codex agent is parked, or stopped once the session ended (the
//   Task 5 remediation, R4; the integration remediation parks it; M2c Task 7e corrects this note).
// - The unmeasured strict paths (plan Task 5): nothing the old instance reads, a text included,
//   counts as a fork failure: no code here reads one, and the hand-over runs its window and ends
//   `stopped`/`handover-expired` (Task 5's failed fork read no list entry, as a fork that succeeded,
//   and no fork-failed text reached any read); a parked agent is never handed over; a reload never
//   hands over and never claims: a reloaded instance continues the same broker session instead
//   (M2c Task 5d; owner decision 38; `reload.ts`), and one that cannot says why (`reloadLine`).
// - Hand-over is cost class (owner decision 21): where it cannot act (`canAct('handover')` false),
//   today's interrupt-and-FOREIGN path applies, and the status line names it.
// - The throwing first read (owner decision 39; M2c Task 7a remediation, R2): at a continuation the
//   old instance's aborted `turn.complete` races the REPL's unmount at the left arrow (rows 216, 217,
//   219), so its first read may throw "no session is bound in this process", which is also what a
//   person's removal of a continued session reads (the remediation's `probe-handover-end`). On a
//   version whose bound was measured (`registry.ts` `THROW_HOLD_VERSIONS`), that throw holds the
//   agent (no deny flush, no Interrupt) for `THROW_HOLD_MS`: this instance's `session.end` within it
//   is a removal, and today's Interrupt and EndSession follow; none is a continuation, and the
//   hand-over runs. Every other throw, an answer that is not a list, and a read past its bound keep
//   today's path.
// - Both sides on one gate (R2; the Task 7a precheck, trigger325/F4): a continuation's new process
//   runs the installed launcher's version (`~/.local/bin/claude`, whatever the PATH names; Task 5
//   "Built", Versions), so the old instance reads that version (`launcherVersion`) and hands nothing
//   over when it cannot read it or the hand-over failed its reading there (`failureOn`); the new
//   process reads its own version (`canAct('handover')`) before it claims.
// - Taking it back (owner decision 39): this instance's `session.end` ends each agent it handed over
//   that no claim has taken (`POST /agents/{id}/handover/cancel`, authenticated by this session's
//   nonce alone; the broker refuses it once a claim has won).

import type { EngineInterface } from 'claude-code'

import { eventLog, logCall, taskStopStops, wordsOf, type Creation, type RosterAgent } from './agent'
import type { Words } from './transcript'
import { turnPolicyOf } from './settings'
import { call, describe, type BrokerLink } from './broker'
import { canAct } from './capability'
import { currentEngineVersion, currentLink, retryUnreached } from './link'
import { failureOn, TAKEOVER_VERSIONS, THROW_HOLD_VERSIONS } from './registry'
import { MAX_WAIT_SECS, SHAPES } from './contract.gen'
import { mismatch } from './ensure'
import { writeLine } from './eventlog'
import { resolveLost } from './created'
import { stripUnsafe } from './safe'
import { hasSessionEnded } from './session'
import { brokerEnd } from './agentline'
import { factsOf } from './facts'

/** How long a hand-over waits for its claim (the broker's window; decision 0003 §5: about 160 s). */
export const HANDOVER_WINDOW_MS = 160_000
/** Each claim try's long-poll, in seconds (at most the contract's limit). */
export const CLAIM_WAIT_S = Math.min(20, MAX_WAIT_SECS)
/** How many rounds of claim tries at most: the window over the long-poll, and one more. */
export const CLAIM_ROUNDS = Math.ceil(HANDOVER_WINDOW_MS / (CLAIM_WAIT_S * 1000)) + 1
/**
 * At most this many candidate session ids are tried. Every session the messages name is asked (the M2c
 * Task 7c re-review's N1: with a cap of eight, eight other UUIDs sighted after the old session id left
 * the handing session out, and the agent ran as `general-purpose`); the claims are cheap (each a request
 * over the broker's local socket), and a claim only ever takes a hand-over from the session it names, so
 * a wider list never takes another's agent. The bound is a level no conversation is expected to reach
 * (the scratch home's 184 transcripts name at most 2 other UUIDs); should one reach it, the session
 * whose task path names the agent's own id (`…/<session>/tasks/<agentId>.output`, Claude Code's
 * background-task output file: the old process launched that agent) is ranked first (`candidatesFor`).
 */
export const MAX_CANDIDATES = 64

/**
 * The line a resume gets when this instance's own `session.start` had not yet read the instance
 * record (the Task 5 remediation, R6): whether this instance is a reload's is unknown, so it does not
 * claim (the strict side), and today's answer follows.
 */
export const START_UNREAD_LINE =
  'This Subagent Roster mod instance had not yet read, at its own session start, whether it was loaded by a reload of the mod, so it does not take over Codex agents handed over from another process: this answer is the one given before hand-over existed.'

/**
 * The line an abort gets on a version where the hand-over failed its reading (Control's decision on
 * the remediation's 2.1.322 claim reading): the turn is interrupted as before hand-over existed. In
 * the agent's words (claude-pool step 5, Task 3, B9).
 */
export function handOverFailedLine(version: string, w: Words): string {
  return `The hand-over is off on Claude Code ${version}: its reading failed there (a continuation's new process took no claim: the resume never reached the Subagent Roster), so this stop interrupted the ${w.turn} as before hand-over existed.`
}

/** The line a resume gets when the claim has no session to name (the Task 5 remediation, R8). */
export const NO_CANDIDATES_LINE = "This process could not claim the Codex agent: its messages name no earlier session of this conversation to claim it from."

/** What the old instance read first at an aborted `turn.complete`; `late` when the read outran its bound. */
export type ListEntry = 'absent' | 'listed' | 'unreadable' | 'late'

/**
 * How long the trigger's list read may take: it comes before the Interrupt of every other abort
 * kind, so a read that never answers holds that Interrupt this long at most, and is then no
 * hand-over (the strict side).
 */
export const TRIGGER_READ_MS = 1_000

/**
 * How long a hand-over pre-empted by a TaskStop waits for core's decision before it parks the agent
 * instead (M2c Task 7i, LC7h-5): core answers a TaskStop in well under a second when no card or hook
 * holds it; 30 s leaves a person time to answer a card and still keeps a denial's hand-over well inside
 * the new process's claim window (`CLAIM_ROUNDS`, about 160 s).
 */
export const TASKSTOP_DECISION_MS = 30_000

/** The text of the one throw the hold reads (row 197's, and the continuation's after the unmount: rows 216, 217, 219). */
export const NO_SESSION_BOUND = 'no session is bound in this process'

/**
 * How long a throwing first read holds the agent for this instance's `session.end` (owner decision
 * 39): a removal's `session.end` came 290-698 ms after the throw on 2.1.323 (21 removals) and
 * 293-323 ms on 2.1.325 (rows 217, 219), and no continuation's came within 193 s; 2 s is about three
 * times the slowest. Only on `THROW_HOLD_VERSIONS`; elsewhere the throw takes today's path.
 */
export const THROW_HOLD_MS = 2_000

/**
 * The slowest removal measured: the throw to this instance's `session.end`, 698 ms on 2.1.323 (rows
 * 217, 219). `THROW_HOLD_MS` stays well above it (a unit row pins it: M2c Task 7b, the Task 7a
 * review's M3), or a slow removal would be read as a continuation.
 */
export const SLOWEST_MEASURED_REMOVAL_MS = 698

/**
 * How many `session.end`s this instance has begun, and who waits for the next (the hold). A count,
 * not a flag: a carried `/clear` ends a session and the process goes on, and a later hold waits for a
 * `session.end` after its own read.
 */
let sessionEnds = 0
const sessionEndWaiters = new Set<() => void>()

/** How many times this instance's session end began (M2c Task 7e: a create compares it across its flight). */
export function sessionEndCount(): number {
  return sessionEnds
}

/** The `session.end` hook's first act (any reason): a hold waiting for it reads a removal. */
export function noteSessionEndBegun(): void {
  sessionEnds++
  for (const f of [...sessionEndWaiters]) f()
  sessionEndWaiters.clear()
}

/** Unit rows only. */
export function resetHandoverForTests(): void {
  sessionEnds = 0
  sessionEndWaiters.clear()
  knownSessionId = undefined
  handOversInFlight.clear()
  isTakeBackTaken = false
}

/**
 * The HandOver POSTs not yet answered, each settled once its agent is marked (or not). The session's
 * end waits for them (bounded) before it lists what to take back, so a `session.end` that lands while
 * one is in flight takes it back too (M2c Task 7b, the Task 7a review's M1).
 */
const handOversInFlight = new Set<Promise<void>>()

/**
 * Set once this session's end has listed the hand-overs to take back (`handedForTakeBack`); a
 * HandOver answered after that takes itself back. Cleared when the session is live again
 * (`resetTakeBack`, from `session.ts` `startHeartbeat`).
 */
let isTakeBackTaken = false

/** The session is live again (a create or a turn after a `session.end` the process outlived). */
export function resetTakeBack(): void {
  isTakeBackTaken = false
}

/**
 * The session's end (`session.ts` `endSession`): waits up to `ms` for every HandOver in flight to be
 * answered, then marks the take-back listed and answers the agents this instance handed over that
 * have not ended. A HandOver answered after the bound takes itself back (`handOverOnAbort`). Never
 * throws.
 */
export async function handedForTakeBack($: Pick<EngineInterface, 'clock'>, all: Iterable<RosterAgent>, ms: number): Promise<RosterAgent[]> {
  if (handOversInFlight.size > 0) {
    let timer: { cancel(): void } | undefined
    try {
      await Promise.race([
        Promise.all([...handOversInFlight]),
        new Promise<void>((resolve) => {
          try {
            timer = $.clock.after(ms, () => resolve())
          } catch {
            // No timer: no wait; a HandOver answered later takes itself back.
            resolve()
          }
        }),
      ])
    } finally {
      timer?.cancel()
    }
  }
  isTakeBackTaken = true
  return [...all].filter((a) => a.isHandedOver === true && a.brokerId !== undefined && !a.isEnded)
}

/**
 * Waits up to `ms` for a `session.end` begun after the count `since`: `ended` when one came, `none`
 * when the bound passed, `untimed` when the bound's timer could not be set (then nothing tells a
 * removal from a continuation, and the caller keeps today's path: M2c Task 7b, the Task 7a review's
 * M5). Never throws.
 */
async function waitSessionEnd($: Pick<EngineInterface, 'clock'>, ms: number, since: number): Promise<'ended' | 'none' | 'untimed'> {
  if (sessionEnds > since) return 'ended'
  let timer: { cancel(): void } | undefined
  let done: (x: 'ended' | 'none' | 'untimed') => void = () => undefined
  const settled = new Promise<'ended' | 'none' | 'untimed'>((resolve) => (done = resolve))
  const onEnd = () => done('ended')
  sessionEndWaiters.add(onEnd)
  try {
    timer = $.clock.after(ms, () => done('none'))
  } catch {
    done('untimed')
  }
  try {
    return await settled
  } finally {
    sessionEndWaiters.delete(onEnd)
    timer?.cancel()
  }
}

/**
 * The session id this instance last read while its session was bound (`noteSessionId`, at each
 * record write): after the REPL's unmount `$.session.id()` may throw, and a held throw's hand-over
 * still names the session it hands over from.
 */
let knownSessionId: string | undefined

/** Records the session id this instance read (any site). */
export function noteSessionId(sid: string | undefined): void {
  if (sid !== undefined && sid !== '') knownSessionId = sid
}

/**
 * The installed launcher's Claude Code version (`~/.local/bin/claude`, a link into
 * `~/.local/share/claude/versions/<version>`), which a continuation's new process runs whatever the
 * PATH names (Task 5 "Built", Versions); undefined when it cannot be read (another install, no
 * link, a failed run). Never throws.
 */
export async function launcherVersion($: Pick<EngineInterface, 'process'>): Promise<string | undefined> {
  try {
    const r = await $.process.run(['/bin/sh', '-c', 'readlink "$HOME/.local/bin/claude"'], { timeoutMs: 1_000 })
    if (r.exitCode !== 0) return undefined
    const m = /\/versions\/([0-9]+\.[0-9]+\.[0-9]+)\s*$/.exec(String(r.stdout))
    return m?.[1]
  } catch {
    return undefined
  }
}

/** What the trigger read answered, for the line: a list's length, or another answer's type and keys, or the throw. */
export type ListShape = { list: number } | { other: string } | { thrown: string } | { late: true }

/**
 * `$.agent.list()` read for one agent, bounded: no entry, an entry, a read that cannot be read, or
 * one too late. Only the measured reading counts as no entry (decision 0003 §5: "no entry in that
 * list"; §3's strict side): an array without the agent (at a continuation's aborted `turn.complete`
 * the first read is an empty list: row 163, Task 5's continuation rows and the remediation's). Every
 * other abort kind reads the agent listed (row 160; the remediation's stop rows), except a person's
 * removal of a continued session, whose first read throws. An answer that is not a list (the
 * remediation, R1) and every throw (Control's decision) are `unreadable`: today's path. Never throws.
 */
export async function listEntryOf($: Pick<EngineInterface, 'agent' | 'clock'>, agentId: string): Promise<{ entry: ListEntry; shape: ListShape }> {
  let timer: { cancel(): void } | undefined
  let fire: (x: 'late') => void = () => undefined
  const late = new Promise<'late'>((resolve) => (fire = resolve))
  try {
    timer = $.clock.after(TRIGGER_READ_MS, () => fire('late'))
  } catch {
    // No timer: the read stands unbounded, as before this bound.
  }
  try {
    const l: unknown = await Promise.race([$.agent.list(), late])
    if (l === 'late') return { entry: 'late', shape: { late: true } }
    // An answer no row measured: the strict side (today's Interrupt), its shape kept for the line.
    if (!Array.isArray(l)) return { entry: 'unreadable', shape: { other: shapeOf(l) } }
    return { entry: l.some((x) => (x as { id?: unknown }).id === agentId) ? 'listed' : 'absent', shape: { list: l.length } }
  } catch (x) {
    // A throw is not a list (Control's decision on the Task 5 remediation's stop reading). The
    // binary's "…no session is bound in this process…" is its text for any unbound session: the first
    // read when a person removed a continued session from the session list (the remediation's
    // `probe-handover-end`), which must take today's Interrupt and the session's EndSession, and the
    // first read at a continuation that came after the REPL's unmount (rows 216, 217, 219).
    // `handOverOnAbort` holds that one throw for `session.end` (owner decision 39); every other
    // throw is today's path.
    const thrown = String(x instanceof Error ? x.message : x)
    return { entry: 'unreadable', shape: { thrown: stripUnsafe(thrown).slice(0, 200) } }
  } finally {
    timer?.cancel()
  }
}

/** A value's type and its keys, clipped and scrubbed, for the trigger's line. */
function shapeOf(v: unknown): string {
  if (v === null) return 'null'
  if (typeof v !== 'object') return typeof v
  return stripUnsafe(`object {${Object.keys(v as object).slice(0, 8).join(', ')}}`).slice(0, 200)
}

/** Whether an agent could be handed over at an aborted turn: a live Codex agent, nothing else under way. */
export function isHandOverCandidate(a: RosterAgent, link: BrokerLink | undefined): link is BrokerLink {
  return (
    link !== undefined &&
    a.brokerId !== undefined &&
    !a.isEnded &&
    a.transcript.agentEnded === undefined &&
    // A parked agent is not handed over (decision 0003 §5's native control, unmeasured strict path).
    a.isParked !== true &&
    a.isForeign !== true &&
    a.isHandedOver !== true &&
    a.stopInFlight !== true &&
    a.creating === undefined &&
    a.endingStop === undefined &&
    a.isKilled !== true
  )
}

const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined)

/**
 * The mod-side record handed over (decision 0003 §5): the broker id, model and effort; the first
 * turn's cwd, thread, tier and allowlist; the network and governance flags; the held messages; the
 * turn followed and what the transcript knows of it. Kept by the broker in memory only.
 */
export function handOverState(a: RosterAgent): Record<string, unknown> {
  const t = a.transcript
  return {
    brokerId: a.brokerId ?? null,
    threadId: a.threadId ?? null,
    cwd: a.cwd ?? null,
    mode: a.mode,
    model: a.model ?? null,
    effort: a.effort ?? null,
    // A4: the facts on the record: the model and the effort the engine named, and the token facts.
    runModel: a.runModel ?? null,
    runEffort: a.runEffort ?? null,
    tokenFacts: a.tokenFacts ?? null,
    firstTier: a.firstTier ?? null,
    firstAllowlist: a.firstAllowlist ?? null,
    isNetworkLimited: a.isNetworkLimited === true,
    isGoverned: a.isGoverned === true,
    name: a.name ?? null,
    held: a.held ?? [],
    handback: a.handback ?? null,
    turnId: t.turnId ?? null,
    answer: t.answer ?? null,
    open: [...t.open.entries()],
    background: [...t.background.entries()],
    lines: t.lines.slice(-20),
    // A final read but not yet emitted (the Task 5 remediation, R5): its turn is over, so the claimer
    // delivers it, as §5 asks of a final that arrives in the gap.
    final: a.final === undefined ? null : { text: a.final.text, usage: a.final.usage, ...(a.final.end === undefined ? {} : { end: a.final.end }) },
    // The policy the running turn was started under (M2c Task 7h, A3): the claimer compares it with
    // its own reading and does not let the turn run on under a policy that differs. Null when this
    // instance recorded none, which the claimer reads as differing.
    // A claimed turn still running is the earlier process's: its own policy, as handed over (7i).
    turnPolicy: a.claimedTurnPolicy !== undefined && a.claimedTurnPolicy.turnId === t.turnId ? a.claimedTurnPolicy.policy : a.turnSettings === undefined ? null : turnPolicyOf(a.mode, a.turnSettings),
  }
}

/**
 * The old instance, at an aborted `turn.complete` (decision 0003 §5's trigger). Called before the
 * deny flush and the Interrupt; answers true when the agent was handed over, and the caller then
 * does nothing more. Answers false (today's path follows) when the agent is no candidate, the
 * capability cannot act, the list names the agent (every abort but a continuation), the read fails
 * (the strict side), or the hand-over itself failed.
 */
export async function handOverOnAbort($: EngineInterface, a: RosterAgent, link: BrokerLink | undefined, turnId: string | null, parkLate?: (a: RosterAgent) => void): Promise<boolean> {
  if (!isHandOverCandidate(a, link)) return false
  if (!canAct('handover')) {
    // A version where the hand-over's reading failed (the registry's `failedOn`; Control's decision on
    // the remediation's 2.1.322 claim reading): no hand-over, today's Interrupt, and a line says why.
    const v = currentEngineVersion()
    const f = failureOn('handover', v)
    if (f !== undefined) {
      await writeLine($, eventLog, { t: 'handoverTrigger', agentId: a.agentId, turnId, entry: null, skipped: 'failed on this version', version: v, dependency: f.id })
      a.transcript.lines.push(handOverFailedLine(v, wordsOf(a)))
    }
    return false
  }
  const reading = await readTrigger($, a, turnId)
  if (reading === undefined) return false
  return (await handOverNow($, a, link, turnId, reading, parkLate)) === 'handed-over'
}

/** What the trigger read: a continuation, and whether the throw was held for it (owner decision 39). */
export type TriggerReading = { held: boolean; hold?: { outcome: 'removal' | 'continuation' | 'untimed'; boundMs: number; waitedMs: number } }

/**
 * The hand-over's trigger (decision 0003 §5; owner decision 39): `$.agent.list()` read first; an
 * agent it does not list, or a throw held for this instance's `session.end` that did not come (a
 * continuation's), is a continuation. Logs `handoverTrigger`; answers the reading for a continuation,
 * undefined for anything else (a listed agent, a removal, an unreadable answer, an untimed hold).
 */
export async function readTrigger($: EngineInterface, a: RosterAgent, turnId: string | null): Promise<TriggerReading | undefined> {
  const endsBefore = sessionEnds
  const { entry, shape } = await listEntryOf($, a.agentId)
  // The throwing first read (owner decision 39): held for this instance's `session.end` on a version
  // whose bound was measured; a removal's comes within it, a continuation's never does.
  let hold: TriggerReading['hold']
  const version = currentEngineVersion()
  if (entry === 'unreadable' && 'thrown' in shape && shape.thrown.includes(NO_SESSION_BOUND) && THROW_HOLD_VERSIONS.includes(version)) {
    const t0 = await nowOf($)
    const waited = await waitSessionEnd($, THROW_HOLD_MS, endsBefore)
    // A timer that cannot be set tells nothing: today's path, as for a read past its bound (owner
    // decision 39; M2c Task 7b, the Task 7a review's M5).
    hold = { outcome: waited === 'ended' ? 'removal' : waited === 'none' ? 'continuation' : 'untimed', boundMs: THROW_HOLD_MS, waitedMs: (await nowOf($)) - t0 }
  }
  await writeLine($, eventLog, { t: 'handoverTrigger', agentId: a.agentId, turnId, entry, shape, ...(hold === undefined ? {} : { hold }) })
  if (!(entry === 'absent' || hold?.outcome === 'continuation')) return undefined
  return { held: hold !== undefined, ...(hold === undefined ? {} : { hold }) }
}

/**
 * Why a continuation's new process, on the launcher's version, could not follow a hand-over, if so
 * (the integration review's A4): only where the hand-over did not fail its reading and the takeover
 * acts (`TAKEOVER_VERSIONS`) does the new side claim a resumed agent before it runs as
 * `general-purpose` (owner decision 40). Anywhere else (a newer patch, an older version, an
 * unreadable one) the old side hands nothing over: today's path, with a line.
 */
export function launcherRefusal(launcher: string | undefined): string | undefined {
  if (launcher === undefined) return "the installed launcher's Claude Code version could not be read"
  const failed = failureOn('handover', launcher)
  if (failed !== undefined) return `the hand-over failed its reading on ${launcher}, the version a continuation's new process runs (${failed.id})`
  if (!TAKEOVER_VERSIONS.includes(launcher)) return `a continuation's new process runs Claude Code ${launcher}, where the takeover is not measured (only on ${TAKEOVER_VERSIONS.join(' and ')}), so nothing there would follow a hand-over`
  return undefined
}

/**
 * The hand-over itself, once the trigger read a continuation: the launcher's version gate (A4), this
 * session's id, then `POST /agents/{id}/handover`. Answers `handed-over`, `refused` (the launcher's
 * version, no session id, this instance's session already ended: nothing was sent) or `failed` (the
 * POST did not succeed).
 */
export async function handOverNow($: EngineInterface, a: RosterAgent, link: BrokerLink, turnId: string | null, reading: TriggerReading, parkLate?: (a: RosterAgent) => void): Promise<'handed-over' | 'refused' | 'failed'> {
  const { hold } = reading
  // Both sides on one gate (R2): the new process runs the installed launcher's version.
  const launcher = await launcherVersion($)
  const refusal = launcherRefusal(launcher)
  if (refusal !== undefined) {
    await writeLine($, eventLog, { t: 'handover', agentId: a.agentId, outcome: 'not handed over', launcher: launcher ?? null, why: refusal })
    return 'refused'
  }
  let sessionId: string | undefined
  try {
    sessionId = str(await $.session.id())
  } catch {
    sessionId = undefined
  }
  // After the unmount the session is no longer bound: the id this instance last read names it.
  if (sessionId === undefined || sessionId === '') sessionId = knownSessionId
  if (sessionId === undefined || sessionId === '') {
    await writeLine($, eventLog, { t: 'handover', agentId: a.agentId, outcome: 'no session id' })
    return 'refused'
  }
  // This instance's session already ended (its `session.end` ran, before the read or during the hold
  // and the reads above, and no turn or create has made the session live since): no continuation
  // hands over from it, whatever the read said; today's path (M2c Task 7b, the Task 7a review's M2).
  if (hasSessionEnded()) {
    await writeLine($, eventLog, { t: 'handover', agentId: a.agentId, outcome: 'not handed over', why: "this instance's session.end already ran" })
    return 'refused'
  }
  // A2's class sweep (M2c Task 7g): the candidacy read before the trigger, the launcher and the
  // session id were awaited is read again here, with no await before the POST: a TaskStop, a kill's
  // park or the agent's end that came meanwhile owns it, and nothing is handed over.
  if (!isHandOverCandidate(a, link)) {
    // A TaskStop that began meanwhile owns the agent only once core lets it stop (M2c Task 7h,
    // lifecycle/REV4). Its decision is waited for detached (core's TaskStop may wait on the very
    // dispatch that called this), and a denied one (or one whose core threw) leaves the agent to this
    // hand-over: the candidacy is read again then, with the stop's own in-flight mark set aside (a
    // thrown core clears it only in the hook's `.catch`), and no await comes between that read and
    // the POST.
    const isStopPending = a.stopInFlight === true && a.stopDecision !== undefined
    await writeLine($, eventLog, { t: 'handover', agentId: a.agentId, outcome: 'not handed over', why: isStopPending ? 'a TaskStop began while the trigger was read; the hand-over waits for its decision' : 'the agent changed while the trigger was read' })
    if (isStopPending) {
      // Bounded (M2c Task 7i, the Task 7h review's LC7h-5): a TaskStop core still has not decided
      // after `TASKSTOP_DECISION_MS` (a permission card left open, a slow hook) leaves the agent
      // parked from here: its turn never runs on unfollowed in this session, and no hand-over goes
      // out that the TaskStop could still want stopped. The bound is well inside the claim's window
      // (`CLAIM_ROUNDS`, about 160 s), so a denial within it still hands over in time to be claimed.
      let timer: { cancel: () => void } | undefined
      const late = new Promise<'late'>((resolve) => {
        try {
          timer = $.clock.after(TASKSTOP_DECISION_MS, () => resolve('late'))
        } catch {
          // No timer: the wait stays unbounded, as before.
        }
      })
      void Promise.race([taskStopStops(a), late]).then(async (stops) => {
        timer?.cancel()
        if (stops === 'late') {
          await writeLine($, eventLog, { t: 'handover', agentId: a.agentId, step: 'after-taskstop', outcome: 'not handed over', why: `the TaskStop had no decision after ${TASKSTOP_DECISION_MS / 1000} s; the agent is parked` })
          if (!a.isEnded && a.isParked !== true && a.endingStop === undefined && parkLate !== undefined) parkLate(a)
          return
        }
        const ended = hasSessionEnded()
        if (stops !== false || ended || !isHandOverCandidate({ ...a, stopInFlight: undefined }, link)) {
          await writeLine($, eventLog, { t: 'handover', agentId: a.agentId, step: 'after-taskstop', outcome: 'not handed over', why: stops === true ? 'the TaskStop stops it' : ended ? "this instance's session.end ran meanwhile" : 'the agent changed meanwhile' })
          return
        }
        await postHandOver($, a, link, turnId, launcher, sessionId!, hold, 'a TaskStop that began while the trigger was read was denied')
      })
    }
    return 'refused'
  }
  return postHandOver($, a, link, turnId, launcher, sessionId, hold)
}

/** `POST /agents/{id}/handover` for an agent read a candidate in this tick, and its line. */
async function postHandOver($: EngineInterface, a: RosterAgent, link: BrokerLink, turnId: string | null, launcher: string | undefined, sessionId: string, hold: TriggerReading['hold'], after?: string): Promise<'handed-over' | 'failed'> {
  // In flight until its agent is marked: the session's end waits for it before it lists what to take
  // back (M2c Task 7b, the Task 7a review's M1).
  let landed: () => void = () => undefined
  const inFlight = new Promise<void>((resolve) => (landed = resolve))
  handOversInFlight.add(inFlight)
  let isLate = false
  try {
    const r = await call($, link, 'POST', `/agents/${a.brokerId}/handover`, { claudeAgentId: a.agentId, claudeSessionId: sessionId, cursor: String(a.transcript.cursor), state: handOverState(a) })
    if (r.kind === 'ok') {
      a.isHandedOver = true
      // The session's end listed its take-back while this POST was in flight: take it back here.
      isLate = isTakeBackTaken
    }
    handOversInFlight.delete(inFlight)
    landed()
    await logCall($, a, 'HandOver', r, { cursor: a.transcript.cursor })
    if (r.kind !== 'ok') return 'failed'
  } finally {
    handOversInFlight.delete(inFlight)
    landed()
  }
  await writeLine($, eventLog, { t: 'handover', agentId: a.agentId, brokerId: a.brokerId, turnId, outcome: 'handed-over', windowMs: HANDOVER_WINDOW_MS, launcher, ...(hold === undefined ? {} : { held: true }), ...(isLate ? { takenBack: 'session ended while the hand-over was in flight' } : {}), ...(after === undefined ? {} : { after }) })
  if (isLate) await cancelHandOvers($, link, [a])
  return 'handed-over'
}

/**
 * A create still in flight when a continuation aborts the agent's turn (the integration review's A2;
 * owner decision 39, decision 0003 §4): the old process must never leave the new Codex agent running
 * with nobody following it. The trigger is read now, as for a running agent; on a continuation the
 * landing, whenever it comes (inside or after the throw hold's bound), is handed over when the
 * hand-over can act here and the launcher's version can follow it (A4), and parked otherwise
 * (`park`, the kill's own path: a park, or a stop where the park cannot act). A create that fails
 * leaves nothing to follow. Answers whether the trigger read a continuation; the landing's outcome
 * is handled detached, and logged `createAtContinuation`.
 */
export async function continuationOnCreate($: EngineInterface, a: RosterAgent, creating: Creation, turnId: string | null, park: (how: 'park' | 'stop') => void, force?: string): Promise<boolean> {
  const endsBefore = sessionEnds
  const read = await readTrigger($, a, turnId)
  // `force` (M2c Task 7e, A2 (b)): the trigger read no continuation, but Claude Code no longer lists
  // the agent (a version outside `THROW_HOLD_VERSIONS` reads a continuation's throw as unreadable):
  // the landing is parked, never left running unfollowed; no hand-over is tried without a reading.
  // Not where this instance's session end began meanwhile (a removal: the session's end ends it).
  if (read === undefined && (force === undefined || sessionEnds !== endsBefore || hasSessionEnded())) return false
  const reading = read
  creating.isContinuation = true
  void (async () => {
    try {
      await creating.settled
      const base = { t: 'createAtContinuation', agentId: a.agentId, turnId, outcome: creating.outcome ?? null, ...(reading === undefined ? { forced: force } : {}) }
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
      const link = currentLink()
      const canHand = reading !== undefined && link !== undefined && canAct('handover') && isHandOverCandidate(a, link)
      const handed = canHand && reading !== undefined ? await handOverNow($, a, link, turnId, reading, () => park('park')) : 'refused'
      if (handed === 'handed-over') {
        await writeLine($, eventLog, { ...base, then: 'handed over' })
        return
      }
      const how = canAct('park') ? 'park' : 'stop'
      a.isKilled = true
      park(how)
      await writeLine($, eventLog, { ...base, then: how, why: canHand ? `the hand-over was ${handed}` : 'the hand-over cannot act here' })
    } catch {
      // Never throws: an unread landing is left to the session's end and the lease.
    }
  })()
  return true
}

/** The clock's now, or 0 when it cannot be read. */
async function nowOf($: Pick<EngineInterface, 'clock'>): Promise<number> {
  try {
    return await $.clock.now()
  } catch {
    return 0
  }
}

/**
 * Taking it back (owner decision 39): at this instance's `session.end`, each agent it handed over is
 * cancelled (`POST /agents/{id}/handover/cancel`, this session's nonce): the broker ends one no claim
 * has taken (`stopped`/`session-ended`) and refuses one a claim took (403 `not-owner`), which is then
 * left to its claimer. Never throws.
 */
export async function cancelHandOvers($: EngineInterface, link: BrokerLink, handed: readonly RosterAgent[]): Promise<void> {
  await Promise.all(
    handed.map(async (a) => {
      try {
        const r = await call($, link, 'POST', `/agents/${a.brokerId}/handover/cancel`)
        await logCall($, a, 'CancelHandOver', r)
        const outcome = r.kind === 'ok' ? 'ended' : r.kind === 'http' && r.status === 403 ? 'claimed' : 'failed'
        if (outcome === 'ended') {
          a.isEnded = true
          // The broker ends it `stopped` (`session-ended`); the line under its Agent row ends too (Task K1).
          brokerEnd($, a, 'stopped')
        }
        await writeLine($, eventLog, { t: 'handoverCancel', agentId: a.agentId, brokerId: a.brokerId, outcome })
      } catch {
        // Nothing more: an unclaimed hand-over still ends at its window.
      }
    }),
  )
}

/** RFC 4122 ids, as Claude Code's session ids are spelled. */
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

/** What the messages name: every other session id, the newest sighting first, and the texts read. */
export type Sightings = { seen: string[]; texts: string[] }

/**
 * Reads the other session ids `$.session.messages()` names (row 163: the new process reads the old
 * session id as the other session id its messages name): every UUID but this session's own, the newest
 * sighting first, uncapped. Empty when the messages cannot be read.
 */
export async function readSightings($: Pick<EngineInterface, 'session'>): Promise<Sightings> {
  let own = ''
  try {
    own = (str(await $.session.id()) ?? '').toLowerCase()
  } catch {
    own = ''
  }
  try {
    const ms: unknown = await $.session.messages()
    if (!Array.isArray(ms)) return { seen: [], texts: [] }
    const seen: string[] = []
    const texts: string[] = []
    for (const m of ms) {
      let s = ''
      try {
        s = JSON.stringify(m) ?? ''
      } catch {
        continue
      }
      const found = s.match(UUID) ?? []
      if (found.length > 0) texts.push(s)
      for (const u of found) {
        const id = u.toLowerCase()
        if (id === own) continue
        const at = seen.indexOf(id)
        if (at >= 0) seen.splice(at, 1)
        seen.push(id)
      }
    }
    return { seen: seen.reverse(), texts }
  } catch {
    return { seen: [], texts: [] }
  }
}

/**
 * The sessions to claim one agent from (pure; the M2c Task 7c re-review's N1): every session named, at
 * most `MAX_CANDIDATES`; the ones whose background-task output path names the agent's own id
 * (`…/<session>/tasks/<agentId>`: the process that launched it) first, then the rest, each part the
 * newest sighting first. `named` is how many were named, `sessions` the ones asked.
 */
export function candidatesFor(s: Sightings, agentId?: string): { sessions: string[]; named: number } {
  const launched: string[] = []
  if (agentId !== undefined && agentId !== '') {
    const re = new RegExp(`\\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/tasks/${agentId.replace(/[^0-9A-Za-z_-]/g, (c) => `\\${c}`)}(?![0-9A-Za-z_-])`, 'gi')
    for (const t of s.texts) for (const m of t.matchAll(re)) launched.push(m[1]!.toLowerCase())
  }
  const first = s.seen.filter((id) => launched.includes(id))
  const sessions = [...first, ...s.seen.filter((id) => !first.includes(id))].slice(0, MAX_CANDIDATES)
  return { sessions, named: s.seen.length }
}

/**
 * The claim's candidates for the old session id (`readSightings`, ranked and bounded by
 * `candidatesFor` for the agent claimed). Empty when the messages cannot be read.
 */
export async function claimCandidates($: Pick<EngineInterface, 'session'>, agentId?: string): Promise<string[]> {
  return candidatesFor(await readSightings($), agentId).sessions
}

/** A claim's reply, as the mod reads it. */
export type ClaimedAgent = {
  agentId: string
  threadId: string
  tier: string
  turnId?: string
  cursor: string
  pending: Record<string, unknown>[]
  state: Record<string, unknown>
}

/**
 * Claims the agent (decision 0003 §5): each candidate in turn, the last one as a long-poll, round
 * after round until the window has passed. Answers the claim, or why none came. A claim no broker
 * ran (a broker that ended idle) is sent once more after one `ensure`, with the `brokerPath` option
 * `configured` (Install, C2); the later tries go to that broker.
 */
export async function claim(
  $: EngineInterface,
  link: BrokerLink,
  a: RosterAgent,
  candidates: readonly string[],
  cutOf: () => string | undefined = () => undefined,
  configured?: unknown,
): Promise<ClaimedAgent | { why: string }> {
  if (candidates.length === 0) return { why: "this process's messages name no earlier session to claim the agent from" }
  const start = await $.clock.now()
  for (let round = 0; round < CLAIM_ROUNDS; round++) {
    for (const [i, from] of candidates.entries()) {
      // No further try once the session ended or the resume was cut off (the Task 5 remediation, R4).
      const cut = cutOf()
      if (cut !== undefined) return { why: `the claim was cut off: ${cut}` }
      const wait = i === candidates.length - 1 ? CLAIM_WAIT_S : 0
      const r = await retryUnreached($, configured, link, (at) => {
        link = at
        return call<ClaimedAgent>($, at, 'POST', `/agents/claim?wait=${wait}`, { claudeAgentId: a.agentId, fromSessionId: from })
      })
      await logCall($, a, 'Claim', r, { round, candidate: i, wait })
      if (r.kind === 'ok') {
        const wrong = mismatch(SHAPES.Claimed, r.body)
        if (wrong !== undefined) return { why: `the broker's claim reply is outside the contract (${wrong})` }
        return r.body
      }
      if (!(r.kind === 'http' && r.status === 409 && r.code === 'not-handed-over')) return { why: `the claim failed (${describe(r)})` }
    }
    if ((await $.clock.now()) - start >= HANDOVER_WINDOW_MS) break
  }
  return { why: 'no hand-over of this agent came within the window' }
}

/**
 * Restores the record from a claim (decision 0003 §5): the broker id and thread, the first turn's
 * cwd, model, effort, tier and allowlist, the flags, the held messages, the turn followed and what
 * the transcript knew of it, the cursor; the pending approvals are put to this process's relay.
 */
export function restoreClaimed(a: RosterAgent, c: ClaimedAgent): void {
  const s = c.state
  const t = a.transcript
  a.brokerId = c.agentId
  a.threadId = c.threadId
  a.isForeign = false
  a.isClaimed = true
  a.cwd = str(s.cwd) ?? a.cwd
  a.model = str(s.model) ?? a.model
  a.effort = str(s.effort) ?? a.effort
  // A4: the facts ride the hand-over; a state with none leaves the record with none.
  a.runModel = str(s.runModel) ?? a.runModel
  a.runEffort = str(s.runEffort) ?? a.runEffort
  a.tokenFacts = factsOf(s.tokenFacts)
  a.firstTier = s.firstTier === 'full' || s.firstTier === 'sandboxed' ? s.firstTier : c.tier === 'full' ? 'full' : 'sandboxed'
  a.firstAllowlist = str(s.firstAllowlist) ?? a.firstAllowlist
  a.isNetworkLimited = s.isNetworkLimited === true
  a.isGoverned = s.isGoverned === true
  if (a.name === undefined) a.name = str(s.name)
  const held = Array.isArray(s.held) ? s.held.filter((x): x is string => typeof x === 'string') : []
  if (held.length > 0) a.held = [...held, ...(a.held ?? [])]
  t.rootThread = c.threadId
  const cursor = Number(c.cursor)
  t.cursor = Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : 0
  t.turnId = c.turnId ?? str(s.turnId)
  t.answer = str(s.answer)
  for (const [id, r] of entries(s.open)) t.open.set(id, r)
  for (const [id, r] of entries(s.background)) t.background.set(id, r)
  // The transcript lines the old instance had read but not yet emitted, and its final, when no turn
  // runs any more (the Task 5 remediation, R5): delivered from here.
  if (Array.isArray(s.lines)) t.lines.push(...s.lines.filter((x): x is string => typeof x === 'string').map((x) => stripUnsafe(x)))
  const f = s.final as { text?: unknown; usage?: unknown; end?: unknown } | null | undefined
  if (t.turnId === undefined && typeof f?.text === 'string') {
    a.final = { text: f.text, usage: turnUsageOf(f.usage), ...(f.end === 'ended' || f.end === 'unknown' ? { end: f.end } : {}) }
  }
  // Each pending request goes to this process's relay, as one read from the events would; the
  // relay checks its shape and answers one outside the contract itself.
  for (const p of c.pending) {
    if (!t.requests.some((x) => x.approvalId === p.approvalId)) t.requests.push(p)
  }
  // The handed-over turn runs under the policy the earlier process started it with (M2c Task 7i;
  // the Task 7h review's RV-h): a hand-over of that same turn carries it, never this process's
  // reading, until a turn this process starts replaces it.
  const tp = s.turnPolicy
  a.claimedTurnPolicy = t.turnId === undefined ? undefined : { turnId: t.turnId, policy: typeof tp === 'object' && tp !== null && !Array.isArray(tp) ? (tp as Record<string, unknown>) : null }
}

/**
 * A handed-over final's usage, kept only in the final stop's own shape (four token counts, each a
 * whole number from 0; `usage.ts` `mapUsage`); anything else is no usage, so a state from elsewhere
 * can never make the claimer's step yield a stop the engine refuses.
 */
function turnUsageOf(u: unknown): NonNullable<RosterAgent['final']>['usage'] {
  if (typeof u !== 'object' || u === null) return null
  const r = u as Record<string, unknown>
  const keys = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'] as const
  if (!keys.every((k) => Number.isSafeInteger(r[k]) && (r[k] as number) >= 0)) return null
  return { input_tokens: r.input_tokens as number, cache_read_input_tokens: r.cache_read_input_tokens as number, cache_creation_input_tokens: r.cache_creation_input_tokens as number, output_tokens: r.output_tokens as number, model: typeof r.model === 'string' ? r.model : '' }
}

/** A handed-over map's entries, each `[id, {command, subAgent?}]`; anything else is left out. */
function entries(x: unknown): [string, { command: string; subAgent?: string }][] {
  if (!Array.isArray(x)) return []
  const out: [string, { command: string; subAgent?: string }][] = []
  for (const e of x) {
    if (!Array.isArray(e) || typeof e[0] !== 'string') continue
    const r = e[1] as { command?: unknown; subAgent?: unknown } | undefined
    if (typeof r?.command !== 'string') continue
    out.push([e[0], typeof r.subAgent === 'string' ? { command: r.command, subAgent: r.subAgent } : { command: r.command }])
  }
  return out
}
