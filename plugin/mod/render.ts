// The carrier's rows off the terminal, and the render probe (Task 5h.D, report 5h.5; row 129;
// owner decision 15).
//
// - The rewrite. On a remote surface (`desktop`, `vscode`, `mobile`) a carrier ToolUse row is
//   passed on with `tool: 'Codex'`, every other prop as asked, so a surface that asks the mod about
//   the row draws "Codex" where it would draw "subagent-roster: Codex". It is harmless where a
//   surface never asks: Desktop 2.1.321 never asks (row 129, case a), and draws the registered name,
//   "Codex" since Task 5j.A. The terminal keeps Task 5f.4's compact rows and is never rewritten.
// - The probe (`renderProbe`, off by default). It logs each ToolUse and ToolGroup request a
//   surface makes, and what the carrier's own hooks do with theirs, as a `render` line in the event
//   log, so Control can tell whether Desktop asks about carrier rows at all. It changes no prop.
//   A call's `input` and `output` are never copied: the line holds their kind only, as the event
//   log never holds a prompt or a command.

import type { EngineInterface } from 'claude-code'

import { eventLog } from './agent'
import { writeLine } from './eventlog'

/** The tool name a remote surface is handed for a carrier row. */
export const REMOTE_TOOL = 'Codex'

/** The surfaces whose carrier ToolUse rows are rewritten. */
export const REMOTE_SURFACES: readonly string[] = ['desktop', 'vscode', 'mobile']

/** Whether the `renderProbe` option is on: only a boolean `true` turns it on. */
export function isProbeOn(options: Readonly<Record<string, unknown>>): boolean {
  return options.renderProbe === true
}

/** A value the probe does not copy, by its kind. */
function redact(v: unknown): { redacted: string } {
  return { redacted: v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v }
}

/** One group call as logged: its own fields, its input and output by kind. */
function summarizeCall(c: unknown): Record<string, unknown> {
  if (typeof c !== 'object' || c === null) return redact(c)
  const r = c as Record<string, unknown>
  return {
    tool_use_id: typeof r.tool_use_id === 'string' ? r.tool_use_id : null,
    tool: r.tool,
    input: redact(r.input),
    isRunning: r.isRunning,
    isErrored: r.isErrored,
    isInterrupted: r.isInterrupted,
    ...(r.output === undefined ? {} : { output: redact(r.output) }),
  }
}

/** Props as the probe logs them: every prop, a call's `input` and `output` by kind, a group's calls each summarized. */
export function summarizeProps(props: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries((props ?? {}) as Record<string, unknown>)) {
    if (v === undefined) continue
    if (k === 'input' || k === 'output') out[k] = redact(v)
    else if (k === 'calls' && Array.isArray(v)) out[k] = v.map(summarizeCall)
    else out[k] = v
  }
  return out
}

/** What a hook did with a request: passed it on, rewrote it, or drew a row of its own. */
export type RenderAction = { action: 'next' | 'rewrite'; props: unknown } | { action: 'draw'; drawn: 'working' | 'finished' }

/** A render request as the probe reads it: only the envelope and the props the types declare. */
type RenderRequest = { component: string; surface: string; requestId: string; props: unknown }

/** The `render` line for one request and what the hook did with it. */
export function renderRecord(hook: 'probe' | 'carrier', e: RenderRequest, done: RenderAction): Record<string, unknown> {
  const p = (e.props ?? {}) as Record<string, unknown>
  return {
    t: 'render',
    hook,
    action: done.action,
    ...(done.action === 'draw' ? { drawn: done.drawn } : {}),
    component: e.component,
    surface: e.surface,
    requestId: e.requestId,
    tool: typeof p.tool === 'string' ? p.tool : null,
    tool_use_id: typeof p.tool_use_id === 'string' ? p.tool_use_id : null,
    isRunning: typeof p.isRunning === 'boolean' ? p.isRunning : null,
    // null: the surface did not say.
    isExpanded: typeof p.isExpanded === 'boolean' ? p.isExpanded : null,
    propsToNext: done.action === 'draw' ? null : summarizeProps(done.props),
  }
}

/** Logs one `render` line when the probe is on. Never rejects. */
export function logRender($: EngineInterface, isOn: boolean, hook: 'probe' | 'carrier', e: RenderRequest, done: RenderAction): Promise<void> {
  if (!isOn) return Promise.resolve()
  return writeLine($, eventLog, renderRecord(hook, e, done))
}
