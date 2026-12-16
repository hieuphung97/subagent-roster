// The version gate (decision 0001 §6, as amended by decision 0007 §1, by V2, design 7.1, by D1,
// design 5.1 and 5.5, and by D2, design section 5; owner item 853): each capability is on for every
// release version, compared numerically. No version is too old: the run-time checks decide there.
// The tested range is the pinned Claude Code alone (`gate.claudeCli`, `CLAUDE_FLOOR`): the gate
// computes nothing from the registry. The pin is in the tested range. Every other release is on
// too, with one line: not checked on this version. A release above the pin, patch, minor or major,
// reads `newer` (0007 §1); one below it reads `older` (D1, D2). The gate admits them; it does not
// mark them tested. Anything else turns a capability off: a version that does not read as
// `major.minor.patch`, or a range that does not read. Neither turning a capability off nor the
// not-checked line is ever silent.
//
// The gate admits; it never vouches for core's undocumented text. Whether a capability acts on a
// version is the capability state's (`capability.ts`): on a version that is not the pin, a safety
// capability acts only where its run-time check passed, and the status line's capability part says
// so after the gate's words.

import type { RosterCapability, RosterGate, RosterVerdict } from '../types/index.d.ts'
import { CLAUDE_FLOOR } from './versions.gen'

/** The inclusive range of engine versions a capability was tested on. */
export type TestedRange = { readonly min: string; readonly max: string }

const LABELS: Readonly<Record<RosterCapability, string>> = {
  coreSwap: 'core swap',
}

/** A release version, as three whole numbers. */
export type Version = readonly [number, number, number]

// A release is spelled `major.minor.patch`, plain digits with no leading zero. A development
// build (`2.1.318-dev.…`) or any other spelling is unreadable, so it turns capabilities off.
const RELEASE = /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/

/** Reads `major.minor.patch` as numbers; null for anything else. */
export function parseVersion(v: unknown): Version | null {
  if (typeof v !== 'string') return null
  const m = RELEASE.exec(v)
  if (!m) return null
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

/** Compares two versions part by part, as numbers: negative, zero or positive. */
export function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1
  }
  return 0
}

/**
 * Each capability's tested range: the pinned Claude Code alone (V2, design 7.1). It is not
 * computed. A version above `max` is still on, as `newer`; one below `min` is on, as `older` (D2).
 */
export const TESTED: Readonly<Record<RosterCapability, TestedRange>> = {
  coreSwap: { min: CLAUDE_FLOOR, max: CLAUDE_FLOOR },
}

/** One capability's verdict. */
function verdict(capability: RosterCapability, version: Version | null, range: TestedRange): RosterVerdict {
  const tested = `${range.min}–${range.max}`
  const min = parseVersion(range.min)
  const max = parseVersion(range.max)
  const base = { capability, label: LABELS[capability], tested }
  if (min === null || max === null || compareVersions(min, max) > 0) {
    return { ...base, isEnabled: false, reason: 'bad-range' }
  }
  if (version === null) return { ...base, isEnabled: false, reason: 'unreadable' }
  // Every release below the tested range is admitted, not tested (D2, owner item 853).
  if (compareVersions(version, min) < 0) return { ...base, isEnabled: true, reason: 'older' }
  // Every newer release is admitted, patch, minor or major (decision 0007 §1).
  if (compareVersions(version, max) > 0) return { ...base, isEnabled: true, reason: 'newer' }
  return { ...base, isEnabled: true, reason: 'in-range' }
}

/** What `readVersionReply` found: `checked`, or `failed` with why. */
export type VersionCheck = { readonly state: 'checked' | 'failed'; readonly why: string }

/**
 * `session-version`'s run-time check, `sessionVersionReply` (V2 Task 6, fix round 1, T6-1), and the
 * gate's read of the version, in one (fix round 2). `read` is `$.session.version()`, called at each
 * session start (`register.tsx` `readGate`). The reply's `version` is read once, inside the same
 * `try`, and that one value is both checked and given to the gate: a getter cannot answer the check
 * one thing and the gate another. The check passes when the reply is an object whose `version` reads
 * as `major.minor.patch` (`parseVersion`), the one field the mod uses. It fails on no reply (the read
 * threw), a reply that is not an object, a `version` whose read threw, no `version` string, or a
 * `version` that does not read. Each failure gives the gate a value it reads as `unreadable`, so a
 * failed check always has core swap off: it never gives more than a version nobody checked.
 */
export async function readVersionReply(read: () => Promise<unknown>): Promise<{ check: VersionCheck; version: unknown }> {
  const failed = (why: string): { check: VersionCheck; version: unknown } => ({ check: { state: 'failed', why }, version: '' })
  let reply: unknown
  try {
    reply = await read()
  } catch {
    return failed('`$.session.version()` gave no reply')
  }
  if (typeof reply !== 'object' || reply === null) return failed('the reply is not an object')
  let version: unknown
  try {
    version = (reply as { version?: unknown }).version
  } catch {
    return failed("reading the reply's version threw")
  }
  if (typeof version !== 'string') return failed('the reply has no version string')
  if (parseVersion(version) === null) return { check: { state: 'failed', why: `the reply's version ${JSON.stringify(version)} does not read as major.minor.patch` }, version }
  return { check: { state: 'checked', why: `the reply's version ${JSON.stringify(version)} reads as major.minor.patch` }, version }
}

/**
 * The gate's verdict on every capability for an engine version as read (any value), against the
 * table's ranges or the ones given.
 */
export function evaluate(version: unknown, table: Readonly<Record<RosterCapability, TestedRange>> = TESTED): RosterGate {
  const read = typeof version === 'string' ? version : ''
  const parsed = parseVersion(read)
  const verdicts = (Object.keys(LABELS) as RosterCapability[]).map((c) => verdict(c, parsed, table[c]))
  return { version: read, verdicts }
}

/** Whether a capability is on. Off when the gate has not been read yet: it fails closed. */
export function isEnabled(gate: RosterGate | null, capability: RosterCapability): boolean {
  return gate?.verdicts.find((v) => v.capability === capability)?.isEnabled === true
}

/**
 * One verdict in words, naming the capability and the tested range, or, on a build that is not the
 * pin (newer or older), the version Subagent Roster was checked on (the range's `max`). It names
 * Claude Code and its version only, never a terminal or a command to run.
 */
export function describeVerdict(gate: Pick<RosterGate, 'version'>, v: RosterVerdict): string {
  const shown = gate.version === '' ? 'an unreadable version' : `"${gate.version}"`
  switch (v.reason) {
    case 'in-range':
      return `${v.label} on: Claude Code ${gate.version} is in the tested range ${v.tested}`
    case 'newer':
    case 'older': {
      const checkedOn = v.tested.slice(v.tested.indexOf('–') + 1)
      return `${v.label} on: not checked on this version: Subagent Roster was checked on Claude Code ${checkedOn}; this is ${gate.version}. If something breaks, export the report and send it.`
    }
    case 'unreadable':
      return `${v.label} off: Claude Code reports ${shown}, not a release version; tested range ${v.tested}`
    case 'bad-range':
      return `${v.label} off: its tested range ${v.tested} does not read`
  }
}

/** Whether a verdict is worth saying: a capability off, or on a build other than the one Subagent Roster was checked on. */
export function isNotable(v: RosterVerdict): boolean {
  return v.reason !== 'in-range'
}

/**
 * The status line: every capability that is off or on a build that is not the pin, in words, or, when every one
 * is in its tested range, that all are on.
 */
export function statusLine(gate: RosterGate | null): string {
  if (gate === null) return 'Subagent Roster: version not read yet; every capability is off'
  const notable = gate.verdicts.filter(isNotable)
  const shown = notable.length === 0 ? gate.verdicts : notable
  return `Subagent Roster: ${shown.map((v) => describeVerdict(gate, v)).join('; ')}`
}

/** The toast to raise, or undefined when every capability is on and in its tested range. */
export function toastLine(gate: RosterGate | null): string | undefined {
  if (gate !== null && !gate.verdicts.some(isNotable)) return undefined
  return statusLine(gate)
}

/** How the pane draws a verdict: in range as a success; anything else as a warning. */
export function verdictColor(v: RosterVerdict): 'success' | 'warning' {
  return isNotable(v) ? 'warning' : 'success'
}

/** Whether `version` is the pinned Claude Code (`CLAUDE_FLOOR`, the tested range's top), as spelled. */
export function isPin(version: string): boolean {
  return version === TESTED.coreSwap.max
}
