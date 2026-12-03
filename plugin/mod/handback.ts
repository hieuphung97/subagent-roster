// The auto-mode hand-back contract (Task 5h.A; decision 0002 owner decision 15; measurement rows
// 124, 125).
//
// When the spawner and the subagent both run in auto mode, the spawn is not a fork and has no exact
// tool list, and the switch is on, Claude Code holds the subagent to `SubagentHandback`: it adds
// the tool and a reminder after the prompt. A run that ends on end_turn with no report delivered is
// not delivered: the engine bounces it with `[handback-send-enforce]`, three times, then ends it
// "without delivering a report". Only a `SubagentHandback({ message })` call reaches the caller,
// and a delivered one ends the run (`endsTurn`). The contract and its texts are the same in the
// 2.1.317, 2.1.319, 2.1.321 and 2.1.322 binaries.
//
// The mod reads which applies from the agent's own messages at each turn's step 0: `armed`, `off`,
// or `unknown` when they cannot be read. Every text below is the binary's own (2.1.321, and the
// same in 2.1.322).

import type { EngineInterface } from 'claude-code'

/** Whether the engine holds this turn to the contract; `unknown` when the agent's messages could not be read. */
export type HandbackState = 'armed' | 'off' | 'unknown'

/**
 * Where the state was read from: the arming reminder, its countermand, neither, or a read that
 * failed; `workflow` for a Workflow agent, whose hand-back is off with no read (claude-pool step 5).
 */
export type HandbackSource = 'reminder' | 'countermand' | 'none' | 'deny' | 'error' | 'workflow'

/** The engine's hand-back tool (the binaries' string `"SubagentHandback"`). */
export const HANDBACK_TOOL = 'SubagentHandback'
/** The arming reminder's opening (binary: `Your final report is delivered through ` and the string `"SubagentHandback"`). */
export const HANDBACK_ARMED = `Your final report is delivered through ${HANDBACK_TOOL}`
/** The countermand's opening (binary: the string `"SubagentHandback"`, then ` is not available in this run`). */
export const HANDBACK_OFF = `${HANDBACK_TOOL} is not available in this run`
/** The engine's bounce of an undelivered end (binary: `"[handback-send-enforce]"`, at most 3 times). */
export const HANDBACK_ENFORCE = '[handback-send-enforce]'
/**
 * The report when the answer is blank: the engine refuses an empty `message` before the tool runs
 * (binary: `validateInput`, errorCode 9), which would bounce until its cap.
 */
export const HANDBACK_FALLBACK = 'Codex ended this turn with no answer text.'
/** A Claude agent's report when the answer is blank (claude-pool step 5, Task 3, B11). */
export const CLAUDE_HANDBACK_FALLBACK = 'The worker ended this turn with no answer text.'
/**
 * The most finals and hand-backs one turn emits: the final, then one more hand-back when the
 * engine re-enters the agent after it. A report the engine keeps refusing then ends on end_turn
 * with no usage, and the engine's own bounce cap ends the run (row 49: no paid compaction).
 */
export const MAX_HANDBACK_TRIES = 2

type Block = { type?: unknown; text?: unknown; tool_use_id?: unknown; content?: unknown; is_error?: unknown }
type Message = { role?: unknown; content?: unknown }

function blocksOf(m: Message): Block[] {
  if (Array.isArray(m.content)) return m.content.filter((b): b is Block => typeof b === 'object' && b !== null)
  return typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : []
}

/** The agent's messages in Messages API form, or why they could not be read: `{ deny }`, or a throw. Never throws. */
export async function readMessages($: Pick<EngineInterface, 'session'>, agentId: string): Promise<readonly Message[] | { why: 'deny' | 'error' }> {
  try {
    const r = (await $.session.messages({ agentId, as: 'api' })) as unknown
    return Array.isArray(r) ? (r as Message[]) : { why: 'deny' }
  } catch {
    return { why: 'error' }
  }
}

/**
 * The contract's state from the agent's messages, as the engine reads it: the
 * newest reminder wins. The text blocks of user messages are scanned newest first, by substring:
 * the engine's normalization merges a reminder into the user message beside it, so a whole-message
 * prefix would miss it. Neither found: `off`.
 */
export function stateOf(messages: readonly Message[]): { state: Exclude<HandbackState, 'unknown'>; source: HandbackSource } {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m === undefined || m.role !== 'user') continue
    const blocks = blocksOf(m)
    for (let j = blocks.length - 1; j >= 0; j--) {
      const b = blocks[j]!
      if (b.type !== 'text' || typeof b.text !== 'string') continue
      const armed = b.text.lastIndexOf(HANDBACK_ARMED)
      const off = b.text.lastIndexOf(HANDBACK_OFF)
      if (armed < 0 && off < 0) continue
      return armed > off ? { state: 'armed', source: 'reminder' } : { state: 'off', source: 'countermand' }
    }
  }
  return { state: 'off', source: 'none' }
}

/** The text of a tool result's content: a string, or its text blocks joined. */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((b) => (typeof b === 'object' && b !== null && typeof (b as Block).text === 'string' ? ((b as Block).text as string) : '')).join('')
}

/**
 * Whether the newest result of the hand-back call `id` says the report was delivered: the tool
 * answers `{ success: true, message: "Report delivered to your caller." }` (binary), refused ones
 * `success: false`, and an error result never delivered.
 */
export function isDelivered(messages: readonly Message[], id: string): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m === undefined || m.role !== 'user') continue
    const blocks = blocksOf(m)
    for (let j = blocks.length - 1; j >= 0; j--) {
      const b = blocks[j]!
      if (b.type !== 'tool_result' || b.tool_use_id !== id) continue
      if (b.is_error === true) return false
      const text = resultText(b.content)
      try {
        const parsed = JSON.parse(text) as { success?: unknown }
        return typeof parsed === 'object' && parsed !== null && parsed.success === true
      } catch {
        return /"success"\s*:\s*true/.test(text)
      }
    }
  }
  return false
}

/** Whether the messages since the agent's last response carry the engine's enforce text: logging only. */
export function hasEnforce(messages: readonly Message[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m === undefined) continue
    if (m.role === 'assistant') return false
    if (blocksOf(m).some((b) => b.type === 'text' && typeof b.text === 'string' && b.text.includes(HANDBACK_ENFORCE))) return true
  }
  return false
}
