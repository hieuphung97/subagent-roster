// The person's Auto rules (A5a, design D11; S17, S19): at each start of a pooled Claude worker the
// mod joins the `autoMode` key of the settings layers `user`, `flag` and `policy` as Claude Code
// does, and sends the result to the broker as the request's `autoRules`. The broker gives it to
// the worker as `--settings {"autoMode":…}` text.
//
// - Each of the four lists is the user's entries, then the flag's, then the policy's, of the
//   layers that hold the key. No entry is changed: `"$defaults"` is carried as written. A present
//   empty list is carried as empty. A list no layer holds is absent.
// - `classifyAllShell` is `true` when one layer sets it `true`; else absent.
// - A key `deny` inside `autoMode` is left out, as Claude Code leaves it out.
// - Nothing else of a layer leaves the mod (S17).
// - What cannot be joined refuses the start (S19): an `autoMode` that is not an object, a key
//   that is not one of the five or `deny`, a list that is not an array, an entry that is not a
//   string, a `classifyAllShell` that is not a boolean. So do rules whose text is longer than
//   `AUTO_RULES_MAX` bytes of UTF-8.
//
// T17 refuses a spawn. The two `…_STOPPED` texts, the owner's words of 2026-12-09, end the turn
// of an agent that exists: a held message's turn, a Workflow retry, a limit continue.

import { AUTO_RULES_MAX, type AutoRules } from './contract.gen'
import type { Layers } from './settings'

/**
 * The longest Auto rules a start carries, as the JSON text `{"autoMode":{…}}`, in bytes of UTF-8:
 * the broker's own bound, `AUTO_RULES_MAX` of `roster-contract`, generated into `contract.gen`. The
 * broker refuses a longer text with 400 `auto-rules-too-long`.
 */
export { AUTO_RULES_MAX }

/** T17, first sentence pair: a spawn whose rules cannot be read or joined. */
export const AUTO_RULES_DENY =
  "Subagent Roster: your Auto mode rules could not be read from Claude Code's settings, so no agent was started. A pooled agent runs only with this session's Auto rules."

/** T17, second: a spawn whose rules are over the bound. */
export const AUTO_RULES_LONG_DENY =
  'Subagent Roster: your Auto mode rules are too long to give to a pooled agent, so no agent was started.'

/** The owner's words of 2026-12-09: T17 for an agent that exists. */
export const AUTO_RULES_STOPPED =
  "Subagent Roster: your Auto mode rules could not be read from Claude Code's settings, so this agent was stopped. Send it a message to continue."

/** The owner's words of 2026-12-09: T17's second sentence for an agent that exists. */
export const AUTO_RULES_LONG_STOPPED =
  'Subagent Roster: your Auto mode rules are too long to give to a pooled agent, so this agent was stopped.'

/** The three layers whose `autoMode` reaches a worker, in Claude Code's order. */
export const AUTO_RULES_SOURCES = ['user', 'flag', 'policy'] as const

const LISTS = ['allow', 'soft_deny', 'hard_deny', 'environment'] as const
type ListKey = (typeof LISTS)[number]

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Joins `autoMode` from the three layers (D11). `{}` when no layer holds `autoMode`; `{ rules }`
 * with only the keys some layer set; `{ deny }` with T17's sentence when they cannot be joined or
 * are too long.
 */
export function joinAutoRules(layers: Pick<Layers, 'user' | 'flag' | 'policy'>): { rules?: AutoRules } | { deny: string } {
  const lists: Partial<Record<ListKey, string[]>> = {}
  let classifyAllShell = false
  let any = false
  for (const source of AUTO_RULES_SOURCES) {
    const layer = layers[source]
    if (!isObject(layer) || layer.autoMode === undefined) continue
    const mode = layer.autoMode
    if (!isObject(mode)) return { deny: AUTO_RULES_DENY }
    any = true
    for (const [key, value] of Object.entries(mode)) {
      if (key === 'deny') continue
      if (key === 'classifyAllShell') {
        if (typeof value !== 'boolean') return { deny: AUTO_RULES_DENY }
        if (value) classifyAllShell = true
        continue
      }
      if (!(LISTS as readonly string[]).includes(key)) return { deny: AUTO_RULES_DENY }
      if (!Array.isArray(value) || !value.every((e) => typeof e === 'string')) return { deny: AUTO_RULES_DENY }
      const k = key as ListKey
      lists[k] = [...(lists[k] ?? []), ...(value as string[])]
    }
  }
  if (!any) return {}
  // The broker's key order, so the mod's bound and the broker's count the same bytes.
  const rules: AutoRules = {}
  for (const k of LISTS) if (lists[k] !== undefined) rules[k] = lists[k]
  if (classifyAllShell) rules.classifyAllShell = true
  if (new TextEncoder().encode(JSON.stringify({ autoMode: rules })).length > AUTO_RULES_MAX) {
    return { deny: AUTO_RULES_LONG_DENY }
  }
  return { rules }
}
