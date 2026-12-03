// The takeover of a resumed agent the mod did not type (M2c Task 7c; owner decision 40; decision
// 0003 §5, §4). A continuation's new process may resume its running background agents before its
// plugin hooks exist (rows 229, 230): no `agent.spawn` reaches the mod, Claude Code types them
// `general-purpose`, and such an agent runs a Claude loop of its own on the Codex task, beside the
// still running Codex command (row 231), while the hand-over waits out its window.
//
// - At its first moment in the new process (`session.start`, after the instance record was read
//   `first`: `session.ts` `mayClaim`), the mod reads `$.agent.list()` (`markCandidates`). Each entry
//   that runs, is typed `general-purpose`, was spawned by no plugin, has no parent and has no record
//   here is a candidate: from now on a `tool.check` of a call in its loop waits for the decision
//   (bounded, `DECIDE_MS`), so its first tool call cannot act before the mod knows whose it is.
// - Once the broker link exists (`decideCandidates`), each candidate is matched to the broker's open
//   hand-overs by its Claude agent id: `POST /agents/claim {claudeAgentId, fromSessionId}` for
//   each other session id this session's messages name (`handover.ts` `readSightings`, `candidatesFor`:
//   every one named, the one whose task path names the agent first; the re-review's N1), the one
//   reading of the hand-overs this session can make. The broker answers only a hand-over from that
//   session for that agent; 409 `not-handed-over` is "not ours", and the agent is left alone with a
//   line naming why. A claim is the verification: an agent the mod cannot show it handed over is never
//   stopped (owner decision 40; the brief's NEEDS_REPLAN clause).
// - A claimed candidate is held at once: every `tool.check` of a call in its loop is denied (the safe
//   direction: nothing is allowed for it), and every step of its loop is answered with an end_turn
//   final and no model request (`HELD_TEXT`). Then it is stopped through Claude Code's own TaskStop
//   (`$.tool.call`), which the mod's own TaskStop hook serves as for any Roster agent: core stops the
//   task, then the Codex agent is parked through the broker (§4), so nothing waits out the 160 s
//   window. Should that TaskStop be refused or fail, the Codex agent is parked directly and the hold
//   keeps the agent from acting.
// - A resume of a held agent that reaches the mod (a person's typing into its view, the model's
//   SendMessage: each one Claude Code admitted) ends the hold, and the agent runs as a Roster agent:
//   §4's resume of a parked agent, a normal turn on the same Codex thread.
// - Where the order is favourable (row 230) the resume reaches the mod as today: the agent has a record
//   (or is listed as the Roster type), so it is no candidate, and the claim runs as today.
// - Any failure to read the list, the messages or the broker, a claim that fails, or a version outside
//   `TAKEOVER_VERSIONS`, keeps today's path, with a line.
//
// Each step writes one event-log line `{t: 'takeover', step, …}` naming what it did and why.

import type { EngineInterface } from 'claude-code'

import { eventLog, logCall, type RosterAgent } from './agent'
import { call, describe, type BrokerLink } from './broker'
import { SHAPES } from './contract.gen'
import { mismatch } from './ensure'
import { writeLine } from './eventlog'
import { candidatesFor, readSightings, restoreClaimed, type ClaimedAgent } from './handover'
import { stripUnsafe } from './safe'

/** The type Claude Code gives a resumed agent whose spawn reached no `agent.spawn` hook (row 229). */
export const GENERAL_PURPOSE = 'general-purpose'

/**
 * How long a candidate's `tool.check` waits for the decision at most; past it the call goes on to
 * Claude Code's own check (today's path), with a line. The decision is a list read, the messages and
 * one claim per earlier session, each over the broker's local socket.
 */
export const DECIDE_MS = 10_000

/**
 * How long the takeover's claim waits for the hand-over (the broker's claim long-poll, in seconds), for
 * every earlier session it names: the claims from each run at once, each a long-poll, so a hand-over
 * that lands late from any of them is claimed (the M2c Task 7c review's I1: with the wait given only
 * to the session named least recently, a late hand-over from a newer one was missed). A continuation's
 * new process can start before the old instance hands over: the old one holds its throwing first read
 * for `session.end` up to `THROW_HOLD_MS` (2 s) first, and the M2c Task 7c live row on 2.1.325 met the
 * claim 0.94 s before the hand-over. Below `DECIDE_MS`, so a candidate's tool call is still held until
 * the decision. Every candidate is claimed at once, so the wait is paid once.
 */
export const TAKEOVER_CLAIM_WAIT_S = 5

/** The final a held agent's step answers, with no model request. */
export const HELD_TEXT =
  "Subagent Roster stopped this agent before it acted: Claude Code resumed it in this process as a general-purpose agent before the mod loaded, so it would have run the Codex task again on its own. Its Codex agent was handed over to this process and parked, with its thread kept. A resume (type into this agent's view, or a message to it) runs it as a Codex agent on the same thread."

/** The reason a held agent's tool call is denied. */
export const HELD_DENY =
  "Subagent Roster: this agent was resumed by Claude Code as a general-purpose agent before the mod loaded, and its Codex agent was handed over to this process; it is stopped before it acts, so this call is denied."

/** The line the resume of a taken-over agent carries. */
export const TAKEN_OVER_LINE =
  'This agent was taken over at the continuation: Claude Code had resumed it as a general-purpose agent before the Subagent Roster mod loaded, so the mod stopped it before it acted and parked its Codex agent. This turn resumes the Codex agent on the same thread.'

/** A candidate's decision: true once it is held, false when it is left to today's path. */
const deciding = new Map<string, { settled: Promise<boolean>; settle: (held: boolean) => void }>()
/**
 * Candidates whose decision did not come within its bound (`DECIDE_MS`): their later calls go on at once
 * rather than wait the bound again (the M2c Task 7c review's M1). A decision that still comes holds them.
 */
const late = new Set<string>()
/**
 * The candidates a decision has picked and not yet settled (the M2c Task 7c re-review's N3): every
 * `session.start` that marks a candidate decides, and a decision picks only the candidates no other
 * decision has, so a candidate is claimed once however many decisions run (`session.start`'s two calls,
 * or a second `session.start` while the first one's claims still wait).
 */
const claiming = new Set<string>()
/** The agents held: denied every tool call, every step answered, until a resume reaches the mod. */
const held = new Set<string>()
/** The takeover stops started (unit rows await them). */
const stops: Promise<void>[] = []

/** Unit rows only. */
export function resetTakeoverForTests(): void {
  deciding.clear()
  claiming.clear()
  held.clear()
  late.clear()
  stops.length = 0
}

/** Unit rows only: every takeover stop started so far, settled. */
export async function takeoverStopsForTests(): Promise<void> {
  await Promise.all(stops)
}

/** Whether an agent is held (its steps answered, its tool calls denied). */
export function isHeld(agentId: string | undefined): boolean {
  return agentId !== undefined && held.has(agentId)
}

/** A resume of the agent reached the mod: the hold ends, and the agent runs as a Roster agent. */
export function releaseHold(agentId: string): boolean {
  return held.delete(agentId)
}

/** One entry of `$.agent.list()`, as far as the takeover reads it. */
type Listed = { id?: unknown; type?: unknown; status?: unknown; spawnedBy?: unknown; parentId?: unknown }

/**
 * The candidates of a list (pure): an entry that runs, typed `general-purpose`, spawned by no plugin,
 * with no parent, that this process has no record of (`known`).
 */
export function candidatesOf(list: readonly Listed[], known: (id: string) => boolean): string[] {
  const out: string[] = []
  for (const x of list) {
    if (typeof x?.id !== 'string' || x.id === '') continue
    if (x.status !== 'running' || x.type !== GENERAL_PURPOSE) continue
    if (x.spawnedBy !== undefined && x.spawnedBy !== null) continue
    if (x.parentId !== undefined && x.parentId !== null) continue
    if (known(x.id)) continue
    out.push(x.id)
  }
  return out
}

/**
 * The first moment (`session.start`): reads the list, and marks each candidate as being decided, so a
 * `tool.check` of a call in its loop waits for the decision. Answers the candidates; none when the list
 * cannot be read (today's path, with a line). Never throws.
 */
export async function markCandidates($: Pick<EngineInterface, 'agent' | 'clock'>, known: (id: string) => boolean): Promise<string[]> {
  let list: unknown
  try {
    list = await $.agent.list()
  } catch (x) {
    await writeLine($ as EngineInterface, eventLog, { t: 'takeover', step: 'list', outcome: 'unreadable', why: stripUnsafe(String(x instanceof Error ? x.message : x)).slice(0, 200) })
    return []
  }
  if (!Array.isArray(list)) {
    await writeLine($ as EngineInterface, eventLog, { t: 'takeover', step: 'list', outcome: 'unreadable', why: `not a list (${typeof list})` })
    return []
  }
  // A candidate an earlier mark marked and no decision has settled yet keeps its entry (its waiters'
  // promise), so it is not marked again (the re-review's N3: a second `session.start`).
  const ids = candidatesOf(list as Listed[], known).filter((id) => !deciding.has(id))
  for (const id of ids) {
    let settle: (h: boolean) => void = () => undefined
    const settled = new Promise<boolean>((resolve) => (settle = resolve))
    deciding.set(id, { settled, settle })
  }
  // One line when there is something to decide; none for a list with no candidate (every first start).
  if (ids.length > 0) await writeLine($ as EngineInterface, eventLog, { t: 'takeover', step: 'list', outcome: 'candidates', listed: list.length, candidates: ids })
  return ids
}

/** Settles one candidate's decision and drops it from the deciding set. */
function settle(id: string, isHeld: boolean): void {
  const d = deciding.get(id)
  deciding.delete(id)
  claiming.delete(id)
  late.delete(id)
  if (isHeld) held.add(id)
  d?.settle(isHeld)
}

/** What a decision needs from the rest of the mod (`roster.ts` wires it). */
export type TakeoverDeps = {
  /** The broker link, ensured once when there is none. */
  link: () => Promise<BrokerLink | undefined>
  /** A new record for the agent, not yet stored (an agent left alone is never recorded). */
  make: (agentId: string) => RosterAgent
  /** Stores a claimed agent's record (the mod's `agents`), so its steps, TaskStop and resume find it. */
  store: (a: RosterAgent) => void
  /** The heartbeat, so the claimed Codex agents keep their lease. */
  heartbeat: () => void
  /** Claude Code's own TaskStop of the agent, through the mod's TaskStop hook (it parks the Codex agent). */
  taskStop: (agentId: string) => Promise<unknown>
  /** The direct park, when the TaskStop was refused or failed. */
  park: (a: RosterAgent) => Promise<{ text: string; isParked?: boolean }>
  /**
   * Why a claim may no longer be followed (this instance's `session.end` ran), or undefined: the
   * resume's claim's cut-off (`roster.ts` `claimStep`, the Task 5 remediation's R4), read before the
   * claims and again when one lands (the M2c Task 7c review's M4).
   */
  cutOf?: () => string | undefined
  /** The stop's ending path, for a Codex agent claimed after the cut-off: it is never followed. */
  end?: (a: RosterAgent) => Promise<{ text: string }>
}

/**
 * How many takeover claims may be in flight at once, across every candidate (the Task 7c second
 * re-review's R1). Each claim is a long-poll of up to `TAKEOVER_CLAIM_WAIT_S` that holds one of the
 * runtime's fetch requests: Bun's pool is 256 (the re-review's reading), shared with the mod's own
 * heartbeat and step calls and with every other plugin's, and past it the later claims wait a whole
 * long-poll for a slot, so a candidate's first tool call can pass its hold (`DECIDE_MS`, 10 s)
 * undecided. 64 is a quarter of that pool, leaving the rest for everything else, and equals
 * `MAX_CANDIDATES`, so one candidate's whole list still goes out at once. The claims wait for a
 * slot by rank (each candidate's most likely session first: `candidatesFor` puts the session whose
 * task path names the agent, then the newest sighting, first), so the first wave carries every
 * candidate's most likely sessions before any candidate's less likely ones.
 */
export const CLAIM_POOL = 64
let claimPool = CLAIM_POOL
let claimsInFlight = 0
let claimSeq = 0
const claimWaiters: { rank: number; seq: number; go: (late: boolean) => void }[] = []
let isPumpQueued = false

/** Sets the pool's size, for a unit row (`undefined`: back to `CLAIM_POOL`). */
export function setClaimPoolForTests(n: number | undefined): void {
  claimPool = n ?? CLAIM_POOL
}

/** The number of takeover claims in flight now, for a unit row. */
export function claimsInFlightForTests(): number {
  return claimsInFlight
}

/**
 * A claim slot, by rank, then FIFO. Every claim asked for in one synchronous run (every candidate's
 * sessions: `decideCandidates` starts them all before its first await) is queued, and the slots are
 * handed out once, in rank order, a microtask later, so the first wave is rank-major across the
 * candidates. Resolves `late` when the slot came only once another claim released one.
 */
function claimSlot(rank: number): Promise<boolean> {
  const granted = new Promise<boolean>((go) => {
    claimWaiters.push({ rank, seq: claimSeq++, go })
    claimWaiters.sort((x, y) => x.rank - y.rank || x.seq - y.seq)
  })
  if (!isPumpQueued) {
    isPumpQueued = true
    void Promise.resolve().then(() => {
      isPumpQueued = false
      while (claimsInFlight < claimPool && claimWaiters.length > 0) {
        claimsInFlight++
        claimWaiters.shift()!.go(false)
      }
    })
  }
  return granted
}

/** Hands the slot to the next waiter, or frees it. */
function releaseClaimSlot(): void {
  const next = claimWaiters.shift()
  if (next !== undefined) next.go(true)
  else claimsInFlight--
}

/**
 * A claim of one candidate from every earlier session the messages name, all at once, each a bounded
 * long-poll (`TAKEOVER_CLAIM_WAIT_S`): the claim, or why none (the M2c Task 7c review's I1). The broker
 * answers a claim only with a hand-over from that session for that agent, so at most one succeeds; the
 * first that does answers at once, and the rest run out their wait. A failure of one session's claim
 * stands only when no other session's claim took the agent.
 */
async function claimNow($: EngineInterface, link: BrokerLink, a: RosterAgent, sessions: readonly string[], named = sessions.length): Promise<ClaimedAgent | { notHandedOver: true } | { why: string }> {
  if (sessions.length === 0) return { notHandedOver: true }
  return await new Promise((resolve) => {
    let open = sessions.length
    let failed: string | undefined
    let done = false
    const finish = (r: ClaimedAgent | { notHandedOver: true } | { why: string }): void => {
      if (done) return
      done = true
      resolve(r)
    }
    for (const [i, from] of sessions.entries()) {
      void (async () => {
        // A slot of the pool across every candidate (R1), by this session's rank. A claim that had
        // to wait for one is not sent when another session's claim took the agent meanwhile.
        const late = await claimSlot(i)
        try {
          if (late && done) return
          const wait = TAKEOVER_CLAIM_WAIT_S
          const r = await call<ClaimedAgent>($, link, 'POST', `/agents/claim?wait=${wait}`, { claudeAgentId: a.agentId, fromSessionId: from })
          await logCall($, a, 'Claim', r, { via: 'takeover', candidate: i, wait, named, asked: sessions.length })
          if (r.kind === 'ok') {
            const wrong = mismatch(SHAPES.Claimed, r.body)
            finish(wrong === undefined ? r.body : { why: `the broker's claim reply is outside the contract (${wrong})` })
            return
          }
          if (!(r.kind === 'http' && r.status === 409 && r.code === 'not-handed-over')) failed ??= `the claim failed (${describe(r)})`
        } catch (x) {
          failed ??= `the claim failed (${stripUnsafe(String(x instanceof Error ? x.message : x)).slice(0, 200)})`
        } finally {
          releaseClaimSlot()
          open--
          if (open === 0) finish(failed === undefined ? { notHandedOver: true } : { why: failed })
        }
      })()
    }
  })
}

/**
 * Decides each candidate `markCandidates` marked, once the broker link exists: claims it, holds it and
 * stops it, or leaves it alone with a line. The stops run detached (`stops`): nothing here waits for a
 * park. Never throws; every candidate is settled when it returns.
 */
export async function decideCandidates($: EngineInterface, deps: TakeoverDeps): Promise<void> {
  // Only the candidates no other decision has picked (the re-review's N3).
  const ids = [...deciding.keys()].filter((id) => !claiming.has(id))
  if (ids.length === 0) return
  for (const id of ids) claiming.add(id)
  try {
    const sighted = await readSightings($)
    if (sighted.seen.length === 0) {
      for (const id of ids) {
        await writeLine($, eventLog, { t: 'takeover', step: 'match', agentId: id, outcome: 'left', why: "this session's messages name no earlier session of this conversation, so no hand-over can be matched" })
        settle(id, false)
      }
      return
    }
    const cutBefore = deps.cutOf?.()
    if (cutBefore !== undefined) {
      for (const id of ids) {
        await writeLine($, eventLog, { t: 'takeover', step: 'match', agentId: id, outcome: 'left', why: `no claim was made: ${cutBefore}` })
        settle(id, false)
      }
      return
    }
    const link = await deps.link()
    if (link === undefined) {
      for (const id of ids) {
        await writeLine($, eventLog, { t: 'takeover', step: 'match', agentId: id, outcome: 'left', why: 'the broker is unavailable, so the hand-overs could not be read' })
        settle(id, false)
      }
      return
    }
    let claimed = 0
    // Every candidate at once: the claim's wait for a hand-over is paid once.
    await Promise.all(ids.map((id) => decideOne(id)))
    if (claimed > 0) deps.heartbeat()

    async function decideOne(id: string): Promise<void> {
      const a = deps.make(id)
      // Every session named, the one whose task path names this agent first (the re-review's N1).
      const { sessions, named } = candidatesFor(sighted, id)
      const c = await claimNow($, link!, a, sessions, named)
      if ('notHandedOver' in c) {
        await writeLine($, eventLog, { t: 'takeover', step: 'match', agentId: id, outcome: 'left', why: `no hand-over of this agent from an earlier session of this conversation (${sessions.length} of the ${named} its messages name were asked): the mod did not hand it over, so it is left alone`, sessions: sessions.length, named, asked: sessions.length })
        settle(id, false)
        return
      }
      if ('why' in c) {
        await writeLine($, eventLog, { t: 'takeover', step: 'match', agentId: id, outcome: 'left', why: c.why, named, asked: sessions.length })
        settle(id, false)
        return
      }
      const cut = deps.cutOf?.()
      if (cut !== undefined) {
        // The claim landed after this instance's session ended (the M2c Task 7c review's M4; the
        // resume's rule, `roster.ts` `claimStep`): the broker moved the Codex agent to this session, so
        // it is ended through the stop's ending path; it is not restored, stored, held or followed,
        // and the heartbeat is not started for it. The Claude agent is left to today's path.
        a.brokerId = c.agentId
        a.threadId = c.threadId
        a.isForeign = false
        a.isClaimed = true
        settle(id, false)
        let text = 'no stop'
        try {
          if (deps.end !== undefined) text = (await deps.end(a)).text
        } catch (x) {
          text = `the stop failed (${stripUnsafe(String(x instanceof Error ? x.message : x)).slice(0, 200)})`
        }
        await writeLine($, eventLog, { t: 'takeover', step: 'match', agentId: id, brokerId: a.brokerId, outcome: 'claimed-late', why: `the claim landed after ${cut}, so the Codex agent was not followed and was stopped`, cut, text })
        return
      }
      restoreClaimed(a, c)
      a.isTakenOver = true
      // The approvals pending at the claim: the stop or the park declines them at the broker, so they
      // are cleared from the record once it is parked or ended (the M2c Task 7c review's M6).
      a.takenOverPending = c.pending.map((p) => p.approvalId).filter((x): x is string => typeof x === 'string')
      deps.store(a)
      a.transcript.lines.push(TAKEN_OVER_LINE)
      claimed++
      // Held before anything else: from here its tool calls are denied and its steps answered.
      settle(id, true)
      await writeLine($, eventLog, { t: 'takeover', step: 'hold', agentId: id, brokerId: a.brokerId ?? null, outcome: 'held', why: 'handed over to this process and resumed as general-purpose before the mod loaded', turnId: c.turnId ?? null, pending: c.pending.length })
      stops.push(stopTaken($, deps, a))
    }
  } catch (x) {
    // Anything unexpected: every candidate of this decision still undecided is left to today's path,
    // with a line.
    for (const id of ids.filter((x) => deciding.has(x))) {
      await writeLine($, eventLog, { t: 'takeover', step: 'match', agentId: id, outcome: 'left', why: `the takeover failed (${stripUnsafe(String(x instanceof Error ? x.message : x)).slice(0, 200)})` })
      settle(id, false)
    }
  }
}

/** The answer's shape, for the line: its keys, a deny's or error's words clipped. */
function shapeOf(r: unknown): Record<string, unknown> {
  if (r === null || typeof r !== 'object') return { type: typeof r }
  const x = r as Record<string, unknown>
  return {
    keys: Object.keys(x).sort(),
    ...(typeof x.deny === 'string' ? { deny: stripUnsafe(x.deny).slice(0, 200) } : {}),
    ...(x.isError === true ? { isError: true } : {}),
  }
}

/** The held agent's stop: Claude Code's TaskStop (which parks the Codex agent), else the park alone. */
async function stopTaken($: EngineInterface, deps: TakeoverDeps, a: RosterAgent): Promise<void> {
  let refused: string | undefined
  try {
    const r = await deps.taskStop(a.agentId)
    const x = r as { deny?: unknown; isError?: unknown } | undefined
    if (typeof x?.deny === 'string') refused = `TaskStop was refused (${stripUnsafe(x.deny).slice(0, 200)})`
    await writeLine($, eventLog, { t: 'takeover', step: 'stop', agentId: a.agentId, brokerId: a.brokerId ?? null, outcome: refused === undefined ? 'stopped' : 'refused', how: 'TaskStop', answer: shapeOf(r), parked: a.isParked === true })
  } catch (x) {
    refused = `TaskStop failed (${stripUnsafe(String(x instanceof Error ? x.message : x)).slice(0, 200)})`
    await writeLine($, eventLog, { t: 'takeover', step: 'stop', agentId: a.agentId, brokerId: a.brokerId ?? null, outcome: 'failed', how: 'TaskStop', why: refused })
  }
  // The TaskStop's own hook parks the Codex agent; when it did not run, the park is sent here, and the
  // hold keeps the Claude agent from acting. Which path parked it is recorded (`by`; the M2c Task 7c
  // review's M3: on 2.1.323 the mod's own TaskStop hook served the takeover's TaskStop and parked, on
  // 2.1.325 it did not, and the direct park ran).
  if (a.isParked === true || a.isEnded || a.endingStop !== undefined) {
    await writeLine($, eventLog, { t: 'takeover', step: 'parked', agentId: a.agentId, brokerId: a.brokerId ?? null, outcome: a.isParked === true ? 'parked' : 'ended', by: 'TaskStop hook', parked: a.isParked === true, ended: a.isEnded === true || a.endingStop !== undefined })
    clearTakenOverPending(a)
    return
  }
  try {
    const o = await deps.park(a)
    await writeLine($, eventLog, { t: 'takeover', step: 'park', agentId: a.agentId, brokerId: a.brokerId ?? null, outcome: o.isParked === true ? 'parked' : 'not parked', by: 'direct park', why: refused ?? 'the TaskStop parked nothing', text: o.text })
    // Read again through a call: the park may have marked the record (TypeScript narrows it above).
    if (o.isParked === true || isParkedOrEnded(a)) clearTakenOverPending(a)
  } catch (x) {
    await writeLine($, eventLog, { t: 'takeover', step: 'park', agentId: a.agentId, brokerId: a.brokerId ?? null, outcome: 'failed', by: 'direct park', why: stripUnsafe(String(x instanceof Error ? x.message : x)).slice(0, 200) })
  }
}

/** Whether the record reads parked or ended now. */
function isParkedOrEnded(a: RosterAgent): boolean {
  return a.isParked === true || a.isEnded
}

/**
 * The approvals pending at the claim, dropped from the record once the agent is parked or ended: the
 * park declines them at the broker, so no card is raised later for a request it no longer holds (the
 * M2c Task 7c review's M6). A request read after the claim is kept.
 */
function clearTakenOverPending(a: RosterAgent): void {
  const ids = new Set(a.takenOverPending ?? [])
  a.takenOverPending = undefined
  if (ids.size === 0) return
  const t = a.transcript
  t.requests = t.requests.filter((r) => !ids.has(r.approvalId as string))
}

/**
 * A `tool.check` of a call in an agent's loop: `deny` for a held agent; for a candidate still being
 * decided, waits for the decision (at most `DECIDE_MS`), then `deny` when it was held; `pass`
 * otherwise. A query (no `tool_use_id`) is never held. Never throws.
 */
export async function takeoverVerdict($: Pick<EngineInterface, 'clock'>, e: { agentId?: string; tool_use_id?: string }): Promise<'deny' | 'pass' | 'late'> {
  const id = e.agentId
  if (id === undefined || e.tool_use_id === undefined) return 'pass'
  if (held.has(id)) return 'deny'
  const d = deciding.get(id)
  if (d === undefined) return 'pass'
  // Late once: a later call goes on at once, until a decision that still comes settles it.
  if (late.has(id)) return 'late'
  let timer: { cancel(): void } | undefined
  try {
    const bound = new Promise<'late'>((resolve) => {
      try {
        timer = $.clock.after(DECIDE_MS, () => resolve('late'))
      } catch {
        // No timer: the wait stands unbounded; the decision settles every candidate.
      }
    })
    const r = await Promise.race([d.settled, bound])
    if (r === 'late') {
      if (deciding.has(id)) late.add(id)
      return 'late'
    }
    return r ? 'deny' : 'pass'
  } finally {
    timer?.cancel()
  }
}
