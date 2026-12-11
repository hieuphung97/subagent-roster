// The mode query (A5a, design D5 and S8): the mod reads the session's permission mode with one
// fixed `$.tool.check`, a Write to an absolute path outside any working directory, and sorts the
// answer into one of three readings.
//
// - `bypass`: an object whose `decision` is `allow`, with no `rule` key and no `reason` key. This
//   is what bypassPermissions answered (measurement M7).
// - `notBypass`: `decision` `ask` or `deny`, with no `rule` key. Auto, default, acceptEdits and plan
//   answered `ask` with a `reason` and no `rule` (M7).
// - `unreadable`: every other answer: one with a `rule` (a settings rule covers the input), an
//   `allow` with a `reason` (another plugin or a hook), an unknown shape, and a throw. An unreadable
//   reading changes nothing (S8).
//
// The input is a Write, not a Bash command: acceptEdits allows a Bash input (D5). In a session
// whose working directory is `/`, acceptEdits would read as Bypass; that is a named limit.

import type { EngineInterface } from 'claude-code'

export type ModeReading = 'bypass' | 'notBypass' | 'unreadable'

/** The one input the mode query asks about, always the same. */
export const MODE_PROBE = { tool: 'Write', input: { file_path: '/subagent-roster-mode-query/probe.txt', content: '' } } as const

/** Sorts one answer of the mode query into its reading (D5, S8). */
export function readingOf(answer: unknown): ModeReading {
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return 'unreadable'
  if ('rule' in answer) return 'unreadable'
  const decision = (answer as { decision?: unknown }).decision
  if (decision === 'allow') return 'reason' in answer ? 'unreadable' : 'bypass'
  if (decision === 'ask' || decision === 'deny') return 'notBypass'
  return 'unreadable'
}

/**
 * Asks the mode query once. A throw is `unreadable`. It needs only `$.tool.check`, so the engine's
 * `$` (a `Pick<EngineInterface, 'tool'>`) and the kit's `Engine` both pass.
 */
export async function askMode($: { tool: Pick<EngineInterface['tool'], 'check'> }): Promise<ModeReading> {
  try {
    return readingOf(await $.tool.check(MODE_PROBE as never))
  } catch {
    return 'unreadable'
  }
}
