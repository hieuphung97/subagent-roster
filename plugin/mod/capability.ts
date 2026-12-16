// Capability state per process (decision 0003 §3; plan M2c Task 2). Each capability of the
// registry (`registry.ts`) reads, for this process:
// - `measured`: the running Claude Code version is one every deciding dependency with no run-time
//   check was measured on (an entry with a check lists no version: its check decides; V2 Task 4);
// - `checked`: its run-time check passed in this process (only from `assumed` or `unverified`), and
//   no other check of the capability holds a failure (D1: each check keeps its own result);
// - `assumed`: neither, on a release version, however old (decision 0007 §1, D1; D2, owner item 853);
// - `unverified`: on a version that does not read as `major.minor.patch`, whatever passed (D1);
// - `failed`: its check, or an in-use canary, disagreed, or the registry records its reading failed
//   on this version. A failure wins over every other state.
//
// What each class does:
// - safety: acts when `measured` or `checked`; under `assumed` only on the pin (D1, design 5.2),
//   and there never the approval relay or the auto-session card, which never act on a version they
//   were not measured on; otherwise it takes its fail-closed outcome, visibly (`canAct` is false,
//   and the caller says why);
// - cost: runs unless `failed`, labelled "not yet tested on this version" while `assumed` or
//   `unverified`;
// - render: always runs.
//
// `assumed` reads as `unverified` does everywhere it is shown in words: the status line, the
// degraded line, the change toast and the why; the matrix and the pane name the state itself.
//
// A run-time check of user data (the settings shape, re-run at every spawn and resume) moves the
// state with each read: a read that fails it makes the capability `failed`, and a later read that
// passes makes it `checked` (or `measured`) again. An in-use canary of a core answer (the
// `$.tool.check` answer's shape, for the mirror and the WebFetch probe; the tool list's entries; the
// no-verdict text; the hand-back reminder; the status after an abort; `turn.complete`'s reason) is
// sticky: the capability stays `failed` for the rest of the process.
//
// With core swap off no capability is used, so the status line is the gate's words alone; a safety
// capability the approval relay's deny always precedes (`reachedThrough`) is never called checked
// while the relay cannot act (M2c Task 2 remediation, M3).
//
// Every change writes a `{t: 'capability'}` event-log line, redraws the status line and raises one
// toast, except a change to `checked` (claude-pool step 4, T5c). The toast (`fullStatusLine`) names every capability that is not `measured` or
// `checked` after the gate's own words; the status line (`needsLine`; design round 2, P1) names only
// what needs the person, and draws nothing while all is well; a degraded agent gets a transcript line.
//
// The running version is the one `session.start` read (`link.ts`), so the state needs no
// initialisation and a unit test's `setCoreSwap(true, version)` sets it.

import type { EngineInterface } from 'claude-code'

import { eventLog, type RosterAgent } from './agent'
import { probeStatusWords } from './approvestep'
import { call } from './broker'
import { writeLine } from './eventlog'
import { describeVerdict, evaluate, isEnabled, isPin, parseVersion, statusLine, TESTED, type VersionCheck } from './gate'
import { brokerDownLine, coreSwapFailed, currentEngineVersion, currentLink } from './link'
import { sessionBlock } from './pair'
import type { RosterGate } from '../types/index.d.ts'
import { CAPABILITIES, capabilityOf, CODEX_DEPENDENCIES, codexCapabilityOf, DEPENDENCIES, dependenciesOf, failureOn, isDecidedByCheck, measuredOn, passSignalVersions, type Capability, type CapabilityId, type CheckId } from './registry'
import { applyReport, CODEX_TOAST_MS, codexTicket, codexChangeLine, codexFeatureLines, codexRowStates, codexStateOf, codexStatusWords, codexView } from './codex'

/** The prefix the mod's own toast texts open with. */
const TOAST_PREFIX = 'Subagent Roster: '

/**
 * Track D, Task K6 (decision 0010, design 5.7): a toast's text, without its leading
 * `Subagent Roster: ` when `surfaces` is exactly `['desktop']` (Desktop puts the plugin's name
 * before each toast), else `text` as it is. Only toasts go through it: the status line, the
 * transcript and the event log keep the prefix.
 */
export function toastText(text: string, surfaces: readonly string[] | undefined): string {
  const isDesktopOnly = surfaces !== undefined && surfaces.length === 1 && surfaces[0] === 'desktop'
  return isDesktopOnly && text.startsWith(TOAST_PREFIX) ? text.slice(TOAST_PREFIX.length) : text
}

/** Track D, Task K6: the attached surfaces a toast site reads; undefined when the read throws or answers no list of strings. Never throws. */
export async function toastSurfaces($: Pick<EngineInterface, 'session'>): Promise<readonly string[] | undefined> {
  try {
    const read: unknown = await $.session.surfaces()
    return Array.isArray(read) && read.every((s) => typeof s === 'string') ? (read as string[]) : undefined
  } catch {
    return undefined
  }
}

export type CapabilityState = 'measured' | 'checked' | 'assumed' | 'unverified' | 'failed'

/** Whether a state is neither measured, checked nor failed: `assumed` or `unverified`, which read alike in words. */
function isUntested(s: CapabilityState): boolean {
  return s === 'assumed' || s === 'unverified'
}

/** A check's result kept for the process: `checked`, or `failed` (sticky for an in-use canary). */
type Override = { state: 'checked' | 'failed'; why: string; isSticky: boolean; check: CheckId }
const overrides = new Map<CapabilityId, Override>()
/** Each check's latest result for each capability it ran for (`capability:check`), for `/roster doctor`. */
const results = new Map<string, { state: 'checked' | 'failed'; why: string }>()

/** One state change, as the toast and the event log receive it. */
export type CapabilityChange = { id: CapabilityId; label: string; from: CapabilityState; to: CapabilityState; why: string; version: string }

/** How long a capability change's toast stays, in milliseconds (the gate's toast's). */
export const CHANGE_TOAST_MS = 10_000

/**
 * Keeps `session-version`'s check result for `/roster doctor` (V2 Task 6, fix round 1, T6-1). Core
 * swap is the gate's, not a capability with a state here: the gate's own verdict acts on the same
 * reply, and turns core swap off wherever this check fails.
 */
export function noteVersionCheck(r: VersionCheck): void {
  results.set('coreSwap:sessionVersionReply', { state: r.state, why: r.why })
}

/** Core swap's four in-use checks (D1, design 5.3; `registry.ts`). */
export type CoreSwapCheck = 'stepShape' | 'spawnBinding' | 'agentToolFields' | 'foreignAgent'

/**
 * Keeps one of core swap's in-use check results for `/roster doctor` (D1, design 5.3). A failure
 * stays: a later pass does not hide it. Core swap's own state is the gate's and `link.ts`
 * `failCoreSwap`'s, not a capability state here.
 */
export function noteCoreSwapCheck(check: CoreSwapCheck, state: 'checked' | 'failed', why: string): void {
  const key = `coreSwap:${check}`
  if (state === 'checked' && results.get(key)?.state === 'failed') return
  results.set(key, { state, why })
}

/**
 * The words of core swap turning off for the process (D1 fix round 1, D2-10). A pure function, so
 * a test can name them.
 */
export function coreSwapOffLine(check: CoreSwapCheck, why: string): string {
  return `Subagent Roster: core swap is now off in this Claude Code process, because its ${check} check failed (${why}). No Roster agent starts here until Claude Code restarts. Agents already running go on.`
}

/**
 * Tells the person once that core swap turned off for the process (decision 0003 §3's process
 * change; D1 fix round 1, D2-10): the event log's line and the change toast. Its caller calls it
 * only for the first failure. Never throws.
 */
export async function announceCoreSwapFailed($: EngineInterface, check: CoreSwapCheck, why: string): Promise<void> {
  const line = coreSwapOffLine(check, why)
  await writeLine($, eventLog, { t: 'coreSwapOff', check, why, version: currentEngineVersion() }).catch(() => undefined)
  // The whole-branch fix (WB-7): the status line says core swap is off from now on.
  redrawStatus($)
  try {
    $.ui.toast(toastText(line, await toastSurfaces($)), { timeoutMs: CHANGE_TOAST_MS })
  } catch {
    // Announcing never fails the hook that found the failure.
  }
}

/**
 * The words of core swap off because one of its checks failed in this process (`failCoreSwap`'s
 * reason, `<check>: <why>`), for the status line and the pane (the whole-branch fix, WB-7).
 */
export function coreSwapFailedWords(failure: string): string {
  return `core swap off in this Claude Code process: its ${failure.replace(/^(\w+): /, '$1 check failed: ')}. No Roster agent starts here until Claude Code restarts`
}

/**
 * Whether core swap is on now for the report (the whole-branch fix, WB-7): the gate's verdict, and
 * no in-use check failed in this process. The status line, the pane and the matrix read this, not
 * the version verdict alone.
 */
export function isCoreSwapOnNow(g: RosterGate | null): boolean {
  return g !== null && isEnabled(g, 'coreSwap') && coreSwapFailed() === undefined
}

/** The words of core swap turned off by a failed check in this process (`coreSwapFailedWords`), or undefined. */
export function coreSwapFailedNow(): string | undefined {
  const failure = coreSwapFailed()
  return failure === undefined ? undefined : coreSwapFailedWords(failure)
}

/** A core swap check's kept result (`noteCoreSwapCheck`), or undefined while it has not run. */
export function coreSwapCheckResult(check: CoreSwapCheck): { readonly state: 'checked' | 'failed'; readonly why: string } | undefined {
  return results.get(`coreSwap:${check}`)
}

/** Unit tests only: forgets every check result of this module instance. */
export function resetCapabilitiesForTests(): void {
  overrides.clear()
  results.clear()
}

/** The version the state is read for: `session.start`'s, or the one given. */
function versionNow(version?: string): string {
  return version ?? currentEngineVersion()
}

/**
 * A capability's state on the running version (or the one given), in this order: a failure in
 * this process; `unverified` on a version that does not read as `major.minor.patch` (`parseVersion`:
 * a development build or any other spelling), whatever passed (D1); a failure the registry records
 * on this version; measured; checked; then `assumed`, however old the release (D2). Measured needs the version in `measuredOn` and every run-time check that
 * decides one of the capability's entries passed in this process (`isMeasuredHere`).
 */
export function stateOf(id: CapabilityId, version?: string): CapabilityState {
  const o = overrides.get(id)
  if (o?.state === 'failed') return 'failed'
  const v = versionNow(version)
  if (parseVersion(v) === null) return 'unverified'
  // A reading measured to fail on this version (the registry's `failedOn`; the Task 5 remediation).
  if (failureOn(id, v) !== undefined) return 'failed'
  if (isMeasuredHere(id, v)) return 'measured'
  if (o?.state === 'checked') return 'checked'
  return 'assumed'
}

/**
 * Whether the capability is measured on `v`: its listed entries name `v`, and each run-time check
 * that decides one of its entries (`isDecidedByCheck`) has passed in this process (V2 Task 4, fix
 * round 1; the Task 4 review's T4-6). `measuredOn` leaves the checked entries out, so a capability
 * with both kinds (the deny-rule mirror, the hand-back) waits for its checks. A canary only fails,
 * so a capability whose checked entry is a canary is not measured by it.
 */
function isMeasuredHere(id: CapabilityId, v: string): boolean {
  if (!measuredOn(id).includes(v)) return false
  const checks = new Set(dependenciesOf(id).filter((d) => d.decides !== false && isDecidedByCheck(d)).map((d) => d.check))
  return [...checks].every((c) => results.get(`${id}:${c}`)?.state === 'checked')
}

/** Why the state is what it is: the check's or canary's words, or the version's. */
export function whyOf(id: CapabilityId, version?: string): string {
  const s = stateOf(id, version)
  const o = overrides.get(id)
  if ((s === 'failed' || s === 'checked') && o !== undefined) return o.why
  const v = versionNow(version)
  const f = failureOn(id, v)
  if (s === 'failed' && f !== undefined) return `its reading failed on Claude Code ${v} (${f.id}): ${f.reading}`
  const on = measuredOn(id)
  const shown = v === '' ? 'an unreadable Claude Code version' : `Claude Code ${v}`
  if (s === 'measured') return `measured on ${shown}`
  if (on.includes(v)) return `measured on ${shown}, except a reading its run-time check decides, which has not passed in this session`
  return on.length === 0 ? 'measured on no version yet' : `measured on ${inWords(on)}, not on ${shown}`
}

/** The safety capabilities that never act under `assumed`, the pin included: they act only where measured (or checked). */
const NOT_ON_ASSUMED: readonly CapabilityId[] = ['approvalRelay', 'autoCard']

/**
 * Whether the capability acts: safety when `measured` or `checked`, and under `assumed` only on the
 * pin (`isPin`; D1, design 5.2), and there not the approval relay or the auto-session card (decided
 * here, after `stateOf`); cost unless `failed`; render always.
 */
export function canAct(id: CapabilityId, version?: string): boolean {
  const s = stateOf(id, version)
  switch (capabilityOf(id).class) {
    case 'safety':
      if (s === 'measured' || s === 'checked') return true
      return s === 'assumed' && isPin(versionNow(version)) && !NOT_ON_ASSUMED.includes(id)
    case 'cost':
      return s !== 'failed'
    case 'render':
      return true
  }
}

async function announce($: EngineInterface, id: CapabilityId, from: CapabilityState, why: string, a?: RosterAgent, isPass = false): Promise<void> {
  const to = stateOf(id)
  if (to === from) return
  const change: CapabilityChange = { id, label: capabilityOf(id).label, from, to, why, version: currentEngineVersion() }
  await writeLine($, eventLog, { t: 'capability', ...change })
  if (a !== undefined) a.transcript.lines.push(changeLine(change))
  try {
    $.ui.status(needsLine(evaluate(currentEngineVersion())))
    // Claude-pool step 4, T5c: a check that passed raises no toast; every other change does. A pass
    // that makes a capability measured (V2 Task 4, fix round 1) is a check that passed too.
    // Track D, Task K6, site S3: the toast alone drops the prefix on Desktop alone.
    if (to !== 'checked' && !isPass) $.ui.toast(toastText(changeLine(change), await toastSurfaces($)), { timeoutMs: CHANGE_TOAST_MS })
  } catch {
    // Announcing never fails the hook that found the change.
  }
}

/**
 * The status line: the gate's words, then every capability that is not `measured` or `checked`
 * (decision 0003 §3), then the approve step probe's words while it is on. Before the gate is read,
 * or with core swap off, the gate's words alone.
 */
export function fullStatusLine(g: RosterGate | null): string {
  const line = statusLine(g)
  // With core swap off no Roster agent runs, so no capability is named as running or checked: the
  // gate's words say it all (remediation M3).
  if (g === null || !isEnabled(g, 'coreSwap')) return line
  // The whole-branch fix (WB-7): a check that failed in this process turned core swap off; its
  // words, with the reason, stand in for the version verdict's.
  const failed = coreSwapFailedNow()
  if (failed !== undefined) return `Subagent Roster: ${failed}`
  const segment = capabilitySegment(g.version)
  // The approve step probe, a measurement option that denies every relayed approval while on, is
  // named whenever it is on (the Task 2g review's M4). "Codex X not yet tested" sits beside the
  // gate's words (M2c Task 3; decision 0003 §3).
  const parts = [line, codexStatusWords(), segment, parityWords, probeStatusWords()].filter((x): x is string => x !== undefined)
  return parts.join('; ')
}

/**
 * The status line (design round 2, P1; both surfaces): only what needs the person, or undefined,
 * which draws NO line, while all is well. Each part in today's words, said once, and with no
 * "Subagent Roster: " of ours: Claude Code names the plugin before the line itself. What needs the
 * person: the gate turning core swap off (or not read yet); with core swap on, a capability that
 * failed in this process, and a Codex whose version does not read or whose class failed (its
 * whole words); the approve step probe while it is on (`plugin.json` promises the status line says
 * so); the broker's latest start or check that failed (`link.ts`); and a session blocked until a
 * restart (`pair.ts`). What does not: core swap on, the tested range, a newer build, a capability
 * not measured or not yet tested on this version, a Codex not yet tested, the parity words. Those
 * stay in Overview, Details (and the parity reason on each card). The toasts keep `fullStatusLine`.
 * `notice`, a one-shot line `pair.ts` says once per session (the update notice, a block's line), is
 * drawn after the active needs at the point it is said (UI round 2, fix round 1, V7): so a need, the
 * probe's warning above all, never leaves the line for it; a block already drawn is said once.
 */
export function needsLine(g: RosterGate | null, notice?: string): string | undefined {
  const parts: (string | undefined)[] = g === null ? ['version not read yet; every capability is off'] : g.verdicts.filter((v) => !v.isEnabled).map((v) => describeVerdict(g, v))
  // The whole-branch fix (WB-7): core swap off after a failed check is a need, with the reason;
  // nothing that needs core swap on is said beside it.
  const failed = g !== null && isEnabled(g, 'coreSwap') ? coreSwapFailedNow() : undefined
  if (failed !== undefined) parts.push(failed)
  else if (g !== null && isEnabled(g, 'coreSwap')) {
    parts.push(failedSegment(g.version))
    const codex = codexView()
    const isCodexNeed = codex !== undefined && ((codex.version === undefined && codex.answered) || codexRowStates().includes('failed'))
    if (isCodexNeed) parts.push(codexStatusWords())
  }
  parts.push(probeStatusWords(), brokerDownLine(), sessionBlock(), notice)
  const shown = [...new Set(parts.filter((x): x is string => x !== undefined))]
  return shown.length === 0 ? undefined : shown.join('; ')
}

/** Draws the status line now (`needsLine`; no line while all is well), with `notice` when one is said now. Never throws. */
export function redrawStatus($: Pick<EngineInterface, 'ui'>, notice?: string): void {
  try {
    $.ui.status(needsLine(evaluate(currentEngineVersion()), notice))
  } catch {
    // No status line on this surface.
  }
}

/**
 * The parity state the status line names (M2c Task 7e, B3; owner decision 41): set while the latest
 * Roster turn asks before each Codex command, so the person sees why a card comes for a command
 * that runs in the sandbox; absent otherwise (Codex runs its sandboxed commands unasked, as Claude
 * Code does with auto-allow on).
 */
let parityWords: string | undefined

/** Notes the latest turn's parity state; redraws the status line when its words change. Never throws. */
export function noteParity($: EngineInterface, ask: { ask: boolean; why: string; sandboxOff?: boolean } | undefined): void {
  const words =
    ask?.ask !== true
      ? undefined
      : ask.sandboxOff === true
        ? `Codex commands ask before each, as Claude Code would ask before a Bash command with its sandbox off; allowed, they still run in Codex's sandbox (${ask.why})`
        : `Codex commands ask before each, as Claude Code would ask before a sandboxed command (${ask.why})`
  if (words === parityWords) return
  parityWords = words
  try {
    $.ui.status(needsLine(evaluate(currentEngineVersion())))
  } catch {
    // Redrawing never fails the spawn that read the settings.
  }
}

/** The parity words the latest Roster turn noted (`noteParity`), or undefined while it asks nothing; Overview's Details draws them (design 2, P1). */
export function parityNow(): string | undefined {
  return parityWords
}

/** Unit tests only: forget the parity words. */
export function resetParityForTests(): void {
  parityWords = undefined
}

/**
 * Notes a broker report of its Codex (`/health`'s `codex`, or a `codex/state` event; M2c Task 3). A
 * change of the version or of a Codex class writes a `{t: 'codexState'}` line, redraws the status
 * line, raises one toast and tells the agent whose events brought it (none of that for a measured
 * version first seen). Never throws.
 */
export async function noteCodexReport($: EngineInterface, raw: unknown, a?: RosterAgent, ticket?: number): Promise<void> {
  const change = applyReport(raw, ticket)
  if (change === undefined) return
  const v = change.view
  try {
    await writeLine($, eventLog, { t: 'codexState', version: v.version, userAgent: v.userAgent ?? null, measured: v.measured, answered: v.answered, subset: v.subset, canary: v.canary, relay: v.relay, cost: v.cost })
    $.ui.status(needsLine(evaluate(currentEngineVersion())))
    if (change.isTold) {
      const line = codexChangeLine(v)
      // Track D, Task K6, site S4: the toast alone drops the prefix on Desktop alone; the transcript keeps it.
      $.ui.toast(toastText(line, await toastSurfaces($)), { timeoutMs: CODEX_TOAST_MS })
      if (a !== undefined) a.transcript.lines.push(line)
    }
  } catch {
    // Announcing never fails the hook that read the report.
  }
}

/**
 * Reads `GET /health` and notes its `codex` (D2, review WB3): the events reach only a live agent, so
 * what shows the report in a session without one asks first. It starts no broker, and a read that
 * fails leaves the report as it is. Never throws.
 */
export async function refreshCodex($: EngineInterface): Promise<void> {
  const link = currentLink()
  if (link === undefined) return
  const ticket = codexTicket()
  const r = await call<{ codex?: unknown }>($, link, 'GET', '/health')
  if (r.kind === 'ok') await noteCodexReport($, r.body.codex, undefined, ticket)
}

/** Notes the newest `codex/state` an agent's events carried (`transcript.ts` keeps it), then forgets it. */
export async function noteCodexOf($: EngineInterface, a: RosterAgent): Promise<void> {
  const raw = a.transcript.codex
  if (raw === undefined) return
  a.transcript.codex = undefined
  await noteCodexReport($, raw, a)
}

/**
 * Whether an `assumed` or `unverified` safety capability can be `checked` before a use: it has a
 * run-time check that runs before it acts. The auto-session card's runs only where it acts
 * (`checkOnlyWhereMeasured`), so elsewhere it takes its fail-closed outcome, as a pinned one does
 * (M2c Task 2g).
 */
export function checksBeforeUse(c: Capability): boolean {
  return c.check !== undefined && c.checkOnlyWhereMeasured !== true
}

/**
 * Whether a capability is reached at all on this version: one the approval relay must pass first
 * (`reachedThrough`) is not while the relay cannot act, since every relayed request is denied before
 * it (remediation M3).
 */
export function isReached(id: CapabilityId, version?: string): boolean {
  const through = capabilityOf(id).reachedThrough
  return through === undefined || canAct(through, version)
}

/**
 * A run-time check passed. A non-sticky failure (the settings shape) of the same check is cleared by
 * it; a sticky one (an in-use canary) is not. Each check keeps its own result (D1, design 5.5): while
 * another check of the capability holds a failure, the capability stays failed, with that check's
 * reason. Never throws.
 */
export async function markChecked($: EngineInterface, id: CapabilityId, check: CheckId, why: string, a?: RosterAgent): Promise<void> {
  const from = stateOf(id)
  results.set(`${id}:${check}`, { state: 'checked', why })
  const o = overrides.get(id)
  if (o?.state === 'failed' && o.isSticky) return
  const other = otherFailure(id, check)
  if (other !== undefined) {
    // A sticky failure always holds the override, so another check's failure here is not sticky.
    overrides.set(id, { state: 'failed', why: other.why, isSticky: false, check: other.check })
    return
  }
  overrides.set(id, { state: 'checked', why, isSticky: false, check })
  await announce($, id, from, why, a, true)
}

/** Another check's latest result for `id` that is a failure, or undefined: the first in the order the checks ran. */
function otherFailure(id: CapabilityId, check: CheckId): { check: CheckId; why: string } | undefined {
  for (const [key, r] of results) {
    const [cap, c] = key.split(':') as [string, CheckId]
    if (cap === id && c !== check && r.state === 'failed') return { check: c, why: r.why }
  }
  return undefined
}

/**
 * A run-time check or an in-use canary disagreed: the capability is `failed`, for the process when
 * `isSticky` (a canary of a core answer), until the next passing read otherwise. Never throws.
 */
export async function markFailed($: EngineInterface, id: CapabilityId, check: CheckId, why: string, isSticky: boolean, a?: RosterAgent): Promise<void> {
  const from = stateOf(id)
  results.set(`${id}:${check}`, { state: 'failed', why })
  const o = overrides.get(id)
  if (o?.state === 'failed' && (o.isSticky || !isSticky)) {
    // Already failed: a sticky failure keeps its first reason; a fresh read keeps the latest.
    if (!o.isSticky) overrides.set(id, { ...o, why })
    return
  }
  overrides.set(id, { state: 'failed', why, isSticky, check })
  await announce($, id, from, why, a)
}

/** The toast and transcript line of one change. */
export function changeLine(c: CapabilityChange): string {
  const on = c.version === '' ? 'this Claude Code version' : `Claude Code ${c.version}`
  const cap = capabilityOf(c.id)
  switch (c.to) {
    case 'failed':
      return `Subagent Roster: the ${c.label} failed its check on ${on} (${c.why}), so ${cap.outcome}.`
    case 'checked':
      return `Subagent Roster: the ${c.label} passed its check on ${on} (${c.why}).`
    case 'measured':
      return `Subagent Roster: the ${c.label} is measured on ${on} again.`
    case 'assumed':
    case 'unverified':
      return `Subagent Roster: the ${c.label} is not yet tested on ${on}.`
  }
}

function inWords(v: readonly string[]): string {
  return v.length <= 1 ? (v[0] ?? 'no version') : `${v.slice(0, -1).join(', ')} and ${v[v.length - 1]}`
}

/** Whether a capability is failed by the registry's measured failure on this version, not in this process. */
function isVersionFailed(id: CapabilityId, version: string): boolean {
  return overrides.get(id)?.state !== 'failed' && failureOn(id, version) !== undefined
}

function labels(ids: readonly CapabilityId[]): string {
  return ids.map((id) => capabilityOf(id).label).join(', ')
}

/** The capabilities that failed in this process (not by a reading measured on this version), in words; undefined when none did. */
function failedSegment(version?: string): string | undefined {
  const v = versionNow(version)
  const failed = CAPABILITIES.filter((c) => stateOf(c.id, v) === 'failed' && !isVersionFailed(c.id, v))
  return failed.length === 0 ? undefined : `failed in this process: ${failed.map((c) => `${c.label} (${c.outcome})`).join('; ')}`
}

/**
 * The capabilities that are not `measured` or `checked`, in words, for the status line; undefined
 * when there are none. Failed ones with their outcome; safety ones not checked yet with what they
 * do meanwhile; cost ones as not yet tested (they run); render ones as drawn untested.
 */
export function capabilitySegment(version?: string): string | undefined {
  const v = versionNow(version)
  // `assumed` is named as `unverified` is.
  const by = (cls: string) => CAPABILITIES.filter((c) => c.class === cls && isUntested(stateOf(c.id, v))).map((c) => c.id)
  const off = CAPABILITIES.filter((c) => isVersionFailed(c.id, v))
  const parts: string[] = []
  const failed = failedSegment(v)
  if (failed !== undefined) parts.push(failed)
  // A reading measured to fail on this version (the Task 5 remediation): off here, saying so.
  if (off.length > 0) parts.push(`off on this version, its reading failed: ${labels(off.map((c) => c.id))}`)
  parts.push(...safetyStanding(v))
  const cost = by('cost')
  if (cost.length > 0) parts.push(`running, not yet tested on this version: ${labels(cost)}`)
  const render = by('render')
  if (render.length > 0) parts.push(`drawn, not yet tested on this version: ${labels(render)}`)
  return parts.length === 0 ? undefined : parts.join('; ')
}

/**
 * The safety capabilities not measured on this version, in the status line's words: each one that
 * fails closed with its outcome ("L not measured on this version: <outcome>"), then those checked
 * before each use ("checked before each use: L, …"). Empty when there are none. The status line
 * (`capabilitySegment`) and Overview's Details (design 2, P1) draw these same words.
 */
export function safetyStanding(version?: string): string[] {
  const v = versionNow(version)
  // A safety capability the relay's deny always precedes is not reached, so it is not "checked before each use" (M3).
  const closed = CAPABILITIES.filter((c) => c.class === 'safety' && isUntested(stateOf(c.id, v)) && isReached(c.id, v)).map((c) => c.id)
  const pinned = closed.filter((id) => !checksBeforeUse(capabilityOf(id)))
  const checkedFirst = closed.filter((id) => checksBeforeUse(capabilityOf(id)))
  const parts = pinned.map((id) => `${capabilityOf(id).label} not measured on this version: ${capabilityOf(id).outcome}`)
  if (checkedFirst.length > 0) parts.push(`checked before each use: ${labels(checkedFirst)}`)
  return parts
}

/**
 * The line a degraded agent's transcript gets: every capability that fails closed, failed, or runs
 * untested (render aside, which changes no agent), or undefined when none does.
 */
export function degradedLine(version?: string): string | undefined {
  const v = versionNow(version)
  const parts: string[] = []
  // A capability off on this version by a measured failure (the Task 5 remediation) changes nothing an
  // agent's turn does: the status line names it, and its own site says so where it acts.
  const failed = CAPABILITIES.filter((c) => c.class !== 'render' && stateOf(c.id, v) === 'failed' && !isVersionFailed(c.id, v))
  if (failed.length > 0) parts.push(`failed in this process: ${failed.map((c) => `${c.label}, so ${c.outcome}`).join('; ')}`)
  const closed = CAPABILITIES.filter((c) => c.class === 'safety' && !checksBeforeUse(c) && isUntested(stateOf(c.id, v)) && isReached(c.id, v))
  for (const c of closed) parts.push(`${c.label} not measured on this version, so ${c.outcome}`)
  const cost = CAPABILITIES.filter((c) => c.class === 'cost' && isUntested(stateOf(c.id, v)))
  if (cost.length > 0) parts.push(`running, not yet tested on this version: ${cost.map((c) => c.label).join(', ')}`)
  // An unreadable version turns core swap off: no agent runs to be told.
  if (parts.length === 0 || v === '') return undefined
  return `Subagent Roster on Claude Code ${v}: ${parts.join('; ')}.`
}

/**
 * Tells a degraded agent once per change, at a turn's first step, when the line differs from the
 * last one it was told. Returns whether a line was added. Since step 4, T6, G-c (b) the line is drawn
 * on the turn's next carrier row (`capsLine`, the account lines' way), never written into a text
 * the agent emits: a stop's final, which takes the agent's last text, no longer carries it.
 */
export function tellDegraded(a: RosterAgent): boolean {
  const line = degradedLine()
  if (line === undefined || line === a.capsTold) return false
  a.capsTold = line
  a.capsLine = line
  return true
}

/** One row of the matrix: a capability, its class, state and why. */
/** `unreached`: why the capability is never used on this version (core swap off, or the relay denies first); undefined when it is. */
export type MatrixRow = { id: CapabilityId; label: string; class: string; state: CapabilityState; acts: boolean; unreached?: string; why: string }

/** The matrix the `/roster` pane draws; `isCoreSwapOn` false (the gate's verdict) marks every row unreached. */
export function capabilityMatrix(version?: string, isCoreSwapOn = true): MatrixRow[] {
  return CAPABILITIES.map((c) => {
    const unreached = !isCoreSwapOn ? 'core swap is off' : !isReached(c.id, version) ? 'the approval relay denies first' : undefined
    return {
      id: c.id,
      label: c.label,
      class: c.class,
      state: stateOf(c.id, version),
      acts: canAct(c.id, version),
      ...(unreached === undefined ? {} : { unreached }),
      why: whyOf(c.id, version),
    }
  })
}

/** A matrix row in words. */
export function matrixLine(r: MatrixRow): string {
  const acts = r.unreached !== undefined ? `not used (${r.unreached})` : r.class === 'render' ? 'drawn' : r.acts ? 'on' : r.class === 'safety' ? 'fails closed' : 'off'
  return `${r.label} (${r.class}): ${r.state}, ${acts}: ${r.why}`
}

/**
 * `/roster doctor`: the registry checked against this process's Claude Code version, one line per
 * dependency (measured here or not, its rows, its run-time check and what this process found), then
 * the version lists: the gate admits every release version (D2), the pinned version (V2 Task 3), with the
 * versions the core-swap dependencies were measured on, and the approval relay's pin (`pinned`, `PASS_SIGNAL_VERSIONS`, which the caller
 * passes: relay.ts imports this module) against the pass sentence's.
 */
export function doctorLines(version?: string, pinned?: readonly string[]): string[] {
  const v = versionNow(version)
  const shown = v === '' ? 'an unreadable version' : v
  const out = [`Subagent Roster doctor: Claude Code ${shown}, ${DEPENDENCIES.length} registered dependencies.`]
  for (const d of DEPENDENCIES) {
    // V2 Task 4: an entry with a run-time check lists no version; its check decides on every version.
    const here = isDecidedByCheck(d) ? 'decided by its run-time check on every version' : d.versions.includes(v) ? 'measured here' : d.versions.length === 0 ? 'measured on no version' : `not measured here (measured on ${inWords(d.versions)})`
    const cap = d.capability === 'coreSwap' ? 'core swap' : `${capabilityOf(d.capability).label}: ${stateOf(d.capability, v)}`
    const check = d.check === null ? 'no run-time check' : `check ${d.check}: ${checkResult(d)}`
    const rows = d.rows.length === 0 ? 'no row' : `rows ${d.rows.join(', ')}`
    // V2 Task 4 deleted the entries that decided no capability (`decides: false`, with `gates` and
    // `recheck`), so every entry here decides its capability.
    out.push(`- ${d.id} [${cap}]: ${here}; ${rows}; ${check}.`)
    for (const f of d.failedOn ?? []) out.push(`  failed on ${f.version}${f.version === v ? ' (this version)' : ''}: ${f.reading} (${f.basis})`)
  }
  out.push(PLUGIN_RESIDUAL)
  out.push(...codexDoctorLines())
  out.push(...agreementLines(pinned))
  return out
}

/**
 * Owner decision 37's residual, stated once in `/roster doctor` (decision 0003 §12; rows 202-204): a
 * property of Claude Code's plugin surface, worded as a fact.
 */
export const PLUGIN_RESIDUAL =
  "Other installed plugins: Claude Code offers each of Subagent Roster's broker calls, with this session's broker nonce, to every installed plugin's hooks, which can read it and rewrite or answer the call, and they can read the mod's `$.state` (rows 195, 202-204); as with native tools, installed plugins are inside your trust boundary."

/**
 * `/roster doctor`'s Codex part (M2c Task 3): the broker's Codex dependencies, each with the class it
 * belongs to as the broker last reported it, and its check; first, each feature that is off (D2). The
 * broker's own ledger is `roster-broker doctor`'s.
 */
export function codexDoctorLines(): string[] {
  const v = codexView()
  const shown = v?.version === undefined ? 'no Codex version reported yet' : `Codex ${v.version}${v.measured ? ' (measured)' : ' (not yet tested)'}`
  const out = [`Codex: ${shown}; ${CODEX_DEPENDENCIES.length} registered dependencies, checked by the broker (roster-broker doctor prints its ledger).`, ...codexFeatureLines()]
  for (const d of CODEX_DEPENDENCIES) {
    const c = codexCapabilityOf(d.capability)
    const s = codexStateOf(d.capability)
    const here = v?.version === undefined ? 'no version yet' : d.versions.includes(v.version) ? 'measured here' : `not measured here (measured on ${inWords(d.versions)})`
    const check = d.check === null ? 'no run-time check' : `check ${d.check}`
    out.push(`- ${d.id} [${c.label}: ${s?.state ?? 'not reported'}${d.decides === false ? ', observed only' : ''}]: ${here}; rows ${d.rows.join(', ')}; ${check}.`)
  }
  return out
}

/** The version lists' agreement, as `/roster doctor` states it (`registry.test.ts` asserts the same). */
export function agreementLines(pinned?: readonly string[]): string[] {
  const swap = measuredOn('coreSwap')
  const sorted = [...swap].sort((a, b) => compareSpelled(a, b))
  const lines = [`Version lists: the gate admits every Claude Code release version, and the pinned version is ${TESTED.coreSwap.max}; the core-swap dependencies were measured on ${inWords(sorted)}.`]
  if (pinned !== undefined) {
    const pass = passSignalVersions()
    const same = pinned.length === pass.length && pinned.every((x) => pass.includes(x))
    lines.push(`Version lists: the approval relay's pin (${inWords(pinned)}) ${same ? 'equals' : 'does NOT equal'} the pass sentence's versions (${inWords(pass)}).`)
  }
  return lines
}

/** Two release spellings compared part by part (both read by the gate). */
function compareSpelled(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  return 0
}

/** What this process's run of a dependency's check found, for its own capability. */
function checkResult(d: (typeof DEPENDENCIES)[number]): string {
  if (d.check === null) return 'not run'
  const r = results.get(`${d.capability}:${d.check}`)
  if (r === undefined) return 'not run in this process'
  return `${r.state} (${r.why})`
}
