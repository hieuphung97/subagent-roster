// The session's link to the broker: the nonce, the broker `ensure` last found ready, and the
// gate's `coreSwap` as read at `session.start`. Module state, shared by the status pane and the
// Roster agents. A reload of the module makes a new nonce, which the next `ensure` registers.

import { atom, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { RosterBroker } from '../types/index.d.ts'
import { giveUp, holdNext, originOf, sessionOf, type BrokerLink, type Origin, type Reply } from './broker'
import { PROTOCOL_VERSION } from './contract.gen'
import { redrawStatus } from './capability'
import { brokerPath, ensure, isConfigured, newSession, type NoBroker } from './ensure'
import { proveLoaded } from './loaded'
import { fateOf, goneAs } from './succession'
import { blockSession, checkShipped, currentPair, ensureExecutable, FILES_LINE, isGone, isShipped, MARKER_UNREADABLE, readMarkerState, sessionBlock, setPair } from './pair'

// State references are literals: the engine's scan reads them from the source.
export const broker = atom({ plugin: 'subagent-roster', key: 'broker' } as const, { state: 'idle' } as const)

// The session nonce lives in this module only; the broker stores its SHA-256.
let session: ReturnType<typeof newSession> | undefined
// The broker the last `ensure` found ready, which the Roster agents call with the nonce.
let ready: BrokerLink | undefined
// The session nonce's SHA-256: the broker's name for this session.
let sessionHash: string | undefined
// The gate's `coreSwap` as read at `session.start`; off until then.
let coreSwapOn = false
// Why one of core swap's in-use checks failed in this process (D1, design 5.3); undefined while none did.
let coreSwapFailure: string | undefined
// The engine version `session.start` read, for checks that are pinned per version.
let engineVersion = ''
// What the mod keeps of Claude's sandbox-enabled reading on a version whose reading it mirrors from
// 2.1.323 (`settings.ts` `noteSandboxHold`; M2c Task 2j): the sources an earlier read answered with
// content (`seen`, undefined before the first read), whether the sandbox was enabled at the last read
// that decided it (`wasEnabled`), whether it is held on now (`held`), and the sources read as newly
// unreadable (`newly`). It lasts for this load of the mod: a reload starts without it (row 118), and
// `/clear` keeps it. A gate that turns core swap off clears it, and so does a unit test's
// `setCoreSwap(false)` (the Task 2i review's M4: a unit file shares this module across its rows).
export type SandboxHold = { readonly seen: readonly string[] | undefined; readonly wasEnabled: boolean; readonly held: boolean; readonly newly: readonly string[] }
const NO_HOLD: SandboxHold = { seen: undefined, wasEnabled: false, held: false, newly: [] }
let sandboxHold: SandboxHold = NO_HOLD

/** The session nonce's SHA-256 once `ensure` ran; undefined before. */
export function currentNonceHash(): string | undefined {
  return sessionHash
}

/** The broker as the last `ensure` found it ready, with the session nonce. */
export function currentLink(): BrokerLink | undefined {
  return ready
}

/** How long a call to the spawn hook waits for the mod's start at most (issue #126): 5 s, V1's `ADOPTION_WAIT_MS`. */
export const START_WAIT_MS = 5_000

/**
 * Whether core swap is on: the gate's verdict, unless one of core swap's in-use checks failed in
 * this process (`failCoreSwap`; D1, design 5.3).
 */
export function isCoreSwapOn(): boolean {
  return coreSwapOn && coreSwapFailure === undefined
}

/**
 * Why one of core swap's in-use checks failed in this process (D1, design 5.3), or undefined. It
 * lasts for this load of the mod: no session start and no later check clears it.
 */
export function coreSwapFailed(): string | undefined {
  return coreSwapFailure
}

/**
 * A shape check of core swap failed (a broken engine contract; D1, design 5.3): core swap is off
 * for the rest of this load of the mod, with the reason. The first reason stays. Returns whether
 * this call turned it off. Agents already routed are not touched here: their steps stay the mod's.
 */
export function failCoreSwap(why: string): boolean {
  if (coreSwapFailure !== undefined) return false
  coreSwapFailure = why
  return true
}

/** Unit tests only: forget a failure of core swap's in-use checks. */
export function resetCoreSwapFailureForTests(): void {
  coreSwapFailure = undefined
}

/** Sets the gate's verdict, from a start of this instance or a unit test's call. */
export function setCoreSwap(on: boolean, version = '', start = 0): void {
  coreSwapOn = on
  engineVersion = version
  if (!on) sandboxHold = NO_HOLD
  isGateSet = true
  gateStart = start
  // The start that sets the gate is in flight as it does (V2-T2-21).
  isGateStartDone = false
  wakeGateWaiters()
}

// Issue #126: until a start of this instance sets the gate, `coreSwapOn` is no verdict. Until the
// first verdict, a call to the spawn hook waits at the hook's entry (`awaitStartInFlight`), at most
// the bound its caller names, before the hook reads anything: in the instance's first window (from
// the instance's start, as its `instance` line records it, before any start began: the live order,
// where a resume came 28 ms after the instance's start and `session.start` began at 43 ms), and while
// a start is in flight. A start is in flight until it has finished: until its `done` settles (set
// after its own `ensure` and its registration of the agent types (V2-T2-19), or in its `finally`
// when it throws), not when it sets the gate (6R-22).
// Once the start whose gate is in use has ended (its `ensure` included; V2-T2-1, V2-T2-24), no call
// waits at its arrival until a later start sets the gate again: a later start (a `/clear`, a second
// full start) is not waited for before its gate, and the base admits on the earlier verdict (V1's named limit, 6R-1 to 6R-3; its pins were rows of the hand-over
// family's test files, which V2 removed). Starts are counted, not kept (6R-19): only the newest
// one's state is held. A call that need not wait does not yield: the hook's body runs in the
// microtask the call came in, as at 3036eb9a (6R-24).
/** Whether a start of this instance has set the gate (`setCoreSwap`; a unit test's call counts). */
let isGateSet = false
/** The number of the start that set the gate last (`setCoreSwap`'s `start`); 0 for none, or for a unit test's call. */
let gateStart = 0
/**
 * Whether that start (`gateStart`) has ended (V2-T2-1, V2-T2-17, V2-T2-21, V2-T2-24). Until then, a
 * call waits for it, even once it has set the gate: it has not run its `ensure` yet. Only that start
 * settles it, at its own end: another start that ends meanwhile settles nothing. A start that sets
 * the gate later takes over, and clears it.
 */
let isGateStartDone = false
/** The number of the newest start of this instance that began (`beginStart`); 0 before the first. */
let newestStart = 0
/** Whether the newest start has finished: its `done` settled. */
let isNewestDone = false
/**
 * When this instance started, on the wall clock: its event log's `startedAt`, which its `instance`
 * line records (`openFirstWindow`, 6R-23). Before any instance, no window is open.
 */
let instanceStartedAt = Number.NEGATIVE_INFINITY
/**
 * The newest start's number when the first window opened (`openFirstWindow`): the starts up to it
 * began before the window. A start that began before it and failed with no verdict does not close
 * the window (6R-25).
 */
let windowBase = 0
/**
 * Whether the instance's first window has closed with no start heard: a waiter's bound passed
 * before any start began. The window also closes once a start begins, and at the bound after the
 * instance's start.
 */
let isFirstWindowShut = false
/** Wakes every waiter to look again; replaced at each wake. */
let wakeAll: () => void = () => undefined
let gateChanged = new Promise<void>((resolve) => (wakeAll = resolve))

function wakeGateWaiters(): void {
  const wake = wakeAll
  gateChanged = new Promise<void>((resolve) => (wakeAll = resolve))
  wake()
}

/** Whether a start of this instance has set the gate: `isCoreSwapOn` is then its verdict. */
export function isGateKnown(): boolean {
  return isGateSet
}

/**
 * `registerRoster` only, as the instance's event log opens: the instance started at `at` (its
 * `instance` line's `startedAt`). Its first window is measured from then (6R-23). While no start has
 * set the gate, the window is the registration's own: a start that began before it does not close
 * it (6R-25). Once a verdict is set, nothing waits, and the window's base stays as it was (6R-3).
 */
export function openFirstWindow(at: number): void {
  instanceStartedAt = at
  isFirstWindowShut = false
  if (!isGateSet) windowBase = newestStart
}

/**
 * `session.start` only, before anything it awaits: a start of this instance is in flight until
 * `done`, the start's own promise that it finished, settles. Returns its number. An older start's
 * finish never ends a wait for a newer one (6R-18, 6R-21).
 */
export function beginStart(done: Promise<unknown>): number {
  const start = ++newestStart
  isNewestDone = false
  const finished = () => {
    if (start === newestStart) isNewestDone = true
    if (start === gateStart) isGateStartDone = true
    wakeGateWaiters()
  }
  void done.then(finished, finished)
  wakeGateWaiters()
  return start
}

/**
 * Whether a start is in flight: the newest start has not finished, or the start whose gate is in use
 * has not finished (V2-T2-21). The one test of both `mustWaitAtEntry` and `awaitStartInFlight`. So a
 * newer start that ends, a throw before its gate included, does not end a wait for the start that
 * set the gate and has not run its `ensure`; and an older start that ends does not end a wait for a
 * newer one (6R-18, 6R-21).
 */
function isStartInFlight(): boolean {
  return (newestStart > 0 && !isNewestDone) || (gateStart > 0 && !isGateStartDone)
}

/** Whether a call that arrives now is in the instance's first window: no start began in it yet, within `ms` of the instance's start. */
function isInFirstWindow(ms: number): boolean {
  if (newestStart > windowBase || isFirstWindowShut) return false
  if (Date.now() - instanceStartedAt >= ms) isFirstWindowShut = true
  return !isFirstWindowShut
}

/**
 * Whether a call that reaches the spawn hook now must wait at its entry (issue #126): no start has
 * set the gate, and a start is in flight or the call is in the instance's first window; or the start
 * whose gate is in use has not ended (between its gate and its `ensure`; V2-T2-1, V2-T2-24), the
 * test the wait itself uses. Decided at once, with no await, so a call that need not wait runs the hook in the
 * microtask it came in (6R-24).
 */
export function mustWaitAtEntry(ms: number): boolean {
  if (isGateSet) return !isGateStartDone && isStartInFlight()
  return isStartInFlight() || isInFirstWindow(ms)
}

/**
 * The spawn hook's wait at its entry, for a call that `mustWaitAtEntry` holds. It waits until the
 * newest start and the start whose gate is in use have finished (`isStartInFlight`; before any start
 * began in the first window, until the first verdict),
 * or until `ms` from the call, whichever comes first. A start that begins during the wait is waited
 * for in the same bound: the wait is never longer than `ms`. A bound that passes with no start heard
 * in the window shuts the first window. Returns whether the bound ended the wait with the start
 * still unfinished, or no bound could be armed (V2-T2-20): that call takes the startup refusal,
 * whatever a start sets later (6R-9, 6R-21). Never throws.
 */
export async function awaitStartInFlight($: Pick<EngineInterface, 'clock'>, ms: number): Promise<boolean> {
  // While a start is in flight, the call waits for its finish; before any start began in the first
  // window, for the first verdict.
  const isWaiting = () => isStartInFlight() || (newestStart === windowBase && !isGateSet)
  let isPast = false
  let timer: { cancel(): void } | undefined
  try {
    timer = $.clock.after(ms, () => {
      isPast = true
      if (newestStart === windowBase) isFirstWindowShut = true
      wakeGateWaiters()
    })
    while (!isPast && isWaiting()) await gateChanged
    return isWaiting()
  } catch {
    // No timer, so no bound (V2-T2-20): the call counts as one whose wait reached its bound, and is
    // refused. It never goes on as if it need not wait.
    return true
  } finally {
    timer?.cancel()
  }
}

/** What the mod keeps of Claude's sandbox-enabled reading (`settings.ts` `noteSandboxHold`). */
export function currentSandboxHold(): SandboxHold {
  return sandboxHold
}

/** Records what the last settings read decided (`settings.ts` `noteSandboxHold`). */
export function setSandboxHold(next: SandboxHold): void {
  sandboxHold = next
}

/** Unit tests only: forget the hold without changing the gate (`settings.ts` `resetSandboxHoldForTests`). */
export function releaseSandboxHoldForTests(): void {
  sandboxHold = NO_HOLD
}

/** The engine version as `session.start` read it (`''` before then, or when unreadable). */
export function currentEngineVersion(): string {
  return engineVersion
}

/** Unit tests only: the broker link as if `ensure` had found it ready (undefined: none); the status line's broker part forgotten. */
export function adoptLinkForTests(link: BrokerLink | undefined): void {
  ready = link
  isBrokerDown = false
}

/** The status line's words for a broker that could not be started or reached (the pane's own line). */
export const BROKER_DOWN_LINE = 'The broker could not be reached.'

/** Whether the latest `ensure` failed (a block, which says its own line, and a person's cut aside). */
let isBrokerDown = false

/** The status line's broker part (design round 2, P1; `capability.ts` `needsLine`): `BROKER_DOWN_LINE` while the latest `ensure` failed, else undefined. */
export function brokerDownLine(): string | undefined {
  return isBrokerDown ? BROKER_DOWN_LINE : undefined
}

/** Notes whether the broker is down; redraws the status line when that changed. */
function noteBrokerDown($: EngineInterface, isDown: boolean): void {
  if (isDown === isBrokerDown) return
  isBrokerDown = isDown
  redrawStatus($)
}

/**
 * Runs `ensure` against the session's pair, or the configured, shipped or development broker, and stores
 * what it found. `mayStart` is asked right before the program starts: false starts nothing and changes nothing.
 * The answer alone says whether this start showed that no broker runs (`ensure.ts` `NoBroker`): it is never stored.
 */
export async function runEnsure($: EngineInterface, configured: unknown, mayStart?: () => Promise<boolean>): Promise<RosterBroker & { noBroker?: NoBroker }> {
  // Install, C3 (`pair.ts`): a session whose pair an update broke starts nothing and runs nothing.
  const blocked = sessionBlock()
  if (blocked !== undefined) {
    const failed: RosterBroker = { state: 'failed', path: currentPair()?.path ?? '', reason: blocked }
    await update($, broker, () => failed)
    noteBrokerDown($, false)
    return failed
  }
  // The session's pair once known: the broker it started with. Else the option,
  // the shipped broker (with a release's marker; its bit checked before its first start), or the
  // development build.
  const own = currentPair()
  let path: string
  let isMarkerUnreadable = false
  let refused: string | undefined
  if (own !== undefined) {
    path = own.path
    // The pair's shipped broker: its links are checked again before this start (`pair.ts` `checkShipped`).
    if (isShipped(own)) refused = await checkShipped($, own.path, own.root)
  } else {
    const read = isConfigured(configured) ? { marker: undefined, isUnreadable: false } : await readMarkerState($, $.plugin.root)
    path = brokerPath($.plugin.root, configured, read.marker)
    isMarkerUnreadable = read.isUnreadable
    if (read.marker !== undefined) refused = await ensureExecutable($, path, $.plugin.root)
  }
  // A shipped broker whose path is a link, leads outside the plugin folder or cannot be checked is never
  // started (`pair.ts` `ensureExecutable`).
  if (refused !== undefined) {
    const failed: RosterBroker = { state: 'failed', path, reason: refused }
    ready = undefined
    await update($, broker, () => failed)
    noteBrokerDown($, true)
    return failed
  }
  let before: RosterBroker | undefined
  await update($, broker, (was: RosterBroker): RosterBroker => {
    before = was
    return { state: 'starting', path }
  })
  session ??= newSession()
  const { nonce, nonceHash } = await session
  sessionHash = nonceHash
  if (mayStart !== undefined && !(await mayStart())) {
    if (before !== undefined) await update($, broker, () => before!)
    return { state: 'failed', path, reason: 'this mod instance is no longer the current one' }
  }
  const ensured = await ensure($, path, nonceHash)
  // A dispatch a person's stop cut (M2c Task 7j, the Task 7i review's LC7i-1; `broker.ts`
  // `isAbortError`): its `ensure` failed for that cut alone, so it changes neither the link nor the
  // broker state (put back as it was). The abort's own `turn.complete` keeps the link and acts.
  if (ensured.cut === true) {
    if (before !== undefined) await update($, broker, () => before!)
    return { state: 'failed', path, reason: CUT_REASON }
  }
  const { cut: _cut, noBroker, ...ensuredResult } = ensured
  // A marker that is there but could not be read was taken as none (spec 5.2): a failed start says so.
  const result: RosterBroker =
    ensuredResult.state === 'failed' && isMarkerUnreadable ? { ...ensuredResult, reason: `${ensuredResult.reason}; ${MARKER_UNREADABLE}` } : ensuredResult
  // The pair's shipped broker file is gone (an update's clean-up removed the old version folder):
  // this session starts no new agent, and says so once (`pair.ts` `FILES_LINE`).
  const isFilesGone = result.state !== 'ready' && own !== undefined && isShipped(own) && (await isGone($, own.path))
  if (result.state === 'ready') {
    ready = { socket: result.socket, nonce }
  } else if (!(own !== undefined && ready !== undefined && isFilesGone)) ready = undefined
  // Else the link is kept (review focus 4): the broker it names may still serve the work already
  // running, whose heartbeat and polls go on there; a new create is refused by the block.
  if (result.state === 'ready' && own === undefined) setPair({ path, root: $.plugin.root, protocol: PROTOCOL_VERSION })
  if (isFilesGone) await blockSession($, FILES_LINE)
  await update($, broker, () => result)
  noteBrokerDown($, result.state === 'failed' && !isFilesGone)
  return noBroker === undefined ? result : { ...result, noBroker }
}

/** What a `runEnsure` through a cut dispatch answers: the link and the broker state are left as they were. */
const CUT_REASON = "a person's stop cut this dispatch, so its broker calls failed for that alone; the link is kept as it was"

/**
 * Whether this instance cannot prove that it is the current one (E2, #135): a reload replaced it (#131;
 * `loaded.ts`), or its conversation went on elsewhere (`succession.ts` `fateOf`). Each sign is
 * Claude Code's own and is read without the broker, which may have forgotten them both. The
 * conversation's is read last, after the pulse's wait (T3-16). It ends within a fixed time: 5 s for the
 * pulse, 2 s for the row, and the time limits of the programs. Never throws.
 */
export async function isSuperseded($: EngineInterface): Promise<boolean> {
  return (await proveLoaded($)) !== 'yes' || (await fateOf($)) !== 'here'
}

/**
 * `isSuperseded`, before a reconnect (design 13.7 (2), T3-06): when the look found this session's own
 * row, the succession is declared to the broker this instance last reached, in a sending window of its
 * own, however long the look took. `from`: the event that led here. Never throws.
 */
export async function isSupersededSaid($: EngineInterface, from: Origin): Promise<boolean> {
  if (!(await isSuperseded($))) return false
  try {
    const link = ready
    const s = (await sessionOf($, from)) ?? from.session
    if (link === undefined || s.left !== undefined || goneAs(s.id) === undefined) return true
    const hold = holdNext($, s)
    try {
      await giveUp($, link, s, hold.isOpen)
    } finally {
      hold.release()
    }
  } catch {
    // Not said: the next look says it.
  }
  return true
}

/**
 * The second look, after `ensure` registered this instance's session at `link` (fix round 3, T3-06 and
 * T3-16): no check before an act can rule out what happens right after it. When the conversation went
 * on elsewhere or is not proved to be here, or a reload replaced this instance, the session just
 * registered is given up at once (`broker.ts` `giveUp`), so nothing of it keeps an agent alive. Seconds
 * that cannot be counted give no link, and end nothing. The conversation's sign is read last here too.
 * Never throws.
 */
async function isStillCurrent($: EngineInterface, link: BrokerLink, from: Origin): Promise<boolean> {
  const loaded = await proveLoaded($)
  const fate = await fateOf($)
  if (loaded === 'yes' && fate === 'here') return true
  if (ready === link) ready = undefined
  const s = (await sessionOf($, from)) ?? from.session
  if (loaded !== 'no' && goneAs(s.id) === undefined) return false
  const hold = holdNext($, s)
  try {
    await giveUp($, link, s, hold.isOpen)
  } finally {
    hold.release()
  }
  return false
}

/**
 * Runs `ensure` again with the session's nonce hash; the link once the broker is ready, marked
 * `isStarted` when `roster-broker start` started a new broker (claude-pool step 4, T5a: a restart).
 * `ensure` itself has then marked every live Claude agent for a claim (Install, C2).
 */
export async function reEnsure($: EngineInterface, configured: unknown): Promise<(BrokerLink & { isStarted?: true }) | undefined> {
  return (await reEnsureTold($, configured)).link
}

/**
 * `reEnsure`, answering also whether its own start showed that no broker runs (A6, S15;
 * `rostersettings.ts` `readForSpawn`). `noBroker` comes from this start's own failure alone: never from
 * a start that was not tried, nor from a link that is missing after a start that ended well (another
 * start's failure cleared it). `isUnproved`: it gave no link because this instance is not proved to be the
 * current one: a reload replaced it, its conversation went on elsewhere, or a proof could not tell (F1).
 */
export async function reEnsureTold($: EngineInterface, configured: unknown): Promise<{ link: (BrokerLink & { isStarted?: true }) | undefined; noBroker: boolean; isUnproved?: true }> {
  // E2 (#135): a superseded instance starts no broker and registers its old session with none,
  // whatever call led here (a late 401 above all). Read here, after the answer and before `ensure`,
  // and once more after it.
  const from = originOf($)
  if (await isSupersededSaid($, from)) return { link: undefined, noBroker: false, isUnproved: true }
  // A reload may have come while the conversation's sign was read: one more beat, right before the program.
  let isProved = true
  const result = await runEnsure($, configured, async () => (isProved = (await proveLoaded($)) === 'yes'))
  if (!isProved) return { link: undefined, noBroker: false, isUnproved: true }
  if (result.noBroker !== undefined) return { link: undefined, noBroker: true }
  const link = ready
  if (result.state !== 'ready' || link === undefined) return { link: undefined, noBroker: false }
  if (!(await isStillCurrent($, link, from))) return { link: undefined, noBroker: false, isUnproved: true }
  return { link: result.registered === 'started' ? { ...link, isStarted: true } : link, noBroker: false }
}

/** A `down` whose connection was never made: no broker read the request (`ENOENT`, `ECONNREFUSED`). */
const UNREACHED = /\b(ENOENT|ECONNREFUSED)\b/

/**
 * Whether no broker ran the request (Install, C2; spec 5.4.1 I3): a `down` that no person's stop cut
 * and whose connection was never made, or a 503 `broker-stopping`, the answer of a broker that is
 * ending (idle, or by `stop`) and ran nothing for it. A `down` that may have reached a broker (a reply
 * cut after the request was written) and every other answer are not: they are never sent again.
 */
export function isUnreached(r: Reply<unknown>): boolean {
  if (r.kind === 'down') return r.cut !== true && UNREACHED.test(r.message)
  return r.kind === 'http' && r.status === 503 && r.code === 'broker-stopping'
}

/** What a request sent through `retryUnreached` came to: the answer, and the `ensure` it ran, if any. */
export type Retried<T> = {
  reply: Reply<T>
  /** Set once the request's one `ensure` ran: its link, or undefined when it found no broker. A caller's own fallback runs no other. */
  ensured?: { fresh: (BrokerLink & { isStarted?: true }) | undefined }
}

/**
 * Sends a request, and once more after one `ensure` when no broker ran it (Install, C2; I3): a broker
 * that ended idle is started again and the request goes on, with nothing shown. `send` gets the link
 * and whether this is the second send (a create then takes a new key). `between`, when given, runs
 * after the `ensure` and before the second send; false keeps the first answer. A second answer of
 * any kind is the caller's, as today: no loop. An `ensure` that started a new broker marks every live
 * Claude agent for a claim before its next turn (`ensure.ts` `ensure`). Never throws for a broker failure.
 */
export async function retryUnreached<T>(
  $: EngineInterface,
  configured: unknown,
  link: BrokerLink,
  send: (link: BrokerLink, again: boolean) => Promise<Reply<T>>,
  between?: (fresh: BrokerLink & { isStarted?: true }) => Promise<boolean>,
): Promise<Reply<T>> {
  return (await retryUnreachedTold($, configured, link, send, between)).reply
}

/**
 * `retryUnreached`, answering also whether its one `ensure` ran (`Retried`): a caller whose own
 * fallback would `ensure` again (a stop, a park, a resume, a poll, the heartbeat) takes that link
 * instead, so one request runs one `ensure` and one second send at most.
 */
export async function retryUnreachedTold<T>(
  $: EngineInterface,
  configured: unknown,
  link: BrokerLink,
  send: (link: BrokerLink, again: boolean) => Promise<Reply<T>>,
  between?: (fresh: BrokerLink & { isStarted?: true }) => Promise<boolean>,
): Promise<Retried<T>> {
  return retryCore(() => reEnsure($, configured), link, send, between)
}

/** `retryUnreached` with its `ensure` given (`again`): unit rows give a stand-in. */
export async function retryUnreachedWith<T>(
  again: () => Promise<(BrokerLink & { isStarted?: true }) | undefined>,
  link: BrokerLink,
  send: (link: BrokerLink, again: boolean) => Promise<Reply<T>>,
  between?: (fresh: BrokerLink & { isStarted?: true }) => Promise<boolean>,
): Promise<Reply<T>> {
  return (await retryCore(again, link, send, between)).reply
}

/** The one place the rule is written: one send, and one more after one `ensure` when no broker ran the first. */
async function retryCore<T>(
  again: () => Promise<(BrokerLink & { isStarted?: true }) | undefined>,
  link: BrokerLink,
  send: (link: BrokerLink, again: boolean) => Promise<Reply<T>>,
  between?: (fresh: BrokerLink & { isStarted?: true }) => Promise<boolean>,
): Promise<Retried<T>> {
  const r = await send(link, false)
  if (!isUnreached(r)) return { reply: r }
  const fresh = await again()
  if (fresh === undefined) return { reply: r, ensured: { fresh } }
  if (between !== undefined && !(await between(fresh))) return { reply: r, ensured: { fresh } }
  return { reply: await send(fresh, true), ensured: { fresh } }
}
