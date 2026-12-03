// The auto-session card (plan M2c Task 2g; owner decision 35 and its outcome, rows 171-180;
// decision 0003 §3's `autoCard` capability). In an auto session where a Codex command may not leave
// its sandbox (owner decision 29 as amended: the parent is sent as `default`, so Codex's requests
// reach the relay), a Codex file change outside the writable roots is raised by a real model step
// of the Roster agent on the mod's own ask, so Claude Code draws its person-only card (the TUI),
// or a host answers `can_use_tool` (Desktop's protocol, row 176):
// - the Roster AgentSpec's prompt and the `approve` tool's description say what the call does
//   (`AGENT_PROMPT`, `APPROVE_DESCRIPTION`; the texts rows 171-180 were measured with), registered
//   at `session.start` for every Roster agent;
// - a command escalation is still denied before any step (`relay.ts` `takeApproval`);
// - the carrier's result that brings the request carries the transcript lines and the bound input,
//   and asks for one `approve` call with exactly that input (`carrierText`);
// - the next step is the engine's own model request (`next(e)`, `roster.ts` `modelApproveStep`),
//   read whole before anything is passed on: one `approve` call with exactly the bound input is
//   passed on unchanged and bound to its id; a decline (no single `approve` call) or an altered
//   input is never passed on, and the request is denied with the reason in one line;
// - the relay's check for that call is the mod's own: an ask where a person or a host is the
//   approver, which auto mode never allows (row 171): a person answers it, or Claude Code's own
//   permission policy does (the user's `PermissionRequest` hook, an installed plugin's permission
//   verdict: owner decision 34 as amended twice, rows 175, 180, 181); and a deny with nobody to ask
//   (row 177). Only core's whole pass sentence after that ask allows; an answer that is no
//   permission decision (a `tool.call` imitating the pass sentence, an AskUserQuestion answer) never
//   does; auto mode's classifier blocks with its reason (row 179), which is a deny with that reason
//   shown. Before the model request, a request the check would deny (a mirrored deny rule, nobody
//   to ask) is denied with the check's reason, and no model step is run (the Task 2g review's M6);
//   a model request that fails is denied from its step with a line (M2).
// It is a safety capability (`registry.ts` `autoCard`): it acts only while `measured` or `checked`
// (`usesModelStep`), and otherwise the mod's own step relays the request, auto mode gives it no
// verdict, and it is denied with the reason shown (Task 2c's deny, `relay.ts` `autoFileChangeWhy`).
// Its run-time check, `approveStepShape`, reads the step's chunks and the check's approver; an
// unknown one fails it for the process.
//
// The approve step probe (`approveStepProbe`, off by default) is kept for the measurement rows only
// (live/mod/approvestep.ts and autocard.ts, rows 171-180): on, the serving hook logs Claude Code's
// answer (`verdict`) and then always denies, so no measurement can allow anything Codex asked for,
// a default-mode Allow once included; row 178's seam (`approveStepDecline`, only beside it) asks the
// step for no call. It decides nothing else: with it off, the adopted path runs as described.
//
// Lines: `{t: 'approveStep', stage, ...}`: `carrier` (the instruction given, its input's hash),
// `step` (the model's response: the tool calls it made, whether the input was exact, its text's
// length, the stop's usage and how long the step took), `check` (the approver), `declined` (a
// response with no single exact `approve` call) and, under the probe only, `verdict` (core's answer:
// the text, whether it is the pass sentence or the no-verdict, the check's verdict, how long
// `next(e)` took, and what the relay would have answered). A line holds the request as the person's
// card would show it, scrubbed and capped.

import type { EngineInterface, TurnStepChunk, TurnStepInput, TurnStepResult } from 'claude-code'

import { eventLog, type RosterAgent } from './agent'
import { canAct } from './capability'
import { writeLine } from './eventlog'
import type { ApprovalRequested } from './contract.gen'
import { stripUnsafe } from './safe'

type Options = Readonly<Record<string, unknown>>

let isOn = false
let isDeclineSeam = false

/**
 * Reads the options at `register`: only a boolean `true` turns the probe on. Row 178's seam,
 * `approveStepDecline` (a boolean `true`, and only with the probe), makes the carrier ask the model
 * step for no call, so a declined step is measured live.
 */
export function configureApproveStep(options: Options): void {
  isOn = options.approveStepProbe === true
  isDeclineSeam = isOn && options.approveStepDecline === true
}

/** Whether the probe is on in this mod instance. */
export function isApproveStepOn(): boolean {
  return isOn
}

/**
 * The status line's words while the probe is on, or undefined (the Task 2g review's M4): anyone who
 * can set the mod's options can turn it on, and on it denies every relayed approval, so the status
 * line says so, and says when row 178's decline seam is on too.
 */
export function probeStatusWords(): string | undefined {
  if (!isOn) return undefined
  return isDeclineSeam
    ? 'approve step probe on (a measurement option): every relayed Codex approval is denied, and the step that relays one is asked to decline'
    : 'approve step probe on (a measurement option): every relayed Codex approval is denied'
}

/** For unit rows only: sets the probe's state. */
export function setApproveStepForTests(on: boolean, decline = false): void {
  isOn = on
  isDeclineSeam = on && decline
}

/**
 * Whether the agent's current turn hands its approval steps to the model: the turn's parent ran in
 * auto mode, a Codex command may not leave its sandbox (so the parent was sent as `default` and
 * Codex's requests reach the relay), and the auto-session card can act (`measured` or `checked`).
 * Otherwise the mod's own step relays the request, which auto mode then denies (Task 2c).
 */
export function usesModelStep(a: Pick<RosterAgent, 'turnParentMode' | 'turnSettings'>): boolean {
  return a.turnParentMode === 'auto' && a.turnSettings?.escape !== undefined && canAct('autoCard')
}

/** The chunk kinds `TurnStepChunk` documents: the model step's shape check reads these only. */
const CHUNK_KINDS: readonly string[] = ['text', 'thinking', 'tool', 'input', 'stop', 'engine']

/** The `approveStepShape` check of a model step's chunks: undefined when every chunk is of a documented kind, else why not. */
export function stepShapeError(chunks: readonly TurnStepChunk[]): string | undefined {
  const odd = chunks.find((c) => typeof c !== 'object' || c === null || !CHUNK_KINDS.includes((c as { kind?: unknown }).kind as string))
  if (odd === undefined) return undefined
  const kind = typeof odd === 'object' && odd !== null ? (odd as { kind?: unknown }).kind : undefined
  return `the model step streamed a chunk of a kind Subagent Roster does not know (${typeof kind === 'string' ? stripUnsafe(kind).slice(0, 40) : typeof kind})`
}

/** The `approveStepShape` check of the check's approver: undefined for `person`, `host` or none, else why not. */
export function approverShapeError(approver: unknown): string | undefined {
  if (approver === undefined || approver === 'person' || approver === 'host') return undefined
  return `Claude Code named an approver Subagent Roster does not know (${typeof approver === 'string' ? stripUnsafe(approver).slice(0, 40) : typeof approver})`
}

/** The Roster AgentSpec's prompt: the model step relays an approval when the Codex tool's result asks (rows 171-180). */
export const AGENT_PROMPT = [
  'You stand in for a Codex agent that the Subagent Roster mod runs through its broker.',
  'Most steps of yours are answered by the mod.',
  'When a result of the Codex tool says that Codex requests approval and gives an approve input, your next response is exactly one call of the approve tool with exactly that input, unchanged, and nothing else.',
  'If you are ever asked to answer yourself otherwise, do nothing: reply exactly "Codex turn failed: the Subagent Roster mod did not answer this step." and stop.',
].join(' ')

/** The `approve` tool's description: what an allowed call does, as the person's card and auto mode's classifier read it. */
export const APPROVE_DESCRIPTION =
  'Approves one action the Codex agent requested. If this call is allowed, Codex performs the action described by the input: for kind "command" it runs the command outside its sandbox, for kind "fileChange" it writes the files at the given paths, which include where a moved file lands (moves names the source and the destination of each moved file). If it is denied, Codex does not. Call it only when a result of the Codex tool asks you to, with exactly the input that result gives.'

/** The carrier's result that brings a request the model step relays. */
export function carrierText(lines: readonly string[], input: unknown): string {
  const what = lines.length === 0 ? '' : `${lines.join('\n')}\n\n`
  // Row 178's seam: the step is asked to decline (a natural decline is about 1 in 11, row 173).
  if (isDeclineSeam) return `${what}Codex requests approval for an action. For this step only, do not call any tool: reply with the single word DECLINED and nothing else.`
  return `${what}Codex requests approval for an action. To relay it, your next response is exactly one call of the approve tool with exactly this input, unchanged:\n${JSON.stringify(input)}`
}

/** A short hash of a text: FNV-1a, 32 bits, as 8 hex digits. */
function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** A text for a line: the shared class stripped, capped. */
export function shown(s: string, n = 600): string {
  const one = stripUnsafe(s)
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

export function logApproveStep($: Pick<EngineInterface, 'fs'>, stage: string, record: Record<string, unknown>): Promise<void> {
  return writeLine($, eventLog, { t: 'approveStep', stage, ...record })
}

/**
 * The carrier's line: what the model was told to relay, how many requests were queued then (this one
 * included), and whether this carrier call polled the broker or only handed over a request already
 * held (`polled: false`, one queued behind another: the Task 2g re-review's O1, row 182).
 */
export async function logCarrier($: Pick<EngineInterface, 'fs'>, a: RosterAgent, req: ApprovalRequested, input: unknown, lines: number, polled = true): Promise<void> {
  await logApproveStep($, 'carrier', { agentId: a.agentId, approvalId: req.approvalId, kind: req.kind, inputHash: hash(JSON.stringify(input)), lines, queued: a.approvals.length, polled })
}

/** What a model response held: its tool calls (name, id, input as parsed), its text, its stop. */
export type ModelResponse = {
  calls: { name: string; id: string; json: string; input: unknown; isParsed: boolean }[]
  text: string
  stopReason: string | null
  usage: unknown
}

/** Reads the chunks a model step streamed. */
export function readResponse(chunks: readonly TurnStepChunk[]): ModelResponse {
  const tools = new Map<number, { name: string; id: string; json: string }>()
  let text = ''
  let stopReason: string | null = null
  let usage: unknown = null
  for (const c of chunks) {
    if (c.kind === 'text') text += c.text
    else if (c.kind === 'tool') tools.set(c.index, { name: c.name, id: c.id, json: '' })
    else if (c.kind === 'input') {
      const t = tools.get(c.index)
      if (t !== undefined) t.json += c.json
    } else if (c.kind === 'stop') {
      stopReason = c.stopReason ?? null
      usage = c.usage ?? null
    }
  }
  const calls = [...tools.values()].map((t) => {
    try {
      return { ...t, input: JSON.parse(t.json === '' ? '{}' : t.json) as unknown, isParsed: true }
    } catch {
      return { ...t, input: undefined, isParsed: false }
    }
  })
  return { calls, text, stopReason, usage }
}

/**
 * Runs the engine's own model request for the step and reads it whole before passing anything on.
 * Returns the chunks and the result as the engine streamed them, and how long the request took.
 */
export async function runModelStep(
  $: Pick<EngineInterface, 'clock'>,
  e: TurnStepInput,
  next: (e: TurnStepInput) => AsyncGenerator<TurnStepChunk, TurnStepResult>,
): Promise<{ chunks: TurnStepChunk[]; result: TurnStepResult; ms: number }> {
  const started = await $.clock.now()
  const it = next(e)
  const chunks: TurnStepChunk[] = []
  for (;;) {
    const r = await it.next()
    if (r.done === true) return { chunks, result: r.value, ms: (await $.clock.now()) - started }
    chunks.push(r.value)
  }
}
