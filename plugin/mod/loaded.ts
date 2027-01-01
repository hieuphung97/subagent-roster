// Whether this mod instance is still the loaded one of its process (E2, issue #135, #131; T3-06). A
// reload loads the mod again in the same process and the same session. The old instance gets no event,
// and a call it had in flight still gets its answer and runs on.
//
// - The sign is Claude Code's own: a hot reload stops every `$.clock.every` of the old copy (the engine's
//   type file says so; measured on 2.1.346, seven reloads of seven:
//   `docs/research/measurements/2026-12-e2-pin.md`, (d)). `$.clock.after` proves nothing: it runs on
//   while the old copy has a hook in flight. So this instance keeps one `every`, its pulse, and a beat
//   of it says that the instance was loaded at that moment. No new instance has to write anything, so
//   no slow start, failed write or repeated number of one can let the old one go on (T3-19).
// - The pulse is set only from a hook that Claude Code just called (`noteLoaded`): the old copy is
//   called no more, so it never sets one after the reload.
// - Before an `ensure`, right before its program starts, and once more after it (`link.ts`), a new beat
//   must come: `proveLoaded`, at most `PROOF_S` seconds. With none the instance is replaced, for good. Before any other call, the last beat is at most `FRESH_MS` old, or a new one must
//   come (`isLoaded`, `broker.ts`). So an old instance's last call leaves at most `FRESH_MS` after the reload.
// - The seconds of a proof are a program's, not the clock's: no proof rests on another timer. How old
//   the last beat is, the wall clock and a timer each say, and either one is enough to ask for a new one.

import type { EngineInterface, Timer } from 'claude-code'

type Clock = Pick<EngineInterface, 'clock'>
type Runs = Pick<EngineInterface, 'process'>

/** The pulse's period: no other timer of the mod has it, so the kit can tell it (`stub.ts`). */
export const PULSE_MS = 1_100
/** How old the last beat may be for a call that starts no broker. */
const FRESH_MS = 3_000
/** How long a new beat is waited for, in seconds. */
const PROOF_S = 5
/** How many beats the pulse goes on with no hook called and no heartbeat kept: then nothing is in flight. */
const IDLE_BEATS = 600
/** A pulse with no beat for this long, in an instance that is called, is set again. */
const RESET_MS = 10_000

let pulse: Timer | undefined
let beats = 0
let idle = 0
/** The wall clock at the last beat, or when the pulse was set. */
let beatenAt = 0
/** Whether `FRESH_MS` passed since then by a timer too: the wall clock can be set back. */
let isStale = false
let staleTimer: Timer | undefined
let waiters: (() => void)[] = []

/** A hook of this instance was called just now, so it is the loaded one: the pulse is set, or kept. Never throws. */
export function noteLoaded($: Clock): void {
  idle = 0
  if (pulse !== undefined && Date.now() - beatenAt < RESET_MS) return
  pulse?.cancel()
  const see = () => {
    beatenAt = Date.now()
    isStale = false
    staleTimer?.cancel()
    staleTimer = undefined
    try {
      staleTimer = $.clock.after(FRESH_MS, () => void (isStale = true))
    } catch {
      // The wall clock alone then.
    }
  }
  try {
    const mine = $.clock.every(PULSE_MS, () => {
      if (pulse !== mine) return
      beats++
      see()
      for (const wake of waiters.splice(0)) wake()
      if (++idle < IDLE_BEATS) return
      dropPulse()
    })
    pulse = mine
    see()
  } catch {
    // No timer: nothing proves this instance, so it starts no broker.
    pulse = undefined
  }
}

function dropPulse(): void {
  pulse?.cancel()
  staleTimer?.cancel()
  pulse = undefined
  staleTimer = undefined
  isStale = false
}

/** Unit tests only: a unit file shares this module across its worlds, each with its own clock. */
export function resetPulseForTests(): void {
  isReplaced = false
  dropPulse()
}

/** The heartbeat runs, so the pulse goes on. It proves nothing and sets none. */
export function keepPulse(): void {
  idle = 0
}

/** One second of real time; whether it passed. */
async function second($: Runs): Promise<boolean> {
  try {
    return (await $.process.run(['/bin/sleep', '1'], { timeoutMs: 3_000 })).exitCode === 0
  } catch {
    return false
  }
}

/** No beat came in a whole proof: a reload replaced this instance, for good. */
let isReplaced = false

/** Whether a proof has found that. It asks nothing. */
export const isFoundReplaced = (): boolean => isReplaced

/**
 * Whether a new beat comes: `no` after `PROOF_S` seconds with none, and from then on. `unknown`: no pulse was set, or the
 * seconds could not be counted (a person's stop cut this dispatch). Never throws.
 */
export async function proveLoaded($: Runs): Promise<'yes' | 'no' | 'unknown'> {
  const from = beats
  if (isReplaced) return 'no'
  for (let i = 0; i < PROOF_S; i++) {
    if (pulse === undefined) return 'unknown'
    const passed = second($)
    await Promise.race([passed, new Promise<void>((resolve) => waiters.push(resolve))])
    if (beats > from) return 'yes'
    if (!(await passed)) return 'unknown'
  }
  isReplaced = beats === from
  return isReplaced ? 'no' : 'yes'
}

/**
 * Whether a call may leave: the last beat is fresh, or a new one comes. With no pulse there is nothing
 * in flight from before a reload, and the call goes. Never throws.
 */
export async function isLoaded($: Runs): Promise<'yes' | 'no' | 'unknown'> {
  if (!isReplaced && (pulse === undefined || (!isStale && Date.now() - beatenAt < FRESH_MS))) return 'yes'
  return proveLoaded($)
}
