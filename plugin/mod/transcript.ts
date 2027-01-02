// What a Roster agent's transcript shows of its Codex agent (decision 0002 §13, plan M2b Task 1).
//
// The broker's events are folded into one state per agent: lines waiting to be emitted at the
// next step, the current turn's last root agent message (the final answer), commands still
// running, and how the turn or the agent ended. Pure: no `$` calls.
//
// - Items: each completed Codex item becomes a line; a Codex sub-agent's items are prefixed.
//   Root items of another turn are not this turn's (no old answer is read as the new one).
// - Background commands: a command with no `item/completed` by `turn/ended` is running in the
//   background (row 90); its later completion, of whatever turn, is that command ending; one still
//   running at `agent/ended` was ended by the stop. While the agent lives, a final answer names
//   those still running after it (`runningNote`, Task 5h.C, row 130), hedged when a gap may have
//   dropped a command's completion.
// - Blocked domains: a failed command whose output says `Network access to "<domain>" was
//   blocked` (row 91) names the domain and the remedy.
// - Gaps: a page whose first `seq` is not `after + 1` lost events to the broker's 4096-event
//   queue; the final answer is then trusted only when a root message came after the gap.
// - Requests: `approval/requested` and `input/requested` are kept for the relay (Task 2);
//   `autoReview/*` events become lines.
// - A Claude turn refused at a usage limit (claude-pool step 2, Task 4): the mod asks the broker to
//   continue it, so nothing of the refusal reaches a model while the continue runs. Its background
//   lines are held (`held`), not emitted; from its `turn/ended` until an event names another turn
//   (`quietTurn`), an `agent/parked` writes no line; and the parks still due in that chain are
//   counted (`parksDue`), so the turn end's park waits for the last one. Only a refusal the carrier's
//   poll folds is held so; any other reader folds it as before (`ingest`'s `mayContinue`).
// - A Claude agent's `account/moved` and `account/skipped` (claude-pool step 2, Task 5) are kept as
//   notices (`accounts`) for `accountline.ts` to tell the person: a toast, a dim line on the
//   carrier row, the event log. They are never lines and never the answer, so no label, folder,
//   reset or move reaches a model. A Codex agent's fold ignores them.
// - A Claude agent's `worker/blocked` (A5a Task 10) is kept as its seq and count only (`blocks`), for
//   `accountline.ts` to draw one fixed line on the carrier row. Never a line, never the answer.
// - A Claude agent's view (claude-pool step 4, T2): the worker's text before a tool call (the
//   broker's `agentText` item, a Claude agent's only, of the followed turn and of the followed
//   thread by the rows' check, `ownThread`) is a line of its own, each of its lines
//   through `stripUnsafe` and `noBackticks`. The line carries its kind (`stepText`, a boxed
//   string: `isStepText` reads it, never its text), also across a reload, and the carrier emits it
//   as a text chunk of its own. While the session's surfaces are exactly `terminal`
//   (`nativeRows`), a tool's sentence line (`Ran`, `Changed`, `Used`) is not written: the carrier
//   row draws the tool instead (`toolrows.ts`). Every other line, a blocked domain's among them,
//   stays; a blocked domain goes through both helpers first. A Codex agent's sentence quotes
//   each text Codex controls (a command, a path, a message, a name) through both (T6, clause 9).
// - A Codex agent's view (claude-pool step 4, T6, F1-c): a root `agentMessage` whose `phase` is
//   `commentary` is a text row of its own, as a worker's text before a step, each of its lines
//   through both helpers; the turn's answer is its `final_answer`, else its last message.

import type { AgentEnded, AgentEvent, AgentParked, AgentState, Leftover, Reloaded, SubAgentsReloaded, TurnEnded, TurnStarted } from './contract.gen'
import { noBackticks, stripUnsafe } from './safe'

/** The broker's per-agent queue, which drops the oldest events past it. */
export const BROKER_QUEUE = 4096

/**
 * The words a final uses for its agent's engine (decision 0008 §5 (a)): a Codex agent's finals
 * name Codex, as they always have; a Claude agent's name no engine. `engine` is the engine's name
 * before a noun, with its space (claude-pool step 5, Task 3, M4).
 */
export type Words = { failed: string; stopped: string; interrupted: string; noErrorText: string; noFinal: string; noFinalGapped: string; agent: string; turn: string; engine: string }

/** A Codex agent's words: today's texts, byte for byte. */
export const CODEX_WORDS: Words = {
  failed: 'Codex turn failed:',
  stopped: 'Codex turn stopped:',
  interrupted: 'Codex turn interrupted.',
  noErrorText: 'Codex gave no error text',
  noFinal: 'Codex gave no final message.',
  noFinalGapped: 'Codex gave no final message that this agent received; possibly incomplete: events were dropped during the turn.',
  agent: 'Codex agent',
  turn: 'Codex turn',
  engine: 'Codex ',
}

/** A Claude agent's words, which name no engine. */
export const CLAUDE_WORDS: Words = {
  failed: 'Turn failed:',
  stopped: 'Turn stopped:',
  interrupted: 'Turn interrupted.',
  noErrorText: 'the worker gave no error text',
  noFinal: 'The worker gave no final message.',
  noFinalGapped: 'The worker gave no final message that this agent received; possibly incomplete: events were dropped during the turn.',
  agent: 'worker',
  turn: 'turn',
  engine: '',
}

export type Transcript = {
  /** The agent's root Codex thread. */
  rootThread: string
  /** The Codex turn this Claude turn follows; undefined between turns. */
  turnId?: string
  /** The `after` of the next events poll: the last seq seen. */
  cursor: number
  /** Lines not emitted yet. */
  lines: string[]
  /** The current turn's last root agent message. */
  answer?: string
  /** True once events were dropped during the current turn. */
  gapped: boolean
  /** True when `answer` arrived after the last gap. */
  answerAfterGap: boolean
  /** Commands started and not completed, by item id. */
  open: Map<string, Running>
  /** Commands left running when their turn ended, by item id; kept across turns. */
  background: Map<string, Running>
  /**
   * Item ids of open or background commands whose completion is not known, and why: a gap may have
   * dropped it (`dropped`), or a park could not confirm that the agent's processes ended (`parked`;
   * the M2c Task 4 remediation, R6).
   */
  unsure: Map<string, UnsureWhy>
  /**
   * Dogfood D12: the commands a Claude worker sent to the background, oldest first. Its Bash item
   * completes at once with the tool's own sentence (`BACKGROUNDED`), so `open` never holds it at the
   * turn's end. Kept across turns; a `turn/ended` that counts no job empties it.
   */
  jobs?: Running[]
  /** The current turn's `turn/ended`. */
  turnEnded?: TurnEnded
  /** The ids of other turns that ended meanwhile (an orphan turn being interrupted). */
  otherTurnsEnded: Set<string>
  /** `agent/ended`, once seen: nothing follows it. */
  agentEnded?: AgentEnded
  /** The last `agent/parked` seen (M2c Task 4): a park's own wait reads it when the carrier read it first. */
  agentParked?: AgentParked
  /** The `agentParked` that stood when the last turn began: a park of before that turn (S4; `foundParked`). */
  parkedBeforeTurn?: AgentParked
  /** `approval/requested` and `input/requested` events not answered yet, oldest first (Task 2). */
  requests: Record<string, unknown>[]
  /** The newest `codex/state` not yet noted (`capability.ts` `noteCodexOf`; M2c Task 3). */
  codex?: Record<string, unknown>
  /**
   * The lines of a Claude turn refused at a usage limit, held while its continue runs (claude-pool
   * step 2, Task 4): each background line with its command's item id, and each park line of the quiet
   * window with the key `null`, which no command's id is (an item with no id is keyed `''`). Dropped on
   * a move; on any other ending of the continue, a background line whose command is still in
   * `background` is emitted. When no continue runs for the refusal after all (the Claude turn ended
   * before its first post), `releaseHeld` emits them all, as today.
   */
  held?: [string | null, string][]
  /**
   * The refused Claude turn while its refusal's chain runs (Task 4): an `agent/parked` writes no line
   * until an event names another turn, or the next turn starts.
   */
  quietTurn?: string
  /** The parks of a refused Claude turn's chain whose `agent/parked` is not read yet (Task 4). Never set for a Codex agent. */
  parksDue?: number
  /**
   * The routine park the mod starts at a Claude agent's own turn's end (claude-pool step 4, T5b):
   * `due` until its `agent/parked` is folded; `quiet` once that park was clean and ended no command,
   * so it wrote no line and its resume writes none. Never set for a Codex or Workflow agent.
   */
  routinePark?: 'due' | 'quiet'
  /**
   * The Claude agent's `account/moved` and `account/skipped` events not told yet (claude-pool step 2,
   * Task 5). `noteAccountsOf` (`accountline.ts`) takes them after each fold. Never a line: nothing
   * here reaches a model. Never set for a Codex agent.
   */
  accounts?: AccountNotice[]
  /**
   * A5a Task 10: each `worker/blocked` event's `seq` and count of blocks in a row, not told yet.
   * `noteBlocksOf` (`accountline.ts`) takes them after each fold. Nothing else of the event is kept,
   * and nothing here reaches a model. Never set for a Codex agent.
   */
  blocks?: { seq: number; inARow: number }[]
  /**
   * The Codex pool, part D: a moved Codex agent's turn runs on a new thread (the fork), so the first
   * event that names the followed turn gives the root thread.
   */
  adoptRoot?: boolean
  /** Step 4, T6, U-c: the turn a move of this Claude turn began (`adoptRoot`); after it a final states the answering turn's own usage. */
  movedTurn?: string
  /**
   * Claude-pool step 4, T2, F2a's surface rule: set while the session's surfaces are exactly
   * `terminal`, where the carrier row draws each tool, so a tool's sentence line is not written.
   */
  nativeRows?: boolean
  /**
   * Step 4, T6, F2-c: a Codex agent's items of the page being folded that a native row took
   * (`toolrows.ts` `noteTools`); any other Codex item keeps its sentence line on every surface.
   */
  taken?: ReadonlySet<string>
  /** Step 4, T6, F1-c: this turn's answer is a Codex `final_answer`, which a later commentary does not replace. */
  answerFinal?: true
  /**
   * Dogfood E4, fix round 2: the refused turn whose continue the carrier owes, from the carrier's
   * fold of its end at a usage limit until the continue names the next turn (`beginTurn`) or ends.
   * Meanwhile the carrier's fold stops before the first event that opens another turn
   * (`foldedCount`). Either vendor.
   */
  pendingContinue?: string
}

/** Claude-pool step 4, T2, F1: a worker's text before a step, as a pending line that carries its kind. */
class StepText extends String {}

/** `text` as a pending line of the kind a worker's text before a step is. */
export function stepText(text: string): string {
  return new StepText(text) as unknown as string
}

/**
 * Claude-pool step 4, T2: whether a Claude agent's item event is of the followed thread `root`: a
 * thread field is supplied, and each supplied one is that id. Commentary and rows both use it.
 */
export function ownThread(data: { threadId?: unknown }, params: { threadId?: unknown } | undefined, root: string | undefined): boolean {
  const named = [data.threadId, params?.threadId].filter((x) => x !== undefined)
  return root !== undefined && root !== '' && named.length > 0 && named.every((x) => x === root)
}

/** Whether a pending line is a worker's text before a step: by its kind, never by its text. */
export function isStepText(line: string): boolean {
  return (line as unknown) instanceof StepText
}

/**
 * A Claude agent's move or skip, as the broker told it (claude-pool step 2, Task 5): the event's
 * `seq`, and its labels, reason word and reset. For the person's eyes only.
 */
export type AccountNotice = { seq: number } & (
  | { kind: 'moved'; from: string; to: string; turnId?: string; resetsAtMs?: number; reason?: string; systemAccount?: true }
  | { kind: 'skipped'; label: string; reason: string; resetsAtMs?: number; error?: string; feature?: string; why?: string; duplicateOfSystem?: true }
)

/** A Codex notice's kind, as the person reads it (M2c Task 3). */
const NOTICE_LABEL: Record<string, string> = {
  deprecationNotice: 'Codex deprecation notice',
  configWarning: 'Codex config warning',
  warning: 'Codex warning',
  error: 'Codex error',
}

/** One `codex/notice` (M2c Task 3; decision 0003 §3, forwarded notices) as a transcript line. */
function noticeLine(data: Record<string, unknown>): string {
  const method = str(data.method) ?? ''
  const label = NOTICE_LABEL[method] ?? 'Codex notice'
  const one = (s: string | undefined, n: number) => (s === undefined ? undefined : clip(noBackticks(stripUnsafe(s.replace(/[\r\n]+/g, ' '))).trim(), n))
  const message = one(str(data.message), MAX_TEXT) ?? ''
  const details = one(str(data.details), MAX_TEXT)
  const path = one(str(data.path), 200)
  const retry = data.willRetry === true ? ' Codex retries.' : ''
  return `${label}: ${message}${details === undefined || details === '' ? '' : ` (${details})`}${path === undefined ? '' : ` [${path}]`}.${retry}`
}

/** One `codex/anomaly` (M2c Task 3) as a transcript line. */
function anomalyLine(data: Record<string, unknown>): string {
  const method = clip(noBackticks(stripUnsafe(str(data.method) ?? 'an unnamed method')), 80)
  return `Codex sent a request Subagent Roster does not handle (${method}); the broker declined it, and the Codex turn goes on.`
}

/**
 * A command started and not known to have completed: its clipped text, and the short id of the
 * Codex sub-agent that runs it, if one does.
 */
export type Running = { command: string; subAgent?: string }

/** A running command as the transcript lines show it, the sub-agent's prefix first. */
function shown(r: Running): string {
  return r.subAgent === undefined ? r.command : `Sub-agent ${r.subAgent}: ${r.command}`
}

export function newTranscript(rootThread: string, cursor = 0): Transcript {
  return {
    rootThread,
    cursor,
    lines: [],
    gapped: false,
    answerAfterGap: false,
    open: new Map(),
    background: new Map(),
    unsure: new Map(),
    otherTurnsEnded: new Set(),
    requests: [],
  }
}

/** Starts following a new Codex turn: its answer, gap and end start over; on a new thread with `adoptRoot` (part D). */
export function beginTurn(t: Transcript, turnId: string, adoptRoot = false): void {
  t.adoptRoot = adoptRoot || undefined
  if (adoptRoot) t.movedTurn = turnId
  t.pendingContinue = undefined
  t.turnId = turnId
  t.parkedBeforeTurn = t.agentParked
  t.answer = undefined
  t.answerFinal = undefined
  t.gapped = false
  t.answerAfterGap = false
  t.turnEnded = undefined
}

/**
 * A refused Claude turn whose continue will not run after all (claude-pool step 2, Task 4: the Claude
 * turn ended before its first post): every line its fold held goes out in its order, and its quiet
 * window and due parks end, so the refusal reads as it does today.
 */
export function releaseHeld(t: Transcript): void {
  for (const [, line] of t.held ?? []) t.lines.push(line)
  t.held = undefined
  t.quietTurn = undefined
  t.parksDue = undefined
  t.pendingContinue = undefined
}

/** The turn an event names: its `params.turnId`, else its own `turnId` (`turn/ended`, `turn/started`, `account/moved`). */
function turnNamed(data: Record<string, unknown>): string | undefined {
  return str(obj(data.params)?.turnId) ?? str(data.turnId)
}

/**
 * Whether an event is the end of turn `turnId` as a refusal the carrier continues (`roster.ts`
 * `refusalOf`): refused at a usage limit, or for its account's login (package S1b; since B3 a Claude
 * turn too) (`failed`, `limit` set for either), or ended by a park for the mode (A5a Task 9: `interrupted`, `cause` `mode`, a
 * change into Auto that did not take).
 */
function isRefusedEnd(data: Record<string, unknown>, turnId: string | undefined): boolean {
  if (turnId === undefined || data.type !== 'turn/ended' || data.turnId !== turnId) return false
  return (data.status === 'failed' && data.limit != null) || (data.status === 'interrupted' && data.cause === 'mode')
}

/**
 * Whether the followed turn ended by a park for the mode (A5a Task 9): its end, read for `t.turnId`,
 * is `interrupted` with `cause` `mode`. Pure.
 */
export function isModeEnded(t: Transcript): boolean {
  const ended = t.turnEnded
  return ended !== undefined && ended.turnId === t.turnId && ended.status === 'interrupted' && ended.cause === 'mode'
}

/** T9, fourth line (A5a Task 9): the restart in Auto did not start; the refusal's text, the agent's final only when no continue follows. */
export const MODE_STOPPED_LINE = 'The session left Bypass permissions, and this agent could not be restarted in Auto mode, so it was stopped. Send it a message to continue.'

/**
 * Dogfood E4, fix round 2: how many events of a page the fold takes, from its first. A page may hold
 * any number of turns' events (the broker queues them all, and a late poll reads them together).
 * The carrier's fold (`mayContinue`) of a refused turn's end owes a continue, whose answer names the
 * next turn to follow. Until then the fold stops before the first event that opens another turn:
 * an `account/moved` (the broker queues it before any event of the moved turn) or a `turn/started`.
 * That turn's events stay unread, past the cursor, for the poll after the continue's answer. An
 * event of an older turn (a background command's completion) does not stop the fold. Every other
 * reader, and a page that brings the agent's end, takes the whole page. Pure.
 *
 * Dogfood E4, fix round 3 (B1): the fold also stops before any event of a turn that an
 * `account/moved` later in the page names. A Codex broker before that fix queued a moved turn's
 * items, usage and end before its move, when the turn ran before its `turn/start` was answered;
 * the end was then taken by id only, as another turn's, and never read again. A turn no move of
 * the page names (a sub-agent's, a failed move's fork turn) does not stop the fold.
 */
export function foldedCount(t: Transcript, events: readonly AgentEvent[], mayContinue: boolean): number {
  if (!mayContinue || t.agentEnded !== undefined || events.some((x) => str(obj(x.data)?.type) === 'agent/ended')) return events.length
  const moved = new Set<string>()
  for (const x of events) {
    const data = obj(x.data)
    const turnId = data?.type === 'account/moved' ? str(data.turnId) : undefined
    if (turnId !== undefined) moved.add(turnId)
  }
  let owed = t.pendingContinue
  for (let i = 0; i < events.length; i++) {
    const data = obj(events[i]!.data)
    if (data === undefined) continue
    const named = turnNamed(data)
    const opens = data.type === 'account/moved' || data.type === 'turn/started' || (named !== undefined && moved.has(named))
    if (owed !== undefined && opens && named !== undefined && named !== owed) return i
    if (owed === undefined && isRefusedEnd(data, t.turnId)) owed = t.turnId
  }
  return events.length
}

/**
 * Dogfood E4, fix round 2: whether a page ends the followed turn `t.turnId` at a usage limit (or for
 * its account's login, package S1b, and since B3 a Claude turn too; or, A5a Task 9, by a park for the mode), with no agent's end
 * read: a refusal only the carrier's fold continues. A reader that cannot continue it
 * (the relay's drain) leaves such a page unread for the carrier's poll. Pure.
 */
export function owesContinue(t: Transcript, events: readonly AgentEvent[]): boolean {
  if (t.agentEnded !== undefined || events.some((x) => str(obj(x.data)?.type) === 'agent/ended')) return false
  return events.some((x) => {
    const data = obj(x.data)
    return data !== undefined && isRefusedEnd(data, t.turnId)
  })
}

const MAX_COMMAND = 200
const MAX_TEXT = 300

function clip(s: string, n: number): string {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

function str(x: unknown): string | undefined {
  return typeof x === 'string' ? x : undefined
}

function obj(x: unknown): Record<string, unknown> | undefined {
  return typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined
}

const BLOCKED = /Network access to "([^"]+)" was blocked/

/** The line naming a blocked domain and the remedy (row 91). */
export function blockedLine(domain: string): string {
  return `Codex could not reach ${domain}: it is not on this agent's network allowlist, so Codex failed the whole command. To allow it, add ${domain} to Claude Code's sandbox settings (sandbox.network.allowedDomains); the change applies to the next new agent.`
}

/** Leftovers and the cleanup's state in words. Empty leftovers are unknown when `untracked`. */
export function describeLeftovers(x: { leftovers: readonly Leftover[]; inconclusive: boolean; untracked?: boolean | null }): string {
  const parts: string[] = []
  if (x.untracked === true) parts.push("leftovers unknown (the broker could not track this agent's processes)")
  if (x.leftovers.length > 0) {
    const named = x.leftovers.map((l) => `pid ${l.pid} (${l.reason}${typeof l.argv === 'string' && l.argv !== '' ? `: ${clip(l.argv, 80)}` : ''})`)
    parts.push(`leftovers: ${named.join(', ')}`)
  }
  if (x.inconclusive) parts.push('the cleanup was inconclusive')
  if (parts.length === 0) parts.push('no leftovers')
  return parts.join('; ')
}

/** The permission modes as a person reads them. A mode that is not here is named as Claude Code sends it. */
const MODE_NAMES: ReadonlyMap<string, string> = new Map([
  ['bypassPermissions', 'Bypass permissions'],
  ['auto', 'Auto'],
  ['plan', 'Plan'],
])

/**
 * The lines of a turn's answer that carries `reloaded`: a Codex agent of full access got a sandbox, and
 * its conversation is kept. The mode is the one that the thread was reloaded for, which can be another
 * than the turn's. What the broker could not end is named under it.
 */
export function reloadedLines(r: Reloaded): string[] {
  const mode = MODE_NAMES.get(r.mode) ?? fieldOf(r.mode, 'this mode')
  const lines = [
    `This Codex agent started in Bypass permissions. Its thread was reloaded with the sandbox for ${mode}. Roster tried to stop the background commands and Codex sub-agents that it knew of. Its conversation is kept.`,
  ]
  if (r.leftovers.length > 0 || r.inconclusive) lines.push(`${describeLeftovers(r)}.`)
  return lines
}

/**
 * The lines of an answer that carries `subAgents`: what a reload of a Codex agent's sub-agents did, after
 * full access. One line for each outcome that has a number, and one sentence after the last of them.
 */
export function subAgentLines(n: SubAgentsReloaded): string[] {
  const lines: string[] = []
  if (n.reloaded > 0) lines.push(`${n.reloaded} Codex sub-agents of this agent were reloaded with its sandbox. Roster tried to end their background commands.`)
  if (n.notBack > 0) lines.push(`${n.notBack} Codex sub-agents of this agent were not brought back. They were not loaded when Roster checked.`)
  if (n.uncertain > 0)
    lines.push(`Roster could not verify that ${n.uncertain} Codex sub-agents of this agent stopped. They may still run without a sandbox. Send another message to try again, or stop the agent.`)
  if (lines.length > 0) lines.push('Work that was interrupted may need to be asked for again.')
  return lines
}

/** What an answer tells of a change back from full access: of the agent's thread, then of its sub-agents. */
export function changeLines(r: Pick<TurnStarted, 'reloaded' | 'subAgents'>): string[] {
  return [...(r.reloaded === undefined ? [] : reloadedLines(r.reloaded)), ...(r.subAgents === undefined ? [] : subAgentLines(r.subAgents))]
}

/** Why a command's state is not known (`Transcript.unsure`). */
export type UnsureWhy = 'dropped' | 'parked'

/**
 * A park that ended the agent's processes (decision 0003 §4): conclusive, no leftovers, and its
 * interrupt confirmed. Anything else reads as not known (the M2c Task 4 remediation, R3, R6).
 */
export function isCleanPark(p: Pick<AgentParked, 'leftovers' | 'inconclusive' | 'interruptConfirmed'>): boolean {
  return p.inconclusive !== true && p.interruptConfirmed !== false && Array.isArray(p.leftovers) && p.leftovers.length === 0
}

/** What a park that is not clean left unknown, in words. */
export function parkDoubt(p: Pick<AgentParked, 'leftovers' | 'inconclusive' | 'interruptConfirmed'>, w: Words): string {
  const leftovers = Array.isArray(p.leftovers) ? p.leftovers : []
  const parts: string[] = []
  if (p.interruptConfirmed === false) parts.push(`the interrupt of its ${w.turn} was not confirmed`)
  if (leftovers.length > 0 || p.inconclusive === true) parts.push(describeLeftovers({ leftovers, inconclusive: p.inconclusive === true }))
  if (parts.length === 0) parts.push('the park reported nothing it could confirm')
  return parts.join('; ')
}

/**
 * The thread a moved turn's event names as its root (the Codex pool, part D): the event names the
 * followed turn and a thread. `ingest` adopts it there; the rows admit by it too (step 4, T6, F2-c).
 */
export function adoptedAt(t: Transcript, data: Record<string, unknown>): string | undefined {
  const named = str(obj(data.params)?.turnId) ?? (data.type === 'turn/ended' ? str(data.turnId) : undefined)
  return named !== undefined && named === t.turnId ? str(data.threadId) : undefined
}

/** Text Codex controls in a sentence, through both helpers on one line (step 4, T6, clause 9); a Claude worker's as before. */
function codexSafe(s: string, w: Words): string {
  return w.engine === '' ? s : noBackticks(stripUnsafe(s.replace(/\s+/g, ' ')))
}

/** A frame's field in a sentence (a thread's short id, a `type`, `status` or `kind`): its first `n` characters through both helpers (step 4, T6, clause 9). */
function fieldOf(x: unknown, fallback: string, n = 40): string {
  return noBackticks(stripUnsafe((str(x) ?? fallback).slice(0, n)))
}

function commandOf(item: Record<string, unknown>, w: Words): string {
  return clip(codexSafe(str(item.command) ?? '(command)', w), MAX_COMMAND)
}

function exitText(item: Record<string, unknown>): string {
  const status = str(item.status)
  const code = typeof item.exitCode === 'number' ? item.exitCode : undefined
  if (status === 'declined') return 'declined'
  if (status === 'failed') return code === undefined ? 'failed' : `failed, exit ${code}`
  return code === undefined ? fieldOf(status, 'done') : `exit ${code}`
}

function prefixFor(t: Transcript, threadId: string): string {
  return threadId === t.rootThread ? '' : `Sub-agent ${fieldOf(threadId, '', 8)}: `
}

/** One completed item, as lines; a root agent message of this turn becomes the answer. */
function completed(t: Transcript, threadId: string, turnId: string | undefined, item: Record<string, unknown>, w: Words): void {
  const id = str(item.id) ?? ''
  const type = str(item.type)
  const isRoot = threadId === t.rootThread
  const p = prefixFor(t, threadId)

  if (type === 'commandExecution') {
    // A completion, of whatever turn, ends the command: it is no longer open or in the background
    // (Task 5h.C review, I1: an aborted turn's command that completes while the next is followed).
    t.unsure.delete(id)
    if (t.background.delete(id)) {
      t.lines.push(`${p}Background command ended: \`${commandOf(item, w)}\` (${exitText(item)}).`)
      return
    }
    t.open.delete(id)
    // Dogfood D12: a Claude Bash sent to the background is a job of the worker's own.
    if (w === CLAUDE_WORDS && isRoot && str(item.status) === 'completed' && BACKGROUNDED.test(str(item.aggregatedOutput) ?? '')) (t.jobs ??= []).push({ command: commandOf(item, w) })
  }
  // A root item of another turn is not this turn's.
  if (isRoot && (t.turnId === undefined || turnId !== t.turnId)) return

  // F2a's surface rule (claude-pool step 4, T2): on the terminal the carrier row draws the tool.
  const native = t.nativeRows === true && (w.engine === '' || (isRoot && t.taken?.has(id) === true))
  switch (type) {
    case 'commandExecution': {
      if (!native) t.lines.push(`${p}Ran \`${commandOf(item, w)}\` (${exitText(item)}).`)
      const output = str(item.aggregatedOutput) ?? ''
      const blocked = str(item.status) === 'failed' ? BLOCKED.exec(output) : null
      // The domain the output names goes through both helpers, a Claude worker's and a Codex agent's.
      if (blocked) t.lines.push(`${p}${blockedLine(noBackticks(stripUnsafe(blocked[1]!)))}`)
      return
    }
    case 'fileChange': {
      if (native) return
      const changes = Array.isArray(item.changes) ? item.changes : []
      // A moved file is named where it lands too (M2c Task 7e; the re-review's a1-moves F4): Codex's
      // `kind.move_path` of an update, "a → b".
      const paths = changes
        .map((c) => {
          const path = str(obj(c)?.path)
          const to = str(obj(obj(c)?.kind)?.move_path)
          return path === undefined ? undefined : to === undefined || to === '' ? path : `${path} → ${to}`
        })
        .filter((x): x is string => x !== undefined)
      t.lines.push(`${p}Changed ${paths.length === 0 ? 'no files' : paths.map((x) => clip(codexSafe(x, w), 120)).join(', ')} (${fieldOf(item.status, 'done')}).`)
      return
    }
    case 'agentMessage': {
      const text = str(item.text) ?? ''
      // Step 4, T6, F1-c: a Codex commentary is a text row of its own; it stays the answer only until a `final_answer` comes.
      if (isRoot && w.engine !== '' && item.phase === 'commentary') t.lines.push(stepText(text.split('\n').map((l) => noBackticks(stripUnsafe(l))).join('\n')))
      // An explicit `final_answer` stays the answer whatever root message follows it (review F6).
      if (isRoot && t.answerFinal === true && item.phase !== 'final_answer') return
      if (isRoot && item.phase === 'final_answer') t.answerFinal = true
      if (isRoot) {
        t.answer = text
        t.answerAfterGap = t.gapped
      } else {
        t.lines.push(`${p}said: ${clip(codexSafe(text, w), MAX_TEXT)}`)
      }
      return
    }
    case 'agentText': {
      // Claude-pool step 4, T2, F1: the worker's text before a tool call, a Claude agent's only, of
      // the followed thread and turn (a root item of another turn returned above).
      if (w.engine !== '' || !isRoot) return
      t.lines.push(stepText((str(item.text) ?? '').split('\n').map((l) => noBackticks(stripUnsafe(l))).join('\n')))
      return
    }
    case 'subAgentActivity':
      t.lines.push(`${p}Codex sub-agent ${codexSafe(str(item.agentPath) ?? str(item.agentThreadId) ?? '', w)} ${fieldOf(item.kind, 'activity')}.`)
      return
    case 'collabAgentToolCall':
      t.lines.push(`${p}Codex sub-agent tool ${codexSafe(str(item.tool) ?? '', w)} (${fieldOf(item.status, 'done')}).`)
      return
    case 'mcpToolCall':
      t.lines.push(`${p}MCP tool ${codexSafe(`${str(item.server) ?? ''}/${str(item.tool) ?? ''}`, w)} (${fieldOf(item.status, 'done')}).`)
      return
    case 'webSearch':
      t.lines.push(`${p}Web search${str(item.query) === undefined ? '' : `: ${clip(codexSafe(str(item.query)!, w), MAX_TEXT)}`}.`)
      return
    case 'userMessage':
    case 'requestUsage':
    case 'reasoning':
    case 'hookPrompt':
    case 'plan':
      return
    case 'toolCall':
      if (native) return
      t.lines.push(`${p}Used ${codexSafe(str(item.tool) ?? 'a tool', w)} (${fieldOf(item.status, 'done')}).`)
      return
    default:
      t.lines.push(`${p}Codex ${fieldOf(type, 'item')} completed.`)
  }
}

/** What an auto-review action is about, in words (Codex's `GuardianApprovalReviewAction`). */
function reviewTarget(action: Record<string, unknown> | undefined): string {
  switch (str(action?.type)) {
    case 'command':
      return `the command \`${clip(str(action?.command) ?? '', MAX_COMMAND)}\``
    case 'execve':
      return `running ${clip(str(action?.program) ?? 'a program', MAX_COMMAND)}`
    case 'writeStdin':
      return 'input to a running command'
    case 'applyPatch': {
      const listed = action?.files
      const files = Array.isArray(listed) ? listed.filter((f): f is string => typeof f === 'string') : []
      return `a patch to ${files.length === 0 ? 'no files' : files.map((f) => clip(f, 120)).join(', ')}`
    }
    case 'networkAccess':
      return `network access to ${str(action?.host) ?? str(action?.target) ?? 'a host'}`
    case 'mcpToolCall':
      return `the MCP tool ${str(action?.server) ?? ''}/${str(action?.toolName) ?? ''}`
    case 'requestPermissions':
      return 'more permissions'
    default:
      return 'an action'
  }
}

/** One `autoReview/*` event (Codex `auto_review`, decision 0002 §4) as a transcript line. */
function autoReviewLine(t: Transcript, type: string, data: Record<string, unknown>): string {
  const params = obj(data.params)
  const p = prefixFor(t, str(data.threadId) ?? t.rootThread)
  if (type === 'autoReview/warning') return `${p}Codex auto review warning: ${clip(str(params?.message) ?? '', MAX_TEXT)}`
  const review = obj(params?.review)
  const target = reviewTarget(obj(params?.action))
  if (type === 'autoReview/started') return `${p}Codex auto review started: ${target}.`
  const status = str(review?.status) ?? 'done'
  const risk = str(review?.riskLevel)
  const why = str(review?.rationale)
  return `${p}Codex auto review ${status}: ${target}${risk === undefined ? '' : ` (risk ${risk})`}${why === undefined ? '' : `: ${clip(why, MAX_TEXT)}`}.`
}

/**
 * The events the broker dropped before a page asked from `after`: its first `seq` past `after + 1`
 * is a gap (the broker's queue keeps at most `BROKER_QUEUE` events). 0 when none. The one gap signal:
 * the transcript's line (`ingest`) and the facts' unknown count (`facts.ts` `noteFacts`) read it.
 */
export function droppedBefore(after: number, events: readonly Pick<AgentEvent, 'seq'>[]): number {
  const first = events[0]
  if (first === undefined) return 0
  const seq = Number(first.seq)
  return Number.isSafeInteger(seq) && seq > after + 1 ? seq - after - 1 : 0
}

/**
 * Folds one page of events in. `after` is the cursor the page was asked from: a first `seq`
 * past `after + 1` is a gap. Returns the number of events dropped (0 when none). `isWorkflow`: a
 * Workflow agent's park lines promise no resume, since nothing resumes one (claude-pool step 5, Task 5).
 *
 * `mayContinue` (claude-pool step 2, Task 4): the reader is the carrier's poll, whose continue takes
 * a Claude turn refused at a usage limit that it folds. Only then are the refusal's lines held and its
 * quiet window opened. Any other reader (a park's wait, the orphan wait, the relay's drain), and a
 * page that brings the agent's end, folds the refusal as today: no continue runs for it.
 *
 * Dogfood E4, fix round 2: the carrier's fold stops where `foldedCount` says; the cursor moves only
 * over the events it folded, so the rest of the page is read again by the next poll.
 */
export function ingest(t: Transcript, after: number, events: readonly AgentEvent[], w: Words = CODEX_WORDS, isWorkflow = false, mayContinue = false): number {
  // The agent's end, read before or on this page: no continue runs for a refusal on it.
  const mayHold = mayContinue && t.agentEnded === undefined && !events.some((x) => str(obj(x.data)?.type) === 'agent/ended')
  // Dogfood E4, fix round 2: the carrier folds no event of a turn its owed continue has not named yet.
  const taken = events.slice(0, foldedCount(t, events, mayContinue))
  const dropped = droppedBefore(after, taken)
  if (dropped > 0) {
    // Any command running across the gap may have completed in it (Task 5h.C review, M3).
    for (const id of [...t.open.keys(), ...t.background.keys()]) t.unsure.set(id, 'dropped')
    t.gapped = true
    t.answerAfterGap = false
    // A Claude worker asks nothing (claude-pool step 5, Task 3, M1): its line has no sentence about a request.
    const asks = w.engine === '' ? '' : ' An approval or input request among them may be lost; the broker denies it after its timeout.'
    t.lines.push(
      `${dropped} ${w.engine}event${dropped === 1 ? ' was' : 's were'} dropped by the broker's ${BROKER_QUEUE}-event queue before this agent read ${dropped === 1 ? 'it' : 'them'}.${asks}`,
    )
  }
  for (const ev of taken) {
    const seq = Number(ev.seq)
    if (Number.isSafeInteger(seq) && seq > t.cursor) t.cursor = seq
    const data = obj(ev.data)
    if (data === undefined) continue
    const type = str(data.type) ?? ''
    const adopted = t.adoptRoot === true ? adoptedAt(t, data) : undefined
    if (adopted !== undefined) {
      t.rootThread = adopted
      t.adoptRoot = undefined
    }
    if (type === 'item/started' || type === 'item/completed') {
      const params = obj(data.params)
      const item = obj(params?.item)
      const threadId = str(data.threadId) ?? str(params?.threadId) ?? t.rootThread
      // An event of another turn ends a refused turn's quiet window (claude-pool step 2, Task 4).
      const named = str(params?.turnId)
      if (t.quietTurn !== undefined && named !== undefined && named !== t.quietTurn) t.quietTurn = undefined
      if (item === undefined) continue
      // A worker's text passes the rows' thread check (claude-pool step 4, T2).
      if (str(item.type) === 'agentText' && !ownThread(data, params, t.rootThread)) continue
      if (type === 'item/started') {
        const isRoot = threadId === t.rootThread
        if (str(item.type) === 'commandExecution' && (!isRoot || str(params?.turnId) === t.turnId)) {
          t.open.set(str(item.id) ?? '', isRoot ? { command: commandOf(item, w) } : { command: commandOf(item, w), subAgent: fieldOf(threadId, '', 8) })
        }
      } else {
        completed(t, threadId, str(params?.turnId), item, w)
      }
    } else if (type === 'approval/requested' || type === 'input/requested') {
      // Answered by the relay (`relay.ts`) once the page is folded in. A claim's re-relayed request
      // (M2c Task 5) that the events bring again is not queued twice.
      const key = type === 'approval/requested' ? data.approvalId : data.inputId
      if (typeof key === 'string' && t.requests.some((x) => (type === 'approval/requested' ? x.approvalId : x.inputId) === key)) continue
      t.requests.push(data)
    } else if (type.startsWith('autoReview/')) {
      t.lines.push(autoReviewLine(t, type, data))
    } else if (type === 'codex/state') {
      // Noted by the caller, which can announce it (`capability.ts` `noteCodexOf`).
      t.codex = data
    } else if (type === 'codex/notice') {
      t.lines.push(noticeLine(data))
    } else if (type === 'codex/anomaly') {
      t.lines.push(anomalyLine(data))
    } else if (type === 'turn/ended') {
      const ended = data as unknown as TurnEnded
      if (ended.backgroundTasks === 0) t.jobs = undefined
      if (t.quietTurn !== undefined && ended.turnId !== t.quietTurn) t.quietTurn = undefined
      if (t.turnId !== undefined && ended.turnId === t.turnId) {
        // A Claude turn refused at a usage limit (claude-pool step 2, Task 4), or ended by a park for
        // the mode (A5a Task 9): its background lines are held while the continue runs, its chain's
        // parks write no line, and the refusal's own park is due.
        const isRefused = mayHold && w === CLAUDE_WORDS && isRefusedEnd(data, t.turnId)
        // The quiet window's park lines are held beside the background lines (`releaseHeld`).
        if (isRefused) t.held ??= []
        for (const [id, r] of t.open) {
          t.background.set(id, r)
          const line = `Running in the background: \`${shown(r)}\`. It keeps running after this turn, ${backgroundEnd(w)}.`
          if (isRefused) (t.held ??= []).push([id, line])
          else t.lines.push(line)
        }
        t.open.clear()
        t.turnEnded = ended
        // Dogfood E4, fix round 2: the carrier owes this refusal a continue, either vendor's.
        if (mayHold && isRefusedEnd(data, t.turnId)) t.pendingContinue = ended.turnId
        if (isRefused) {
          t.quietTurn = ended.turnId
          t.parksDue = 1
          t.agentParked = undefined
        }
      } else if (typeof ended.turnId === 'string') {
        t.otherTurnsEnded.add(ended.turnId)
      }
    } else if (type === 'agent/parked') {
      // M2c Task 4 (decision 0003 §4): a kill or a TaskStop parked the Codex agent; its turn (if any)
      // ended before this, as `turn/ended`. A clean park (conclusive, no leftovers, its interrupt
      // confirmed) ended every process of the agent, so its commands are no longer running; any
      // other park leaves them as may still be running, for the park's reason, and its line names
      // what is known (the M2c Task 4 remediation, R6).
      const parked = data as unknown as AgentParked
      const commands = [...t.background.entries(), ...t.open.entries()]
      const resumes = isWorkflow ? '' : ', so a resume continues it'
      // Within a refused turn's quiet window (claude-pool step 2, Task 4) a clean park writes no line:
      // its lines are held while the refusal's lines are (`releaseHeld`), and dropped after.
      const lines: string[] = []
      if (isCleanPark(parked)) {
        for (const [, r] of commands) lines.push(`Ended by the park: \`${shown(r)}\`.`)
        t.background.clear()
        t.open.clear()
        t.unsure.clear()
        lines.push(`The ${w.agent} was parked: its processes were ended and its thread is kept${resumes}.`)
      } else {
        for (const [id] of commands) t.unsure.set(id, 'parked')
        lines.push(`The ${w.agent} was parked and its thread is kept${resumes}, but the park could not confirm that its processes ended: ${parkDoubt(parked, w)}.`)
      }
      // A clean routine park that ended no command writes no line (claude-pool step 4, T5b).
      const isQuiet = t.routinePark === 'due' && isCleanPark(parked) && commands.length === 0
      if (t.routinePark === 'due') t.routinePark = isQuiet ? 'quiet' : undefined
      if (isQuiet) lines.length = 0
      // A5a Task 9: outside a quiet window, a clean park for the mode writes no line: T9's third line
      // tells the person (a kept worker parked with no turn running, or in a turn of its own). Fix
      // pass B (SF-1): a park that is not clean writes its line whatever its cause, so a leftover
      // it reports is never dropped.
      // Inside a quiet window, a park that reports a leftover writes its line at once rather than
      // holding it, so a continue that moves the turn on, or an end that drops the held lines,
      // cannot lose it. Any other park there is held as before.
      const isLeftover = Array.isArray(parked.leftovers) && parked.leftovers.length > 0
      if (t.quietTurn === undefined) {
        if (parked.cause !== 'mode' || !isCleanPark(parked)) t.lines.push(...lines)
      } else if (isLeftover) t.lines.push(...lines)
      else if (t.held !== undefined) for (const line of lines) t.held.push([null, line])
      t.agentParked = parked
      if (t.parksDue !== undefined && t.parksDue > 0) t.parksDue -= 1
    } else if (type === 'account/moved' || type === 'account/skipped') {
      // Claude-pool step 2, Task 5: a move or a skip, told to the person only (`accountline.ts`).
      // Never a line, never the answer, and it touches no refusal state (`held`, `quietTurn`,
      // `parksDue`). A Codex agent of the pool has them too since the Codex pool, part D.
      const notice = accountNotice(type, seq, data)
      if (notice !== undefined) (t.accounts ??= []).push(notice)
    } else if (type === 'worker/blocked') {
      // A5a Task 10: a block of Auto mode, told to the person only (`accountline.ts`): its count,
      // nothing else of the event. Never a line, never the answer, and it touches no other state.
      const inARow = data.inARow
      if (Number.isSafeInteger(seq) && typeof inARow === 'number' && Number.isSafeInteger(inARow) && inARow > 0) (t.blocks ??= []).push({ seq, inARow })
    } else if (type === 'agent/ended') {
      for (const r of [...t.background.values(), ...t.open.values()]) {
        t.lines.push(`Ended by the stop: \`${shown(r)}\`.`)
      }
      t.background.clear()
      t.open.clear()
      t.unsure.clear()
      t.agentEnded = data as unknown as AgentEnded
    }
  }
  return dropped
}

/** A decimal string as a safe integer, else undefined. */
function decimal(x: unknown): number | undefined {
  if (typeof x !== 'string' || !/^[0-9]+$/.test(x)) return undefined
  const n = Number(x)
  return Number.isSafeInteger(n) ? n : undefined
}

/**
 * One `account/moved` or `account/skipped` event as a notice (claude-pool step 2, Task 5), or
 * undefined when its seq or a required field is missing. A `resetsAtMs` that is not a decimal
 * string is left out.
 */
function accountNotice(type: string, seq: number, data: Record<string, unknown>): AccountNotice | undefined {
  if (!Number.isSafeInteger(seq)) return undefined
  const resetsAtMs = decimal(data.resetsAtMs)
  const reset = resetsAtMs === undefined ? {} : { resetsAtMs }
  if (type === 'account/moved') {
    const from = str(data.from)
    const to = str(data.to)
    if (from === undefined || to === undefined) return undefined
    const turnId = str(data.turnId)
    // Task 8: `ineligible` when the old folder did not offer the agent's model.
    const reason = str(data.reason)
    // A3a (design 5.5): the broker's mark of a move onto the system ChatGPT account; only `true` counts.
    const mark = data.systemAccount === true ? { systemAccount: true as const } : {}
    return { seq, kind: 'moved', from, to, ...(turnId === undefined ? {} : { turnId }), ...reset, ...(reason === undefined ? {} : { reason }), ...mark }
  }
  const label = str(data.label)
  const reason = str(data.reason)
  if (label === undefined || reason === undefined) return undefined
  const error = str(data.error)
  // D2: which feature stopped the move, and why (`codex-feature-off` only).
  const feature = str(data.feature)
  const why = str(data.why)
  // A3c: a `duplicate` of the System default Claude account; only `true` counts.
  const mark = data.duplicateOfSystem === true ? { duplicateOfSystem: true as const } : {}
  return { seq, kind: 'skipped', label, reason, ...reset, ...(error === undefined ? {} : { error }), ...(feature === undefined ? {} : { feature }), ...(why === undefined ? {} : { why }), ...mark }
}

/** How many commands the still-running paragraph names; the rest are counted. */
const MAX_NAMED = 3

/**
 * Text Codex controls, made safe to quote in the mod's own paragraph (Task 5h.C review, M2; Task
 * 5h.C2, re-review R4): line breaks become spaces, control, format and invisible characters are
 * stripped (`UNSAFE` in `safe.ts`, the one class every place Codex's text reaches the person
 * shares: integration review M4), and a backtick or a look-alike of one, which would end its code
 * span, becomes an apostrophe. Clipped, so a text made only of stripped characters is empty, and
 * left out like an empty command.
 */
function quoted(text: string): string {
  return clip(noBackticks(stripUnsafe(text.replace(/\s+/g, ' '))), MAX_COMMAND)
}

/**
 * Why the paragraph cannot say for sure: `dropped`, a gap may have dropped a command's completion;
 * `unknown`, this agent could not learn whether its Codex agent ended (the broker unavailable,
 * leftovers unknown, a stop that did not complete).
 */
export type Hedge = 'dropped' | 'parked' | 'unknown'

/**
 * How the paragraph ends: the command's own exit or the agent's end, by examples (Task 5h.C review,
 * O2). A Workflow's Claude agent has no view and no later turn: its worker is parked when its turn
 * ends (claude-pool step 5, Task 2), so its paragraph says that instead (`WORKFLOW_ENDS`). A
 * Workflow's Codex agent is not parked there, and has a Codex agent's words. An Agent-tool
 * Claude agent's worker is parked right after its result too, and a message resumes the agent
 * (claude-pool step 5, Task 5), so its paragraph names the park (`TOOL_AGENT_ENDS`).
 */
function endsOf(w: Words, isWorkflow: boolean): string {
  if (isWorkflow) return `or ${WORKFLOW_ENDS}.`
  if (w === CLAUDE_WORDS) return `or ${TOOL_AGENT_ENDS}.`
  return `or this ${w.agent} ends (for example TaskStop, a stop in its view, or the end of this Claude Code session), whichever comes first.`
}

/** How a Workflow's Claude agent's still-running paragraph ends (claude-pool step 5, Task 3). */
export const WORKFLOW_ENDS = 'until this agent ends: its worker is parked right after this result, which ends them'

/** How an Agent-tool Claude agent's still-running paragraph ends (claude-pool step 5, Task 5). */
export const TOOL_AGENT_ENDS = "until this agent's worker is parked, right after this result, which ends them"

/**
 * Until when a command left running at a turn's end runs, in the turn's background line: a Claude
 * agent's worker is parked right after the turn's result (claude-pool step 5, Task 5).
 */
function backgroundEnd(w: Words): string {
  return w === CLAUDE_WORDS ? 'until the worker is parked, right after this result' : 'until the agent ends'
}

/**
 * The paragraph after a final answer naming the commands still running (Task 5h.C; row 130;
 * decision 0002 §13), or undefined when there are none. Claude Code tells the main loop the agent
 * has no live background children: it does not track the broker's processes, so this says what
 * still runs and until when. Each command is quoted safely and clipped, an empty one is left out,
 * a sub-agent's is named outside its code span, and past three the rest are counted. A `hedge`
 * says the commands may still be running, and why. `w` names the agent (claude-pool step 5,
 * Task 3); a sub-agent is a Codex one only (a Claude worker's events are all its root thread's).
 */
export function stillRunningNote(running: readonly Running[], hedge?: Hedge, w: Words = CODEX_WORDS, isWorkflow = false): string | undefined {
  const ends = endsOf(w, isWorkflow)
  const listed = running
    .map((r) => ({ command: quoted(r.command), subAgent: r.subAgent === undefined ? '' : quoted(r.subAgent) }))
    .filter((r) => r.command !== '')
  if (listed.length === 0) return undefined
  const named = listed.slice(0, MAX_NAMED).map((r) => `\`${r.command}\`${r.subAgent === '' ? '' : ` (Codex sub-agent ${r.subAgent})`}`)
  const more = listed.length - named.length
  const list = more > 0 ? `${named.join(', ')} and ${more} more` : named.join(', ')
  const one = listed.length === 1
  const it = one ? 'it' : 'them'
  const untracked = `Claude Code does not track ${it} as this agent's background work, so the note about no live background children does not cover ${it}.`
  if (hedge === undefined) {
    return `Still running: ${list}. This ${w.agent} started ${it} and ${one ? 'it keeps' : 'they keep'} running after this reply; ${untracked} ${one ? 'It runs until it exits' : 'They run until they exit'} ${ends}`
  }
  // One clause, so the sentence has one "so" (re-review R5).
  const why =
    hedge === 'dropped'
      ? `${one ? 'its end' : 'their ends'} may have been among ${w.engine}events that were dropped`
      : hedge === 'parked'
        ? `the park of this ${w.agent} could not confirm that its processes ended`
        : `this agent could not learn whether its ${w.agent} ended`
  return (
    `May still be running: ${list}. This ${w.agent} started ${it}, and ${why}, so ${one ? 'it' : 'they'} may keep running after this reply; ${untracked} ` +
    `${one ? 'If it is still running, it runs until it exits' : 'If they are still running, they run until they exit'} ${ends}`
  )
}

/**
 * The first words of a Claude Bash result whose command runs on in the background, as the pinned
 * Claude Code (2.1.332) writes them (its Bash formatter, read from the binary's strings): started
 * so; backgrounded by the person; moved there for a message or after running a while; or moved
 * there at its timeout.
 */
const BACKGROUNDED = /^Command (?:running in background with ID: |was manually backgrounded by user with ID: |was moved to the background \(ID: |did not complete within its \d+s timeout and was moved to the background \(ID: )/

/**
 * Dogfood D12: the paragraph that ends the final of a turn that leaves its agent kept with `n` jobs.
 * The broker counts the jobs and names none, so the mod cannot tell which job ended. It names the
 * jobs only when `n` is the number recorded as started since the count was last 0; otherwise it gives
 * the count alone, so it never names a job that may have ended (fix round 1). Names are quoted as the
 * still-running note quotes commands; a job with no known command is counted in "and N more".
 */
export function notDoneNote(n: number, jobs: readonly Running[] | undefined): string {
  const known = jobs?.length === n ? jobs.map((r) => quoted(r.command)).filter((c) => c !== '') : []
  const named = known.slice(0, MAX_NAMED).map((c) => `\`${c}\``)
  const more = n - named.length
  const list = named.length === 0 ? '' : `: ${more > 0 ? `${named.join(', ')} and ${more} more` : named.join(', ')}`
  const one = n === 1
  return `This agent is not done. ${n} background job${one ? '' : 's'} of its own still ${one ? 'runs' : 'run'}${list}. It will report again when ${one ? 'it ends' : 'they end'}.`
}

/**
 * The paragraphs for the commands this agent's Codex agent still runs (`background`), or undefined.
 * Hedged `unknown`, all of them, when the final cannot say whether the Codex agent ended. Otherwise
 * the commands a gap may have dropped the completion of (Task 5h.C review, M3) are hedged `dropped`
 * in a paragraph of their own, after the one naming the others as running: a gap before one
 * command started says nothing of it (Task 5h.C2, re-review R5).
 */
export function runningNote(t: Transcript, isUnknown = false, w: Words, isWorkflow = false): string | undefined {
  const all = [...t.background]
  if (isUnknown) return stillRunningNote(all.map(([, r]) => r), 'unknown', w, isWorkflow)
  const sure = stillRunningNote(all.filter(([id]) => !t.unsure.has(id)).map(([, r]) => r), undefined, w, isWorkflow)
  const unsure = (why: UnsureWhy) => stillRunningNote(all.filter(([id]) => t.unsure.get(id) === why).map(([, r]) => r), why, w, isWorkflow)
  const notes = [sure, unsure('dropped'), unsure('parked')].filter((x): x is string => x !== undefined)
  return notes.length === 0 ? undefined : notes.join('\n\n')
}

/** Takes the lines waiting to be emitted. */
export function takeLines(t: Transcript): string[] {
  return t.lines.splice(0, t.lines.length)
}

/**
 * Dogfood D10, the fallback: the first words of a failed worker turn's final. The declarations give
 * a mod's step no stop that the engine reads as an error, so the turn still ends `end_turn` and is
 * told as completed; these words are what the parent's model reads. They stay the result's first
 * characters: `finalStep` puts them before the lines and earlier answers it adds (fix round 1).
 */
export const FAILED_LEAD = 'FAILED: '

/** The final answer of a turn that ended: Codex's last root message, or the failure. */
export function finalOfTurn(t: Transcript, ended: TurnEnded, w: Words = CODEX_WORDS): string {
  // A5a Task 9: a turn a park for the mode ended is a refusal; its text is the agent's final only
  // when no continue follows (S26).
  if (ended.status === 'interrupted' && ended.cause === 'mode') return MODE_STOPPED_LINE
  if (ended.status === 'failed') {
    return `${FAILED_LEAD}${w.failed} ${typeof ended.error === 'string' && ended.error !== '' ? ended.error : w.noErrorText}`
  }
  if (ended.status === 'interrupted') return `${w.interrupted}${t.answer === undefined ? '' : `\n\n${t.answer}`}`
  if (t.answer === undefined) {
    return t.gapped ? w.noFinalGapped : w.noFinal
  }
  if (t.gapped && !t.answerAfterGap) {
    return `${t.answer}\n\n(Possibly incomplete: events were dropped during this turn, and this message came before the gap.)`
  }
  return t.answer
}

/** `stopped` ends `<w.stopped>`, anything else `<w.failed>`. */
function lead(status: string | null | undefined, w: Words): string {
  return status === 'stopped' ? w.stopped : w.failed
}

/** The final answer of a turn the agent's end cut short (`agent/ended`). */
export function finalOfAgentEnded(ev: AgentEnded, w: Words = CODEX_WORDS): string {
  return `${lead(ev.status, w)} the ${w.agent} ended (${ev.status}/${ev.reason}, ${ev.tier}); ${describeLeftovers(ev)}.`
}

/** The final answer from `GET /agents/{id}` for an agent that is no longer usable. */
export function finalOfState(s: AgentState, context: string, w: Words): string {
  const end = s.endStatus == null ? s.status : `${s.endStatus}/${s.endReason ?? 'unknown'}`
  if (s.endStatus === 'stopped' && (s.endReason === 'shutdown' || s.endReason === 'shutdown-leftovers')) {
    return `${w.stopped} the broker shut down (${end}); ${describeLeftovers(s)}.${context}`
  }
  if (s.endStatus === 'failed' && s.endReason === 'broker-restarted') {
    return `${w.failed} the broker restarted and ended this agent (${end}); ${describeLeftovers(s)}.${context}`
  }
  return `${lead(s.endStatus, w)} the ${w.agent} ended (${end}); ${describeLeftovers(s)}.${context}`
}
