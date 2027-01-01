// The M2c measurement probe (`m2cProbe`, off by default; plan M2c Task 1, decision 0003 §1). It
// logs, to the event log, what decision 0003 §1 asks to be measured, and answers nothing but its
// own confirm-only calls. The engine allows one unmatched hook per event in a mod, so the probe
// adds no hook of its own where the mod already has one: the mod's own hooks call it first
// (`roster.ts`), each behind one flag read at `register`. Off (the option absent, or anything but a
// boolean `true`), none of it runs and the five `classic.*` observers are not registered, so the
// mod behaves byte for byte as without it.
//
// On, it writes `{t: 'm2cProbe', what, ...}` lines:
// - `turnComplete`: the event's fields and the `$.agent.list()` entry of that agent, every field
//   (for the main loop, the whole list, each entry's id, type, status and name). Only the list read
//   is first in the mod's `turn.complete` hook, before any broker call or deny flush; the line, and
//   an aborted turn's `session` line, are written after the mod's own `turn.complete` work, so the
//   option does not delay the deny flush or the Interrupt (Task 1 review, M3). `readAt` is when the
//   list was read.
// - `spawnStart`: every `agent.spawn` as it arrives, before the mod's own spawn hook answers (the
//   prompt as its length and first 80 characters only, the resume object); `spawn`: the same once
//   the hook has answered, with the answer. A resume also gets a `session` line. The spawn is
//   recorded before the answer is logged, and a new spawn is matched to its step 0 by its prompt
//   even while it has not answered (Task 1 review, M1): only by the prompt, only when exactly one
//   pending spawn has it, and a spawn whose hook throws is dropped (Task 1 re-review, N5).
// - `turnStart` (a subagent's `turn.start`: its text as length and first 80 characters) and
//   `step0` (the first `turn.step` of every subagent turn, every field, with whether its spawn was
//   a resume: `true`, `false`, or `null` when this instance saw no spawn, as after a continuation;
//   `matchedBy: 'prompt'` when a pending spawn was matched, and `pendingUnmatched`, how many were
//   pending when none was).
//   A step 0 whose spawn was not seen also gets a `session` line; one of an auto-mode spawn gets a
//   `toolList` line, the names `$.tool.list()` answers there.
// - `classic`: `classic.PreToolUse`, `classic.PostToolUse`, `classic.PostToolUseFailure`,
//   `classic.PermissionDenied` and `classic.PermissionRequest` for the `approve` tool, keyed by
//   `tool_use_id` (PermissionRequest carries none: its input's hash joins it), observed and never
//   answered: each hook returns `next(e)` unchanged. The tool's input is logged as a hash only;
//   every other copied field (`error`, `reason`, `tool_response`, `permission_suggestions`, …) is
//   capped at 200 characters and scrubbed with the mod's own character class (`safe.ts` `UNSAFE`),
//   every string inside an object-valued field included (Task 1 re-review, N4), while
//   `tool_use_id`, the event name and the field names are kept whole (Task 1 review, M5).
// - `session`: `$.session.id()`, and what `$.session.messages()` holds that could name a
//   continuation's new session or a failed fork: the newest ten session ids (UUIDs), `continued…`
//   words and `fork` mentions (each with up to 40 characters either side, scrubbed) in its
//   messages, with how many of each it found (Task 1 review, M4, O1).
// - `sessionEnd`: every field of `session.end`, then a `session` line.
// - The confirm-only probe (owner decision 22, decision 0003 §3): lazily, once per mod instance, at
//   the first step 0 of a Roster agent, the mod calls its own `approve` tool through `$.tool.call`
//   three times, each under a fresh unguessable nonce (16 random bytes in the call's `reason`).
//   The probe's own check answers `allow` on the first call, `deny` on the second and `ask` on the
//   third, and logs each answer and the text core gave its `tool.call` (`confirm` lines). A call is
//   the probe's only while it is in flight, only with its exact input, and only under the
//   `tool_use_id` that first carried it; any other call, one carrying a guessed nonce or a nonce
//   already spent included, gets the mod's normal handling (the relay denies it as forged) and a
//   `confirmIgnored` line. The probe is advisory: no answer of the relay ever depends on it.
//
// - Plan M2c Task 5's readings (measure first): `load`, written at this instance's first hook
//   dispatch (no hook has `$` before it): the `$.agent.list()` it reads first there, when the module
//   was loaded (`register`), whether this instance saw a `session.start` (row 185 read none at a
//   reload on 2.1.322 from an archive; Task 5's r2 read one replayed into the reloaded instance on
//   2.1.323), and what `$.state`'s `probeMark` held, the record the instance before it in this process
//   wrote; each instance then writes its own `probeMark` (its tag, load time and last event), again
//   at every `turn.complete`, `agent.spawn` and `session.end`. `sessionStart`: every field of
//   `session.start` (a continuation's new process: whether it fires, and its `source`).
//   `pluginRegister`: every `plugin.register` this instance hears (observed, never refused: each
//   returns `next(e)`), a reload's own among them if the engine raises one there.
//
// No line holds a call's input; a prompt or a turn's text appears only as its first 80 characters.
// A `classic` line's copied fields (a deny reason among them) may quote Codex's command, capped at
// 200 characters and scrubbed, and a `fork` mention carries 80 characters of the messages around
// it. That is why the option is for measuring only.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import { eventLog } from './agent'
import { writeLine } from './eventlog'
import { APPROVE, callArgs, canonical } from './relay'
import { stripUnsafe } from './safe'
import { isRosterWorker, workerMark } from './worker'

type Options = Readonly<Record<string, unknown>>

/** Whether the `m2cProbe` option is on: only a boolean `true` turns it on. */
export function isM2cProbeOn(options: Options): boolean {
  return options.m2cProbe === true
}

/** The prefix of a confirm-only call's `reason`; the nonce follows it. */
export const CONFIRM_PREFIX = 'Subagent Roster confirm-only probe'
/** The command a confirm-only call names: nothing runs it. */
export const CONFIRM_COMMAND = 'subagent-roster-confirm-probe'
/** The check's answers, one per call, in order. */
export const CONFIRM_DECISIONS = ['allow', 'deny', 'ask'] as const
/** How long one confirm-only call may take before the probe gives up on it. */
export const CONFIRM_MS = 10_000
/** How many characters of a prompt or a turn's text are logged. */
const HEAD = 80
/** How long a logged string may be. */
const CLIP = 500
/** How long a `classic` line's copied field may be (Task 1 review, M5). */
const CLASSIC_CLIP = 200
/** How many session ids, `continued…` words and `fork` mentions a `session` line keeps: the newest. */
const NEWEST = 10

type Decision = (typeof CONFIRM_DECISIONS)[number]

/** One confirm-only call while it is in flight. */
type Inflight = {
  nonce: string
  decision: Decision
  key: string
  claimedId: string | undefined
  checks: Decision[]
  core: Record<string, unknown> | undefined
}

// The `probeMark` record (plan M2c Task 5): a literal reference, as the engine's scan reads it.
const probeMark = atom({ plugin: 'subagent-roster', key: 'probeMark' } as const, null)

/** This instance's tag and load time (plan M2c Task 5), set at `register`. */
const instance: { tag: string; loadedAt: number; isFirstDone: boolean } = { tag: '', loadedAt: 0, isFirstDone: false }

/** The probe's state for this mod instance. */
const state: {
  inflight: Inflight | undefined
  spent: Set<string>
  isConfirmStarted: boolean
  spawns: Map<string, Spawn>
  /** New spawns that have not answered yet, matched to a step 0 by their prompt (M1). */
  pending: (Spawn & { prompt: unknown })[]
  /** Each subagent turn's text by turnId (from `turn.start`), to match a pending spawn. */
  turnTexts: Map<string, unknown>
} = { inflight: undefined, spent: new Set(), isConfirmStarted: false, spawns: new Map(), pending: [], turnTexts: new Map() }

type Spawn = { isResume: boolean; permissionMode: string | null; type: string }

/** 32 random hex digits. */
function nonce(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

function clip(s: string, n = CLIP): string {
  return s.length > n ? `${s.slice(0, n)}…` : s
}

function errorText(x: unknown): string {
  return clip(x instanceof Error ? x.message : String(x), 300)
}

/** A text as the probe logs it: its length and its first 80 characters. */
export function head(text: unknown): { length: number; head: string } | null {
  return typeof text === 'string' ? { length: text.length, head: text.slice(0, HEAD) } : null
}

/** A value as logged: strings clipped, anything else as JSON clipped, functions and undefined left out. */
function value(v: unknown): unknown {
  if (typeof v === 'string') return clip(v)
  if (v === null || typeof v === 'number' || typeof v === 'boolean') return v
  if (v === undefined || typeof v === 'function') return undefined
  try {
    const s = JSON.stringify(v)
    return s.length > CLIP ? { json: clip(s) } : v
  } catch {
    return { unserializable: typeof v }
  }
}

/** Every own field of an event, each as `value` logs it, except the ones named (handled by the caller). */
export function fields(e: unknown, except: readonly string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (typeof e !== 'object' || e === null) return out
  for (const [k, v] of Object.entries(e as Record<string, unknown>)) {
    if (except.includes(k)) continue
    const x = value(v)
    if (x !== undefined) out[k] = x
  }
  return out
}

/** What a tool result or answer said: its text (clipped) and its shape's keys. */
export function answerOf(r: unknown): Record<string, unknown> {
  if (typeof r !== 'object' || r === null) return { kind: r === null ? 'null' : typeof r, text: typeof r === 'string' ? clip(r) : null }
  const x = r as Record<string, unknown>
  const text = [x.deny, x.text, x.result, x.reason].find((t) => typeof t === 'string') as string | undefined
  return { keys: Object.keys(x).sort(), isError: x.isError === true, text: text === undefined ? null : clip(text) }
}

function log($: Pick<EngineInterface, 'fs'>, what: string, record: Record<string, unknown>): Promise<void> {
  return writeLine($, eventLog, { t: 'm2cProbe', what, ...record })
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const CONTINUED = /continued[A-Za-z_-]*/gi
/** A `fork` mention with up to 40 characters either side (the fork-failed notice, if the messages carry one). */
const FORK = /.{0,40}fork.{0,40}/gis

/** Adds `x` as the newest entry (an earlier sighting moves to the end). */
function newest(set: Set<string>, x: string) {
  set.delete(x)
  set.add(x)
}

/**
 * What the session says that could name a continuation's new session or a failed fork: its id, and
 * in its messages (the newest 4096 the engine returns, oldest first) the other session ids, the
 * `continued…` words and the `fork` mentions, the newest ten of each by their last sighting, with
 * how many distinct ones it found (Task 1 review, M4). Never throws.
 */
export async function sessionRecord($: EngineInterface): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  let id: string | null = null
  try {
    const x: unknown = await $.session.id()
    id = typeof x === 'string' ? x : null
    out.sessionId = id
  } catch (x) {
    out.sessionIdError = errorText(x)
  }
  try {
    const ms: unknown = await $.session.messages()
    if (!Array.isArray(ms)) {
      out.messages = answerOf(ms)
    } else {
      const ids = new Set<string>()
      const words = new Set<string>()
      const forks = new Set<string>()
      for (const m of ms) {
        let s: string
        try {
          s = JSON.stringify(m) ?? ''
        } catch {
          continue
        }
        for (const u of s.match(UUID) ?? []) if (u.toLowerCase() !== id?.toLowerCase()) newest(ids, u.toLowerCase())
        for (const w of s.match(CONTINUED) ?? []) newest(words, w)
        for (const f of s.match(FORK) ?? []) newest(forks, stripUnsafe(f))
      }
      out.messages = ms.length
      out.otherSessionIdCount = ids.size
      out.otherSessionIds = [...ids].slice(-NEWEST)
      out.continuedWordCount = words.size
      out.continuedWords = [...words].slice(-NEWEST)
      out.forkMentionCount = forks.size
      out.forkMentions = [...forks].slice(-NEWEST)
    }
  } catch (x) {
    out.messagesError = errorText(x)
  }
  return out
}

async function logSession($: EngineInterface, where: string, extra: Record<string, unknown> = {}): Promise<void> {
  await log($, 'session', { where, ...extra, ...(await sessionRecord($)) })
}

/** The agents `$.agent.list()` answers, or why it could not be read. */
async function listAgents($: EngineInterface): Promise<{ list: Record<string, unknown>[] } | { error: string }> {
  try {
    const l: unknown = await $.agent.list()
    return { list: Array.isArray(l) ? (l as Record<string, unknown>[]) : [] }
  } catch (x) {
    return { error: errorText(x) }
  }
}

/** The `turnComplete` line: the event's fields and the list entry of its agent (the main loop: every entry, briefly). */
export function turnCompleteRecord(e: Record<string, unknown>, listed: { list: Record<string, unknown>[] } | { error: string }): Record<string, unknown> {
  const agentId = typeof e.agentId === 'string' ? e.agentId : null
  const event = { ...fields(e, ['answer']), answer: head(e.answer) }
  if ('error' in listed) return { agentId, event, listError: listed.error }
  if (agentId === null) {
    return { agentId, event, list: listed.list.slice(0, 20).map((a) => ({ id: a.id ?? null, type: a.type ?? null, status: a.status ?? null, name: a.name ?? null })) }
  }
  const entry = listed.list.find((a) => a.id === agentId)
  return { agentId, event, entry: entry === undefined ? null : fields(entry) }
}

/** The `spawn` line: every field, the prompt by length and head, the resume object, and the answer. */
export function spawnRecord(e: Record<string, unknown>, answer: unknown): Record<string, unknown> {
  return { event: { ...fields(e, ['prompt']), prompt: head(e.prompt) }, resume: value(e.resume) ?? null, answer: answerOrSpawn(answer) }
}

function answerOrSpawn(r: unknown): Record<string, unknown> {
  if (typeof r !== 'object' || r === null) return answerOf(r)
  return fields(r)
}

/**
 * A copied object or array with every string inside it, keys included, stripped of `UNSAFE`
 * (Task 1 re-review, N4: `JSON.stringify` writes a control character as an escape, so a strip of the
 * serialised text misses it and a parse brings it back). Functions and undefined are left out, as
 * `JSON.stringify` leaves them; a cycle is cut.
 */
function deepStripped(v: unknown, seen: Set<object> = new Set()): unknown {
  if (typeof v === 'string') return stripUnsafe(v)
  if (typeof v !== 'object' || v === null) return v
  if (seen.has(v)) return '[cycle]'
  seen.add(v)
  try {
    if (Array.isArray(v)) return v.map((x) => (x === undefined || typeof x === 'function' ? null : deepStripped(x, seen)))
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (x === undefined || typeof x === 'function') continue
      out[stripUnsafe(k)] = deepStripped(x, seen)
    }
    return out
  } finally {
    seen.delete(v)
  }
}

/** A `classic` line's copied value: scrubbed (`UNSAFE` stripped, inside objects too) and capped at 200 characters (M5, N4). */
function scrubbed(v: unknown): unknown {
  if (typeof v === 'string') return clip(stripUnsafe(v), CLASSIC_CLIP)
  if (v === null || typeof v === 'number' || typeof v === 'boolean') return v
  if (v === undefined || typeof v === 'function') return undefined
  try {
    const clean = deepStripped(v)
    const s = JSON.stringify(clean) ?? ''
    return s.length > CLASSIC_CLIP ? { json: clip(s, CLASSIC_CLIP) } : clean
  } catch {
    return { unserializable: typeof v }
  }
}

/** Fields kept whole on a `classic` line: the call's id and the event's name (M5). */
const CLASSIC_WHOLE = new Set(['tool_use_id', 'hook_event_name', 'tool_name'])

/** Every own field of a classic event, scrubbed and capped, except the ones named; names kept whole. */
export function classicFields(e: unknown, except: readonly string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (typeof e !== 'object' || e === null) return out
  for (const [k, v] of Object.entries(e as Record<string, unknown>)) {
    if (except.includes(k)) continue
    const x = CLASSIC_WHOLE.has(k) && typeof v === 'string' ? v : scrubbed(v)
    if (x !== undefined) out[k] = x
  }
  return out
}

/** The tool_use_id of a classic event (PreToolUse's envelope, or the hook input's). */
function classicId(e: Record<string, unknown>): string | null {
  return typeof e.tool_use_id === 'string' ? e.tool_use_id : null
}

/** A classic event's input, hashed (FNV-1a, 8 hex): it may hold Codex's command. */
function inputHash(input: unknown): string {
  let h = 0x811c9dc5
  for (const b of new TextEncoder().encode(canonical(input))) {
    h ^= b
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** The `classic` line for an event on the `approve` tool. */
export function classicRecord(event: string, e: Record<string, unknown>): Record<string, unknown> {
  if (event === 'PreToolUse') {
    // The envelope: the call's own fields are its input.
    const { tool: _t, tool_use_id: _i, agentId, consent, ...input } = e
    return { event, tool_use_id: classicId(e), agentId: typeof agentId === 'string' ? agentId : null, consent: scrubbed(consent) ?? null, inputHash: inputHash(input), isConfirm: isConfirmInput(input) }
  }
  return {
    event,
    tool_use_id: classicId(e),
    ...classicFields(e, ['tool_input', 'tool_use_id', 'transcript_path']),
    inputHash: inputHash(e.tool_input),
    isConfirm: isConfirmInput(e.tool_input),
  }
}

/** Whether an input looks like a confirm-only call's (its reason starts with the prefix). */
function isConfirmInput(input: unknown): boolean {
  if (typeof input !== 'object' || input === null) return false
  const r = (input as Record<string, unknown>).reason
  return typeof r === 'string' && r.startsWith(CONFIRM_PREFIX)
}

/** The nonce a confirm-shaped input carries, if any. */
function nonceOf(input: unknown): string | undefined {
  if (!isConfirmInput(input)) return undefined
  return ((input as Record<string, unknown>).reason as string).slice(CONFIRM_PREFIX.length).trim()
}

/** A confirm-only call's input under a nonce. */
export function confirmInput(n: string): Record<string, unknown> {
  return { kind: 'command', command: CONFIRM_COMMAND, reason: `${CONFIRM_PREFIX} ${n}` }
}

/**
 * The in-flight confirm-only call this event is, or undefined: its exact input, while in flight, and
 * the `tool_use_id` that first carried it (claimed then). Anything else is not the probe's.
 */
export function claim(id: unknown, input: unknown): Inflight | undefined {
  const f = state.inflight
  if (f === undefined || typeof id !== 'string' || canonical(input) !== f.key) return undefined
  if (f.claimedId === undefined) f.claimedId = id
  return f.claimedId === id ? f : undefined
}

/** Why a confirm-shaped call is not the probe's. */
function ignoredWhy(input: unknown): string {
  const n = nonceOf(input)
  if (n !== undefined && state.spent.has(n)) return 'nonce spent'
  if (state.inflight !== undefined && n === state.inflight.nonce) return 'not the call that carried it'
  return 'nonce not in flight'
}

const LATE = Symbol('late')

async function within<T>($: Pick<EngineInterface, 'clock'>, p: Promise<T>, ms: number): Promise<T | typeof LATE> {
  let timer: { cancel: () => void } | undefined
  const late = new Promise<typeof LATE>((resolve) => {
    timer = $.clock.after(ms, () => resolve(LATE))
  })
  try {
    return await Promise.race([p, late])
  } finally {
    timer?.cancel()
  }
}

/**
 * The confirm-only probe: three calls of the mod's own `approve`, one at a time, each under a fresh
 * nonce, its check answered allow, deny and ask in turn. Logs each answer; never throws.
 */
export async function runConfirmProbe($: EngineInterface): Promise<void> {
  for (const [i, decision] of CONFIRM_DECISIONS.entries()) {
    const n = nonce()
    const input = confirmInput(n)
    const f: Inflight = { nonce: n, decision, key: canonical(input), claimedId: undefined, checks: [], core: undefined }
    state.inflight = f
    let returned: Record<string, unknown>
    try {
      const r = await within($, $.tool.call({ tool: APPROVE, ...input } as never), CONFIRM_MS)
      returned = r === LATE ? { timedOut: true, afterMs: CONFIRM_MS } : answerOf(r)
    } catch (x) {
      returned = { error: errorText(x) }
    }
    state.spent.add(n)
    if (state.inflight === f) state.inflight = undefined
    // The nonce is logged once it is spent: a replay of it is refused.
    await log($, 'confirm', { call: i + 1, decision, nonce: n, tool_use_id: f.claimedId ?? null, checkAnswered: f.checks, core: f.core ?? null, returned })
  }
}

/** The probe check's answer to a claimed call. */
function confirmCheck(f: Inflight): { decision: Decision; reason?: string } {
  f.checks.push(f.decision)
  return f.decision === 'allow' ? { decision: 'allow' } : { decision: f.decision, reason: `${CONFIRM_PREFIX}: answered ${f.decision}.` }
}

/** Logs one classic event on `approve`. Never throws. */
async function observe($: Pick<EngineInterface, 'fs'>, event: string, e: unknown): Promise<void> {
  try {
    await log($, 'classic', classicRecord(event, e as Record<string, unknown>))
  } catch {
    // Logging only.
  }
}

/**
 * A new mod instance (each `register` run with the option on): no call in flight, no nonce spent,
 * no confirm-only probe run yet, no spawn seen.
 */
export function resetM2cProbe(): void {
  instance.tag = nonce().slice(0, 16)
  instance.loadedAt = Date.now()
  instance.isFirstDone = false
  state.inflight = undefined
  state.spent = new Set()
  state.isConfirmStarted = false
  state.spawns = new Map()
  state.pending = []
  state.turnTexts = new Map()
}

/**
 * `turn.complete`, called first in the mod's own hook: only the list read, before anything else the
 * hook does. It answers what to log, which the hook calls once its own work is done (the line, and
 * for an abort the session's reads), so the probe adds nothing but the list read before the deny
 * flush and the Interrupt (Task 1 review, M3). Never throws.
 */
export async function probeTurnComplete($: EngineInterface, e: { reason?: unknown; agentId?: string }): Promise<() => Promise<void>> {
  const listed = await listAgents($)
  const readAt = Date.now()
  return async () => {
    try {
      await log($, 'turnComplete', { ...turnCompleteRecord(e as Record<string, unknown>, listed), readAt })
      if (e.reason === 'aborted') await logSession($, 'turn.complete', { agentId: e.agentId ?? null })
    } catch {
      // Logging only.
    }
  }
}

type SpawnEvent = { resume?: { agentId: string }; permissionMode?: string; subagentType: string; prompt?: unknown }

/**
 * `agent.spawn` as it arrives, before the mod's own spawn hook answers (Task 1 review, M1): a resume
 * is recorded under its agentId at once, a new spawn is kept pending under its prompt (its first
 * step may come before the spawn answers, review T1-6), and a `spawnStart` line is written. It
 * answers the pending entry, which `probeSpawn` settles. Never throws.
 */
export async function probeSpawnStart($: EngineInterface, e: SpawnEvent): Promise<object | undefined> {
  const spawn: Spawn = { isResume: e.resume !== undefined, permissionMode: e.permissionMode ?? null, type: e.subagentType }
  let pending: (Spawn & { prompt: unknown }) | undefined
  if (e.resume !== undefined) state.spawns.set(e.resume.agentId, spawn)
  else {
    pending = { ...spawn, prompt: e.prompt }
    state.pending.push(pending)
  }
  try {
    await log($, 'spawnStart', { event: { ...fields(e, ['prompt']), prompt: head(e.prompt) }, resume: value(e.resume) ?? null })
  } catch {
    // Logging only.
  }
  return pending
}

/**
 * Drops a pending spawn, whatever became of it (Task 1 re-review, N5): the mod's spawn hook calls it
 * in a `finally`, so a spawn whose hook threw leaves no entry for a later step 0. Idempotent.
 */
export function dropPending(pending: object | undefined): void {
  const at = pending === undefined ? -1 : state.pending.indexOf(pending as Spawn & { prompt: unknown })
  if (at >= 0) state.pending.splice(at, 1)
}

/** `agent.spawn`, once the mod's own hook has its answer: the spawn recorded, then its line. Never throws. */
export async function probeSpawn($: EngineInterface, e: SpawnEvent, answer: unknown, pending?: object): Promise<void> {
  dropPending(pending)
  const id = e.resume?.agentId ?? (answer as { agentId?: string } | undefined)?.agentId
  if (id !== undefined && !state.spawns.has(id)) state.spawns.set(id, { isResume: e.resume !== undefined, permissionMode: e.permissionMode ?? null, type: e.subagentType })
  try {
    await log($, 'spawn', spawnRecord(e as unknown as Record<string, unknown>, answer))
    if (e.resume !== undefined) await logSession($, 'agent.spawn', { agentId: e.resume.agentId })
  } catch {
    // Logging only.
  }
}

/** A subagent's `turn.start`: its text by length and head. Never throws. */
export async function probeTurnStart($: EngineInterface, e: { agentId?: string; turnId: string; text?: unknown }): Promise<void> {
  if (e.agentId === undefined) {
    // The main loop's turn (plan M2c Task 5): the list and the session's reads, so a notice that
    // reaches this process later (a continuation's fork that failed to spawn) shows in `forkMentions`.
    try {
      const listed = await listAgents($)
      const list = 'list' in listed ? listed.list.map((x) => ({ id: x.id ?? x.agentId ?? null, type: x.type ?? null, status: x.status ?? null })) : listed
      await logSession($, 'turn.start main', { turnId: e.turnId, text: head(e.text), list })
    } catch {
      // Logging only.
    }
    return
  }
  state.turnTexts.set(e.turnId, e.text)
  if (state.turnTexts.size > 256) state.turnTexts.delete(state.turnTexts.keys().next().value as string)
  try {
    await log($, 'turnStart', { agentId: e.agentId, turnId: e.turnId, text: head(e.text), event: fields(e, ['text']) })
  } catch {
    // Logging only.
  }
}

/**
 * The first `turn.step` of a subagent's turn, called first in the mod's own step hook: every field,
 * whether its spawn was a resume, the tool list of an auto-mode spawn, and, at the first Roster
 * agent's step 0 of this instance, the confirm-only probe. Never throws.
 */
export async function probeStep0($: EngineInterface, e: { index: number; agentId?: string; turnId: string }, rosterType: string): Promise<void> {
  if (e.index !== 0 || e.agentId === undefined) return
  try {
    let seen = state.spawns.get(e.agentId)
    let from: 'spawn' | 'pending' | null = seen === undefined ? null : 'spawn'
    let matchedBy: 'prompt' | null = null
    let pendingUnmatched = 0
    if (seen === undefined) {
      // A new spawn that has not answered yet (M1): matched only by its prompt, the turn's own text,
      // and only when exactly one pending spawn has it (Task 1 re-review, N5: "the only one
      // pending" handed an unrelated held spawn to an agent this instance never saw spawned). A
      // step 0 with no such match reads `resume: null`, with how many spawns were pending.
      const text = state.turnTexts.get(e.turnId)
      const hits = typeof text === 'string' ? state.pending.filter((x) => x.prompt === text) : []
      if (hits.length === 1) {
        const p = hits[0]!
        state.pending.splice(state.pending.indexOf(p), 1)
        seen = { isResume: p.isResume, permissionMode: p.permissionMode, type: p.type }
        state.spawns.set(e.agentId, seen)
        from = 'pending'
        matchedBy = 'prompt'
      } else {
        pendingUnmatched = state.pending.length
      }
    }
    await log($, 'step0', { agentId: e.agentId, resume: seen === undefined ? null : seen.isResume, type: seen?.type ?? null, spawnFrom: from, matchedBy, pendingUnmatched, event: fields(e) })
    if (seen === undefined) await logSession($, 'turn.step', { agentId: e.agentId })
    if (seen?.permissionMode === 'auto') {
      try {
        const tools: unknown = await $.tool.list()
        await log($, 'toolList', { agentId: e.agentId, turnId: e.turnId, names: Array.isArray(tools) ? tools.map((t) => (t as { name?: unknown }).name ?? null) : answerOf(tools) })
      } catch (x) {
        await log($, 'toolList', { agentId: e.agentId, turnId: e.turnId, error: errorText(x) })
      }
    }
    if (seen?.type === rosterType && !state.isConfirmStarted) {
      state.isConfirmStarted = true
      await runConfirmProbe($)
    }
  } catch {
    // Logging only.
  }
}

/**
 * The `approve` check, called first in the mod's own check hook: the probe's answer to its own
 * claimed call, or undefined, and the mod's check decides. A confirm-shaped call that is not the
 * probe's is logged and goes on.
 */
export async function probeApproveCheck($: EngineInterface, e: { tool_use_id?: string; input: unknown }): Promise<{ decision: Decision; reason?: string } | undefined> {
  const f = claim(e.tool_use_id, e.input)
  if (f !== undefined) return confirmCheck(f)
  if (isConfirmInput(e.input)) await log($, 'confirmIgnored', { stage: 'check', tool_use_id: e.tool_use_id ?? null, why: ignoredWhy(e.input) })
  return undefined
}

/**
 * The `approve` call, called first in the mod's own serving hook: for the probe's own claimed call,
 * core's text (`next(e)`) is recorded and the probe's answer returned; otherwise undefined, and the
 * relay serves the call. A confirm-shaped call that is not the probe's is logged and goes on.
 */
export async function probeApproveCall<E extends { tool_use_id?: string }>($: EngineInterface, e: E, next: (e: E) => Promise<unknown>): Promise<{ result: string } | undefined> {
  const args = callArgs(e as unknown as Record<string, unknown>)
  const f = claim(e.tool_use_id, args)
  if (f === undefined) {
    if (isConfirmInput(args)) await log($, 'confirmIgnored', { stage: 'call', tool_use_id: e.tool_use_id ?? null, why: ignoredWhy(args) })
    return undefined
  }
  try {
    f.core = answerOf(await next(e))
  } catch (x) {
    f.core = { error: errorText(x) }
  }
  return { result: 'probe' }
}

/** Writes this instance's `probeMark` (plan M2c Task 5). Never throws. */
export async function writeProbeMark($: EngineInterface, where: string): Promise<void> {
  try {
    await update($, probeMark, () => ({ tag: instance.tag, loadedAt: instance.loadedAt, lastAt: Date.now(), lastWhere: where }))
  } catch (x) {
    await log($, 'probeMarkError', { where, error: errorText(x) }).catch(() => undefined)
  }
}

/**
 * This instance's first hook dispatch (plan M2c Task 5): `$.agent.list()` read first, then the
 * `probeMark` an earlier instance of this process wrote, then the `load` line, then this instance's
 * own mark. Later calls do nothing. Never throws.
 */
export async function probeFirst($: EngineInterface, where: string, sawSessionStart: boolean): Promise<void> {
  if (instance.isFirstDone) return
  instance.isFirstDone = true
  const firstAt = Date.now()
  const listed = await listAgents($)
  let mark: unknown
  try {
    mark = value(await read($, probeMark)) ?? null
  } catch (x) {
    mark = { error: errorText(x) }
  }
  try {
    const list = 'list' in listed ? listed.list.map((x) => ({ id: x.id ?? x.agentId ?? null, type: x.type ?? null, status: x.status ?? null, name: x.name ?? null })) : listed
    await log($, 'load', { where, tag: instance.tag, loadedAt: instance.loadedAt, firstAt, sinceLoadMs: firstAt - instance.loadedAt, sawSessionStart, list, markRead: mark })
  } catch {
    // Logging only.
  }
  await writeProbeMark($, where)
}

/** `session.start`: every field (plan M2c Task 5). Never throws. */
export async function probeSessionStart($: EngineInterface, e: unknown): Promise<void> {
  try {
    await log($, 'sessionStart', { tag: instance.tag, event: fields(e) })
  } catch {
    // Logging only.
  }
}

/**
 * `plugin.register`, observed and never refused (plan M2c Task 5): the probe's line. Since M2c Task 7i
 * the mod hooks `plugin.register` itself (`roster.ts`, A1's records), and calls this first when the
 * option is on: the engine refuses a second unmatched hook on one event in a mod.
 */
export async function probePluginRegister($: EngineInterface, e: { name: string; tier: string; provenance: string; version?: string; root: string }): Promise<void> {
  try {
    await log($, 'pluginRegister', { tag: instance.tag, event: { name: e.name, tier: e.tier, provenance: e.provenance, version: e.version ?? null, root: e.root } })
  } catch {
    // Logging only.
  }
}

/** `session.end`: its fields and the session's reads. Never throws. */
export async function probeSessionEnd($: EngineInterface, e: unknown): Promise<void> {
  try {
    await log($, 'sessionEnd', { event: fields(e) })
    await logSession($, 'session.end')
  } catch {
    // Logging only.
  }
}

/**
 * The classic events on `approve`, observed and never answered: each hook returns `next(e)`
 * unchanged. Registered only with the option on (the mod registers no other `classic.*` hook).
 */
export function registerClassicObservers(on: On): void {
  on('classic.PreToolUse', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.tool === APPROVE) await observe($, 'PreToolUse', e)
    return next(e)
  })
  on('classic.PostToolUse', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.tool_name === APPROVE) await observe($, 'PostToolUse', e)
    return next(e)
  })
  on('classic.PostToolUseFailure', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.tool_name === APPROVE) await observe($, 'PostToolUseFailure', e)
    return next(e)
  })
  on('classic.PermissionDenied', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.tool_name === APPROVE) await observe($, 'PermissionDenied', e)
    return next(e)
  })
  on('classic.PermissionRequest', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.tool_name === APPROVE) await observe($, 'PermissionRequest', e)
    return next(e)
  })
}
