// The version gate (decision 0001 §6, as amended by decision 0007 §1): each capability is on from
// the floor up, compared numerically. The floor (`claudeCode.floor`) and the version Subagent
// Roster was built on (`claudeCode.developedOn`) come from the version table, through
// `versions.gen.ts`; the gate computes nothing from the registry. From the floor to the
// developed-on version a capability is on, in the tested range. Every newer release, patch, minor
// or major, is on too, with one line naming the build (0007 §1). Anything else turns it off: a
// version below the floor, one that does not read as `major.minor.patch`, or a range that does not
// read. Neither turning a capability off nor the newer build's line is ever silent.
//
// The gate admits; it never vouches for core's undocumented text. Whether a capability acts on a
// version is the capability state's (`capability.ts`): the approval relay stays off on every
// version whose pass signal is not measured, and the status line's capability part says so after
// the gate's words.

import type { RosterCapability, RosterGate, RosterVerdict } from '../types/index.d.ts'
import { CLAUDE_DEVELOPED_ON, CLAUDE_FLOOR } from './versions.gen'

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
 * Each capability's range: from the table's floor to the version Subagent Roster was built on.
 * Neither is computed; a version above `max` is still on, as `newer`.
 */
export const TESTED: Readonly<Record<RosterCapability, TestedRange>> = {
  coreSwap: { min: CLAUDE_FLOOR, max: CLAUDE_DEVELOPED_ON },
}

function verdict(capability: RosterCapability, version: Version | null, range: TestedRange): RosterVerdict {
  const tested = `${range.min}–${range.max}`
  const base = { capability, label: LABELS[capability], tested }
  const min = parseVersion(range.min)
  const max = parseVersion(range.max)
  if (min === null || max === null || compareVersions(min, max) > 0) {
    return { ...base, isEnabled: false, reason: 'bad-range' }
  }
  if (version === null) return { ...base, isEnabled: false, reason: 'unreadable' }
  if (compareVersions(version, min) < 0) return { ...base, isEnabled: false, reason: 'below' }
  // Every newer release is admitted, patch, minor or major (decision 0007 §1).
  if (compareVersions(version, max) > 0) return { ...base, isEnabled: true, reason: 'newer' }
  return { ...base, isEnabled: true, reason: 'in-range' }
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
 * One verdict in words, naming the capability and the tested range, or, on a newer build, the
 * version Subagent Roster was built on (the range's `max`). It names Claude Code and its version
 * only, never a terminal or a command to run, so it reads the same on every surface.
 */
export function describeVerdict(gate: Pick<RosterGate, 'version'>, v: RosterVerdict): string {
  const shown = gate.version === '' ? 'an unreadable version' : `"${gate.version}"`
  switch (v.reason) {
    case 'in-range':
      return `${v.label} on: Claude Code ${gate.version} is in the tested range ${v.tested}`
    case 'newer': {
      const developedOn = v.tested.slice(v.tested.indexOf('–') + 1)
      return `${v.label} on: Subagent Roster was built on Claude Code ${developedOn}; this is ${gate.version}. If something breaks, export the report and send it.`
    }
    case 'below':
      return `${v.label} off: Claude Code ${gate.version} is below the tested range ${v.tested}`
    case 'unreadable':
      return `${v.label} off: Claude Code reports ${shown}, not a release version; tested range ${v.tested}`
    case 'bad-range':
      return `${v.label} off: its tested range ${v.tested} does not read`
  }
}

/** Whether a verdict is worth saying: a capability off, or on a build newer than the one Subagent Roster was built on. */
export function isNotable(v: RosterVerdict): boolean {
  return v.reason !== 'in-range'
}

/**
 * The status line: every capability that is off or on a newer build, in words, or, when every one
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
