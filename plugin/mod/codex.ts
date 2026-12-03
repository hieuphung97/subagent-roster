// The Codex the broker runs, as the mod sees it (decision 0003 §3, "Codex at run time" and
// "Visible to the person"; owner decisions 21 and 23; plan M2c Task 3).
//
// The broker records every app-server's `initialize.userAgent`, fingerprints the protocol subset it
// uses on a Codex version it was not measured on, and runs a zero-token sandbox canary at its Codex
// start. It reports what it found in `GET /health`'s `codex`, in a `codex/state` event to every
// live agent on each change, and on every `approval/requested` (`codexRelay`, the safety class when
// the request came). This module keeps the newest report and shows it:
// - the status line: "Codex X not yet tested" beside the Claude Code gate's words, with each class
//   that is not measured (`codexStatusWords`);
// - a toast on each change, and a transcript line for the agent whose events brought it
//   (`capability.ts` `noteCodexReport`, which owns the status line);
// - the `/roster` text and pane: the same words beside the gate, and the two Codex rows of the
//   matrix (`codexMatrix`).
// Nothing is shown before an app-server answered: no Codex capability is reached until then. An
// app-server whose user agent names no version the broker can read is shown as "Codex version
// unreadable", the relay off (M2c Task 3 remediation, R4). A request's `codexRelay` stamp alone
// decides the relay: one that is absent or not a state the mod knows is denied (R5).
//
// The classes (owner decisions 21 and 23):
// - the Codex approval relay (safety) acts only when `measured` or `checked`: an unmeasured Codex
//   whose subset matched and whose canary passed. Otherwise every relayed approval request is
//   denied with the reason shown (`relay.ts` `takeApproval`), and the broker answers an `allow`
//   that reaches it anyway with Codex `decline`;
// - the Codex protocol (cost) runs unless `failed` (the subset differs): then a message to a
//   running Codex agent is held for its next turn instead of steering it (`steer.ts`).

import { CODEX_CAPABILITIES, type CodexCapabilityId } from './registry'
import { noBackticks, stripUnsafe } from './safe'

/** Text the broker relays from Codex, made safe to show: unsafe characters stripped, one line, clipped. */
export function safeClip(s: string, n: number): string {
  const one = noBackticks(stripUnsafe(s.replace(/[\r\n]+/g, ' '))).trim()
  return one.length <= n ? one : `${one.slice(0, n - 1)}…`
}

export type CodexClassView = { state: 'measured' | 'checked' | 'unverified' | 'failed'; why: string }

/** The newest report: the Codex version, and the two classes. */
export type CodexView = {
  version?: string
  userAgent?: string
  measured: boolean
  /** An app-server answered `initialize`; with no `version`, its user agent named none readable (R4). */
  answered: boolean
  subset: string
  canary: string
  relay: CodexClassView
  cost: CodexClassView
}

let current: CodexView | undefined

/** How long a Codex change's toast stays, in milliseconds (the capability toast's). */
export const CODEX_TOAST_MS = 10_000

/** Unit tests only: forget the report. */
export function resetCodexForTests(): void {
  current = undefined
}

/** The newest report, if the broker sent one. */
export function codexView(): CodexView | undefined {
  return current
}

const STATES = ['measured', 'checked', 'unverified', 'failed'] as const

function classOf(x: unknown): CodexClassView | undefined {
  if (typeof x !== 'object' || x === null) return undefined
  const c = x as { state?: unknown; why?: unknown }
  if (typeof c.state !== 'string' || !(STATES as readonly string[]).includes(c.state)) return undefined
  return { state: c.state as CodexClassView['state'], why: typeof c.why === 'string' ? safeClip(c.why, 400) : '' }
}

/** A broker report (`/health`'s `codex`, or a `codex/state` event) read; undefined when it is not one. */
export function readView(x: unknown): CodexView | undefined {
  if (typeof x !== 'object' || x === null) return undefined
  const v = x as Record<string, unknown>
  const relay = classOf(v.relay)
  const cost = classOf(v.cost)
  if (relay === undefined || cost === undefined) return undefined
  const str = (k: string) => (typeof v[k] === 'string' ? safeClip(v[k] as string, 200) : undefined)
  const version = str('version')
  const userAgent = str('userAgent')
  return {
    ...(version === undefined ? {} : { version }),
    ...(userAgent === undefined ? {} : { userAgent }),
    measured: v.measured === true,
    answered: v.answered === true || version !== undefined,
    subset: str('subset') ?? 'unverified',
    canary: str('canary') ?? 'pending',
    relay,
    cost,
  }
}

/**
 * Whether a report is shown: a Codex version is known, or an app-server answered with a user agent
 * that names none the broker can read (R4: then the relay fails closed, and that is shown).
 */
function isShown(v: CodexView | undefined): v is CodexView {
  return v !== undefined && (v.version !== undefined || v.answered)
}

/** Whether the newest app-server's user agent names no version the broker can read (R4). */
function isUnreadable(v: CodexView): boolean {
  return v.version === undefined && v.answered
}

/** The state of a Codex capability; `undefined` before an app-server answered. */
export function codexStateOf(id: CodexCapabilityId): CodexClassView | undefined {
  if (!isShown(current)) return undefined
  return id === 'codexRelay' ? current.relay : current.cost
}

/** Whether the Codex approval relay acts: always before a version is known (nothing to relay yet). */
export function codexRelayActs(): boolean {
  const s = codexStateOf('codexRelay')
  return s === undefined || s.state === 'measured' || s.state === 'checked'
}

/** Whether the Codex protocol (cost) runs: unless `failed`. */
export function codexCostActs(): boolean {
  return codexStateOf('codexProtocol')?.state !== 'failed'
}

function codexName(v: CodexView): string {
  return v.version === undefined ? 'this Codex' : `Codex ${v.version}`
}

/**
 * The words beside the Claude Code gate: "Codex X not yet tested", with each Codex class that is
 * not measured or checked; undefined when the version is unknown, or measured.
 */
export function codexStatusWords(): string | undefined {
  const v = current
  if (!isShown(v) || v.measured) return undefined
  if (isUnreadable(v)) {
    // R4: the relay never acts on a Codex whose version cannot be read, so it is off, not pending.
    const [relay, cost] = CODEX_CAPABILITIES
    return `Codex version unreadable: ${relay?.label} off, so ${relay?.outcome}; ${cost?.label} running, not yet tested`
  }
  const parts: string[] = []
  for (const c of CODEX_CAPABILITIES) {
    const s = c.id === 'codexRelay' ? v.relay : v.cost
    if (s.state === 'checked') parts.push(`${c.label} checked`)
    else if (s.state === 'failed') parts.push(`${c.label} failed, so ${c.outcome}`)
    else if (c.class === 'safety') parts.push(`${c.label} not checked yet, so ${c.outcome}`)
    else parts.push(`${c.label} running, not yet tested`)
  }
  return `${codexName(v)} not yet tested: ${parts.join('; ')}`
}

/** One line of the matrix for a Codex capability, as `matrixLine` writes the Claude Code ones. */
export function codexMatrix(): string[] {
  const v = current
  if (!isShown(v)) return []
  return CODEX_CAPABILITIES.map((c) => {
    const s = c.id === 'codexRelay' ? v.relay : v.cost
    const acts = c.class === 'safety' ? (s.state === 'measured' || s.state === 'checked' ? 'on' : 'fails closed') : s.state === 'failed' ? 'off' : 'on'
    return `${c.label} (${c.class}): ${s.state}, ${acts}: ${s.why}`
  })
}

/** The state colour of a Codex matrix row, as the pane draws the Claude Code ones. */
export function codexRowStates(): CodexClassView['state'][] {
  const v = current
  if (!isShown(v)) return []
  return CODEX_CAPABILITIES.map((c) => (c.id === 'codexRelay' ? v.relay.state : v.cost.state))
}

/** The toast and transcript line of a change. */
export function codexChangeLine(v: CodexView): string {
  const words = codexStatusWords()
  if (words !== undefined) return `Subagent Roster: ${words}.`
  return `Subagent Roster: ${codexName(v)} is a measured Codex version.`
}

/** What a change is, for comparing two reports. */
function key(v: CodexView | undefined): string {
  return v === undefined ? '' : JSON.stringify([v.version ?? null, v.answered, v.relay.state, v.cost.state])
}

/** A change one report made: the report, and whether the person is told (a toast and a line). */
export type CodexChange = { view: CodexView; isTold: boolean }

/**
 * Takes a broker report as the newest. A change of the version or of a class is returned
 * (`capability.ts` `noteCodexReport` announces it); a measured version first seen, or still
 * measured, is not told. An app-server whose user agent names no readable version is a change
 * like any other (R4: the relay is off, and the person is told). A report with nothing to show
 * after one that showed something redraws the status line, untold, so no stale words stay.
 * Undefined when nothing changed, or nothing is shown before or after.
 */
export function applyReport(raw: unknown): CodexChange | undefined {
  const v = readView(raw)
  if (v === undefined) return undefined
  const before = current
  current = v
  if (key(before) === key(v)) return undefined
  if (!isShown(v)) return isShown(before) ? { view: v, isTold: false } : undefined
  const isQuiet = v.measured && (!isShown(before) || before.measured)
  return { view: v, isTold: !isQuiet }
}

/** What is wrong with a request's `codexRelay` stamp, in words; undefined when it is readable (R5). */
export function codexStampProblem(stamp: unknown): string | undefined {
  if (stamp === undefined || stamp === null) return 'without the Codex approval relay state the broker stamps on every request'
  if (classOf(stamp) !== undefined) return undefined
  const state = typeof stamp === 'object' ? (stamp as { state?: unknown }).state : undefined
  return typeof state === 'string'
    ? `with a Codex approval relay state Subagent Roster does not know ("${safeClip(state, 40)}")`
    : 'with a Codex approval relay state Subagent Roster cannot read'
}

/**
 * Why the Codex approval relay must deny this request, or undefined when it acts: the class the
 * broker stamped on the request (`codexRelay`) decides alone (R5: a stamp that is absent or not
 * one the mod knows denies; the newest report is never used in its place).
 */
export function codexRelayDenial(stamp: unknown): string | undefined {
  const problem = codexStampProblem(stamp)
  if (problem !== undefined) return `The broker sent this request ${problem}, so Subagent Roster cannot tell whether the Codex approval relay acts on this Codex`
  const s = classOf(stamp) as CodexClassView
  if (s.state === 'measured' || s.state === 'checked') return undefined
  return s.why === '' ? `the Codex approval relay is ${s.state} on this Codex` : s.why
}
