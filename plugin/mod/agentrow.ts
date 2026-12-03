// The agent row (plan `docs/_plans/claude-pool.md`, step 4, task T1, part B, gap 9; owner item 259).
//
// - The body: a rewritten agent's row in the at-a-glance agent list reads as a native one,
//   `<kind>  <progress summary>`, then the time and `↓ N tokens` padded to the row's columns, with
//   the status word once ended. Not a named agent (its row props carry a name, not its agentId),
//   whose name the engine draws in the type's place. Nothing here names an account's label, a folder
//   or a move (the safety contract, clause 6): the progress summary is the engine's `label`.
// - The redraw timer: one per mod instance, asking `ui.render` again each second while anything
//   holds it (`holdRedraw`), cancelled when the last holder lets go (`releaseRedraw`). Part B holds
//   it for each run of an agent whose record holds no name (a named agent's row is the engine's),
//   from whenever that record is made or renamed, the first step or the spawn's reply, to the turn's
//   end; step 4's F2b holds it under keys of its own. Every agent of the mod has its end time
//   stamped at its turn's end, a named one too: the engine's props may carry no name for it (a
//   shared name, dogfood D17), and the mod then draws its row.
// - Owner item 259: a pooled Claude agent with no recorded kind and no name (a direct
//   `subagent-roster:claude` call) reads `Claude  <progress summary>` with the same `rowBody`, in
//   mode 1 and in mode 2, and holds the timer while it runs. No account label or folder is read for it.
// - Step 4, T6, B-c: a Codex agent's row reads `Codex  <progress summary>`, and after its tokens the
//   Codex model its create sent and `· N queued` while steers wait for its turn to read them; the
//   model goes through `stripUnsafe` and `noBackticks`. No account label or folder is read for it.
// - Step 4, T2's second fix round: no view call throws out of here. A registration, a cancel and
//   the periodic redraw that throw are caught where they are made and logged once (`viewFailed`),
//   with fixed data only; the timer's reference is cleared before its cancel is called.
// - Track D, Task K3 (decision 0010, design 5.2): on `desktop` the rail's row is `railBody`,
//   `<kind>  <label>`: the label's first line, made safe, with no padding, no time, no tokens and no
//   cut (Desktop cuts it). It reads the engine's label only: no account, notice or move.
// - Track D, Task K2: `onTick` adds a read the timer runs before each tick's redraw (the line's
//   tokens, `agentline.ts` `noteTokens`). The tick asks its redraw once every read settled, failed
//   or not. A read still in flight at the next tick is not started again; that tick redraws at once.
//   With no read added (the terminal), the tick redraws at once, as before. A read takes no view: the
//   engine's hooks module refuses `$` passed to a function value, so the read holds its own.

import type { AgentInfo, EngineInterface } from 'claude-code'
import { eventLog } from './agent'
import { writeLine } from './eventlog'
import { noBackticks, stripUnsafe } from './safe'

/** How often the timer asks a redraw, in milliseconds. */
export const REDRAW_MS = 1_000

/** The engine a view call is made with: the redraw, the timer and the event log. */
export type View = Pick<EngineInterface, 'clock' | 'ui' | 'fs'>

const holders = new Set<string>()
let timer: { cancel: () => void } | undefined
/** When each rewritten agent's last turn ended (the stub's or the engine's clock), until it runs again; that end's own marker while its read is pending. */
const endedAt = new Map<string, number | object>()
/** The view failures logged for the shared timer and the render (`<who>:<what>`): each once per mod instance. */
const failedOnce = new Set<string>()

/**
 * A view failure, written once to the event log for `who` and `what` (`seen` holds what was
 * written): fixed operation data only, never the exception's text.
 */
export function viewFailed($: Pick<EngineInterface, 'fs'>, who: string, what: string, seen: Set<string> = failedOnce): void {
  if (seen.has(`${who}:${what}`)) return
  seen.add(`${who}:${what}`)
  try {
    void writeLine($, eventLog, { t: 'viewFailed', agentId: who, what }).catch(() => undefined)
  } catch {
    // The log is the view's too: nothing more to do.
  }
}

/** Holds the redraw timer under `key`, starting it when nothing held it. False, the hold let go, when the timer cannot be started. */
export function holdRedraw($: View, key: string): boolean {
  holders.add(key)
  if (timer !== undefined) return true
  try {
    timer = $.clock.every(REDRAW_MS, () => tick($))
    return true
  } catch {
    holders.delete(key)
    return false
  }
}

/** The reads each tick runs before its redraw (`onTick`). */
const tickReads: (() => Promise<void>)[] = []
/** Whether a tick's reads are in flight. */
let isTickReading = false

/** Task K2: `f` runs before each tick's redraw; the redraw waits for it, failed or not. */
export function onTick(f: () => Promise<void>): void {
  tickReads.push(f)
}

/** The timer's tick: its reads, then its redraw. */
function tick($: View): void {
  if (tickReads.length === 0 || isTickReading) return tickRedraw($)
  isTickReading = true
  const reads = tickReads.map((f) => {
    try {
      return Promise.resolve(f())
    } catch {
      return Promise.resolve()
    }
  })
  void Promise.allSettled(reads).then(() => {
    isTickReading = false
    tickRedraw($)
  })
}

/** The tick's reads, for a test that loads the mod's modules: none added, none in flight. No product path calls it. */
export function resetTickForTests(): void {
  tickReads.length = 0
  isTickReading = false
}

/** The timer's redraw, contained. */
function tickRedraw($: View): void {
  try {
    $.ui.invalidate('ui.render')
  } catch {
    viewFailed($, 'timer', 'redraw')
  }
}

/** Lets go of the timer under `key`; the last holder's release cancels it, its reference cleared first. */
export function releaseRedraw($: Pick<EngineInterface, 'fs'>, key: string): void {
  holders.delete(key)
  const t = timer
  if (holders.size > 0 || t === undefined) return
  timer = undefined
  try {
    t.cancel()
  } catch {
    viewFailed($, 'timer', 'cancel')
  }
}

/** A rewritten agent's run starts: its time counts again, and it holds the timer. */
export function rowRuns($: View, agentId: string): void {
  endedAt.delete(agentId)
  if (!holdRedraw($, `row:${agentId}`)) viewFailed($, 'timer', 'hold')
}

/** A running agent's record took a name (its row is the engine's): it lets go of the timer; its time is not stopped. */
export function rowNamed($: Pick<EngineInterface, 'fs'>, agentId: string): void {
  releaseRedraw($, `row:${agentId}`)
}

/**
 * An agent of the mod's turn ended: it lets go of the timer now, and its time stops at `now` once
 * read (never waited for: a clock that is slow or refuses delays nothing). Each end has its own
 * marker, and a read is applied only while its marker is current.
 */
export function rowEnds($: Pick<EngineInterface, 'fs'>, agentId: string, now: Promise<number | undefined>): void {
  const mark = {}
  endedAt.set(agentId, mark)
  releaseRedraw($, `row:${agentId}`)
  void now.then((at) => {
    if (at !== undefined && endedAt.get(agentId) === mark) endedAt.set(agentId, at)
  })
}

const ENDED: Partial<Record<string, string>> = { completed: 'Done', failed: 'Failed', killed: 'Stopped' }

/** `1m 5s`, as a native row counts. */
function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

/** `12.3k`, as a native row counts. */
function tokens(n: number): string {
  if (n < 1000) return String(n)
  return n < 1_000_000 ? `${(n / 1000).toFixed(1)}k` : `${(n / 1_000_000).toFixed(1)}m`
}

/** A Codex model's name as the mod draws it: its first line, made safe, at most 40 characters. */
export function codexModelText(model: string | undefined): string {
  return model === undefined ? '' : [...noBackticks(stripUnsafe(model.split('\n')[0] ?? '')).trim()].slice(0, 40).join('')
}

/** Step 4, T6, B-c: what a Codex agent's row draws after its tokens: the model (made safe) and the steers waiting. Dogfood D4: the caller passes the model that ran once the broker named it, else the model sent. */
export function codexTail(model: string | undefined, queued: number): string {
  const m = codexModelText(model)
  return `${m === '' ? '' : ` · ${m}`}${queued > 0 ? ` · ${queued} queued` : ''}`
}

/**
 * Dogfood D4: the last line of a Codex agent's final, answered or failed. It names the model the
 * broker said the thread ran on, and the effort that ran: the caller passes the effort sent, else
 * the one the broker named (fix 1); with no model from the broker, the account's default. Both
 * names are made safe (`codexModelText`). Text only: no Codex name ever goes into a call's or a
 * usage's `model`.
 */
export function ranOnLine(runModel: string | undefined, effort: string | undefined): string {
  const m = codexModelText(runModel)
  if (m === '') return "Ran on the Codex account's default model."
  const e = codexModelText(effort)
  return `Ran on Codex model ${m}${e === '' ? '' : ` (effort ${e})`}.`
}

/** The body of a rewritten agent's row: its kind and summary left, its time and tokens right, then `tail`. */
export function rowBody(kind: string, info: Pick<AgentInfo, 'id' | 'label' | 'status' | 'startTime' | 'tokenCount'> & { columns?: number }, now: number, tail = ''): string {
  const word = ENDED[info.status]
  const at = endedAt.get(info.id)
  const end = word === undefined || typeof at !== 'number' ? now : at
  const right = `${word === undefined ? '' : `${word} · `}${duration(end - info.startTime)} · ↓ ${tokens(info.tokenCount)} tokens${tail}`
  const label = stripUnsafe(info.label.split('\n')[0] ?? '').trim()
  const left = [...`${kind}  ${label}`]
  const room = info.columns === undefined ? left.length : Math.max(0, info.columns - right.length - 2)
  const cut = left.slice(0, room).join('')
  return `${cut}${' '.repeat(Math.max(2, (info.columns ?? 0) - cut.length - right.length))}${right}`
}

/** Every line break: LF, VT, FF, CR (so CR LF too), NEL, LS and PS. */
const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/u

/**
 * Track D, Task K3: the rail's row on `desktop`, `<kind>  <label>`. The label is cut at its first
 * line break of any kind (`LINE_BREAK`), before `stripUnsafe`, so no second line is glued on. Then
 * `noBackticks` for Codex, then a trim. A label empty after that gives the kind alone. No padding,
 * time, tokens or cut.
 */
export function railBody(kind: string, label: string, isCodex: boolean): string {
  const first = stripUnsafe(label.split(LINE_BREAK)[0] ?? '')
  const text = (isCodex ? noBackticks(first) : first).trim()
  return text === '' ? kind : `${kind}  ${text}`
}
