// A create whose reply the mod lost (M2c Task 7e, A1; the re-review's a3-broker F1 and a2-a4-lifecycle
// F2). Every `POST /agents` names a create key (`createKey`, random per create). A create whose fetch
// came back `down` (an abort cut it: row 128, a fetch bound to its aborted dispatch; or the socket
// dropped) may have run nothing (the broker abandons a create whose requester is gone before its
// first turn, and ends one at once whose requester left during it) or may have landed (the 200 was
// written and its read was lost). The mod finds out with `GET /agents/created/{createKey}`
// (`findCreated`) from a dispatch that is not aborted (the step itself, when it was not; else the
// abort's own `turn.complete`), and then follows, ends, parks or hands over what it finds
// (`recordCreated` records it on the agent as a landed create would). It never runs on unfollowed.

import type { EngineInterface } from 'claude-code'

import { noteSystemAccount } from './accountline'
import { logCall, wordsOf, type RosterAgent } from './agent'
import { callAgent, type BrokerLink } from './broker'
import { SHAPES, type AgentCreated } from './contract.gen'
import { mismatch } from './ensure'
import { followQueue } from './facts'
import { beginTurn, newTranscript } from './transcript'

/** What a find read: the created ids, a create that ran nothing (or ended at once), or no answer. `notPrompted`: the broker says that no worker got the prompt (F1). */
export type Found = { kind: 'created'; body: AgentCreated } | { kind: 'abandoned'; why: string; notPrompted?: true } | { kind: 'unread'; why: string }

/**
 * How long a find waits for a create still in flight at the broker (its `wait`): the create's own
 * bound is the broker's engine wait (30 s for `thread/start`, 30 s for `turn/start`); 20 s is the
 * contract's long-poll limit, so a create still unsettled after it reads `unread` (the agent is then
 * left to the session's end and its lease: the strict side names it).
 */
export const FIND_WAIT_S = 20

/** `GET /agents/created/{key}?wait=`: what became of the create. Never throws. */
export async function findCreated($: EngineInterface, link: BrokerLink, a: RosterAgent, key: string, waitS = FIND_WAIT_S): Promise<Found> {
  const r = await callAgent<AgentCreated>($, link, 'GET', `/agents/created/${key}?wait=${waitS}`, undefined, a.from)
  await logCall($, a, 'FindCreated', r, {})
  if (r.kind === 'ok') {
    const wrong = mismatch(SHAPES.AgentCreated, r.body)
    return wrong === undefined ? { kind: 'created', body: r.body } : { kind: 'unread', why: `the broker's answer is outside the contract (${wrong})` }
  }
  const code = r.kind === 'http' ? r.code : undefined
  if (code === 'create-abandoned') return { kind: 'abandoned', why: 'the broker ran nothing for it, or ended it at once', ...(r.kind === 'http' && r.notPrompted === true ? { notPrompted: true as const } : {}) }
  // A key the broker no longer holds tells nothing of the create (its cap dropped it, or it
  // restarted): never read as "ran nothing" (M2c Task 7g; the combined review's create-cut-broker/R3).
  if (code === 'create-unknown') return { kind: 'unread', why: 'the broker no longer holds that create' }
  return { kind: 'unread', why: code === 'create-in-flight' ? 'the create had not settled at the broker yet' : 'the broker could not be asked' }
}

/**
 * Looks for the agent's lost create (`a.lostCreate`), from the calling dispatch, and records it when
 * it landed. Answers whether a Codex agent of that create now stands on the agent (`a.brokerId`), so
 * the caller ends, parks, hands over or interrupts it. A create the broker ran nothing for, or one
 * whose fate still cannot be read, clears nothing more: the latter is left to the session's end and
 * its lease, and a line says so. Never throws.
 */
export async function resolveLost($: EngineInterface, a: RosterAgent, link: BrokerLink | undefined): Promise<boolean> {
  const key = a.lostCreate
  if (key === undefined || link === undefined) return false
  const found = await findCreated($, link, a, key)
  if (found.kind === 'created') {
    a.lostCreate = undefined
    recordCreated(a, found.body)
    // A3a (design 5.5): a result found by its key counts as the reply would.
    if (found.body.systemAccount === true) await noteSystemAccount($, a)
    return true
  }
  if (found.kind === 'abandoned') a.lostCreate = undefined
  else a.transcript.lines.push(`Whether the broker created this agent's ${wordsOf(a).agent} could not be read (${found.why}); the end of this Claude Code session ends it, should it exist.`)
  return false
}

/**
 * Records a found (or landed) create on the agent: its ids, the model and effort Codex's own reply
 * named (dogfood D4, fix 2: a found create's too), and a fresh transcript with its first turn.
 */
export function recordCreated(a: RosterAgent, body: AgentCreated): void {
  a.brokerId = body.agentId
  a.threadId = body.threadId
  a.runModel = body.model ?? undefined
  a.runEffort = body.effort ?? undefined
  // A new agent: the marks of the end of the one before go with its id, in this one step (Task 5h.C2;
  // A6, T8-1). Until here they stand, so a create that throws leaves an ended agent marked ended.
  a.isEnded = false
  a.isEndRead = undefined
  a.recordedEnd = undefined
  const kept = a.transcript.lines
  a.transcript = newTranscript(body.threadId, 0)
  followQueue(a, 0)
  a.transcript.lines.push(...kept)
  beginTurn(a.transcript, body.turnId)
}
