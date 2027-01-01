// The toast of a native run (A6 design D5; clauses S8 and S9): one toast in a session for each
// reason why a subagent runs on the session's own account. The told reasons live in this module's
// memory alone, so a reload starts them empty (a named limit).

import type { EngineInterface } from 'claude-code'

import { toastText } from './capability'

/** Why a subagent runs natively, one for each toast (texts 1 to 8 and 16 to 19 of the design; a fork's three are those of F1's design, 9.2). */
export type NativeReason =
  | 'mode'
  | 'sandboxOn'
  | 'sandboxUnchecked'
  | 'workflow'
  | 'fork'
  | 'teammate'
  | 'custom'
  | 'noBroker'
  | 'coreSwapOff'
  | 'policy'
  | 'settingsUnread'
  | 'poolCannotStart'
  | 'forkNoTranscript'
  | 'forkCannotStart'

/** The owner's words for each reason, without the prefix. They are fixed: none takes a word from the call or the session (S9). */
export const NATIVE_TEXT: Readonly<Record<NativeReason, string>> = {
  mode: "subagents run on this session's account, because this permission mode is not supported yet. Switch to Bypass permissions or Auto mode to use your extra Claude accounts.",
  sandboxOn: "subagents run on this session's account, because Claude Code's sandbox is not supported yet. Turn the sandbox off to use your extra Claude accounts.",
  sandboxUnchecked: "subagents run on this session's account, because Subagent Roster could not check Claude Code's sandbox setting on this Claude Code version.",
  workflow: "a Workflow's subagents run on this session's account, because Workflows are not supported yet.",
  fork: "a fork that a subagent or a Workflow starts runs on this session's account, because only a fork of the main conversation is supported yet.",
  teammate: "a teammate runs on this session's account, because teammates are not supported yet.",
  custom: "a custom subagent runs on this session's account, because custom subagents are not supported yet.",
  noBroker: "subagents run on this session's account, because Subagent Roster could not start.",
  coreSwapOff: "subagents run on this session's account, because this Claude Code version is not supported.",
  policy: "subagents run on this session's account, because your organization's managed settings are not supported yet.",
  settingsUnread: "subagents run on this session's account, because Subagent Roster could not read Claude Code's settings.",
  poolCannotStart: "subagents run on this session's account, because Subagent Roster could not start one on your extra Claude accounts.",
  forkNoTranscript: "a fork runs on this session's account, because this session keeps no transcript on this machine.",
  forkCannotStart: "a fork runs on this session's account, because Subagent Roster could not start it on your extra Claude accounts.",
}

export const NATIVE_TOAST_MS = 10_000

/**
 * The reasons already told, by session generation. Every generation this instance has seen stays: a
 * hook can outlive any number of session changes, and a forgotten set would tell its reason again.
 */
const told = new Map<number, Set<NativeReason>>()

/** The told set of `generation`. */
function toldIn(generation: number): Set<NativeReason> {
  const known = told.get(generation)
  if (known !== undefined) return known
  const made = new Set<NativeReason>()
  told.set(generation, made)
  return made
}

/**
 * Raises the toast of `reason`, once in the session `generation` (the one the spawn's hook began in).
 * `surfaces` is what `toastSurfaces` answered. It has no await, so of two spawns at once one tells.
 * The mark comes before the toast. A throw at the mark or at the toast takes the mark back, and the
 * next native run for that reason tries again. Never throws.
 */
export function tellNative($: Pick<EngineInterface, 'ui'>, reason: NativeReason, generation: number, surfaces: readonly string[] | undefined): void {
  const reasons = toldIn(generation)
  if (reasons.has(reason)) return
  try {
    reasons.add(reason)
    $.ui.toast(toastText(`Subagent Roster: ${NATIVE_TEXT[reason]}`, surfaces), { timeoutMs: NATIVE_TOAST_MS })
  } catch {
    reasons.delete(reason)
  }
}

/** Unit rows only: a new instance's memory. */
export function forgetNativeNoticesForTests(): void {
  told.clear()
}
