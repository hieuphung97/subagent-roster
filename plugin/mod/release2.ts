// Release 2's three state keys (V2, Task 1; S-1 of the safety review). `register.tsx` clears them at
// `session.start` (`clearRelease2`); the `session.end` hook in `roster.ts` writes again, after its
// `EndSession` and unawaited, what the start could not clear (`clearRelease2AtEnd`). No key is ever read.

import type { EngineInterface } from 'claude-code'

import { eventLog } from './agent'
import { writeLine } from './eventlog'

// Release 2's records in `$.state` (the instance mark, the broker-session record and the late note
// of its reload carry), which `$.state` keeps across a reload into this release: never read, and each written null
// at `session.start` (`clearRelease2`; V2, Task 1), so no broker session's nonce stays readable there.
// A refused write is tried again at once, then at `session.end` (S-1; `docs/named-limits.md`).
const RELEASE_2_INSTANCE = { plugin: 'subagent-roster', key: 'instance' } as const
const RELEASE_2_RECORD = { plugin: 'subagent-roster', key: 'brokerSession' } as const
const RELEASE_2_LATE = { plugin: 'subagent-roster', key: 'lateAgents' } as const

/** Release 2's three keys, by name. */
const RELEASE_2_KEYS = ['instance', 'brokerSession', 'lateAgents'] as const
type Release2Key = (typeof RELEASE_2_KEYS)[number]

/** Writes one of release 2's keys null. Never reads it. */
function writeNull($: EngineInterface, key: Release2Key): Promise<unknown> {
  if (key === 'instance') return $.state.set(RELEASE_2_INSTANCE, null)
  if (key === 'brokerSession') return $.state.set(RELEASE_2_RECORD, null)
  return $.state.set(RELEASE_2_LATE, null)
}

/**
 * The keys whose null write the store refused twice at this instance's start (S-1): each is written
 * null once more at its `session.end`, after `EndSession`, then dropped from here.
 */
let release2Left: Release2Key[] = []

/**
 * Writes each of `keys` null, unread. A refused write is logged by the key's name and `attempt`, with
 * no value. Returns the keys whose write was refused. Never throws.
 */
async function writeRelease2Null($: EngineInterface, keys: readonly Release2Key[], attempt: 'start' | 'retry' | 'end'): Promise<Release2Key[]> {
  const refused: Release2Key[] = []
  for (const key of keys) {
    try {
      await writeNull($, key)
    } catch {
      refused.push(key)
      await writeLine($, eventLog, { t: 'release2Clear', key, attempt }).catch(() => undefined)
    }
  }
  return refused
}

/**
 * At `session.start`: writes release 2's three state keys null, unread. A refused key is written null
 * once more at once; a key refused again waits for this instance's `session.end`
 * (`clearRelease2AtEnd`). Never throws.
 */
export async function clearRelease2($: EngineInterface): Promise<void> {
  const refused = await writeRelease2Null($, RELEASE_2_KEYS, 'start')
  release2Left = refused.length > 0 ? await writeRelease2Null($, refused, 'retry') : []
}

/**
 * At `session.end`, after `EndSession`, unawaited (S-2): the keys the start left are written null once
 * more. Nothing is tried after this, whether it lands or not (`docs/named-limits.md`). Never rejects.
 */
export async function clearRelease2AtEnd($: EngineInterface): Promise<void> {
  const left = release2Left
  release2Left = []
  if (left.length > 0) await writeRelease2Null($, left, 'end')
}
