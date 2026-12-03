// A Claude agent's tools as native rows (plan `docs/_plans/claude-pool.md`, step 4, task T2, F2a).
//
// - The broker's items of a Claude worker's tool calls (`commandExecution`, `fileChange`,
//   `toolCall`) carry the tool's name, a one-line input `summary` and what its result was (a
//   Read's `linesRead`, a Write's `written` lines, Bash's `aggregatedOutput`). Each carrier poll
//   keeps the items it read of the followed worker turn and thread under the carrier call it served
//   (`noteTools`); a later item of the same worker turn and tool id updates the row where it started.
// - The Claude carrier's ToolUse hook (`register.tsx`, the terminal's alone) draws them
//   (`toolRowsOf`, `toolLines`): `Read(a4.txt)`, and under it `⎿  Read 12 lines`. While the session
//   draws exactly on the terminal the transcript writes no sentence line for these tools
//   (`transcript.ts`, `nativeRows`).
// - Drawn only: no text a model reads holds a summary. Every text the worker controls goes through
//   `stripUnsafe` and `noBackticks` (`safe.ts`), one line (CR, LF, tab, U+2028 and U+2029 made a
//   space). The broker already masked the worker's own folder (the safety contract, clause 6). The
//   approve tool's rows are never drawn here.
// - Bounded: a row keeps only what it draws, each string at most `KEPT` characters, and an agent
//   keeps at most `MAX_ROWS` rows, in a map keyed by its record, so they go when the record goes.
// - F2b (gap 3): while its call runs, a row draws its open shell commands as native does,
//   `Running 1 shell command · 8s…` and `$ sleep 20`. Each command's start, and a completion that
//   changes an older carrier's row, asks a redraw; while a command of the followed live worker turn
//   runs the agent holds the shared redraw timer (`agentrow.ts`) under `tools:<agentId>`, let go at
//   the turn's end, an abort or a poll's terminal failure (`toolsEnd`).
// - A view failure (a clock read, a redraw, the timer's hold, its cancel, its periodic redraw)
//   never fails a turn: each is caught where it is made, a failed hold is let go, the rows are
//   drawn with no elapsed time, and each failure is written once to the event log, with fixed data
//   only (`agentrow.ts` `viewFailed`); an agent's flags are kept with its record.
// - A row is admitted only with an id, a worker turn id and a carrier id of at most `MAX_ID`
//   characters and a status of `STATUSES`, from an item of the followed thread (`ownThread`: a
//   thread field supplied, each supplied one that id), as the commentary. A poll that resumes after its engine turn ended (`toolsEnd`) asks no
//   redraw and takes no hold (`viewTurn`).
// - F2c (gaps 8 and 21, view): expanded (ctrl+o) the rows draw each kept result line whole;
//   interrupted, the last row still open, or closed by the turn's end (`unfinished`), reads core's
//   `Interrupted · What should Claude do instead?`.
// - Kept in memory for this mod instance only: after a reload an old row's tools are not drawn.
// - A Codex agent's items (step 4, T6, F2-c) are mapped first (`codexRows`): a command whose
//   `commandActions` is one read is `Read(<path>)` with its lines read, any other `Bash(<command>)`
//   with its output (a non-zero exit code first); each change of a file change is `Write(<path>)`
//   (an add, its lines written) or `Update(<path>)` (its lines added and removed). The same helpers
//   then make every text Codex controls safe. The Codex carrier's hook draws them (`register.tsx`).

import type { EngineInterface } from 'claude-code'
import type { AgentEvent } from './contract.gen'
import { holdRedraw, releaseRedraw, viewFailed, type View } from './agentrow'
import { agents, type RosterAgent } from './agent'
import { noBackticks, stripUnsafe } from './safe'
import { adoptedAt, ownThread } from './transcript'

/** One tool call of a worker, as its carrier row draws it: only what it draws, made safe and clipped. */
export type ToolRow = {
  id: string
  turnId: string
  callId: string
  tool: string
  summary?: string
  command?: string
  status: string
  unfinished: boolean
  output?: string[]
  linesRead?: number
  written?: { lines: number; first: string[] }
  changed?: { added: number; removed: number }
  /** Step 4, T6, F2-c: a Codex command, drawn as a shell command while open or failed, whatever its tool's name. */
  shell?: true
  startedAt?: number
}

/** One drawn line, and whether it is dim. */
export type ToolLine = { text: string; dim: boolean }

/** How many rows an agent keeps, oldest dropped first. */
const MAX_ROWS = 200
/** The most characters a row keeps of one string, and of a command's output (the broker's own clip is 4096 bytes). */
const KEPT = 4096
/** How many output lines a compact row draws. */
const COMPACT_LINES = 3
/** How many first lines of a Write a compact row draws. */
const WRITTEN_SHOWN = 4
/** The longest line a compact row draws, in characters. */
const MAX_LINE = 200
/** The longest tool id, worker turn id or carrier id a row is admitted with, in characters. */
const MAX_ID = 256
/** The statuses a row keeps. */
const STATUSES = new Set(['inProgress', 'completed', 'failed'])

const rowsByAgent = new WeakMap<RosterAgent, ToolRow[]>()
/** Each agent's view failures already written to the event log, with its record. */
const failedByAgent = new WeakMap<RosterAgent, Set<string>>()
/** Each agent's engine turns ended so far (`toolsEnd`), with its record. */
const turnsByAgent = new WeakMap<RosterAgent, number>()

function seenOf(a: RosterAgent): Set<string> {
  const seen = failedByAgent.get(a) ?? new Set<string>()
  failedByAgent.set(a, seen)
  return seen
}

/** The agent's engine turn as the view knows it: a poll that reads another after its awaits draws nothing. */
export function viewTurn(a: RosterAgent): number {
  return turnsByAgent.get(a) ?? 0
}

const TOOL_TYPES = new Set(['commandExecution', 'fileChange', 'toolCall'])

function str(x: unknown): string | undefined {
  return typeof x === 'string' ? x : undefined
}

function cut(s: string, n: number): string {
  return [...s].slice(0, n).join('')
}

/** Text the worker controls, as a row draws it: one line, stripped, with no backtick, kept to `n` characters. */
function safe(s: string, n = KEPT): string {
  return cut(noBackticks(stripUnsafe(s.replace(/[\r\n\t\u2028\u2029]+/g, ' '))), n)
}

/** A path under the agent's folder, relative to it; absolute when its `..` would leave it. */
function relative(path: string, cwd: string | undefined): string {
  if (cwd === undefined || cwd === '' || !path.startsWith(`${cwd}/`)) return path
  const rest = path.slice(cwd.length + 1)
  let depth = 0
  for (const part of rest.split('/')) {
    depth += part === '..' ? -1 : part === '' || part === '.' ? 0 : 1
    if (depth < 0) return path
  }
  return rest
}

/** The clock for an agent's view or a render, or undefined when it cannot be read (written once to the event log). */
export async function viewNow($: Pick<EngineInterface, 'clock' | 'fs'>, who: RosterAgent | 'render'): Promise<number | undefined> {
  try {
    return await $.clock.now()
  } catch {
    if (who === 'render') viewFailed($, who, 'clock')
    else viewFailed($, who.agentId, 'clock', seenOf(who))
    return undefined
  }
}

/** A tool item's fields as a row keeps them. */
function fields(it: Record<string, unknown>, cwd: string | undefined): Partial<ToolRow> {
  const summary = str(it.summary)
  const command = str(it.command)
  const output = str(it.aggregatedOutput)
  const written = it.written as { lines?: unknown; first?: unknown } | undefined
  const lines = output === undefined ? undefined : cut(output, KEPT).split('\n')
  while (lines !== undefined && lines.length > 0 && lines.at(-1)!.trim() === '') lines.pop()
  return {
    ...(summary === undefined ? {} : { summary: safe(relative(summary, cwd)) }),
    ...(command === undefined ? {} : { command: safe(command) }),
    ...(lines === undefined ? {} : { output: lines.map((l) => safe(l)) }),
    ...(typeof it.linesRead === 'number' ? { linesRead: it.linesRead } : {}),
    ...(typeof it.added === 'number' && typeof it.removed === 'number' ? { changed: { added: it.added, removed: it.removed } } : {}),
    ...(it.shell === true ? { shell: true as const } : {}),
    ...(typeof written?.lines === 'number'
      ? { written: { lines: written.lines, first: (Array.isArray(written.first) ? written.first : []).filter((x): x is string => typeof x === 'string').slice(0, 10).map((l) => safe(l)) } }
      : {}),
  }
}

/** Step 4, T6, F2-c: a Codex item as the rows a Claude worker's items make; any other item as it is. */
function codexRows(it: Record<string, unknown>): Record<string, unknown>[] {
  if (it.tool !== undefined) return [it]
  const status = it.status === 'declined' ? 'failed' : it.status
  if (it.type === 'commandExecution') {
    const acts = Array.isArray(it.commandActions) ? (it.commandActions as Record<string, unknown>[]) : []
    const one = acts.length === 1 ? acts[0] : undefined
    const out = str(it.aggregatedOutput)
    // A failed command with no exit code: the generic `Error` above any diagnostic (re-review X5).
    const code = typeof it.exitCode === 'number' ? (it.exitCode !== 0 ? `Error: Exit code ${it.exitCode}\n` : '') : status === 'failed' ? 'Error\n' : ''
    const command = str(one?.command) ?? str(it.command)
    // Every command is a shell command (review F2, F3): a read drawn as `Read` only once it succeeded.
    const shell = { ...it, status, shell: true, command, ...(out === undefined && code === '' ? {} : { aggregatedOutput: `${code}${out ?? ''}` }) }
    if (one?.type === 'read') return [{ ...shell, tool: 'Read', summary: str(one.path) ?? str(one.name), ...(out === undefined || status !== 'completed' || code !== '' ? {} : { linesRead: out.split('\n').filter((l, i, all) => i < all.length - 1 || l !== '').length }) }]
    return [{ ...shell, tool: 'Bash', summary: command }]
  }
  if (it.type !== 'fileChange' || !Array.isArray(it.changes)) return [it]
  return (it.changes as Record<string, unknown>[]).map((c, i) => {
    const diff = (str(c?.diff) ?? '').split('\n')
    const isAdd = (c?.kind as { type?: unknown } | undefined)?.type === 'add'
    // The change markers inside the hunks: the file headers before the first `@@` are skipped (review F4).
    const at = diff.findIndex((l) => l.startsWith('@@'))
    const count = (m: string) => (at < 0 ? diff : diff.slice(at)).filter((l) => l.startsWith(m)).length
    const body = diff.at(-1) === '' ? diff.slice(0, -1) : diff
    return { type: 'fileChange', id: `${String(it.id)}#${i}`, status, tool: isAdd ? 'Write' : 'Update', summary: str(c?.path), ...(isAdd ? { written: { lines: body.length, first: body.slice(0, 10) } } : { added: count('+'), removed: count('-') }) }
  })
}

/**
 * Keeps the tool items of a page of a Claude agent's events that belong to `turnId` (the worker
 * turn the poll followed) on the agent's thread: a started or completed item opens its row under
 * `callId` (the carrier call this poll serves); a later item of the same worker turn and id
 * updates the row where it is. With no call served, only known rows are updated. Returns how many
 * starts it read, and whether a completion changed an older carrier's row.
 */
export function noteTools(a: RosterAgent, events: readonly AgentEvent[], callId: string | undefined, turnId: string | undefined, now: number | undefined): { starts: number; older: boolean; taken: Set<string> } {
  const out = { starts: 0, older: false, taken: new Set<string>() }
  // Step 4, T6, F2-c: each item of this page and the rows it keeps, for `taken`.
  const made: [string, string[]][] = []
  if (turnId === undefined || turnId.length > MAX_ID || (callId?.length ?? 0) > MAX_ID) return out
  // A moved turn's root, adopted at the event the fold adopts it, which runs after (the contract re-review, X2).
  let root = a.transcript.rootThread
  let isAdopting = a.transcript.adoptRoot === true
  for (const x of events) {
    const d = x.data as { type?: unknown; threadId?: unknown; params?: { item?: Record<string, unknown>; turnId?: unknown; threadId?: unknown } }
    const adopted = isAdopting ? adoptedAt(a.transcript, d) : undefined
    if (adopted !== undefined) [root, isAdopting] = [adopted, false]
    if (d.type !== 'item/started' && d.type !== 'item/completed') continue
    const item = d.params?.item
    // A malformed frame (no item, `null`, another type) is skipped (the safety review, B1).
    if (typeof item !== 'object' || item === null || !TOOL_TYPES.has(str(item.type) ?? '')) continue
    // The followed worker turn and thread (`ownThread`, as the commentary).
    if (d.params?.turnId !== turnId || !ownThread(d, d.params, root)) continue
    const mine: string[] = []
    for (const it of a.engine === 'claude' ? [item] : codexRows(item)) {
      const id = str(it.id)
      if (id === undefined || id.length > MAX_ID) continue
      const status = str(it.status) ?? 'completed'
      if (!STATUSES.has(status)) continue
      const rows = rowsByAgent.get(a) ?? []
      const known = rows.find((r) => r.id === id && r.turnId === turnId)
      if (d.type === 'item/started') out.starts++
      if (known !== undefined) {
        Object.assign(known, fields(it, a.cwd), { status, unfinished: it.unfinished === true })
        if (known.callId !== callId) out.older = true
        mine.push(id)
        continue
      }
      if (callId === undefined) continue
      const tool = safe(str(it.tool) ?? (str(it.type) === 'commandExecution' ? 'Bash' : 'Tool'))
      rows.push({ id, turnId, callId, tool, status, unfinished: it.unfinished === true, ...fields(it, a.cwd), ...(now === undefined ? {} : { startedAt: now }) })
      if (rows.length > MAX_ROWS) rows.splice(0, rows.length - MAX_ROWS)
      rowsByAgent.set(a, rows)
      mine.push(id)
    }
    if (typeof item.id === 'string' && mine.length > 0) made.push([item.id, mine])
  }
  // `taken`: the items each of whose rows is still kept after this page (none refused or evicted).
  const kept = new Set((rowsByAgent.get(a) ?? []).filter((r) => r.turnId === turnId).map((r) => r.id))
  for (const [id, ids] of made) if (ids.every((x) => kept.has(x))) out.taken.add(id)
  return out
}

/** Step 4, T6, F2-c: a shell command's row: a Claude worker's `Bash`, or any Codex command (review F2). */
const isShell = (r: ToolRow): boolean => r.tool === 'Bash' || r.shell === true

/**
 * F2b: after a poll, a redraw for each command start and one when an older carrier's row changed,
 * and the shared timer held while a shell command of the followed worker turn `turnId` runs and
 * that turn is still open, let go once none does. Each is tried alone; a failed hold is let go.
 */
export function redrawTools($: View, a: RosterAgent, noted: { starts: number; older: boolean }, turnId: string | undefined): void {
  const key = `tools:${a.agentId}`
  const t = a.transcript
  const live = turnId !== undefined && t.turnId === turnId && t.turnEnded === undefined
  const isOpen = live && (rowsByAgent.get(a) ?? []).some((r) => r.turnId === turnId && isShell(r) && r.status === 'inProgress')
  for (let i = 0; i < noted.starts + (noted.older ? 1 : 0); i++) {
    try {
      $.ui.invalidate('ui.render')
    } catch {
      viewFailed($, a.agentId, 'redraw', seenOf(a))
    }
  }
  if (!isOpen) return releaseRedraw($, key)
  if (!holdRedraw($, key)) viewFailed($, a.agentId, 'hold', seenOf(a))
}

/**
 * The agent's engine turn ended, was aborted, or its poll failed for good: its tools let go of the
 * timer, and a poll still in flight draws nothing more (`viewTurn`). Never throws.
 */
export function toolsEnd($: Pick<EngineInterface, 'fs'>, a: RosterAgent): void {
  turnsByAgent.set(a, viewTurn(a) + 1)
  releaseRedraw($, `tools:${a.agentId}`)
}

/** `8s`, `1m 5s`, as a native row counts. */
function seconds(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

/** The tool rows drawn on the carrier row of `toolUseId`, in order; empty when none. */
export function toolRowsOf(toolUseId: string): readonly ToolRow[] {
  for (const a of agents.values()) {
    const found = (rowsByAgent.get(a) ?? []).filter((r) => r.callId === toolUseId)
    if (found.length > 0) return found
  }
  return []
}

/** The name a native row gives a tool. */
function nameOf(tool: string): string {
  return tool === 'Edit' || tool === 'MultiEdit' ? 'Update' : cut(tool, MAX_LINE)
}

/** Kept lines as drawn: at most `max`, then how many more; compact, each cut to `MAX_LINE`. */
function shownLines(lines: readonly string[], max: number, isExpanded: boolean): string[] {
  const shown = lines.slice(0, max).map((l) => (isExpanded ? l : cut(l, MAX_LINE)))
  return lines.length > max ? [...shown, `… +${lines.length - max} lines`] : shown
}

/** What a row's result reads, one entry a line. */
function resultOf(r: ToolRow, isExpanded: boolean): string[] {
  if (r.status === 'inProgress') return ['Running…']
  if (r.tool === 'Bash' || (r.shell === true && r.linesRead === undefined)) return (r.output ?? []).length === 0 ? ['(No content)'] : shownLines(r.output!, isExpanded ? Infinity : COMPACT_LINES, isExpanded)
  if (r.status === 'failed') return ['Error']
  if (r.changed !== undefined) {
    const { added, removed } = r.changed
    return [`Updated ${cut(r.summary ?? '', MAX_LINE)} with ${added} addition${added === 1 ? '' : 's'} and ${removed} removal${removed === 1 ? '' : 's'}`]
  }
  if (r.tool === 'Read' && r.linesRead !== undefined) return [`Read ${r.linesRead} line${r.linesRead === 1 ? '' : 's'}`]
  if (r.tool === 'Write' && r.written !== undefined) {
    const { lines, first } = r.written
    const shown = first.slice(0, isExpanded ? undefined : WRITTEN_SHOWN).map((l) => (isExpanded ? l : cut(l, MAX_LINE)))
    const more = lines - shown.length
    const path = r.summary === undefined ? '' : ` to ${cut(r.summary, MAX_LINE)}`
    return [`Wrote ${lines} line${lines === 1 ? '' : 's'}${path}`, ...shown, ...(more > 0 && shown.length > 0 ? [`… +${more} lines`] : [])]
  }
  return []
}

/**
 * The lines a carrier row draws for its tool rows: each call, and its result under it. While the
 * call runs (`isRunning`), its open shell commands are drawn last, as one running block (F2b), with
 * the time since the first started when `now` and that start were read.
 */
export function toolLines(rows: readonly ToolRow[], isRunning: boolean, now?: number, opts: { isExpanded?: boolean; isInterrupted?: boolean } = {}): ToolLine[] {
  const out: ToolLine[] = []
  const running = isRunning ? rows.filter((r) => isShell(r) && r.status === 'inProgress') : []
  const last = opts.isInterrupted === true ? rows.findLast((r) => r.status === 'inProgress' || r.unfinished) : undefined
  for (const r of rows) {
    if (running.includes(r)) continue
    out.push({ text: r.summary === undefined ? nameOf(r.tool) : `${nameOf(r.tool)}(${cut(r.summary, MAX_LINE)})`, dim: false })
    const result = r === last ? ['Interrupted · What should Claude do instead?'] : resultOf(r, opts.isExpanded === true)
    result.forEach((l, i) => out.push({ text: `${i === 0 ? '  ⎿  ' : '     '}${l}`, dim: true }))
  }
  if (running.length > 0) {
    const starts = running.map((r) => r.startedAt).filter((x): x is number => x !== undefined)
    const time = now === undefined || starts.length === 0 ? '' : ` · ${seconds(now - Math.min(...starts))}`
    out.push({ text: `Running ${running.length} shell command${running.length === 1 ? '' : 's'}${time}…`, dim: true })
    for (const r of running) out.push({ text: `$ ${cut(r.command ?? r.summary ?? '', MAX_LINE)}`, dim: true })
  }
  return out
}
