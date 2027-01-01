// The native-rerun guard's mod side (decision 0008, "The native-rerun guard"; decision 0007 §7,
// whose rows 229-231 measured it; plan `docs/_plans/claude-pool.md`, step 1, Task 4).
//
// After a restart of the main session (a continuation, a crash, an Orca switch), Claude Code may
// resume a pooled agent this process has no record of as a native `general-purpose` agent. Its task
// would then run again on this session's own account. So:
// - before a pooled agent's create, the mod writes one `$.store` key for it, `pooled.<agentId>`;
//   a create whose mark cannot be written starts no worker;
// - a resume of an agent this process has no record of is refused when its type is
//   `subagent-roster:claude`, when its mark is set, or when `$.agent.list()` names that type (the
//   store lives under the session's config folder, which an Orca switch may change). When its mark
//   cannot be read, it is refused too, and nothing is parked (A6, T6-1), unless a new native spawn of
//   this process started the agent, or the call names the Codex type;
// - every `tool.check` of such an agent is denied; so is one of an agent whose mark cannot be read,
//   unless a new native spawn of this process started it (A6, WB-1);
// - the first step of an agent this process has no record of, which Claude Code may restore with no
//   spawn, reads the mark beside the list: one marked, or whose mark cannot be read, does not run (A6,
//   WB-1). It asks for no park;
// - the first refusal or deny of an id asks the broker, once per process and detached, to park the
//   pooled agent (`POST /agents/claim` naming its Claude agent id): the earlier process that ran
//   it cannot be reached.
//
// Block 1, part B (step 3, behaviour B): the mod asks the broker about every resumed id it has no
// record of (`GET /agents/claude/{id}`, `knownClaude`), starting the broker first. An id the broker
// knows as Claude is claimed (`claimClaude`, `POST /agents/claim` from this session's id) once the
// spawn guard admits it, and its next turn resumes it on its own folder. When the broker cannot be
// started, such a resume is refused with `NO_BROKER_RESUME`, flagged or not, and the tool-call
// guard rests on the mark and the listed type. The tool-call guard keeps the broker's answer per id,
// a failed start included while no broker link exists, for 30 s after the last failed start, so an
// id costs one start attempt per bound. The guards' park can never claim: its `fromSessionId` is
// empty, which no row names, so the broker only parks.

import type { EngineInterface } from 'claude-code'

import { call, originOf, type Origin } from './broker'
import { eventLog } from './agent'
import { SHAPES, type Claimed, type ClaudeAgentKnown } from './contract.gen'
import { mismatch } from './ensure'
import { writeLine } from './eventlog'
import { currentLink, isUnreached, reEnsure, retryUnreached } from './link'

export const RERUN_REFUSED =
  'Subagent Roster: this agent ran on a pooled account in an earlier Claude Code process, which this process cannot reach, so it is not resumed here: it would run its task again on this session\'s own account. Start a new subagent-roster:claude agent.'

export const RERUN_DENY =
  'Subagent Roster: this agent ran on a pooled account in an earlier Claude Code process, and Claude Code resumed it here as a native agent, which would run its task again on this session\'s own account, so this call is denied. Start a new subagent-roster:claude agent.'

/** The ids this process refused or denied as pooled, each asked to park once. */
const refused = new Set<string>()

/** The store key of a pooled agent's mark. */
export function pooledKey(agentId: string): string {
  return `pooled.${agentId}`
}

/** Marks the agent pooled, before its create. Throws when the mark cannot be written. */
export async function markPooled($: Pick<EngineInterface, 'store'>, agentId: string): Promise<void> {
  await $.store.set(pooledKey(agentId), true)
}

/**
 * Marks the agent pooled only while it has no mark (F1): true when Claude Code said that this write set it.
 * A write that rejects, that found a mark, or whose answer has no `isSet` (a Claude Code that does not know
 * `ifVersion` answers nothing) is false, though the mark may then be there. Never throws.
 */
export async function markPooledOnce($: Pick<EngineInterface, 'store'>, agentId: string): Promise<boolean> {
  try {
    const answer = await $.store.set(pooledKey(agentId), true, { ifVersion: 0 })
    return answer?.isSet === true
  } catch {
    return false
  }
}

/** What a read of an agent's pooled mark says: set, not set, or the store could not be read. */
export type PooledMark = 'marked' | 'unmarked' | 'unreadable'

/** Reads the agent's pooled mark. Never throws: a throw is `unreadable`, never "not marked" (A6, T6-1). */
export async function readPooledMark($: Pick<EngineInterface, 'store'>, agentId: string): Promise<PooledMark> {
  try {
    return (await $.store.get(pooledKey(agentId))) === true ? 'marked' : 'unmarked'
  } catch {
    return 'unreadable'
  }
}

/** Whether this process refused or denied the agent as pooled. */
export function hasRefusedPooled(agentId: string | undefined): boolean {
  return agentId !== undefined && refused.has(agentId)
}

/**
 * Asks the broker, once per id per process, to park the pooled agent: detached, so the refusal or
 * the deny never waits for it. Its `fromSessionId` is empty, so it never claims (block 1, part B):
 * only `claimClaude`, on an `agent.spawn` past the spawn guard, does. The reply is logged as
 * `ClaimPooled`; every throw is swallowed.
 */
export function parkPooledOnce($: EngineInterface, options: Readonly<Record<string, unknown>>, agentId: string): void {
  if (refused.has(agentId)) return
  refused.add(agentId)
  const from = originOf($)
  void (async () => {
    try {
      const link = currentLink() ?? (await reEnsure($, options.brokerPath))
      if (link === undefined) {
        await writeLine($, eventLog, { t: 'ClaimPooled', agentId, outcome: 'no broker' })
        return
      }
      const r = await retryUnreached($, options.brokerPath, link, (at) => call($, at, 'POST', '/agents/claim', { claudeAgentId: agentId, fromSessionId: '' }, from))
      await writeLine($, eventLog, { t: 'ClaimPooled', agentId, reply: r })
    } catch {
      // Swallowed: the refusal or the deny stands without the park.
    }
  })()
}

/** Block 1, part B: a resume of an id this process has no record of, while the broker cannot be started. */
export const NO_BROKER_RESUME =
  "Subagent Roster: the broker could not be started, so this process cannot tell whether this agent ran on a pooled account; it is not resumed here, so that its task never runs again on this session's own account. Try again once the broker runs."

/**
 * The answers kept per agent id (block 1, part B): `null` when the broker does not know it, `'down'`
 * when the broker could not be started. At most `KNOWN_KEPT`. The tool-call guard keeps all three, and
 * drops the oldest (`keep`). A step keeps no `'down'` and drops nothing (`keepOfStep`; A6b).
 */
const knownIds = new Map<string, ClaudeAgentKnown | null | 'down'>()
const KNOWN_KEPT = 500

function keep(agentId: string, k: ClaudeAgentKnown | null | 'down'): void {
  knownIds.set(agentId, k)
  if (knownIds.size > KNOWN_KEPT) knownIds.delete(knownIds.keys().next().value as string)
}

/**
 * Keeps a step's answer (A6b) in the place that its id has already, or in a free one; else not at all. So a
 * step never takes away an entry that a tool check, waiting for the clock, reads again.
 */
function keepOfStep(agentId: string, k: ClaudeAgentKnown | null): void {
  if (knownIds.has(agentId) || knownIds.size < KNOWN_KEPT) knownIds.set(agentId, k)
}

/** With no broker link, how long a kept failed start answers before a tool call tries the start again (R-1). */
const DOWN_KEPT_MS = 30_000
/** `$.clock`'s time of `knownClaude`'s last failed start: one for the process, so one start per bound. */
let failedAt: number | undefined

/** `$.clock`'s now, or undefined when it cannot be read. */
async function nowOf($: EngineInterface): Promise<number | undefined> {
  try {
    return await $.clock.now()
  } catch {
    return undefined
  }
}

/** Whether the last failed start is under `DOWN_KEPT_MS` old; an unreadable clock reads as fresh. */
function isDownFresh(now: number | undefined): boolean {
  return now === undefined || failedAt === undefined || (now >= failedAt && now - failedAt < DOWN_KEPT_MS)
}

/**
 * What the broker knows of this agent id (block 1, part B): its Claude row, `null` when it knows no
 * Claude agent by it (a 404, also an older broker's), or `'down'` when the broker cannot be started
 * or its answer cannot be read. The broker is started first, as `parkPooledOnce` does. `cached`
 * keeps the answer per id (the tool-call guard), and a start that failed too, so that a native
 * agent's tool calls cost one start attempt, not one each. A kept failed start answers only
 * while no broker link exists: with a link, the broker is asked again, at no start (N-1). With no
 * link it answers for `DOWN_KEPT_MS` after the last failed start; the next tool call after that
 * tries the start again (R-1). Never throws.
 *
 * `'step'` (A6b): a step's question. A kept row or a kept `null` answers it before any wait. It passes over
 * a kept failed start, whatever its age, and keeps none of its own, neither for this id nor as the time of
 * the last failed start: a step can be left, or its start cut, with no broker at fault. A row or a `null`
 * is kept by `keepOfStep`, also when it comes after the step ended.
 */
export async function knownClaude($: EngineInterface, options: Readonly<Record<string, unknown>>, agentId: string, cached: boolean | 'step' = false): Promise<ClaudeAgentKnown | null | 'down'> {
  if (cached === 'step') {
    const kept = knownIds.get(agentId)
    if (kept !== undefined && kept !== 'down') return kept
  } else if (cached && knownIds.has(agentId) && (knownIds.get(agentId) !== 'down' || (currentLink() === undefined && isDownFresh(await nowOf($))))) return knownIds.get(agentId)!
  const from = originOf($)
  try {
    for (let i = 0; i < 2; i++) {
      const link = (i === 0 ? currentLink() : undefined) ?? (await reEnsure($, options.brokerPath))
      if (link === undefined) {
        if (cached === 'step') return 'down'
        failedAt = await nowOf($)
        if (cached) keep(agentId, 'down')
        return 'down'
      }
      const r = await call<ClaudeAgentKnown>($, link, 'GET', `/agents/claude/${encodeURIComponent(agentId)}`, undefined, from)
      if (r.kind === 'down' || r.kind === 'unauthorized' || isUnreached(r)) continue
      const got = r.kind === 'ok' ? (mismatch(SHAPES.ClaudeAgentKnown, r.body) === undefined ? r.body : 'down') : r.status === 404 ? null : 'down'
      await writeLine($, eventLog, { t: 'knownClaude', agentId, known: got === 'down' ? 'down' : got !== null })
      if (got !== 'down' && cached === 'step') keepOfStep(agentId, got)
      else if (got !== 'down' && cached) keep(agentId, got)
      return got
    }
    return 'down'
  } catch {
    return 'down'
  }
}

/**
 * Claims the pooled agent the broker knows by this id, from this session (block 1, part B): the
 * broker answers with the agent only when this session is the one its row names; a claim starts no
 * worker. `from`: the resume it answers. Undefined on any other answer, logged as `ClaimClaude`. Never throws.
 */
export async function claimClaude($: EngineInterface, options: Readonly<Record<string, unknown>>, agentId: string, from?: Origin): Promise<Claimed | undefined> {
  try {
    const link = currentLink() ?? (await reEnsure($, options.brokerPath))
    if (link === undefined) return undefined
    const fromSessionId = String(await $.session.id())
    // A broker that ended idle is started again and the claim sent once more (Install, C2).
    const r = await retryUnreached($, options.brokerPath, link, (at) => call<Claimed>($, at, 'POST', '/agents/claim', { claudeAgentId: agentId, fromSessionId }, from))
    const ok = r.kind === 'ok' && mismatch(SHAPES.Claimed, r.body) === undefined
    await writeLine($, eventLog, { t: 'ClaimClaude', agentId, outcome: ok ? 'claimed' : r.kind === 'http' ? (r.code ?? r.status) : r.kind })
    return ok ? (r as { body: Claimed }).body : undefined
  } catch {
    return undefined
  }
}
