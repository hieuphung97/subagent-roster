// A fork of the main conversation on the Claude account pool (F1, #141; design
// `docs/superpowers/specs/2026-12-29-f1-fork-on-the-pool-design.md`, 8.0 to 8.2): what needs no state
// of `roster.ts`.
//
// - The start of a fork (`ForkStart`), on its agent's record: the decision, which is set once
//   (`decideFork`), and what a fork has beside a built-in subagent's record.
// - The outstanding fork spawns: every fork's spawn that was handed to Claude Code and whose reply is
//   not read yet. A fork's first step names no spawn, so until then it may be the agent of any of them.
// - Whose agent a step belongs to (8.3), in so far as only forks need it: the ids that were refused for want
//   of a reply, the native forks and the turn that each was kept for, and the one step of a fork that is
//   under way or was answered last (`StepSlot`). Nothing here waits, so each call is part of the act of its
//   caller.
// - The leaves of a fork's carrier call (8.4): one check and one run, given by the step that answers with the
//   call and taken back at every end of its turn. `roster.ts` `checkCall` asks for them.
// - What a fork's create sends beside a built-in subagent's (`forkPrompt`, `forkEffort`), and the texts of a
//   start that ended (9.3). `roster.ts` `forkStart` runs the start.
// - The path of the main conversation's transcript. Its content is never read here, and the path goes
//   into no log line and no refusal.

import type { EngineInterface, TurnStepChunk, TurnStepResult } from 'claude-code'

import { CLAUDE_EFFORTS } from './codexname'

/** What became of a fork's start (8.1): the broker made its agent, Claude Code got it, or the mod routes nothing more for it. */
export type ForkDecision = 'undecided' | 'served' | 'native' | 'ended'

/** What a fork's record has beside a built-in subagent's. The mode, the settings and the flags of the spawn are the record's own. */
export type ForkStart = {
  decision: ForkDecision
  /** The key of its one create. */
  readonly createKey: string
  readonly parentModel: string | undefined
  /** The main conversation's transcript. */
  readonly transcriptPath: string
  /** The mod's clock as the spawn came. */
  readonly spawnedAtMs: number
  /** The write of its mark, once begun: whether Claude Code said that it is set. */
  marked?: Promise<boolean>
  /** The signal of its step 0. */
  signal?: AbortSignal
  /** A send of its create was let go, so a broker may have it. */
  isPosted?: true
  /** The proof that no worker got the task (8.1, the third condition): no create was posted, each attempt reached no broker, or the broker said so for its key. No create follows. */
  isUnprompted?: true
  /** This instance was not proved to be the current one when the start asked: a reload replaced it, its conversation went on elsewhere, or a proof could not tell. Its start is then `ended`, never `clean` (8.1). */
  isUnproved?: true
  /** A TaskStop ended it, also when Claude Code then denied that TaskStop. */
  isStopped?: true
  /** The session's end ended it. */
  isSessionOver?: true
  /** Its start failed and was `clean` when that was read: the text of the failure. The step hook then hands the fork to Claude Code, when each condition still holds, or ends it with this text. */
  cleanText?: string
  /** What `rosterCatch` said of its start's step: the fork's failure text from then on, whatever the step's body says later. */
  caughtText?: string
}

/** Sets the decision once. False when it was set before. */
export function decideFork(s: ForkStart, to: Exclude<ForkDecision, 'undecided'>): boolean {
  if (s.decision !== 'undecided') return false
  s.decision = to
  return true
}

/** Whether the start may go on: read after every wait of it, in the synchronous step of what follows. Claude Code left the step: the start ends here. */
export function isForkOpen(s: ForkStart): boolean {
  if (s.signal?.aborted === true) decideFork(s, 'ended')
  return s.decision === 'undecided'
}

/** What a fork's create came to. `clean`: it failed, no worker got the task (`isUnprompted`), and nothing says that this instance was replaced. `text`: the fork's result. */
export type ForkCreate = { kind: 'served' } | { kind: 'clean'; text: string } | { kind: 'ended'; text: string }

/** A fork's create leaves this long after its spawn at the earliest: Claude Code writes its transcript in batches. */
export const FORK_CREATE_WAIT_MS = 300

/** The worker's first user line (8.2, step 10). It names no account, no pool and no move. */
export function forkPrompt(directive: string): string {
  return `The conversation above was taken from the session that started you. It is for reference only. It can lack that session's last messages, or hold later ones. You are a fork of that session: a subagent with one task. You are not that session, and you do not continue its work.
A tool call above that has no result, or whose result says that it is not in this copy, is not yours. Do not make it again. One of the Agent calls above may be the call that started you. It may also be missing.
Do the one task below. Then stop, and give your result as your last message.

Task: ${directive}`
}

/** The effort of a fork's create: the level of its first step, when a worker takes it. `isSetByEnv`: Claude Code put the variable's level in the step, and a worker has its own. */
export function forkEffort(level: unknown, isSetByEnv: boolean): string | undefined {
  return !isSetByEnv && typeof level === 'string' && CLAUDE_EFFORTS.includes(level) ? level : undefined
}

/** The result of a fork whose start Claude Code aborted, and nothing says that a TaskStop, a kill, the session's end or a continuation did. It says nothing of a worker, since a create that lands later can leave one. */
export const FORK_STEP_ENDED = 'Turn stopped: Claude Code ended this step while the fork was starting.'
/** The result of a fork whose step's time ran out before its create was posted (`rosterCatch`). */
export const FORK_TIMED_OUT = "Turn failed: Claude Code ended Subagent Roster's step after its time limit, so this fork was not started."
/** The results of a fork whose instance was not proved to be loaded, by `proveLoaded`'s answer. */
export const FORK_NOT_PROVED = {
  unknown: 'Turn failed: Subagent Roster could not check that it is still loaded, so this fork was not started.',
  no: 'Turn failed: Subagent Roster found no sign that it is still loaded, so this fork was not started.',
} as const

/** The result of a fork that is ended at its last step (`roster.ts` `FORK_LAST_STEP`) while its worker works (9.3). */
export const FORK_STEPS_END = 'Turn failed: Subagent Roster stopped this fork before its work ended, to stay under the number of steps that Claude Code allows a fork.'

/** Why a fork's own tool call is denied (9.3). A fork that the pool has runs no tool: its worker does. */
export const FORK_DENY = 'Subagent Roster: this fork may not run this tool call itself, so the call is denied.'

/** What a fork's record has for its carrier call. */
type ForkCall = { readonly fork?: ForkStart; readonly kind?: string; carrierCallId?: string; carrierCheckId?: string }

/** Whether the record is a fork's: one that this instance started, or one that it claimed, which has no `ForkStart`. */
export function isForkAgent(a: Pick<ForkCall, 'fork' | 'kind'>): boolean {
  return a.fork !== undefined || a.kind === 'fork'
}

/** Whether the guard keeps the agent's tool calls: a fork's record, but for one that was handed to Claude Code. */
export function isForkCall(a: Pick<ForkCall, 'fork' | 'kind'>): boolean {
  return isForkAgent(a) && a.fork?.decision !== 'native'
}

/** Whether a worker has the fork's task. A claimed fork's record counts as `served`. */
export function isForkServed(a: Pick<ForkCall, 'fork' | 'kind'>): boolean {
  return isForkAgent(a) && (a.fork === undefined || a.fork.decision === 'served')
}

/** Takes the leave for one check of the fork's carrier call: true once for its id. */
export function takeCheck(a: ForkCall, callId: string | undefined): boolean {
  if (callId === undefined || a.carrierCheckId !== callId) return false
  a.carrierCheckId = undefined
  return true
}

/** No carrier call is pending: neither leave is left. */
export function clearCarrier(a: ForkCall): void {
  a.carrierCallId = undefined
  a.carrierCheckId = undefined
}

/** How many ends each fork's record has seen (`endForkCall`). */
const callEnds = new WeakMap<object, number>()

/** Read before a step's body runs: when it differs after, an end came meanwhile, and the step gives no leave. */
export function forkEnds(a: object): number {
  return callEnds.get(a) ?? 0
}

/** An end of a fork's turn, or a stop of it: both leaves go, and a step under way gives none. An agent that is no fork is left as it is. */
export function endForkCall(a: ForkCall): void {
  if (!isForkAgent(a)) return
  clearCarrier(a)
  callEnds.set(a, forkEnds(a) + 1)
}

/** One fork's spawn that was handed on: to be served, or to run natively. */
export type ForkSpawn = { readonly route: 'served' | 'native' }

/** The fork spawns that were handed on and whose reply is not read yet. */
const outstanding = new Set<ForkSpawn>()

/** Counts a fork's spawn, right before it is handed on. */
export function noteForkSpawn(s: ForkSpawn): void {
  outstanding.add(s)
}

/** Its reply was read, or it failed. What the reply says of its agent is written before this call: it wakes the steps that wait for a reply. */
export function dropForkSpawn(s: ForkSpawn): void {
  outstanding.delete(s)
  wakePlaceWaits()
}

/** Wakes the steps that wait for a reply: each asks again whose agent it is. Called in the act in which any reply, a fork's or another's, binds its agent. */
export function wakePlaceWaits(): void {
  const wake = [...placeWaits]
  placeWaits.clear()
  for (const w of wake) w()
}

/** The steps that wait for a reply (`awaitForkReply`). */
const placeWaits = new Set<() => void>()

/** Registers a wait for the next failure of a fork's spawn, or the next reply that binds an agent. It is registered when this returns. */
export function awaitForkReply(): Promise<void> {
  return new Promise<void>((resolve) => void placeWaits.add(resolve))
}

/** How many fork spawns are outstanding, by route. */
export function outstandingForks(): { served: number; native: number } {
  const n = { served: 0, native: 0 }
  for (const s of outstanding) n[s.route]++
  return n
}

/**
 * The ids whose step was refused while a fork's spawn that is to be served was outstanding (8.3). A reply that
 * names one makes no record. Never cleared, but for an id that a reply showed to be no fork's.
 */
export const refusedForkIds = new Set<string>()

/** The native forks, each with the set that holds it as native and the turn it is held for; no turn: a reply named it, and its next end is meant. */
const nativeForks = new Map<string, { readonly native: Set<string>; readonly turnId: string | undefined }>()
/** The agents that a reply named as a native fork, and the forks whose own start made them native. Never cleared, as `spawnedNative`. */
const repliedForks = new Set<string>()
/** Each agent's last turn that is over. One entry for each agent. */
const overTurns = new Map<string, string>()

/** Whether this instance holds the agent as a native fork. */
export function isNativeFork(id: string): boolean {
  return nativeForks.has(id)
}

/** Whether this process made the agent a native fork, by its reply or at its start, also when its turn is over. */
export function isRepliedFork(id: string): boolean {
  return repliedForks.has(id)
}

/** The agent's last turn that is over: read before a hand-on, it tells whether the reply came after the turn's end. */
export function lastForkTurn(id: string | undefined): string | undefined {
  return id === undefined ? undefined : overTurns.get(id)
}

/** A reply names the agent as a native fork: it is native until its turn's end. `before`: `lastForkTurn` at the hand-on; when a turn ended since, that turn was this reply's, and nothing is put back. */
export function noteNativeFork(id: string, before: string | undefined, native: Set<string>): void {
  repliedForks.add(id)
  if (overTurns.get(id) !== before) return
  native.add(id)
  if (!nativeForks.has(id)) nativeForks.set(id, { native, turnId: undefined })
}

/** Keeps the agent as a native fork for this turn, before its step is handed on. False when that turn is over: then nothing is kept, and the step is not handed on. */
export function keepNative(id: string, turnId: string, native: Set<string>): boolean {
  if (overTurns.get(id) === turnId) return false
  native.add(id)
  nativeForks.set(id, { native, turnId })
  return true
}

/** The turn's end: a native fork that was held for it is native no more, and a later write for it is dropped. */
export function endForkTurn(id: string, turnId: string): void {
  overTurns.set(id, turnId)
  const held = nativeForks.get(id)
  if (held === undefined || (held.turnId !== undefined && held.turnId !== turnId)) return
  nativeForks.delete(id)
  held.native.delete(id)
}

/** The whole answer of a fork's step. */
export type ForkAnswer = { readonly chunks: readonly TurnStepChunk[]; readonly result: TurnStepResult }

/**
 * A fork's step that its first arrival reserved. `inFlight`: it has no answer yet. `nextInFlight`: it was
 * handed on, and Claude Code's own stream has not ended. `answered`: its answer is kept. `handedOn`: that
 * stream ended, so a later raise of the step is Claude Code's own retry.
 */
export type StepSlot = { readonly turnId: string; readonly index: number; state: 'inFlight' | 'nextInFlight' | 'answered' | 'handedOn'; answer?: ForkAnswer; readonly waiters: Set<() => void> }

/** Each agent's last reserved step. The agent's next step takes its place. */
const slots = new Map<string, StepSlot>()

/** Reserves the step for its first arrival. */
export function reserveStep(id: string, turnId: string, index: number): StepSlot {
  const slot: StepSlot = { turnId, index, state: 'inFlight', waiters: new Set() }
  slots.set(id, slot)
  return slot
}

function wakeSlot(slot: StepSlot): void {
  const wake = [...slot.waiters]
  slot.waiters.clear()
  for (const w of wake) w()
}

/** Keeps the first arrival's answer and wakes the repeats that wait for it. An answer that is kept already stays (`answerCaught`). Returns the kept one. */
export function publishStep(id: string, slot: StepSlot, answer: ForkAnswer): ForkAnswer {
  slot.answer ??= answer
  slot.state = 'answered'
  if (!slots.has(id)) slots.set(id, slot)
  wakeSlot(slot)
  return slot.answer
}

/** `rosterCatch` answers a step whose body may still run: that answer is the step's, for each repeat. */
export function answerCaught(id: string, turnId: string, index: number, answer: ForkAnswer): void {
  const slot = slots.get(id)
  if (slot === undefined || slot.turnId !== turnId || slot.index !== index) return
  slot.answer = undefined
  publishStep(id, slot, answer)
}

/** The first arrival hands the step on: a repeat finds it in flight. */
export function claimNext(slot: StepSlot): void {
  slot.state = 'nextInFlight'
  wakeSlot(slot)
}

/** Claude Code's own stream of the step ended, or threw. */
export function endNext(slot: StepSlot): void {
  slot.state = 'handedOn'
}

/** Gives the reservation up: the agent is no fork, or Claude Code left the step before anything of it ran. A repeat that waits is asked again. */
export function dropStep(id: string, slot: StepSlot): void {
  if (slots.get(id) === slot) slots.delete(id)
  wakeSlot(slot)
}

/** What a step that arrives is: the first one, or a repeat. For `wait` the wait is registered when this returns. */
export function joinStep(id: string, turnId: string, index: number): { kind: 'first' } | { kind: 'replay'; answer: ForkAnswer } | { kind: 'busyNative' } | { kind: 'wait'; until: Promise<void> } {
  const slot = slots.get(id)
  if (slot === undefined || slot.turnId !== turnId || slot.index !== index || slot.state === 'handedOn') return { kind: 'first' }
  if (slot.answer !== undefined) return { kind: 'replay', answer: slot.answer }
  if (slot.state === 'nextInFlight') return { kind: 'busyNative' }
  return { kind: 'wait', until: new Promise<void>((resolve) => void slot.waiters.add(resolve)) }
}

/** Whether the step is still the agent's last one: a later step takes its place. */
export function isLastStep(id: string, slot: StepSlot): boolean {
  return slots.get(id) === slot
}

/** Whether this step of the agent is reserved and has no answer. */
export function isStepOpen(id: string, turnId: unknown, index: unknown): boolean {
  const slot = slots.get(id)
  return slot !== undefined && slot.turnId === turnId && slot.index === index && slot.state === 'inFlight'
}

/** What Claude Code says of the main conversation's transcript: its path; that it keeps none; or no answer that names this session's own file. */
export type ParentTranscript = { kind: 'path'; path: string } | { kind: 'none' } | { kind: 'unread' }

/** Reads the path of the main conversation's transcript, and no file. Never throws. */
export async function readParentTranscript($: Pick<EngineInterface, 'session'>): Promise<ParentTranscript> {
  try {
    const path: unknown = (await $.session.info()).transcriptPath
    if (path === '') return { kind: 'none' }
    if (typeof path !== 'string') return { kind: 'unread' }
    return path.slice(path.lastIndexOf('/') + 1) === `${String(await $.session.id())}.jsonl` ? { kind: 'path', path } : { kind: 'unread' }
  } catch {
    return { kind: 'unread' }
  }
}
