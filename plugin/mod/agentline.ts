// The line under the agent's row on Desktop (decision 0010, design 3.1 and 3.5; desktop plan
// `docs/_plans/desktop.md`, Task K1).
//
// - The hook: `ui.render` on the `Agent` ToolUse row, on `desktop` only. It finds the Roster agent
//   whose `toolUseId` is the row's `tool_use_id`. Any other row, and every row on another surface,
//   is passed on unchanged. It draws the engine's row, then one dim line per line of `agentLines`.
// - Line 1: `<kind> · <model> · <state> · <time>`, then ` · <tokens> tokens` once the engine gave a
//   reading (Task K2). Then `changed account` from the first move on, or the wait line alone while it waits
//   (owner, DECIDED 2). No line names an account: the moved flag is a flag, never a name.
// - The state: the record's end state (`endAs`), else `paused` while a continue waits for a reset,
//   else `running`. Never `AgentInfo.status`.
// - The time: from the mod's spawn time (`spawnedAtMs`) to now, or to the end (`endedAtMs`), frozen
//   there. A record with no spawn time (one carried from an older mod) has no time part (DECIDED 4).
//   Never `AgentInfo.startTime`.
// - The end paths call `endAs`. Of two ends, `stopped` wins over `failed`, and `failed` over `done`,
//   whatever the order (DECIDED 3). Each change asks one redraw. The first end stamps `endedAtMs`.
// - The render reads memory only and awaits nothing but `next`: no broker, no `$.agent.list()`, no
//   clock wait. Its "now" is the last clock reading the mod made (`seenNowMs`). Each render starts
//   one clock read it does not wait for; a reading that moves the drawn second asks one redraw.
// - The timer: every Roster agent spawned here holds the one-second redraw under `line:<agentId>`
//   (`agentrow.ts`), named or not, from its spawn, or from Desktop's first line, to its end. Only
//   once Desktop drew a line: the terminal draws nothing new, so it gets no new redraws.
// - The spawn time is the mod's clock where the record is made from its spawn (the spawn's reply or
//   its first step), read without waiting.
// - A running line Desktop draws holds the timer at that draw, however its record came to be (a
//   spawn, a carry, a claim), when it has a time part; a line with no spawn time needs no timer.
// - An end the mod learns from the broker with no end path (the heartbeat, a reload, a hand-over's
//   cancel) ends the line through `brokerEnd`, the one mapping of a broker end to the line.
// - Every text the line draws that is not a fixed word of the mod (the model, the kind, the wait
//   line) is cut before its first line break of any kind, then cleaned.
// - Task K2, the tokens: the engine's own count, `tokenCount` in `$.agent.list()` (the latest input
//   plus all output; an estimate, decision 0010 limit 13), noted as `lastTokens` when a safe integer
//   above 0 and kept after (the agent may leave the list). `noteTokens` is the one read: once before
//   each tick's redraw (`agentrow.ts` `onTick`) and once at each end (`endAs`), only once Desktop drew
//   a line. An agent that ended before Desktop's first line gets one catch-up read: that draw holds
//   the timer until its next tick reads, then lets go (`tickTokens`). Nothing else of the list is
//   read: no label, name or description reaches the line. The render never reads the list.

import type { EngineInterface, On, Register } from 'claude-code'
import { waitLine, localOffset } from './accountline'
import { agents as rosterAgents, type RosterAgent } from './agent'
import { codexModelText, holdRedraw, onTick, releaseRedraw, resetTickForTests, viewFailed, type View } from './agentrow'
import { isPoolMode } from './poolmode'
import { currentSettings } from './rostersettings'

type Options = Parameters<Register>[1]
export type LineState = 'running' | 'paused' | 'done' | 'failed' | 'stopped'
type EndState = 'done' | 'failed' | 'stopped'

/** The rank of an end state: a higher one wins whatever the order (DECIDED 3). */
const RANK: Record<EndState, number> = { done: 0, failed: 1, stopped: 2 }

/** The last clock reading the mod made, the render's "now". */
let seenNowMs: number | undefined
/** Whether a render's clock read is in flight: at most one at a time. */
let isReading = false
/** Agents whose first end's clock read is in flight: their redraw comes when it lands. */
const stamping = new WeakSet<RosterAgent>()

/** Notes a clock reading: the render's "now" never goes back. */
function noteNow(t: unknown): void {
  if (typeof t === 'number' && Number.isFinite(t) && (seenNowMs === undefined || t > seenNowMs)) seenNowMs = t
}

/** Every line break: LF, VT, FF, CR, NEL, U+2028 and U+2029. */
const BREAK = /[\u000a\u000b\u000c\u000d\u0085\u2028\u2029]/

/** A text's part before its first line break of any kind. */
export function firstLine(s: string | undefined): string | undefined {
  return s === undefined ? undefined : s.split(BREAK)[0]
}

/** The line's state. */
export function lineState(a: RosterAgent): LineState {
  if (a.endState !== undefined) return a.endState
  return a.continuing?.untilMs !== undefined ? 'paused' : 'running'
}

/** `45s`, `1m 05s`, `1h 02m`: the line's time (design 3.1). */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${two(s % 60)}s`
  return `${Math.floor(s / 3600)}h ${two(Math.floor((s % 3600) / 60))}m`
}

/**
 * The line's kind: `Codex` for a Codex agent; for a Claude agent the rail row's own word, the kind
 * its pool-mode spawn recorded, else `Claude`. `isPool` is the mode now. The word follows the record,
 * as the rail row's does since pane P5: only a pool-mode spawn records a kind, so the line and the
 * rail agree whatever the mode is now.
 */
export function lineKind(a: RosterAgent, isPool: boolean): string {
  void isPool
  if (a.engine !== 'claude') return 'Codex'
  // A kind read from a carry may be any string: cut at its first break and cleaned as the model is.
  const kind = codexModelText(firstLine(a.kind))
  return kind !== '' ? kind : 'Claude'
}

/** `850`, `18k` (whole thousands, rounded down), `1.2m` (one decimal, rounded down). */
export function tokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${Math.floor(n / 1000)}k`
  return `${(Math.floor(n / 100_000) / 10).toFixed(1)}m`
}

/** The wait line while the agent waits: the carrier's own, else `waitLine`'s text for its reset. */
function waitText(a: RosterAgent, nowMs: number): string | undefined {
  const until = a.continuing?.untilMs
  if (until === undefined) return undefined
  return firstLine(a.waitLine?.[1]) ?? waitLine(until, nowMs, localOffset(until))
}

/**
 * The lines under the row: line 1, then `changed account` once moved, or the wait line alone while
 * it waits (DECIDED 2). `count` is the record's `lastTokens` unless given; with none, or 0, no
 * tokens part.
 */
export function agentLines(a: RosterAgent, nowMs: number, isPool: boolean, count = a.lastTokens): string[] {
  const state = lineState(a)
  const model = codexModelText(firstLine(a.model))
  const end = a.endState !== undefined && a.endedAtMs !== undefined ? a.endedAtMs : nowMs
  const time = a.spawnedAtMs === undefined ? '' : duration(end - a.spawnedAtMs)
  const toks = count === undefined || !(count > 0) ? '' : `${tokens(count)} tokens`
  const lines = [[lineKind(a, isPool), model, state, time, toks].filter((p) => p !== '').join(' · ')]
  const wait = state === 'paused' ? waitText(a, nowMs) : undefined
  if (wait !== undefined) lines.push(wait)
  else if (a.isMoved === true) lines.push('changed account')
  return lines
}

/** One redraw, contained. */
function redraw($: View): void {
  try {
    $.ui.invalidate('ui.render')
  } catch {
    viewFailed($, 'line', 'redraw')
  }
}

/** Whether Desktop drew a Roster agent's line in this mod instance: only then does a running line hold the timer. */
let isDesktopSeen = false
/** The agents whose line holds the timer once Desktop is seen: spawned here, not ended. */
const lineHolders = new Set<RosterAgent>()

/** The mod's clock at a spawn, noted as the render's "now"; undefined when the clock refuses. Never throws. */
export async function spawnClock($: Pick<EngineInterface, 'clock'>): Promise<number | undefined> {
  try {
    const t = await $.clock.now()
    noteNow(t)
    return typeof t === 'number' && Number.isFinite(t) ? t : undefined
  } catch {
    return undefined
  }
}

/** Holds the timer for one running line, contained. */
function holdLine($: View, a: RosterAgent): void {
  if (!holdRedraw($, `line:${a.agentId}`)) viewFailed($, 'line', 'hold')
}

/**
 * A Roster agent's spawn, where its record is made from the spawn (its reply or its first step):
 * its spawn time, read on the mod's clock without waiting, and, once Desktop drew a line, the redraw
 * timer under `line:<agentId>` until its end.
 */
export function lineStarts($: View, a: RosterAgent): void {
  if (a.endState !== undefined) return
  if (a.spawnedAtMs === undefined) {
    void spawnClock($).then((t) => {
      if (t !== undefined) a.spawnedAtMs ??= t
    })
  }
  lineHolders.add(a)
  if (isDesktopSeen) holdLine($, a)
}

/** The view an end path is given: the redraw, the clock, the event log, and the list it reads the tokens from. */
export type LineView = View & Pick<EngineInterface, 'agent'>

/**
 * Task K2: one `$.agent.list()` read; each listed Roster agent's `tokenCount`, when a safe integer
 * above 0 (the mod's rule for this list's numbers, as `roster.ts` reads them), becomes its `lastTokens`. An agent not listed keeps its last value. Reads nothing else of the list. Never
 * throws: a list that throws, or that is not an array, changes nothing.
 */
export async function noteTokens($: Pick<EngineInterface, 'agent'>, agents: ReadonlyMap<string, RosterAgent>): Promise<void> {
  try {
    const listed: unknown = await $.agent.list()
    if (!Array.isArray(listed)) return
    for (const x of listed as unknown[]) {
      if (typeof x !== 'object' || x === null) continue
      const { id, tokenCount } = x as { id?: unknown; tokenCount?: unknown }
      const a = typeof id === 'string' ? agents.get(id) : undefined
      if (a !== undefined && typeof tokenCount === 'number' && Number.isSafeInteger(tokenCount) && tokenCount > 0) a.lastTokens = tokenCount
    }
  } catch {
    // No reading: the last value stays.
  }
}

/** Whether the tick's token read was added (`onTick`): once per mod instance. */
let isTickNoted = false
/**
 * Whether an agent ended before Desktop drew a line, so its end read no tokens: the first tick after
 * Desktop's first line reads them for it (the catch-up), once.
 */
let isCatchUpOwed = false
/** The timer's key the catch-up holds, from Desktop's first line to the tick that reads. */
const CATCH_UP = 'line:catch-up'

/**
 * Desktop drew a line: every running line holds the timer from now on, and each tick reads the tokens
 * first. When an agent ended before this draw, the catch-up holds the timer too, until one tick read.
 */
function desktopSeen($: LineView): void {
  if (isDesktopSeen) return
  isDesktopSeen = true
  if (!isTickNoted) {
    isTickNoted = true
    // The read holds the view of the render that first drew a line (the engine's, with the list).
    onTick(() => tickTokens($))
  }
  // No read here: the render only starts the timer; its next tick reads, once.
  if (isCatchUpOwed && !holdRedraw($, CATCH_UP)) viewFailed($, 'line', 'hold')
  for (const a of lineHolders) if (a.endState === undefined) holdLine($, a)
}

/**
 * The tick's read: one `noteTokens`. The first one after an owed catch-up lets go of the catch-up's
 * hold, so an ended agent with no running line beside it holds no timer, and no later tick or render
 * reads for it again, listed or not.
 */
async function tickTokens($: LineView): Promise<void> {
  const isCatchUp = isCatchUpOwed
  await noteTokens($, rosterAgents)
  if (!isCatchUp) return
  isCatchUpOwed = false
  releaseRedraw($, CATCH_UP)
}

/**
 * An end path: sets the end state by DECIDED 3's rule and stamps `endedAtMs` once (the mod's clock at
 * the first end), lets go of the timer, then, once Desktop drew a line, reads the tokens once
 * (`noteTokens`) and asks the one redraw, also when the list throws; before that, it leaves the read
 * to the catch-up of Desktop's first line (`desktopSeen`). Its callers do not await it,
 * and no render hook calls it, so no render waits. Never throws.
 */
export async function endAs($: LineView, a: RosterAgent, s: EndState): Promise<void> {
  try {
    lineHolders.delete(a)
    releaseRedraw($, `line:${a.agentId}`)
    if (a.endState !== undefined && RANK[a.endState] >= RANK[s]) return
    a.endState = s
    if (stamping.has(a)) return // the first end's read is in flight: its redraw draws this state too
    if (a.endedAtMs === undefined) {
      stamping.add(a)
      let t: unknown
      try {
        t = await $.clock.now()
      } catch {
        t = undefined
      }
      stamping.delete(a)
      noteNow(t)
      a.endedAtMs ??= typeof t === 'number' && Number.isFinite(t) ? t : seenNowMs
    }
    if (!isDesktopSeen) {
      // The terminal draws nothing new: no read, no redraw. Desktop's first line, if one comes, reads once.
      isCatchUpOwed = true
      return
    }
    await noteTokens($, rosterAgents)
    redraw($)
  } catch {
    // An end path never fails on the line.
  }
}

/**
 * The one mapping of a broker end to the line, for an end with no end path: the broker's `failed`
 * gives `failed`; every other end (`stopped`, `expired`, an unknown status, a 404, a 403, a reply
 * outside the contract) gives `stopped`. The broker never says an agent completed: `done` comes only
 * from a turn's end (E1).
 */
export function brokerEndState(endStatus: string | null | undefined): EndState {
  return endStatus === 'failed' ? 'failed' : 'stopped'
}

/**
 * An end the mod learned from the broker with no end path (the heartbeat, a reload, a hand-over's
 * cancel): the line ends by `brokerEndState`, through `endAs`, while it is still open. A line that
 * already ended keeps its state: a broker end read after the run's own end (an idle agent's lease,
 * a session's end) is not the end of the run the line draws.
 */
export function brokerEnd($: LineView, a: RosterAgent, endStatus?: string | null): void {
  if (a.endState !== undefined) return
  void endAs($, a, brokerEndState(endStatus))
}

/**
 * The line state of a module instance, for a test that loads the mod's modules: nothing seen, held or
 * read; no tick read added, so no view held; no catch-up owed. No product path calls it.
 */
export function resetLineForTests(): void {
  isDesktopSeen = false
  lineHolders.clear()
  seenNowMs = undefined
  isReading = false
  isTickNoted = false
  isCatchUpOwed = false
  resetTickForTests()
}

/** Starts one clock read the render does not wait for; a reading that moves the drawn second asks one redraw. */
function readNow($: View): void {
  if (isReading) return
  isReading = true
  const done = (t: unknown) => {
    isReading = false
    const before = seenNowMs
    noteNow(t)
    if (seenNowMs !== undefined && (before === undefined || Math.floor(seenNowMs / 1000) !== Math.floor(before / 1000))) redraw($)
  }
  try {
    void Promise.resolve($.clock.now()).then(done, () => {
      isReading = false
    })
  } catch {
    isReading = false
  }
}

/** The Roster agent whose Agent call is `toolUseId`, or undefined. */
function agentOfRow(agents: ReadonlyMap<string, RosterAgent>, toolUseId: unknown): RosterAgent | undefined {
  if (typeof toolUseId !== 'string' || toolUseId === '') return undefined
  for (const a of agents.values()) if (a.toolUseId === toolUseId) return a
  return undefined
}

/** Registers the line's render hook: the `Agent` ToolUse row, on `desktop` only. */
export function registerAgentLine(on: On, agents: ReadonlyMap<string, RosterAgent>, options: Options): void {
  on('ui.render', { component: 'ToolUse', surface: 'desktop', props: { tool: 'Agent' } }, async ($, e, next) => {
    if (e.component !== 'ToolUse') return next(e)
    const a = agentOfRow(agents, e.props.tool_use_id)
    if (a === undefined) return next(e)
    // Desktop draws a line: from now on every running line holds the timer (no wait: a timer started).
    desktopSeen($)
    // This running line, drawn: it holds the timer, whatever made its record (a carry, a claim).
    // A line with no spawn time has no time part, so no timer.
    if (a.endState === undefined && !a.isEnded && a.spawnedAtMs !== undefined && !lineHolders.has(a)) {
      lineHolders.add(a)
      holdLine($, a)
    }
    readNow($)
    const lines = agentLines(a, seenNowMs ?? a.spawnedAtMs ?? 0, isPoolMode(currentSettings(options)))
    const { Box, Text } = $.ui.resolve(e)
    const row = await next(e)
    // No JSX here: `bun test` loads this file through `stop.ts` and `report.ts`, and has no JSX runtime.
    // `h` is the engine's own element factory (the plugin's `jsxFactory`).
    const drawn = h(Box, { flexDirection: 'column' }, row, ...lines.map((line, i) => h(Text, { key: `line-${i}`, dimColor: true }, line)))
    return drawn as unknown as Awaited<ReturnType<typeof next>>
  }).catch(($, e, next) => next(e))
}
