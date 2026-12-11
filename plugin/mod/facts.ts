// The facts on a Roster agent's record (plan A4, Task 3; the A4 design, section 1): the model the
// engine named, the effort the agent runs at, and one token count taken from the engine's own reports.
//
// - The count is the latest request's input plus the output of every request since the agent's
//   start, as a native row counts. It is not clamped: the usage a step states to Claude Code
//   (`stepUsage`, `finalUsage`, `lastRequest`, `clampUsage`) does not read this record.
// - A Codex request is one `codex/usage` event, keyed by its `seq`: its input is `inputTokens` (the
//   cached tokens are inside it), its output `outputTokens`. A Claude request is one `requestUsage`
//   item, keyed by its id: its input is input, cache read and cache creation summed. An item that
//   comes again under its id replaces its value.
// - An event whose `seq` is not above the highest applied is skipped, so a page read twice changes
//   nothing. When a usage event names another turn than the open one, the open turn's output moves
//   into the ended sum. Every turn of the agent counts.
// - A gap (feature fix round 1, I1): a page whose first `seq` is past its `after + 1` lost events
//   to the broker's queue (`droppedBefore`, the transcript's own signal). A lost event may have held
//   output that no later request restores, so the count is unknown from then on (`lost`), across
//   turns, a reload and a hand-over. Model events still apply.
//   Feature fix round 2, F2: the gap is judged from the highest `seq` the facts already applied, when
//   that is past `after`. A reader whose cursor is behind (another reader acknowledged the events
//   between) lost nothing the facts lack.
// - A broker restart (feature fix round 2, F3): the restarted broker's queue starts empty, and the
//   old queue's unread events are gone. The count stays known only when the old queue held nothing
//   unread that counts: the last event the facts applied was the worker's end (`agent/parked`), and
//   the mod sent no turn or continue since (`settled`). Else the count is unknown, as after a gap.
// - A Claude worker's model is the `claude/model` event's, the latest one winning. A Codex agent's
//   is the broker's (`runModel`: the create's reply, each `turn/ended`). Never the model sent.
// - A new Claude worker names its model again, or not at all (feature fix round 1, I3): the broker
//   sends no `claude/model` for an init with no model id. So the old worker's model is not drawn for
//   a new one. `account/moved` comes before the moved worker's init: it clears the model at once.
//   `agent/parked` ends the worker, and the next one starts at the next turn: the parked row keeps
//   its model, and the first event of a served message (`item/*`, `turn/*`) with no `claude/model`
//   since then clears it (`modelDue`). A new queue (a create, a restarted broker's claim) is a new
//   worker too. The count goes on across each. Feature fix round 2, F5: a new worker may send no
//   event for minutes, so the start the mod accepts (a turn, a continue) clears the old model at once
//   (`workerStarted`), unless a `claude/model` came after the end. A later `claude/model` names it.
// - A record a carry brought with no facts (a build before A4) has none: its output before the
//   reload is not known, so it never draws a count.
// - The model and the effort are text Codex or a worker controls: each is drawn through
//   `codexModelText`.

import type { RosterAgent } from './agent'
import { codexModelText } from './agentrow'
import type { AgentEvent } from './contract.gen'
import { droppedBefore } from './transcript'
import { count, requestOf } from './usage'

/** An agent's token facts. JSON data only. */
export type TokenFacts = {
  /** The latest request's input; absent before the first request. */
  input?: number
  /** The key of the request `input` is from. */
  inputKey?: string
  /** The output of the ended turns. */
  ended: number
  /** The open turn's id. */
  turn?: string
  /** The open turn's output, by request key, in the order the requests came. */
  open: [string, number][]
  /** The highest event `seq` applied: a decimal string (64-bit). */
  seq: string
  /** Events were dropped (a gap): the count is unknown from then on. */
  lost?: true
  /** A Claude agent's worker ended (`agent/parked`, a new queue): its next worker has not named its model yet. */
  modelDue?: true
  /** The last event applied was `agent/parked`, and no turn or continue was sent since: nothing unread counts. */
  settled?: true
}

const SEQ = /^[0-9]{1,20}$/

/** A sum held to a safe integer. */
function add(a: number, b: number): number {
  return Math.min(Number.MAX_SAFE_INTEGER, a + b)
}

/** A spawn's record: no request yet. */
export function emptyFacts(): TokenFacts {
  return { ended: 0, open: [], seq: '0' }
}

/** One request a usage event reports: its key, its turn, its input and output. */
function requestIn(x: Pick<AgentEvent, 'seq' | 'data'>): { key: string; turnId: unknown; input: number; output: number } | undefined {
  const d = x.data as { type?: unknown; turnId?: unknown; usage?: { inputTokens?: unknown; outputTokens?: unknown } | null; params?: { turnId?: unknown; item?: Record<string, unknown> } } | null
  if (d === null || typeof d !== 'object') return undefined
  if (d.type === 'codex/usage') {
    const u = d.usage
    if (u === null || typeof u !== 'object') return undefined
    return { key: `codex:${x.seq}`, turnId: d.turnId, input: count(u.inputTokens), output: count(u.outputTokens) }
  }
  if (d.type !== 'item/completed') return undefined
  const r = requestOf(d.params?.item)
  const id = d.params?.item?.id
  if (r === undefined || typeof id !== 'string') return undefined
  return { key: id, turnId: d.params?.turnId, input: add(add(r.input, r.cacheRead), r.cacheCreation), output: r.output }
}

/** Applies one request to the facts. */
function applyRequest(f: TokenFacts, r: { key: string; turnId: unknown; input: number; output: number }): void {
  const turnId = typeof r.turnId === 'string' ? r.turnId : f.turn
  if (turnId !== f.turn) {
    f.ended = f.open.reduce((n, [, o]) => add(n, o), f.ended)
    f.open = []
    f.turn = turnId
  }
  const at = f.open.findIndex(([k]) => k === r.key)
  if (at < 0) f.open.push([r.key, r.output])
  else f.open[at] = [r.key, r.output]
  // A correction of an earlier request leaves the latest request's input.
  if (at < 0 || f.inputKey === r.key) {
    f.input = r.input
    f.inputKey = r.key
  }
}

/** A served message's event: the first one after a worker's end that names no model clears it. */
const SERVED = new Set(['item/started', 'item/completed', 'turn/started', 'turn/ended'])

/** A Claude agent's worker boundaries and model (`claude/model`, `account/moved`, `agent/parked`). True when the event was a model event. */
function noteModel(a: RosterAgent, f: TokenFacts | undefined, type: unknown, model: unknown): boolean {
  if (type === 'claude/model') {
    if (typeof model !== 'string' || model === '') return false
    a.runModel = model
    if (f !== undefined) delete f.modelDue
    return true
  }
  if (type === 'account/moved') {
    delete a.runModel
    if (f !== undefined) delete f.modelDue
  } else if (type === 'agent/parked') {
    // With no record to hold the mark (a carry from before A4), the model goes at once.
    if (f === undefined) delete a.runModel
    else f.modelDue = true
  } else if (f?.modelDue === true && typeof type === 'string' && SERVED.has(type)) {
    delete a.runModel
    delete f.modelDue
  }
  return false
}

/**
 * Applies each `codex/usage` event, each `requestUsage` item and each `claude/model` event of a page
 * to the agent's record, and a Claude agent's worker boundaries. An event at or below the highest
 * `seq` applied is skipped. `after`: the cursor the page was asked from, when the caller knows it;
 * a gap before the page (`droppedBefore`) from the later of `after` and the highest `seq` applied
 * leaves the count unknown. Never throws.
 */
export function noteFacts(a: RosterAgent, events: readonly Pick<AgentEvent, 'seq' | 'data'>[], after?: number): void {
  try {
    const f = a.tokenFacts
    if (f !== undefined && after !== undefined) {
      // Feature fix round 2, F2: events up to the highest applied are the facts' already.
      const applied = SEQ.test(f.seq) ? Number(f.seq) : 0
      const from = Number.isSafeInteger(applied) && applied > after ? applied : after
      if (droppedBefore(from, events.filter((x) => Number(x.seq) > from)) > 0) f.lost = true
    }
  } catch {
    // A page this cannot read leaves the record as it is.
  }
  for (const x of events) {
    try {
      if (typeof x.seq !== 'string' || !SEQ.test(x.seq)) continue
      const f = a.tokenFacts
      const d = x.data as { type?: unknown; model?: unknown } | null
      if (f !== undefined) {
        if (BigInt(x.seq) <= BigInt(SEQ.test(f.seq) ? f.seq : '0')) continue
        f.seq = x.seq
        // Feature fix round 2, F3: the worker's end, as the last event applied, leaves nothing unread that counts.
        if (d !== null && typeof d === 'object' && d.type === 'agent/parked') f.settled = true
        else delete f.settled
      }
      if (a.engine === 'claude' && d !== null && typeof d === 'object' && noteModel(a, f, d.type, d.model)) continue
      const r = requestIn(x)
      if (r !== undefined && f !== undefined) applyRequest(f, r)
    } catch {
      // A page this cannot read leaves the record as it is.
    }
  }
}

/**
 * The agent's events now come from a new queue (a create, or a restarted broker's claim), whose seqs
 * start again: the highest applied is that queue's `cursor`. The count goes on. A Claude agent's
 * worker there is a new one: its model is due. `isRestart` (feature fix round 2, F3): a restarted
 * broker's claim. The old queue's unread events are gone, so the count stays known only when the
 * facts were `settled`.
 */
export function followQueue(a: RosterAgent, cursor: number, isRestart = false): void {
  const f = a.tokenFacts
  if (f === undefined) return
  if (isRestart && f.settled !== true) f.lost = true
  f.seq = String(Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : 0)
  if (a.engine === 'claude') f.modelDue = true
}

/**
 * The mod sent a turn or a continue that a broker may have run (feature fix round 2, F3): a worker
 * may now put usage in the queue, so the facts are no longer `settled`.
 */
export function workerSent(a: RosterAgent): void {
  if (a.tokenFacts !== undefined) delete a.tokenFacts.settled
}

/**
 * A start the mod accepted (a turn's, a continue's) after a Claude worker's end (feature fix round 2,
 * F5): the new worker has not named its model, so the old one's is no longer drawn. A `claude/model`
 * applied since the end (`modelDue` cleared) is kept. The count is kept.
 */
export function workerStarted(a: RosterAgent): void {
  const f = a.tokenFacts
  workerSent(a)
  if (a.engine !== 'claude' || f?.modelDue !== true) return
  delete a.runModel
  delete f.modelDue
}

/** The latest request's input plus all output since the agent's start; undefined before the first request, with no record, or after a gap. */
export function tokenCount(a: RosterAgent): number | undefined {
  const f = a.tokenFacts
  if (f === undefined || f.input === undefined || f.lost === true) return undefined
  return f.open.reduce((n, [, o]) => add(n, o), add(f.input, f.ended))
}

/** The model the engine named for the agent, made safe; '' with none. Never the model sent. */
export function shownModel(a: RosterAgent): string {
  return codexModelText(a.runModel)
}

/** The effort the agent runs at, made safe; '' with none, or before the agent is created. */
export function shownEffort(a: RosterAgent): string {
  if (a.brokerId === undefined) return ''
  return codexModelText(a.engine === 'claude' ? a.effort : (a.effort ?? a.runEffort))
}

/** Carried or handed-over facts as `TokenFacts`; undefined for anything not of that shape. */
export function factsOf(x: unknown): TokenFacts | undefined {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return undefined
  const r = x as Record<string, unknown>
  const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0
  if (!whole(r.ended) || typeof r.seq !== 'string' || !SEQ.test(r.seq) || !Array.isArray(r.open)) return undefined
  if (r.input !== undefined && !whole(r.input)) return undefined
  if (r.inputKey !== undefined && typeof r.inputKey !== 'string') return undefined
  if (r.turn !== undefined && typeof r.turn !== 'string') return undefined
  if (r.lost !== undefined && r.lost !== true) return undefined
  if (r.modelDue !== undefined && r.modelDue !== true) return undefined
  if (r.settled !== undefined && r.settled !== true) return undefined
  const open: [string, number][] = []
  for (const p of r.open) {
    if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || !whole(p[1])) return undefined
    open.push([p[0], p[1]])
  }
  return {
    ...(r.input === undefined ? {} : { input: r.input }),
    ...(r.inputKey === undefined ? {} : { inputKey: r.inputKey as string }),
    ended: r.ended,
    ...(r.turn === undefined ? {} : { turn: r.turn as string }),
    open,
    seq: r.seq,
    ...(r.lost === true ? { lost: true as const } : {}),
    ...(r.modelDue === true ? { modelDue: true as const } : {}),
    ...(r.settled === true ? { settled: true as const } : {}),
  }
}
