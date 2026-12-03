// Token usage as Claude Code's `TurnUsage` on a step's stop chunk (decision 0002 §13, plan M2b
// Task 1; claude-pool step 4, T3).
//
// Usage on a `tool_use` step that the engine follows with another request can make the subagent
// auto-compact through a real, paid Claude request on the main account (row 49; owner item 196).
//
// - A Codex agent (step 4, T6, U-c): the broker emits each `thread/tokenUsage/updated`'s `last`
//   (one Codex request) as a `codex/usage` event. Each carrier step's stop carries the latest
//   request's input and the outputs since the last step, clamped as a Claude agent's (`clampUsage`),
//   and none with no window read. The final carries the turn's `last` usage, an end_turn stop or,
//   under the auto-mode hand-back contract (Task 5h.A, owner decision 15), the `SubagentHandback`
//   call's tool_use stop, which ends the run when the report is delivered (`endsTurn`). A final with
//   no usage of its own (a stop's) carries the turn's last request. A hand-back sent again after the
//   final carries none. The broker reports the counts as decimal strings; reasoning tokens are
//   already inside `outputTokens`, and `inputTokens` already counts the cached ones. The window is
//   the stand-in's `contextWindowSize`, not Codex's own.
// - A Claude agent (step 4, T3, form (c)): the broker hands each request's usage to the mod as a
//   `requestUsage` item, one value per message id. Each carrier step's stop carries the latest
//   request's input and the outputs since the last step, the four fields' sum clamped under 70% of
//   the agent's `contextWindowSize` (`clampUsage`); with no window read, it carries none. The final
//   stop carries the last request's input and the turn's outputs, in place of the turn's sum.
//   Where a step of the same agent can follow it (a Workflow agent, or the hand-back not `off`),
//   it is clamped as a step is, and carries none with no window read (owner item 214). The clamp
//   lowers the risk of a compaction request; it does not remove it.

import type { TurnUsage } from 'claude-code'
import type { Usage } from './contract.gen'

/** A broker count as a whole number: decimal digits only, clamped to a safe integer; else 0. */
export function count(x: unknown): number {
  if (typeof x !== 'string' || !/^[0-9]{1,30}$/.test(x)) return 0
  const n = Number(x)
  return Number.isSafeInteger(n) ? n : Number.MAX_SAFE_INTEGER
}

/**
 * Two Codex turns' usage as one (Task 5j.B: an interrupted turn and its auto-mode continuation make
 * one Claude turn), each count summed as `count` reads it; `b` alone when there is no `a`.
 */
export function addUsage(a: Partial<Usage> | null | undefined, b: Partial<Usage> | null | undefined): Partial<Usage> | null | undefined {
  if (a === null || a === undefined || typeof a !== 'object') return b
  if (b === null || b === undefined || typeof b !== 'object') return a
  const sum = (k: keyof Usage) => String(Math.min(Number.MAX_SAFE_INTEGER, count(a[k]) + count(b[k])))
  return { inputTokens: sum('inputTokens'), cachedInputTokens: sum('cachedInputTokens'), outputTokens: sum('outputTokens'), reasoningOutputTokens: sum('reasoningOutputTokens'), totalTokens: sum('totalTokens') }
}

/**
 * Maps a `turn/ended` usage to the stop chunk's: `input = max(0, input − cached)`,
 * `cache_read = cached`, `cache_creation = 0`, `output = output` (reasoning included),
 * `model` the stand-in id the step ran on. An all-zero usage, which the broker sends when no
 * token report arrived, is `null`.
 */
export function mapUsage(u: Partial<Usage> | null | undefined, model: string): TurnUsage | null {
  if (u === null || u === undefined || typeof u !== 'object') return null
  const input = count(u.inputTokens)
  const cached = count(u.cachedInputTokens)
  const output = count(u.outputTokens)
  const reasoning = count(u.reasoningOutputTokens)
  const total = count(u.totalTokens)
  if (input === 0 && cached === 0 && output === 0 && reasoning === 0 && total === 0) return null
  return {
    input_tokens: Math.max(0, input - cached),
    cache_read_input_tokens: cached,
    cache_creation_input_tokens: 0,
    output_tokens: output,
    model,
  }
}

/** One request's usage, from a `requestUsage` item (step 4, T3): its four counts. */
export type RequestUsage = { input: number; cacheRead: number; cacheCreation: number; output: number }

/** A `requestUsage` item's four counts; undefined for any other item. */
export function requestOf(item: Record<string, unknown> | undefined): RequestUsage | undefined {
  if (item?.type !== 'requestUsage') return undefined
  return { input: count(item.inputTokens), cacheRead: count(item.cacheReadInputTokens), cacheCreation: count(item.cacheCreationInputTokens), output: count(item.outputTokens) }
}

/**
 * A step's usage with its four fields' sum under 70% of `window` (owner items 196, 214): the
 * excess comes off the cache read first, then the cache creation, the input and the output.
 */
export function clampUsage(u: TurnUsage, window: number): TurnUsage {
  let over = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens + u.output_tokens - (Math.ceil((window * 7) / 10) - 1)
  const take = (n: number) => {
    const d = Math.min(n, Math.max(0, over))
    over -= d
    return n - d
  }
  return { ...u, cache_read_input_tokens: take(u.cache_read_input_tokens), cache_creation_input_tokens: take(u.cache_creation_input_tokens), input_tokens: take(u.input_tokens), output_tokens: take(u.output_tokens) }
}
