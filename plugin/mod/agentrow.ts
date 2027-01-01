// The agent row (plan `docs/_plans/claude-pool.md`, step 4, task T1, part B, gap 9; owner item 259).
//
// - The body: a rewritten agent's row in the at-a-glance agent list reads as a native one,
//   `<kind>  <progress summary>`, then its facts and time padded to the row's columns (plan A4,
//   below). Nothing here names an account's label, a folder or a move (the safety contract, clause
//   6): the progress summary is the engine's `label`.
// - Plan A4, Task 5 (the A4 design, "The places"): the right part is the model the engine named, the
//   effort, the end word, the time, `↓ <n> tokens` (the record's count, `rowTokens`) and `<n>
//   queued`, each left out with its separator when empty, joined by ` · `. A narrow row drops the
//   effort, then the model, so that the left part keeps 20 characters (or its whole length). A named
//   Roster agent's terminal row is the mod's too, its name in the kind's place.
// - The redraw timer: one per mod instance, asking `ui.render` again each second while anything
//   holds it (`holdRedraw`), cancelled when the last holder lets go (`releaseRedraw`). Part B holds
//   it for each run of an agent of the mod, named or not (plan A4: a named agent's terminal row is
//   the mod's), from whenever that record is made, the first step or the spawn's reply, to the
//   turn's end; step 4's F2b holds it under keys of its own. Every agent of the mod has its end time
//   stamped at its turn's end.
// - Owner item 259: a pooled Claude agent with no recorded kind and no name (a direct
//   `subagent-roster:claude` call) reads `Claude  <progress summary>` with the same `rowBody`, in
//   mode 1 and in mode 2, and holds the timer while it runs. No account label or folder is read for it.
// - Step 4, T6, B-c: a Codex agent's row reads `Codex  <progress summary>`, and `N queued` while
//   steers wait for its turn to read them. Plan A4: its model is the one the broker named, never the
//   one sent; a model and an effort go through `codexModelText`. No account label or folder is read.
// - Step 4, T2's second fix round: no view call throws out of here. A registration, a cancel and
//   the periodic redraw that throw are caught where they are made and logged once (`viewFailed`),
//   with fixed data only; the timer's reference is cleared before its cancel is called.
// - Track D, Task K3 (decision 0010, design 5.2): on `desktop` the rail's row is `railBody`,
//   `<kind>  <label>`: the label's first line, made safe, with no padding, no time, no tokens and no
//   cut (Desktop cuts it). It reads the engine's label only: no account, notice or move.
// - The tick redraws at once. It reads nothing first: the line's tokens are the record's (plan A4).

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

/** The timer's tick: its redraw, contained. */
function tick($: View): void {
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

/** `12.3k`, as a native row counts. Plan A4: the pane's agent list draws its count so too. */
export function rowTokens(n: number): string {
  if (n < 1000) return String(n)
  return n < 1_000_000 ? `${(n / 1000).toFixed(1)}k` : `${(n / 1_000_000).toFixed(1)}m`
}

/** Every line break: LF, VT, FF, CR (so CR LF too), NEL, LS and PS. */
const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/u

/**
 * A text's part before its first line break of any kind (`LINE_BREAK`). The one first-line rule
 * (feature fix round 1, I4): every place cuts with it before `stripUnsafe`, so no second line is
 * kept or glued on.
 */
export function firstLine(s: string | undefined): string | undefined {
  return s === undefined ? undefined : s.split(LINE_BREAK)[0]
}

/** A Codex model's name as the mod draws it: its first line (`firstLine`), made safe, at most 40 characters. */
export function codexModelText(model: string | undefined): string {
  return model === undefined ? '' : [...noBackticks(stripUnsafe(firstLine(model) ?? '')).trim()].slice(0, 40).join('')
}

/**
 * Dogfood D4: the last line of a Codex agent's final, answered or failed. It names the model the
 * broker said the thread ran on, and the effort that ran: the caller passes the effort sent, else
 * the one the broker named (fix 1); with no model from the broker, the account's default. Both
 * names are made safe (`codexModelText`). Text only: the mod puts no Codex name into the `model` of an
 * Agent call, of a step or of a usage. It puts one into the `model` of a Codex agent's spawn alone, which
 * the header of that agent's own view reads (`roster.ts`, the `agent.spawn` hook).
 */
export function ranOnLine(runModel: string | undefined, effort: string | undefined): string {
  const m = codexModelText(runModel)
  if (m === '') return "Ran on the Codex account's default model."
  const e = codexModelText(effort)
  return `Ran on Codex model ${m}${e === '' ? '' : ` (effort ${e})`}.`
}

/** What a Roster agent's row draws right of its summary (plan A4): each already made safe; '' or undefined when the engine has not named it. */
export type RowFacts = { model: string; effort: string; tokens: number | undefined; queued: number }

/** The left part keeps at least this many characters (its whole length when shorter); the effort, then the model, go first. */
const LEFT_KEPT = 20

/**
 * The body of a Roster agent's terminal row (plan A4, Task 5): its lead (the kind, `Codex`, or its
 * name) and summary left; right, each part left out with its separator when empty, joined by ` · `:
 * the model, the effort, the end word, the time, `↓ <n> tokens`, `<n> queued`. A narrow row drops the
 * effort, then the model, so that the left part keeps `LEFT_KEPT` characters.
 */
export function rowBody(lead: string, info: Pick<AgentInfo, 'id' | 'label' | 'status' | 'startTime'> & { columns?: number }, now: number, facts: RowFacts): string {
  const word = ENDED[info.status]
  const at = endedAt.get(info.id)
  const end = word === undefined || typeof at !== 'number' ? now : at
  const rest = [word ?? '', duration(end - info.startTime), facts.tokens === undefined ? '' : `↓ ${rowTokens(facts.tokens)} tokens`, facts.queued > 0 ? `${facts.queued} queued` : '']
  const join = (parts: string[]) => parts.filter((p) => p !== '').join(' · ')
  const label = stripUnsafe(info.label.split('\n')[0] ?? '').trim()
  const left = [...`${lead}  ${label}`]
  const need = Math.min(LEFT_KEPT, left.length)
  const fits = (r: string) => info.columns === undefined || info.columns - [...r].length - 2 >= need
  let right = join([facts.model, facts.effort, ...rest])
  if (!fits(right)) right = join([facts.model, ...rest])
  if (!fits(right)) right = join(rest)
  const width = [...right].length
  const room = info.columns === undefined ? left.length : Math.max(0, info.columns - width - 2)
  const cut = left.slice(0, room).join('')
  return `${cut}${' '.repeat(Math.max(2, (info.columns ?? 0) - [...cut].length - width))}${right}`
}

/**
 * Track D, Task K3: the rail's row on `desktop`, `<kind>  <label>`. The label is cut at its first
 * line break of any kind (`firstLine`), before `stripUnsafe`, so no second line is glued on. Then
 * `noBackticks` for Codex, then a trim. A label empty after that gives the kind alone. No padding,
 * time, tokens or cut.
 */
export function railBody(kind: string, label: string, isCodex: boolean): string {
  const first = stripUnsafe(firstLine(label) ?? '')
  const text = (isCodex ? noBackticks(first) : first).trim()
  return text === '' ? kind : `${kind}  ${text}`
}
