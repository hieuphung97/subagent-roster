// A mod reload carries the broker session (plan M2c Task 5d; owner decision 38; decision 0003 §5).
//
// When the mod's hooks module is reloaded in the same Claude Code process, the Roster agents survive:
// the reloaded instance continues the same broker session (the same session id and nonce, so the
// same lease), and no ownership moves (no hand-over, no claim).
//
// - Publish. The mod keeps its broker-session record in its own `$.state` (`brokerSession`): the
//   socket, the broker session id (the nonce's SHA-256, which is how the broker names the session),
//   the nonce, the Claude session id it was written under, and what the mod keeps of each live agent
//   (`AgentCarry`: the broker id, the first turn's settings, the transcript's cursor and what it
//   folded, the turn's final and hand-back state; for a Claude agent, the state of a continue at a
//   usage limit, whose refusal is carried in place of the refused final while the continue runs, so
//   the new instance posts the same turn again: claude-pool step 2, Task 4; and, for a Claude agent,
//   `accountSeq` and `accountRows`, what it was already told of its moves and skips and the lines its
//   carrier rows drew, so a restored agent toasts none twice: Task 5). Only the owner writes its `$.state`, so only the
//   mod writes it. It is written once the broker is ready at `session.start`, at the end of each
//   Roster step and carrier call, at each spawn, at each heartbeat and main-loop turn (so a carried
//   `/clear`'s new session id is written within one of them), and at a carried `/clear`. Each write
//   names its writer (`owner`, this module load's random tag, and `gen`, its load time). Ownership
//   follows the instance order, never the write order (the Task 5d remediation, R1): each write
//   first reads the record and is made at the version it read (`ifVersion`); an instance older than
//   the record's writer never writes it and is superseded: it writes nothing more, renews no lease,
//   ends nothing and relays nothing (`stillOwns`; row 185: an old instance's timer may fire once
//   after a reload). Only a newer writer supersedes (M2c Task 7a remediation, R1): a record read
//   cleared after this instance wrote, with no `session.end` of its own before it, and a read older
//   than this instance's own last write (the engine reads one moment per dispatch: row 218) decide
//   nothing; the write or the action is deferred to a later read. So a record a session end cleared
//   is written again only by the instance whose own `session.end` came before the clear (or by a
//   first instance that never wrote). A superseded instance notes, in its own key (`lateAgents`), an
//   agent the newer instance's record does not carry as it has it (a create that landed there after
//   the reload, a turn spawned there; R3), and the newer instance takes it (`takeLate`).
// - Continue. At `session.start`, an instance whose reload discriminator reads `reloaded`
//   (`session.ts`) reads the record and verifies it: its shape (and that the nonce hashes to the
//   session id), the Claude session id equal to `$.session.id()`, and the broker answering an
//   authenticated call with that nonce on that socket. If all holds it adopts the session: the link
//   (`link.ts` `adoptSessionLink`), its agents rebuilt from the record and from the broker (each
//   agent's `GET /agents/{id}`: active, parked, ended), `$.agent.list()` read beside them, the
//   heartbeat started. A running turn's next step reaches the new instance (row 195), which follows
//   it from the record's cursor. A parked agent stays parked and resumable. Pending approvals are
//   read from the broker at each agent's first carrier call after the adoption (`refreshPending`:
//   `GET /agents/{id}`'s `pending`), so an approval the old instance's in-flight call answered is
//   not put to the person again, and one it never answered is.
// - Strict side. No record, a record that fails to verify (another Claude session id, a nonce the
//   broker refuses, a broker that cannot be reached, a read that throws, a record of another shape),
//   or core swap off: today's path (a new nonce, and the reloaded instance has no record of the
//   agents), with a line that names the reason (`reloadLine`). An instance whose discriminator reads
//   `first` never reads the record (a continuation's new process has an empty `$.state`, row 192). An
//   instance that reads `reloaded` never claims. A reload inside the seconds between a carried
//   `/clear` and the record's rewrite reads no instance mark, so it reads `first`: its resume of a
//   carried agent may send a Claim, which the broker refuses 409 (a carried `/clear` hands nothing
//   over), and its answer is the another-process one, without the reload line (ruling (c)).
// - The adoption is pending from the start of `session.start` until `carryAtStart` decides (R2): a
//   step, a resume and `runEnsure` wait for it (`awaitAdoption`, `link.ts`'s gate).
// - The nonce is never logged: no line, transcript, status line or probe record carries it; only the
//   record in `$.state` holds it (owner decision 37: other installed plugins are inside the trust
//   boundary; rows 202-204).

import type { EngineInterface } from 'claude-code'

import { agents, eventLog, logCall, setCarrying, wordsOf, type FinalEnd, type PendingTurn, type RosterAgent, type WorkflowRef } from './agent'
import { call, type BrokerLink } from './broker'
import { PROTOCOL_VERSION, SHAPES, type AgentState } from './contract.gen'
import { brokerPath, ensure, isConfigured, mismatch } from './ensure'
import { writeLine } from './eventlog'
import { adoptSessionLink, currentLink, currentNonceHash, isUnreached, setAdoptionGate } from './link'
import { blockSession, bundledPath, checkShipped, currentPair, FILES_LINE, isGone, isShipped, noteTold, noteUpdateTold, PROTOCOL_LINE, resetPairForTests, setPair, tellUpdate, toldLines, updateTold } from './pair'
import { noteSessionId } from './handover'
import { stripUnsafe } from './safe'
import type { TurnSettings } from './settings'
import type { HandbackState } from './handback'
import type { RosterSessionRecord } from '../types/index.d.ts'
import { parkAgent, recordNoRecord, recordStateEnd } from './stop'
import { brokerEnd } from './agentline'
import { factsOf, type TokenFacts } from './facts'
import { canAct } from './capability'
import { isReloadedInstance, startHeartbeat } from './session'
import { CODEX_WORDS, isStepText, newTranscript, stepText, type Running, type UnsureWhy, type Words } from './transcript'

// State references are literals: the engine's scan reads them from the source, in the file that reads them.
const RECORD = { plugin: 'subagent-roster', key: 'brokerSession' } as const
/** The instance mark `register.tsx` writes at `session.start` (M2c Task 5's discriminator). */
const INSTANCE = { plugin: 'subagent-roster', key: 'instance' } as const
/** What a superseded instance noted for the newer one after the reload (the Task 5d remediation, R3). */
const LATE = { plugin: 'subagent-roster', key: 'lateAgents' } as const

/** This module load's tag: random, so a reloaded instance never shares it. */
export const OWNER_TAG = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
/**
 * This module load's place in the instance order (the Task 5d remediation, R1): when it loaded. A
 * reload loads a new module, so the newest instance has the latest load time; the tag breaks a tie.
 * Ownership of the record follows this order, never the order of the writes.
 */
export const LOADED_AT = Date.now()

/**
 * What one mod instance keeps of the record it writes. One per module load; unit rows swap it to play
 * two instances against one `$.state` (`useInstanceForTests`).
 */
export type RecordWriter = {
  readonly tag: string
  readonly gen: number
  /** Whether this instance wrote the record at least once. */
  hasWritten: boolean
  /** Set once a newer instance owns the record: this instance writes nothing more and ends nothing. */
  superseded: boolean
  /**
   * Set when this instance's own `session.end` ran, whatever its reason (a `/clear`, carried or not, or
   * a `/resume`: M2c Task 7a): the store that is cleared after that dispatch (row 207) is this
   * instance's to write again. Cleared by that write.
   */
  clearSeen: boolean
  /** The version this instance's last write of the record left (0 before any): a read below it is a moment older than that write. */
  lastVersion: number
  /** What this superseded instance already noted for the newer one (`lateAgents`), by agent. */
  noted: Map<string, string>
  /** Writes are serialised. */
  chain: Promise<unknown>
}

export function newWriter(tag: string, gen: number): RecordWriter {
  return { tag, gen, hasWritten: false, superseded: false, clearSeen: false, lastVersion: 0, noted: new Map(), chain: Promise.resolve() }
}

let w: RecordWriter = newWriter(OWNER_TAG, LOADED_AT)

/** Unit rows only: the instance whose record state the next calls use (two instances on one store). */
export function useInstanceForTests(next: RecordWriter): void {
  w = next
}

/** Unit rows only: the instance in use. */
export function instanceForTests(): RecordWriter {
  return w
}

/** What the mod keeps of one live agent across a reload. JSON data only. */
export type AgentCarry = {
  agentId: string
  name?: string
  toolUseId: string
  background: boolean
  agentEffort?: string
  brokerId: string
  threadId?: string
  cwd?: string
  mode: string
  model?: string
  effort?: string
  firstTier?: 'sandboxed' | 'full'
  firstAllowlist?: string
  isNetworkLimited?: boolean
  isAllowlistChanged?: boolean
  isGoverned?: boolean
  held?: string[]
  isParked?: boolean
  /**
   * Taken over at the continuation (M2c Task 7c; `takeover.ts`): carried, so a person's resume after a
   * reload still runs it as a Roster agent (the M2c Task 7c review's M5).
   */
  isTakenOver?: boolean
  /** A Claude agent's engine (decision 0008 §5 (a)): written only for `'claude'`; absent means Codex. */
  engine?: 'claude'
  /**
   * A Workflow agent's run (claude-pool step 5, Task 2): written only when the agent has one, so its
   * turn's end still parks its worker after a reload. Its answer and relay state are not carried.
   * Restored only beside `engine: 'claude'`: only a Claude agent has one.
   */
  workflow?: WorkflowRef
  /** Mode 2 (step 4): a rewritten agent's kind, written only when set, restored only beside `engine: 'claude'`. */
  kind?: string
  /**
   * Why the mod parked a Claude agent's worker (claude-pool step 5, Task 5): written only when set,
   * so a resume after a reload still says the park came when its last turn ended. Restored only
   * beside `engine: 'claude'`.
   */
  parkCause?: 'turnEnd'
  /**
   * The continue at a usage limit (claude-pool step 2, Task 4), each written only for a Claude agent
   * and only when set, restored only beside `engine: 'claude'`: the continues this Claude turn started
   * (`continues`), the broker's park of a refusal that ended the turn (`brokerParked`), and the
   * refusal of a continue in flight or not yet posted (`refusal`; `final` is then left out, so the new
   * instance posts the same turn again instead of emitting the refused text). A mode refusal keeps
   * its `mode` mark (A5a Task 9), so its continue names `auto` again.
   */
  continues?: number
  brokerParked?: true
  refusal?: { turnId: string; text: string; usage: unknown; mode?: true }
  /**
   * What the person was told of the Claude agent's moves and skips (claude-pool step 2, Task 5), each
   * written only for a Claude agent and only when set, restored only beside `engine: 'claude'`: the
   * highest account event's `seq` already told (`accountSeq`), so a restored agent toasts none twice,
   * and the lines drawn on carrier rows (`accountRows`), so a finished row keeps its line. Those
   * lines name no account (pane plan, Task P3: `accountline.ts`'s row form); a line of the form an
   * older mod drew, which names the account by its key, is neither carried nor restored
   * (`isNamingLine`).
   */
  accountSeq?: number
  accountRows?: [string, string][]
  /**
   * "The wake as native", each written only for a Claude agent and only when set: its creates'
   * `backgroundJobs`, and the keep's mark, so the new instance parks every kept agent.
   */
  backgroundJobs?: true
  awaitingWake?: true
  /**
   * A5a Task 8 (design D5): the mod's record of the Claude worker's mode and its three marks, each
   * written only for a Claude agent and only when set, restored only beside `engine: 'claude'`. So a
   * reload while a worker runs in Auto after a change sends no `bypassPermissions` for its next turn,
   * and an Up in flight at the reload stays unsure. `modeAskedAt` is not carried, nor is
   * `modeUnverified`: every restore of a Claude record sets it (fix round 1, T8-1), and a record
   * with no `workerMode` (written before it existed) is restored as `bypassPermissions` (T8-7).
   */
  workerMode?: 'bypassPermissions' | 'auto'
  /** Fix round 3 (T8-20): the mode the last spawn named; a record written before it has the carried `workerMode` in its place. */
  spawnMode?: 'bypassPermissions' | 'auto'
  sawNotBypass?: true
  downOwed?: true
  upUnsure?: true
  /**
   * The line under the Agent row (desktop plan, Task K1), each written only when set: the spawn
   * time, the end time, the end state and the moved flag. The flag names no account.
   */
  spawnedAtMs?: number
  endedAtMs?: number
  endState?: 'done' | 'failed' | 'stopped'
  isMoved?: true
  /**
   * A4: the facts on the record (`facts.ts`), each written only when set: the model and the effort
   * the engine named, and the token facts. A carry with no token facts is restored with none.
   */
  runModel?: string
  runEffort?: string
  tokenFacts?: TokenFacts
  finalEmitted: boolean
  final?: { text: string; usage: unknown; end?: FinalEnd }
  handback?: HandbackState
  lastReport?: string
  handbackTries?: number
  lastStop?: 'end_turn' | 'tool_use'
  handbackCallId?: string
  turnSettings?: TurnSettings
  turnParentMode?: string
  isAutoSwitched?: boolean
  /**
   * A turn spawned but not yet started (a resume the old instance took: the Task 5d remediation, R3).
   * Its spawn period is this instance's alone and is never carried (A5a Task 8, fix round 4).
   */
  pending?: Omit<PendingTurn, 'period'>
  transcript: {
    rootThread: string
    turnId?: string
    cursor: number
    lines: string[]
    /** Claude-pool step 4, T2: which of `lines` are a worker's texts before a step, by index; written only when one is. */
    texts?: number[]
    answer?: string
    gapped: boolean
    answerAfterGap: boolean
    open: [string, Running][]
    background: [string, Running][]
    unsure: [string, UnsureWhy][]
    otherTurnsEnded: string[]
    /** A refused Claude turn's quiet window and its due parks (claude-pool step 2, Task 4): written only when set, `parksDue` only above 0. */
    quietTurn?: string
    parksDue?: number
    /** Dogfood E4, fix round 2: the refused Claude turn whose continue is owed (`Transcript.pendingContinue`): written only when set. */
    pendingContinue?: string
  }
}

/**
 * The broker-session record (owner decision 38; `RosterSessionRecord`, the types contract's shape):
 * `brokerSession` is the broker session id, the nonce's SHA-256, as the broker names the session.
 * Shape `v: 2` (Install, C3; `pair.ts`) adds the session's pair, the broker path, the plugin root and
 * the protocol number it started with, whether the session was already told of an update, and the
 * lines it was told (`told`), so that a later reload tells none of them again. An instance with no
 * pair yet writes `v: 1`, and a `v: 1` record is carried as before.
 */
export type SessionRecord = Omit<RosterSessionRecord, 'agents'> & { agents: AgentCarry[] }

/** What an agent carries: its record as JSON data, the transcript's lines clipped. */
export function carryOf(a: RosterAgent): AgentCarry | undefined {
  if (a.brokerId === undefined || a.isEnded || a.isHandedOver === true || a.isForeign === true) return undefined
  const t = a.transcript
  const isClaude = a.engine === 'claude'
  // A Claude agent's refusal whose continue is in flight or not yet posted (claude-pool step 2, Task 4).
  const refusal = isClaude ? (a.continuing?.refusal ?? a.pendingRefusal) : undefined
  return {
    agentId: a.agentId,
    ...(a.name === undefined ? {} : { name: a.name }),
    toolUseId: a.toolUseId,
    background: a.background,
    ...(a.agentEffort === undefined ? {} : { agentEffort: a.agentEffort }),
    brokerId: a.brokerId,
    ...(a.threadId === undefined ? {} : { threadId: a.threadId }),
    ...(a.cwd === undefined ? {} : { cwd: a.cwd }),
    mode: a.mode,
    ...(a.model === undefined ? {} : { model: a.model }),
    ...(a.effort === undefined ? {} : { effort: a.effort }),
    ...(a.firstTier === undefined ? {} : { firstTier: a.firstTier }),
    ...(a.firstAllowlist === undefined ? {} : { firstAllowlist: a.firstAllowlist }),
    isNetworkLimited: a.isNetworkLimited === true,
    isAllowlistChanged: a.isAllowlistChanged === true,
    isGoverned: a.isGoverned === true,
    held: a.held ?? [],
    isParked: a.isParked === true,
    ...(a.isTakenOver === true ? { isTakenOver: true } : {}),
    ...(a.engine === 'claude' ? { engine: 'claude' as const } : {}),
    ...(a.workflow === undefined ? {} : { workflow: { runId: a.workflow.runId, agentIndex: a.workflow.agentIndex } }),
    ...(a.engine === 'claude' && a.parkCause === 'turnEnd' ? { parkCause: 'turnEnd' as const } : {}),
    ...(isClaude && a.kind !== undefined ? { kind: a.kind } : {}),
    ...(isClaude && a.continues !== undefined ? { continues: a.continues } : {}),
    ...(isClaude && a.brokerParked === true ? { brokerParked: true as const } : {}),
    ...(refusal === undefined ? {} : { refusal: { turnId: refusal.turnId, text: refusal.text, usage: refusal.usage, ...(refusal.mode === true ? { mode: true as const } : {}) } }),
    ...(isClaude && a.accountSeq !== undefined ? { accountSeq: a.accountSeq } : {}),
    ...(isClaude && a.accountRows !== undefined ? { accountRows: a.accountRows.filter(([, line]) => !isNamingLine(line)).map(([id, line]): [string, string] => [id, line]) } : {}),
    ...(isClaude && a.backgroundJobs === true ? { backgroundJobs: true as const } : {}),
    ...(isClaude && a.awaitingWake === true ? { awaitingWake: true as const } : {}),
    ...(isClaude && a.workerMode !== undefined ? { workerMode: a.workerMode } : {}),
    ...(isClaude && a.spawnMode !== undefined ? { spawnMode: a.spawnMode } : {}),
    ...(isClaude && a.sawNotBypass === true ? { sawNotBypass: true as const } : {}),
    ...(isClaude && a.downOwed === true ? { downOwed: true as const } : {}),
    ...(isClaude && a.upUnsure === true ? { upUnsure: true as const } : {}),
    ...(a.spawnedAtMs === undefined ? {} : { spawnedAtMs: a.spawnedAtMs }),
    ...(a.endedAtMs === undefined ? {} : { endedAtMs: a.endedAtMs }),
    ...(a.endState === undefined ? {} : { endState: a.endState }),
    ...(a.isMoved === true ? { isMoved: true as const } : {}),
    ...(a.runModel === undefined ? {} : { runModel: a.runModel }),
    ...(a.runEffort === undefined ? {} : { runEffort: a.runEffort }),
    ...(a.tokenFacts === undefined ? {} : { tokenFacts: JSON.parse(JSON.stringify(a.tokenFacts)) as TokenFacts }),
    finalEmitted: a.finalEmitted,
    ...(a.final === undefined || refusal !== undefined ? {} : { final: { text: a.final.text, usage: a.final.usage, ...(a.final.end === undefined ? {} : { end: a.final.end }) } }),
    ...(a.handback === undefined ? {} : { handback: a.handback }),
    ...(a.lastReport === undefined ? {} : { lastReport: a.lastReport }),
    ...(a.handbackTries === undefined ? {} : { handbackTries: a.handbackTries }),
    ...(a.lastStop === undefined ? {} : { lastStop: a.lastStop }),
    ...(a.handbackCallId === undefined ? {} : { handbackCallId: a.handbackCallId }),
    ...(a.turnSettings === undefined ? {} : { turnSettings: a.turnSettings }),
    ...(a.turnParentMode === undefined ? {} : { turnParentMode: a.turnParentMode }),
    isAutoSwitched: a.isAutoSwitched === true,
    ...(a.pending === undefined ? {} : { pending: carriedPending(a.pending) }),
    transcript: {
      rootThread: t.rootThread,
      ...(t.turnId === undefined ? {} : { turnId: t.turnId }),
      cursor: t.cursor,
      lines: t.lines.slice(-40).map(String),
      ...(t.lines.slice(-40).some(isStepText) ? { texts: t.lines.slice(-40).flatMap((l, i) => (isStepText(l) ? [i] : [])) } : {}),
      ...(t.answer === undefined ? {} : { answer: t.answer }),
      gapped: t.gapped,
      answerAfterGap: t.answerAfterGap,
      open: [...t.open.entries()],
      background: [...t.background.entries()],
      unsure: [...t.unsure.entries()],
      otherTurnsEnded: [...t.otherTurnsEnded],
      ...(isClaude && t.quietTurn !== undefined ? { quietTurn: t.quietTurn } : {}),
      ...(isClaude && t.parksDue !== undefined && t.parksDue > 0 ? { parksDue: t.parksDue } : {}),
      ...(isClaude && t.pendingContinue !== undefined ? { pendingContinue: t.pendingContinue } : {}),
    },
  }
}

const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined)
/** A failure's text for a line: scrubbed, one line, at most 120 characters. */
const clipped = (x: unknown): string => stripUnsafe(String(x instanceof Error ? x.message : x)).replace(/\s+/g, ' ').slice(0, 120)
const obj = (x: unknown): Record<string, unknown> | undefined => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined)
const HEX64 = /^[0-9a-f]{64}$/
const BROKER_ID = /^[0-9a-f]{32}$/

/** A running command entry as carried, or undefined. */
function running(x: unknown): [string, Running] | undefined {
  if (!Array.isArray(x) || typeof x[0] !== 'string') return undefined
  const r = obj(x[1])
  if (typeof r?.command !== 'string') return undefined
  return [x[0], typeof r.subAgent === 'string' ? { command: r.command, subAgent: r.subAgent } : { command: r.command }]
}

/**
 * Carried account rows (claude-pool step 2, Task 5): an array of at most 8 pairs of strings of at
 * most 200 characters, each line scrubbed; else undefined.
 */
function rowsOf(x: unknown): [string, string][] | undefined {
  if (!Array.isArray(x) || x.length > 8) return undefined
  const ok = (s: unknown): s is string => typeof s === 'string' && s.length <= 200
  const rows: [string, string][] = []
  for (const p of x) if (Array.isArray(p) && p.length === 2 && ok(p[0]) && ok(p[1]) && !isNamingLine(p[1])) rows.push([p[0], stripUnsafe(p[1])])
  return rows
}

/**
 * Whether a carrier row's line is of a form that names an account (pane plan, Task P3): each line an
 * older mod drew for a move or a skip began `account <key>` or `the move to account <key>`; a failed
 * move's line of part 2 carried the engine's words in `the move to another account failed (...)`
 * (pane P3's fix round, A2). The row form of `accountline.ts` is neither. Such a line is neither
 * carried nor restored.
 */
export function isNamingLine(line: string): boolean {
  return line.startsWith('account ') || line.startsWith('the move to account ') || line.startsWith('the move to another account failed (')
}

/** The record's agent entry rebuilt as a Roster agent; undefined when it is not of the carried shape. */
export function restoreCarry(x: unknown): RosterAgent | undefined {
  const e = obj(x)
  const t = obj(e?.transcript)
  if (e === undefined || t === undefined || typeof e.agentId !== 'string' || typeof e.brokerId !== 'string' || !BROKER_ID.test(e.brokerId)) return undefined
  const tr = newTranscript(str(t.rootThread) ?? '', Number.isSafeInteger(t.cursor) && (t.cursor as number) >= 0 ? (t.cursor as number) : 0)
  tr.turnId = str(t.turnId)
  tr.answer = str(t.answer)
  tr.gapped = t.gapped === true
  tr.answerAfterGap = t.answerAfterGap === true
  const texts = new Set(Array.isArray(t.texts) ? t.texts : [])
  if (Array.isArray(t.lines)) tr.lines.push(...t.lines.flatMap((l, i) => (typeof l !== 'string' ? [] : [texts.has(i) ? stepText(stripUnsafe(l)) : stripUnsafe(l)])))
  for (const r of Array.isArray(t.open) ? t.open : []) {
    const v = running(r)
    if (v !== undefined) tr.open.set(...v)
  }
  for (const r of Array.isArray(t.background) ? t.background : []) {
    const v = running(r)
    if (v !== undefined) tr.background.set(...v)
  }
  for (const u of Array.isArray(t.unsure) ? t.unsure : []) {
    if (Array.isArray(u) && typeof u[0] === 'string' && (u[1] === 'dropped' || u[1] === 'parked')) tr.unsure.set(u[0], u[1])
  }
  for (const id of Array.isArray(t.otherTurnsEnded) ? t.otherTurnsEnded : []) if (typeof id === 'string') tr.otherTurnsEnded.add(id)
  // The continue at a usage limit (claude-pool step 2, Task 4): a Claude agent's only.
  const isClaude = e.engine === 'claude'
  const count = (x: unknown): number | undefined => (Number.isSafeInteger(x) && (x as number) >= 0 ? (x as number) : undefined)
  // The line's times (Task K1): a clock reading, a finite number.
  const time = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
  if (isClaude && typeof t.quietTurn === 'string') tr.quietTurn = t.quietTurn
  if (isClaude && count(t.parksDue) !== undefined) tr.parksDue = count(t.parksDue)
  if (isClaude && typeof t.pendingContinue === 'string') tr.pendingContinue = t.pendingContinue
  const r = isClaude ? obj(e.refusal) : undefined
  const pendingRefusal = r !== undefined && typeof r.turnId === 'string' && typeof r.text === 'string' ? { turnId: r.turnId, text: r.text, usage: obj(r.usage) ?? null, ...(r.mode === true ? { mode: true as const } : {}) } : undefined
  const continues = isClaude ? count(e.continues) : undefined
  // What the person was told of its moves and skips (claude-pool step 2, Task 5): a Claude agent's only.
  const accountSeq = isClaude ? count(e.accountSeq) : undefined
  const accountRows = isClaude ? rowsOf(e.accountRows) : undefined
  const f = obj(e.final)
  const tier = e.firstTier === 'full' || e.firstTier === 'sandboxed' ? e.firstTier : undefined
  const hb = e.handback === 'armed' || e.handback === 'off' || e.handback === 'unknown' ? e.handback : undefined
  const stop = e.lastStop === 'end_turn' || e.lastStop === 'tool_use' ? e.lastStop : undefined
  const workflow = e.engine === 'claude' ? workflowRefOf(e.workflow) : undefined
  const a: RosterAgent = {
    agentId: e.agentId,
    name: str(e.name),
    toolUseId: str(e.toolUseId) ?? '',
    background: e.background !== false,
    agentEffort: str(e.agentEffort),
    brokerId: e.brokerId,
    threadId: str(e.threadId),
    cwd: str(e.cwd),
    mode: str(e.mode) ?? 'default',
    model: str(e.model),
    effort: str(e.effort),
    firstTier: tier,
    firstAllowlist: str(e.firstAllowlist),
    isNetworkLimited: e.isNetworkLimited === true,
    isAllowlistChanged: e.isAllowlistChanged === true,
    isGoverned: e.isGoverned === true,
    held: Array.isArray(e.held) ? e.held.filter((h): h is string => typeof h === 'string') : [],
    isParked: e.isParked === true ? true : undefined,
    isTakenOver: e.isTakenOver === true ? true : undefined,
    ...(e.engine === 'claude' ? { engine: 'claude' as const } : {}),
    ...(workflow === undefined ? {} : { workflow }),
    ...(e.engine === 'claude' && e.parkCause === 'turnEnd' ? { parkCause: 'turnEnd' as const } : {}),
    ...(isClaude && typeof e.kind === 'string' ? { kind: e.kind } : {}),
    ...(continues === undefined ? {} : { continues }),
    ...(isClaude && e.brokerParked === true ? { brokerParked: true as const } : {}),
    ...(pendingRefusal === undefined ? {} : { pendingRefusal }),
    ...(accountSeq === undefined ? {} : { accountSeq }),
    ...(accountRows === undefined ? {} : { accountRows }),
    ...(isClaude && e.backgroundJobs === true ? { backgroundJobs: true as const } : {}),
    ...(isClaude && e.awaitingWake === true ? { awaitingWake: true as const } : {}),
    // A5a Task 8, fix round 1 (T8-7): a Claude record written before these fields existed has the
    // mode `bypassPermissions` until its next start names one (the plan). (T8-1): every restored
    // Claude record is unverified until the broker answers a mode request or a start.
    ...(isClaude ? { workerMode: e.workerMode === 'auto' ? ('auto' as const) : ('bypassPermissions' as const), modeUnverified: true as const } : {}),
    // Fix round 3 (T8-20): the mode the last spawn named; for a record written before the field, the carried `workerMode`.
    ...(isClaude ? { spawnMode: e.spawnMode === 'auto' || e.spawnMode === 'bypassPermissions' ? e.spawnMode : e.workerMode === 'auto' ? ('auto' as const) : ('bypassPermissions' as const) } : {}),
    ...(isClaude && e.sawNotBypass === true ? { sawNotBypass: true } : {}),
    ...(isClaude && e.downOwed === true ? { downOwed: true } : {}),
    ...(isClaude && e.upUnsure === true ? { upUnsure: true } : {}),
    ...(time(e.spawnedAtMs) === undefined ? {} : { spawnedAtMs: time(e.spawnedAtMs) }),
    ...(time(e.endedAtMs) === undefined ? {} : { endedAtMs: time(e.endedAtMs) }),
    ...(e.endState === 'done' || e.endState === 'failed' || e.endState === 'stopped' ? { endState: e.endState } : {}),
    ...(e.isMoved === true ? { isMoved: true as const } : {}),
    ...(str(e.runModel) === undefined ? {} : { runModel: str(e.runModel) }),
    ...(str(e.runEffort) === undefined ? {} : { runEffort: str(e.runEffort) }),
    ...(factsOf(e.tokenFacts) === undefined ? {} : { tokenFacts: factsOf(e.tokenFacts) }),
    transcript: tr,
    approvals: [],
    finalEmitted: e.finalEmitted === true,
    final: f !== undefined && typeof f.text === 'string' ? { text: f.text, usage: usageOf(f.usage), ...(f.end === 'ended' || f.end === 'unknown' ? { end: f.end } : {}) } : undefined,
    handback: hb,
    lastReport: str(e.lastReport),
    handbackTries: Number.isSafeInteger(e.handbackTries) ? (e.handbackTries as number) : undefined,
    lastStop: stop,
    handbackCallId: str(e.handbackCallId),
    turnSettings: obj(e.turnSettings) as TurnSettings | undefined,
    turnParentMode: str(e.turnParentMode),
    isAutoSwitched: e.isAutoSwitched === true,
    pending: pendingOf(e.pending),
    brokerRestarted: false,
    isEnded: false,
    needsEvictingPoll: false,
    isCarried: true,
  }
  return a
}

/**
 * A carried Workflow run, read as `roster.ts` `workflowOf` reads a spawn's: a string `runId` and a
 * number `agentIndex`, else undefined (claude-pool step 5, Task 2). Any other carried value is dropped.
 */
function workflowRefOf(x: unknown): WorkflowRef | undefined {
  const w = obj(x)
  return w !== undefined && typeof w.runId === 'string' && typeof w.agentIndex === 'number' ? { runId: w.runId, agentIndex: w.agentIndex } : undefined
}

/** A pending turn as it is carried: without its spawn period, which is this instance's alone (A5a Task 8, fix round 4). */
function carriedPending(p: PendingTurn): Omit<PendingTurn, 'period'> {
  const { period: _period, ...carried } = p
  return carried
}

/** A carried pending turn (a resume's prompt, mode and settings), or undefined when it is not of that shape. */
function pendingOf(x: unknown): PendingTurn | undefined {
  const p = obj(x)
  if (p === undefined || typeof p.prompt !== 'string' || typeof p.mode !== 'string' || typeof p.toolUseId !== 'string' || typeof p.isResume !== 'boolean') return undefined
  return { prompt: p.prompt, mode: p.mode, ...(typeof p.parentMode === 'string' ? { parentMode: p.parentMode } : {}), toolUseId: p.toolUseId, isResume: p.isResume, ...(obj(p.settings) === undefined ? {} : { settings: p.settings as TurnSettings }) }
}

/** A carried final's usage, only in the final stop's own shape; anything else is no usage. */
function usageOf(u: unknown): NonNullable<RosterAgent['final']>['usage'] {
  const r = obj(u)
  if (r === undefined) return null
  const keys = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens'] as const
  if (!keys.every((k) => Number.isSafeInteger(r[k]) && (r[k] as number) >= 0)) return null
  return { input_tokens: r.input_tokens as number, cache_read_input_tokens: r.cache_read_input_tokens as number, cache_creation_input_tokens: r.cache_creation_input_tokens as number, output_tokens: r.output_tokens as number, model: typeof r.model === 'string' ? r.model : '' }
}

/** Whether a newer instance owns the record: this one writes nothing more and ends nothing. */
export function isSuperseded(): boolean {
  return w.superseded
}

/** Unit rows only: a fresh module instance's record state. */
export function resetReloadForTests(): void {
  resetPairForTests()
  w = newWriter(OWNER_TAG, LOADED_AT)
  adoption = { why: undefined, state: 'none' }
  adopting = undefined
  settleGate = undefined
  setAdoptionGate(undefined)
}

/** This instance read a `session.end` (any reason; M2c Task 7a): the store cleared after it is this instance's to write. */
export function noteClearSeen(): void {
  w.clearSeen = true
}

/** The record as this instance would write it now; undefined while it has no ready broker session. */
async function recordNow($: Pick<EngineInterface, 'session'>): Promise<SessionRecord | undefined> {
  const link = currentLink()
  const hash = currentNonceHash()
  if (link === undefined || hash === undefined) return undefined
  let sid: string | undefined
  try {
    sid = str(await $.session.id())
  } catch {
    sid = undefined
  }
  if (sid === undefined || sid === '') return undefined
  // The hand-over names it after the REPL's unmount, when it can no longer be read (owner decision 39).
  noteSessionId(sid)
  const carried = [...agents.values()].map(carryOf).filter((x): x is AgentCarry => x !== undefined)
  const base = { owner: w.tag, gen: w.gen, socket: link.socket, brokerSession: hash, nonce: link.nonce, claudeSessionId: sid, agents: carried }
  const p = currentPair()
  if (p === undefined) return { v: 1, ...base }
  const told = toldLines()
  return { v: 2, ...base, brokerPath: p.path, pluginRoot: p.root, protocol: p.protocol, updateTold: updateTold(), ...(told.length === 0 ? {} : { told }) }
}

/** The lines both records say were told (Install, C3): a write keeps the ones another instance noted. */
function toldOf(cur: unknown, next: SessionRecord): SessionRecord {
  const old = obj(cur)?.told
  if (next.v !== 2 || !Array.isArray(old)) return next
  const told = [...new Set([...old.filter((x): x is string => typeof x === 'string'), ...(next.told ?? [])])]
  return told.length === 0 ? next : { ...next, told }
}

/**
 * A reloaded instance that refused the record and told a line (`PROTOCOL_LINE`, `FILES_LINE`) notes
 * it in the record it read, at the version it read, nothing else changed (its writer and place stay):
 * a later reload reads it and tells the line no more (Install, C3). Never throws.
 */
async function noteToldInRecord($: Pick<EngineInterface, 'state'>, rec: SessionRecord, version: number): Promise<void> {
  try {
    const told = [...new Set([...(rec.told ?? []), ...toldLines()])]
    await $.state.set(RECORD, { ...rec, told }, { ifVersion: version })
  } catch {
    // Not noted: a later reload tells the line once more.
  }
}

/** Whether a stored record names an instance newer than `me` (its load time, then its tag). */
function isNewerThan(me: RecordWriter, rec: unknown): boolean {
  const r = obj(rec)
  if (r === undefined) return false
  const tag = str(r.owner) ?? ''
  if (tag === me.tag) return false
  const gen = typeof r.gen === 'number' && Number.isFinite(r.gen) ? r.gen : 0
  return gen > me.gen || (gen === me.gen && tag > me.tag)
}

/**
 * Whether this instance may act as the broker session's owner now, read afresh from the record (never
 * throws; a read that fails counts as owning: nothing else could tell). Only a record whose writer is
 * newer supersedes it (M2c Task 7a remediation, R1). A cleared record with no `session.end` of this
 * instance's own before it, or a read older than this instance's own last write that shows another
 * writer's record (the engine reads one moment per dispatch), decides nothing: the action is deferred
 * (false, with a `deferred` line) and the instance is not superseded; a later read, in a later
 * dispatch, decides. A read older than this instance's own last write that shows this instance's own
 * record owns (M2c Task 7b, the Task 7a review's I1): an approval card's drain is one dispatch for as
 * long as the card is open, so its moment falls behind the instance's own later writes (the heartbeat,
 * another agent's step), and nothing in that moment says another instance owns the record; a newer
 * instance's write is read by this instance's other dispatches, which supersede it (`me.superseded`).
 */
export async function stillOwns($: Pick<EngineInterface, 'state' | 'fs'>, site: string): Promise<boolean> {
  const me = w
  if (me.superseded) return false
  let cur: { value: unknown; version: number }
  try {
    cur = await $.state.get(RECORD)
  } catch {
    return true
  }
  const o = ownership(me, cur, 'act')
  if (o.kind === 'owns') return true
  if (o.kind === 'newer') await supersede($, me, site, o.why)
  else await writeLine($, eventLog, { t: 'reloadRecord', site, outcome: 'deferred', why: o.why })
  return false
}

type Ownership = { kind: 'owns' } | { kind: 'newer'; why: string } | { kind: 'defer'; why: string }

/**
 * What a read of the record says of `me`'s ownership (M2c Task 7a remediation, R1). Only a newer
 * writer supersedes: a moment that shows one is never wrong, since an older instance never writes over
 * a newer one's record. A cleared read after this instance wrote, with no `session.end` of its own
 * before it, is either a clear another instance read (Task 5d's R1: that newer instance writes the
 * record again within 2 s, and this one is superseded at its next read) or a moment taken before this
 * instance's own write (row 218): it defers. So does a read below this instance's last written
 * version, unless a `session.end` of its own came first (the store cleared after it may count its
 * versions from 0 again): for a write, whatever it holds (a stale moment's record already holds this
 * instance's later write, which must not be written over); for an action (`stillOwns`), only when it
 * shows another writer's record, since a stale moment of this instance's own record says nothing of
 * another owner (M2c Task 7b, the Task 7a review's I1: the drain of an open card).
 */
function ownership(me: RecordWriter, cur: { value: unknown; version: number }, use: 'write' | 'act'): Ownership {
  const isCleared = cur.value === undefined || cur.value === null
  if (!isCleared && isNewerThan(me, cur.value)) return { kind: 'newer', why: 'a newer instance owns the record' }
  if (isCleared && me.hasWritten && !me.clearSeen) return { kind: 'defer', why: 'the record reads cleared after this instance wrote it, with no session end of its own before: deferred to a later read' }
  const isStale = !me.clearSeen && typeof cur.version === 'number' && cur.version < me.lastVersion
  if (isStale && (use === 'write' || !isOwnRecord(me, cur.value))) return { kind: 'defer', why: "the read is older than this instance's own last write: deferred to a later read" }
  return { kind: 'owns' }
}

/** Whether a stored record was written by `me` (its tag). */
function isOwnRecord(me: RecordWriter, rec: unknown): boolean {
  return str(obj(rec)?.owner) === me.tag
}

async function supersede($: Pick<EngineInterface, 'state' | 'fs'>, me: RecordWriter, site: string, why: string): Promise<void> {
  if (me.superseded) return
  me.superseded = true
  await writeLine($, eventLog, { t: 'reloadRecord', site, outcome: 'superseded', why })
}

/**
 * Writes the record (serialised; never throws). `site` names where, for the lines. Ownership follows
 * the instance order (the Task 5d remediation, R1): each write first reads the record, and an instance
 * older than the record's writer never writes it and is superseded. A cleared read with no session end
 * of this instance's own before it, and a read older than this instance's own last write, write
 * nothing and supersede nothing (`ownership`; M2c Task 7a remediation, R1). A write is made at the
 * version just read (`ifVersion`), so nothing written meanwhile is lost. A superseded instance writes
 * only its late note (`lateAgents`).
 */
export function persist($: Pick<EngineInterface, 'session' | 'state' | 'fs'>, site: string): Promise<PersistOutcome> {
  const me = w
  const next = me.chain.then(() => writeRecord($, me, site)).catch((): PersistOutcome => 'failed')
  me.chain = next
  return next
}

/** What a `persist` did: wrote the record, deferred it (`ownership`), found this instance superseded, had nothing to write, missed three times, or failed. */
export type PersistOutcome = 'written' | 'deferred' | 'superseded' | 'nothing' | 'missed' | 'failed'

async function writeRecord($: Pick<EngineInterface, 'session' | 'state' | 'fs'>, me: RecordWriter, site: string): Promise<PersistOutcome> {
  if (me.superseded) {
    await noteLate($, me)
    return 'superseded'
  }
  const value = await recordNow($)
  if (value === undefined) return 'nothing'
  for (let tries = 0; tries < 3; tries++) {
    const cur = await $.state.get(RECORD)
    const o = ownership(me, cur, 'write')
    if (o.kind === 'newer') {
      await supersede($, me, site, o.why)
      await noteLate($, me)
      return 'superseded'
    }
    if (o.kind === 'defer') {
      // Nothing written and nothing decided (R1): a stale moment's record already holds this
      // instance's later write, and a clear another instance read is written again by that instance.
      await writeLine($, eventLog, { t: 'reloadRecord', site, outcome: 'deferred', why: o.why })
      return 'deferred'
    }
    const isCleared = cur.value === undefined || cur.value === null
    const r = await $.state.set(RECORD, toldOf(cur.value, value), { ifVersion: cur.version })
    if (!r.isSet) continue
    me.hasWritten = true
    if (typeof r.version === 'number') me.lastVersion = r.version
    if (isCleared && me.clearSeen) {
      // The store was cleared under this instance after a `session.end` it read (a `/clear` clears
      // the mod's `$.state` on 2.1.322 and 2.1.323: row 207; so does a `/resume`: row 210): the
      // instance mark goes back too, so a later reload still reads as one (`register.tsx`'s
      // discriminator), and the record is written again.
      me.clearSeen = false
      await $.state.set(INSTANCE, { tag: me.tag, startedAt: Date.now() })
      await writeLine($, eventLog, { t: 'reloadRecord', site, outcome: 'rewritten' })
    }
    return 'written'
  }
  await writeLine($, eventLog, { t: 'reloadRecord', site, outcome: 'missed' })
  return 'missed'
}

/**
 * What a superseded instance still writes (the Task 5d remediation, R3): a note, in its own key, of
 * each live agent the newer instance's record does not carry as this one has it: a Codex agent whose
 * create landed here after the reload (the newer instance never learned its broker id), or a turn
 * spawned here and not yet started (a resume's prompt). The newer instance takes it (`takeLate`). The
 * note never holds the nonce. Never throws.
 */
async function noteLate($: Pick<EngineInterface, 'state' | 'fs'>, me: RecordWriter): Promise<void> {
  try {
    const cur = obj((await $.state.get(RECORD)).value)
    const named = new Set((Array.isArray(cur?.agents) ? cur.agents : []).map((x) => str(obj(x)?.agentId)))
    const fresh: AgentCarry[] = []
    for (const a of agents.values()) {
      const c = carryOf(a)
      if (c === undefined || (named.has(c.agentId) && c.pending === undefined)) continue
      const key = `${c.brokerId} ${c.pending?.toolUseId ?? ''}`
      if (me.noted.get(c.agentId) === key) continue
      me.noted.set(c.agentId, key)
      fresh.push(c)
    }
    if (fresh.length === 0) return
    for (let tries = 0; tries < 3; tries++) {
      const got = await $.state.get(LATE)
      const kept = (Array.isArray(obj(got.value)?.entries) ? (obj(got.value)!.entries as unknown[]) : []).filter((x) => !fresh.some((f) => f.agentId === str(obj(x)?.agentId)))
      const r = await $.state.set(LATE, { entries: [...kept, ...fresh.map((c) => ({ ...c, fromGen: me.gen, fromTag: me.tag }))] } as never, { ifVersion: got.version })
      if (r.isSet) {
        await writeLine($, eventLog, { t: 'reloadRecord', site: 'late', outcome: 'noted', agents: fresh.map((c) => c.agentId) })
        return
      }
    }
  } catch {
    // Nothing noted: the newer instance answers that agent's next step with the reload line.
  }
}

/**
 * The newer instance's read of what an older instance noted after the reload (the Task 5d
 * remediation, R3): the entry for `agentId` (or, with none named, every entry for an agent this
 * instance does not hold), from an instance older than this one, verified as this session's own by an
 * authenticated owner read of its broker id (`GET /agents/{id}` with the carried nonce) before it is
 * taken. A taken agent is followed as a carried one; an entry for an agent already held gives it the
 * pending turn it lacks. Only an instance that adopted the session takes anything. Never throws.
 */
export async function takeLate($: EngineInterface, agentId?: string): Promise<RosterAgent | undefined> {
  if (adoption.state !== 'adopted' || w.superseded) return undefined
  const link = currentLink()
  if (link === undefined) return undefined
  let taken: RosterAgent | undefined
  try {
    const got = await $.state.get(LATE)
    const entries = Array.isArray(obj(got.value)?.entries) ? (obj(got.value)!.entries as unknown[]) : []
    const used: string[] = []
    for (const x of entries) {
      const e = obj(x)
      const id = str(e?.agentId)
      if (e === undefined || id === undefined || (agentId !== undefined && id !== agentId)) continue
      const gen = typeof e.fromGen === 'number' ? e.fromGen : 0
      if (gen > w.gen || (gen === w.gen && (str(e.fromTag) ?? '') >= w.tag)) continue
      const held = agents.get(id)
      const late = restoreCarry(x)
      if (late === undefined) continue
      if (held !== undefined && held.isForeign !== true) {
        // Held here already: only the turn the older instance spawned and this one never saw.
        if (held.pending === undefined && late.pending !== undefined && held.brokerId === late.brokerId) {
          held.pending = late.pending
          used.push(id)
          await writeLine($, eventLog, { t: 'reloadLate', agentId: id, outcome: 'pending' })
        }
        continue
      }
      const s = await call<AgentState>($, link, 'GET', `/agents/${late.brokerId}`)
      await logCall($, late, 'GetAgent', s, { why: 'reload late', ...(s.kind === 'ok' ? { state: s.body.status } : {}) })
      if (s.kind !== 'ok' || mismatch(SHAPES.AgentState, s.body) !== undefined) continue
      if (held?.pending !== undefined && late.pending === undefined) late.pending = held.pending
      phaseOf(late, s.body)
      agents.set(id, late)
      used.push(id)
      if (id === agentId) taken = late
      await writeLine($, eventLog, { t: 'reloadLate', agentId: id, outcome: 'taken', state: s.body.status })
    }
    if (used.length > 0) {
      const left = entries.filter((x) => !used.includes(str(obj(x)?.agentId) ?? ''))
      await $.state.set(LATE, { entries: left } as never, { ifVersion: got.version })
      await persist($, 'late')
    }
  } catch {
    // Not taken: that agent's next step gets the reload line.
  }
  return taken
}

// ---------------------------------------------------------------------------------------------
// The adoption at `session.start`.

/** How the reloaded instance's adoption went: none tried, adopted, or refused with the reason. */
type Adoption = { state: 'none' | 'adopted' | 'refused'; why: string | undefined }
let adoption: Adoption = { state: 'none', why: undefined }
/**
 * Pending from the start of this instance's `session.start` until it adopts or decides not to (the
 * Task 5d remediation, R2): a step, a resume or a new spawn's link that comes meanwhile waits for it.
 */
let adopting: Promise<void> | undefined
let settleGate: (() => void) | undefined

/**
 * Marks the adoption pending (the start of `session.start`, before anything it awaits): a step or a
 * spawn that reaches this instance before `carryAtStart` decides waits for it, and `runEnsure` mints
 * no session meanwhile (`link.ts`). Idempotent while pending.
 */
export function beginAdoption(): void {
  if (settleGate !== undefined) return
  adopting = new Promise<void>((resolve) => {
    settleGate = resolve
  })
  setAdoptionGate(adopting)
}

/** The adoption is decided (or `session.start` ended before it could be): nothing waits any more. */
export function settleAdoption(): void {
  const settle = settleGate
  settleGate = undefined
  adopting = undefined
  setAdoptionGate(undefined)
  settle?.()
}

/** Records that this instance's `session.start` will not adopt (a first instance, core swap off). */
export function skipAdoption(why: string | undefined): void {
  adoption = { state: 'none', why }
  settleAdoption()
}

/** Whether this instance adopted a reloaded broker session. */
export function isAdopted(): boolean {
  return adoption.state === 'adopted'
}

/**
 * Waits (at most `ms`) for an adoption this instance's `session.start` is running, so a step or a
 * spawn that reaches the new instance meanwhile finds the agents it carries. With none running it
 * returns at once. Never throws.
 */
export async function awaitAdoption($: Pick<EngineInterface, 'clock'>, ms = ADOPTION_WAIT_MS): Promise<void> {
  const running = adopting
  if (running === undefined) return
  let timer: { cancel(): void } | undefined
  try {
    await Promise.race([running.then(() => undefined), new Promise<void>((resolve) => (timer = $.clock.after(ms, () => resolve())))])
  } catch {
    // No timer: the agents stay as they are.
  } finally {
    timer?.cancel()
  }
}

/** How long a step or a spawn waits for the adoption. */
export const ADOPTION_WAIT_MS = 5_000

/** Why a record is not of the carried shape, or undefined when it is. */
export async function recordShapeError(v: unknown): Promise<string | undefined> {
  const r = obj(v)
  if (r === undefined) return 'not an object'
  if (r.v !== 1 && r.v !== 2) return 'an unknown version'
  if (r.v === 2) {
    if (typeof r.brokerPath !== 'string' || !r.brokerPath.startsWith('/')) return 'no usable broker path'
    if (typeof r.pluginRoot !== 'string' || r.pluginRoot === '') return 'no plugin root'
    if (!Number.isSafeInteger(r.protocol)) return 'no protocol number'
  }
  if (typeof r.owner !== 'string') return 'no writer tag'
  if (typeof r.socket !== 'string' || !r.socket.startsWith('/') || r.socket.length > 100) return 'no usable socket'
  if (typeof r.brokerSession !== 'string' || !HEX64.test(r.brokerSession)) return 'no broker session id'
  if (typeof r.nonce !== 'string' || !HEX64.test(r.nonce)) return 'no nonce of the expected form'
  if (typeof r.claudeSessionId !== 'string' || r.claudeSessionId === '') return 'no Claude session id'
  if (!Array.isArray(r.agents)) return 'no agent list'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(r.nonce))
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  if (hash !== r.brokerSession) return 'a nonce that does not hash to its broker session id'
  return undefined
}

/**
 * The line a reloaded instance's answer carries when it could not carry the session (replaces Task
 * 5's RELOAD_LINE), in the agent's words (claude-pool step 5, Task 3, B1).
 */
export function reloadLineOf(why: string, w: Words): string {
  return `The Subagent Roster mod was reloaded in this process and did not carry its broker session across the reload (${why}), so this process has no record of this agent's ${w.agent} and this answer is the one a reload gives without the carried session.`
}
/** A Codex agent's reload line, kept under its name for the existing rows; the mod uses `reloadLineOf`. */
export function reloadLine(why: string): string {
  return reloadLineOf(why, CODEX_WORDS)
}

/** The reason this instance could not carry a Codex agent it has no record of, for `reloadLine`. */
export function reloadWhy(): string {
  if (adoption.state === 'adopted') return "the carried session's record does not name this agent"
  if (adoption.why !== undefined) return adoption.why
  return "this mod instance found no earlier instance of the mod to carry the session from at its session start"
}

/** The transcript line of an agent whose running turn the reloaded instance follows, in its words (claude-pool step 5, Task 3, B8). */
export function adoptedLine(w: Words): string {
  return `The Subagent Roster mod was reloaded in this process; it carried its broker session across the reload and follows this ${w.agent} from here.`
}
/** A Codex agent's line, kept under its name for the existing rows; the mod uses `adoptedLine`. */
export const ADOPTED_LINE = adoptedLine(CODEX_WORDS)

/**
 * What `session.start` does about the record (owner decision 38), once the gate is read and before
 * `ensure`: an instance whose discriminator reads `reloaded` adopts the session its record names,
 * where the reload carry can act; any other instance never reads the record (a continuation's new
 * process has an empty `$.state`, row 192, and a first instance has nothing to carry). Never throws.
 */
export async function carryAtStart($: EngineInterface, options: Options = {}): Promise<void> {
  beginAdoption()
  if (!isReloadedInstance()) return skipAdoption(undefined)
  if (!canAct('reloadCarry')) {
    skipAdoption('the reload carry is off on this Claude Code version')
    await writeLine($, eventLog, { t: 'reloadCarry', outcome: 'refused', kind: 'capability', why: adoption.why })
    return
  }
  await adoptSession($, options)
}

type Options = Readonly<Record<string, unknown>>

/**
 * The reloaded instance's adoption (owner decision 38), called by `session.start` once the gate is
 * read, before `ensure`: reads and verifies the record, adopts the link, and rebuilds the agents.
 * Answers whether it adopted; on any failure the reason is kept for `reloadLine` and today's path
 * follows. Never throws.
 */
export async function adoptSession($: EngineInterface, options: Options = {}): Promise<boolean> {
  beginAdoption()
  try {
    return await tryAdopt($, options)
  } catch (x) {
    adoption = { state: 'refused', why: `the adoption failed: ${clipped(x)}` }
    await writeLine($, eventLog, { t: 'reloadCarry', outcome: 'refused', kind: 'thrown', why: adoption.why })
    return false
  } finally {
    setCarrying([])
    settleAdoption()
  }
}

async function tryAdopt($: EngineInterface, options: Options): Promise<boolean> {
  const refuse = async (why: string, kind: string) => {
    adoption = { state: 'refused', why }
    await writeLine($, eventLog, { t: 'reloadCarry', outcome: 'refused', kind, why })
    return false
  }
  let value: unknown
  let version = 0
  try {
    const got = await $.state.get(RECORD)
    value = got.value
    version = got.version
  } catch (x) {
    return refuse(`its broker-session record could not be read: ${clipped(x)}`, 'unreadable')
  }
  if (value === undefined || value === null) return refuse('no broker-session record was found', 'none')
  const wrong = await recordShapeError(value)
  if (wrong !== undefined) return refuse(`its broker-session record is not of the expected shape (${wrong})`, 'shape')
  const rec = value as SessionRecord
  let sid: string | undefined
  try {
    sid = str(await $.session.id())
  } catch {
    sid = undefined
  }
  if (sid === undefined || sid !== rec.claudeSessionId) return refuse('its broker-session record was written under another Claude Code session id', 'session')
  // A record a newer instance wrote (two reloads close together): this instance is the older one, and
  // the newer one carries the session (the Task 5d remediation, R1).
  if (isNewerThan(w, rec)) {
    await supersede($, w, 'session.start', 'a newer instance owns the record')
    return refuse('a newer instance of the mod carries the session', 'newer')
  }
  // Install, C3 (`pair.ts`): a record of shape 2 names the pair the session started with. A mod of
  // another protocol number cannot speak to that broker: it sends nothing to it, starts no other,
  // and says once that a restart is needed. With the same number, the session stays on that broker.
  // The lines the session was already told are told no more (the record carries them).
  noteTold(rec.told)
  if (rec.v === 2) {
    if (rec.protocol !== PROTOCOL_VERSION) {
      await blockSession($, PROTOCOL_LINE)
      await noteToldInRecord($, rec, version)
      return refuse(`its broker speaks protocol ${rec.protocol} and this mod speaks ${PROTOCOL_VERSION}`, 'protocol')
    }
    // Only a broker this plugin's folder can give (its shipped broker, its development build) or the
    // option names is ever started from the record.
    if (!isPairPath(rec.brokerPath!, rec.pluginRoot!, options.brokerPath)) return refuse('its broker-session record names a broker this plugin does not ship', 'path')
    setPair({ path: rec.brokerPath!, root: rec.pluginRoot!, protocol: rec.protocol! })
    if (rec.updateTold === true) noteUpdateTold()
    // The update notice: this instance runs from another version folder than the session started with.
    if (rec.pluginRoot !== $.plugin.root) await tellUpdate($)
  }
  let link: BrokerLink = { socket: rec.socket, nonce: rec.nonce }
  // The broker answers an authenticated call with the record's nonce (the heartbeat's read): a
  // carried agent's state, or, with none, an id no agent has (404 for a known session, 401 for none).
  const carried = rec.agents.map(restoreCarry).filter((x): x is RosterAgent => x !== undefined)
  // A broker an `ensure` starts from here on keeps each carried Claude agent detached: the start
  // marks them for a claim too (`ensure.ts` `ensure`; `agent.ts` `markClaudeRestarted`).
  setCarrying(carried)
  const probeId = carried[0]?.brokerId ?? '0'.repeat(32)
  let r = await call<AgentState>($, link, 'GET', `/agents/${probeId}`)
  await logCall($, carried[0], 'Heartbeat', r, { why: 'reload carry', ...(r.kind === 'ok' ? { state: r.body.status } : {}) })
  // Install, C3: the record's broker is down (it may have ended idle). It is started again from the
  // record's path, with the record's session, before the record is verified; a broker file an update
  // removed starts no new agent in this session.
  if (rec.v === 2 && isUnreached(r)) {
    // The record's shipped broker: its links are checked before this start (`pair.ts` `checkShipped`).
    // The reason is fixed and names no path.
    const recPair = { path: rec.brokerPath!, root: rec.pluginRoot!, protocol: rec.protocol! }
    const linked = isShipped(recPair) ? await checkShipped($, rec.brokerPath!, rec.pluginRoot!) : undefined
    if (linked !== undefined) return refuse(linked, 'link')
    const again = await ensure($, rec.brokerPath!, rec.brokerSession)
    if (again.state !== 'ready') {
      if (isShipped(recPair) && (await isGone($, rec.brokerPath!))) {
        await blockSession($, FILES_LINE)
        await noteToldInRecord($, rec, version)
        return refuse("its broker's files were removed by an update", 'files')
      }
      // The reason is fixed: it reaches a final the model reads. `ensure`'s own reason, which may
      // name a path under the person's home, goes to the event log only.
      await writeLine($, eventLog, { t: 'reloadCarry', outcome: 'start failed', detail: again.state === 'failed' ? again.reason : again.state })
      return refuse('the broker could not be started again from its path', 'down')
    }
    link = { socket: again.socket, nonce: rec.nonce }
    r = await call<AgentState>($, link, 'GET', `/agents/${probeId}`)
    await logCall($, carried[0], 'Heartbeat', r, { why: 'reload carry, started again', ...(r.kind === 'ok' ? { state: r.body.status } : {}) })
  }
  if (r.kind === 'unauthorized') return refuse('the broker refused its nonce', 'refused')
  if (r.kind === 'down') return refuse('the broker could not be reached on its socket', 'down')
  if (r.kind === 'http' && r.status !== 404 && r.status !== 403) return refuse(`the broker did not answer its check (${r.status})`, 'check')
  adoptSessionLink(link, rec.brokerSession)
  // Each carried agent, its phase from the broker.
  let parked = 0
  let running = 0
  let ended = 0
  for (const a of carried) {
    // A stub a resume or a step left before the adoption decided (a reload's answer, or a resume taken
    // before the instance record was read) gives way to the carried agent, which takes its pending
    // turn (the Task 5d remediation, R2); any other agent this instance holds is kept.
    const stub = agents.get(a.agentId)
    if (stub !== undefined && stub.isReloadForeign !== true && stub.isStartUnreadForeign !== true) continue
    if (stub?.pending !== undefined) a.pending = stub.pending
    if (stub?.held !== undefined && stub.held.length > 0) a.held = [...(a.held ?? []), ...stub.held]
    const s = a === carried[0] ? r : await call<AgentState>($, link, 'GET', `/agents/${a.brokerId}`)
    if (a !== carried[0]) await logCall($, a, 'GetAgent', s, { why: 'reload carry', ...(s.kind === 'ok' ? { state: s.body.status } : {}) })
    if (s.kind === 'ok' && mismatch(SHAPES.AgentState, s.body) === undefined) {
      const phase = phaseOf(a, s.body)
      // The line under its Agent row ends too (desktop plan, Task K1): the broker's end, mapped once.
      if (phase === 'ended') {
        ended++
        brokerEnd($, a, s.body.endStatus)
      } else if (phase === 'parked') parked++
      else if (phase === 'running') running++
    } else if (s.kind === 'http' && s.status === 404) {
      recordNoRecord(a, s)
      brokerEnd($, a)
      ended++
    } else {
      // Unread: followed as carried; its first carrier call reads it again.
      a.reloadRefresh = true
    }
    // A start's mark (`setCarrying` above) means nothing for an agent the broker reads ended or handed over.
    if (a.isEnded || a.isHandedOver === true) a.needsClaim = undefined
    agents.set(a.agentId, a)
    if (stub !== undefined) await writeLine($, eventLog, { t: 'reloadCarry', agentId: a.agentId, outcome: 'stub replaced', pending: a.pending !== undefined })
  }
  let listed: number | null = null
  try {
    const l: unknown = await $.agent.list()
    if (Array.isArray(l)) listed = carried.filter((a) => l.some((x) => (x as { id?: unknown }).id === a.agentId)).length
  } catch {
    listed = null
  }
  adoption = { state: 'adopted', why: undefined }
  // "The wake as native": a reload parks every kept agent; no watcher restarts.
  for (const a of carried) {
    if (a.awaitingWake !== true || agents.get(a.agentId) !== a) continue
    a.awaitingWake = undefined
    if (a.isEnded || a.isParked === true) continue
    a.parkCause = 'turnEnd'
    void parkAgent($, options, a).then((o) => writeLine($, eventLog, { t: 'keptParked', agentId: a.agentId, outcome: o.text }))
  }
  // The carried session's lease is this instance's to keep now (the first try on 2.1.323 read two idle
  // carried agents `lease-expired` without it): the heartbeat, while a live agent remains.
  if ([...agents.values()].some((x) => x.brokerId !== undefined && !x.isEnded && x.isHandedOver !== true)) startHeartbeat($, options)
  await writeLine($, eventLog, { t: 'reloadCarry', outcome: 'adopted', agents: carried.length, running, parked, ended, listed })
  return true
}

/**
 * Whether a record's broker path is one this plugin can give (Install, C3): the shipped broker or the
 * development build of the record's plugin root (absolute, with no `.` or `..` part), or the option.
 */
function isPairPath(path: string, root: string, configured: unknown): boolean {
  if (isConfigured(configured) && path === brokerPath(root, configured)) return true
  if (!root.startsWith('/') || root.split('/').some((x) => x === '.' || x === '..')) return false
  return path === bundledPath(root) || path === brokerPath(root, '')
}

/** A carried agent's phase from the broker's state of it, recorded on the agent. */
function phaseOf(a: RosterAgent, st: AgentState): 'ended' | 'parked' | 'running' | 'idle' | 'handed-over' {
  if (st.status === 'ended' || st.status === 'ending') {
    recordStateEnd(a, st)
    return 'ended'
  }
  if (st.status === 'parked') {
    a.isParked = true
    // A parked agent runs no Claude turn (its kill or TaskStop ended it): a model's SendMessage goes
    // to Claude Code's own admission, never held (the first live run's record predated the turn's end).
    a.finalEmitted = true
    return 'parked'
  }
  if (st.status === 'handed-over') {
    a.isHandedOver = true
    return 'handed-over'
  }
  a.reloadRefresh = true
  if (a.transcript.turnId !== undefined || (a.final !== undefined && !a.finalEmitted)) {
    a.transcript.lines.push(adoptedLine(wordsOf(a)))
    return 'running'
  }
  return 'idle'
}

/**
 * The first carrier call of a carried agent (owner decision 38): the approvals still waiting are read
 * from the broker (`GET /agents/{id}`'s `pending`), so the relay puts each to the person once. One the
 * old instance's in-flight call answered is not waiting any more and is not put again. Never throws.
 */
export async function refreshPending($: EngineInterface, a: RosterAgent, link: BrokerLink): Promise<void> {
  a.reloadRefresh = false
  try {
    const r = await call<AgentState>($, link, 'GET', `/agents/${a.brokerId}`)
    const pending = r.kind === 'ok' && Array.isArray(r.body.pending) ? r.body.pending : []
    await logCall($, a, 'GetAgent', r, { why: 'reload pending', ...(r.kind === 'ok' ? { state: r.body.status, pending: pending.length } : {}) })
    const t = a.transcript
    for (const p of pending) {
      const id = obj(p)?.approvalId
      if (typeof id !== 'string') continue
      if (t.requests.some((x) => x.approvalId === id) || a.approvals.some((q) => q.req.approvalId === id)) continue
      t.requests.push(p as Record<string, unknown>)
    }
  } catch {
    // Read again by nothing: requests the events bring are relayed as any other.
  }
}
