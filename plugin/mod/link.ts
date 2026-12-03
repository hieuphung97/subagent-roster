// The session's link to the broker: the nonce, the broker `ensure` last found ready, and the
// gate's `coreSwap` as read at `session.start`. Module state, shared by the status pane and the
// Roster agents. A reload of the module makes a new nonce, which the next `ensure` registers, unless
// the reloaded instance carries the broker session across the reload (M2c Task 5d; `reload.ts`).

import { atom, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { RosterBroker } from '../types/index.d.ts'
import type { BrokerLink, Reply } from './broker'
import { PROTOCOL_VERSION } from './contract.gen'
import { redrawStatus } from './capability'
import { brokerPath, ensure, isConfigured, newSession } from './ensure'
import { blockSession, checkShipped, currentPair, ensureExecutable, FILES_LINE, isGone, isShipped, MARKER_UNREADABLE, readMarkerState, sessionBlock, setPair } from './pair'

// State references are literals: the engine's scan reads them from the source.
export const broker = atom({ plugin: 'subagent-roster', key: 'broker' } as const, { state: 'idle' } as const)

// The session nonce lives in this module only; the broker stores its SHA-256.
let session: ReturnType<typeof newSession> | undefined
// The broker the last `ensure` found ready, which the Roster agents call with the nonce.
let ready: BrokerLink | undefined
// Whether `ready` is the link a reloaded instance's adoption verified (`adoptSessionLink`): a failed
// `ensure` keeps it (Install, C3; review focus 4), until a ready `ensure` replaces it.
let isAdoptedLink = false
// The session nonce's SHA-256: the broker's name for this session (the reload record names it).
let sessionHash: string | undefined
// The gate's `coreSwap` as read at `session.start`; off until then.
let coreSwapOn = false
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

/**
 * A reloaded instance continues the broker session its record names (M2c Task 5d; owner decision
 * 38; `reload.ts`): the same nonce, so the next `ensure` registers the same session again, and the
 * same socket until then. Only `reload.ts` calls it, once the record is verified.
 */
export function adoptSessionLink(link: BrokerLink, nonceHash: string): void {
  linkEpoch++
  session = Promise.resolve({ nonce: link.nonce, nonceHash })
  sessionHash = nonceHash
  ready = link
  isAdoptedLink = true
}

/** The session nonce's SHA-256 once `ensure` ran (or a reload adopted it); undefined before. */
export function currentNonceHash(): string | undefined {
  return sessionHash
}

/** The broker as the last `ensure` found it ready, with the session nonce. */
export function currentLink(): BrokerLink | undefined {
  return ready
}

export function isCoreSwapOn(): boolean {
  return coreSwapOn
}

export function setCoreSwap(on: boolean, version = ''): void {
  coreSwapOn = on
  engineVersion = version
  if (!on) sandboxHold = NO_HOLD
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
  isAdoptedLink = false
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

/** Runs `ensure` against the session's pair, or the configured, shipped or development broker, and stores what it found. */
export async function runEnsure($: EngineInterface, configured: unknown): Promise<RosterBroker> {
  // No session is minted while a reloaded instance's adoption is pending (the Task 5d remediation,
  // R2): the adoption may carry the session, and this `ensure` then registers the carried nonce.
  if (adoptionGate !== undefined) await bounded($, adoptionGate)
  // Install, C3 (`pair.ts`): a session whose pair an update broke starts nothing and runs nothing.
  const blocked = sessionBlock()
  if (blocked !== undefined) {
    const failed: RosterBroker = { state: 'failed', path: currentPair()?.path ?? '', reason: blocked }
    await update($, broker, () => failed)
    noteBrokerDown($, false)
    return failed
  }
  // The session's pair once known: the broker it started with, after a reload too. Else the option,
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
  const epoch = linkEpoch
  session ??= newSession()
  const { nonce, nonceHash } = await session
  if (epoch !== linkEpoch) return overtaken(path)
  sessionHash = nonceHash
  const ensured = await ensure($, path, nonceHash)
  // A dispatch a person's stop cut (M2c Task 7j, the Task 7i review's LC7i-1; `broker.ts`
  // `isAbortError`): its `ensure` failed for that cut alone, so it changes neither the link nor the
  // broker state (put back as it was). The abort's own `turn.complete` keeps the link and acts.
  if (ensured.cut === true) {
    if (before !== undefined) await update($, broker, () => before!)
    return { state: 'failed', path, reason: CUT_REASON }
  }
  const { cut: _cut, ...ensuredResult } = ensured
  // A marker that is there but could not be read was taken as none (spec 5.2): a failed start says so.
  const result: RosterBroker =
    ensuredResult.state === 'failed' && isMarkerUnreadable ? { ...ensuredResult, reason: `${ensuredResult.reason}; ${MARKER_UNREADABLE}` } : ensuredResult
  // An adoption that landed while this `ensure` ran keeps its link: a late `ensure` never overwrites it.
  if (epoch !== linkEpoch) return overtaken(path)
  // The pair's shipped broker file is gone (an update's clean-up removed the old version folder):
  // this session starts no new agent, and says so once (`pair.ts` `FILES_LINE`).
  const isFilesGone = result.state !== 'ready' && own !== undefined && isShipped(own) && (await isGone($, own.path))
  if (result.state === 'ready') {
    ready = { socket: result.socket, nonce }
    isAdoptedLink = false
  } else if (!(own !== undefined && ready !== undefined && (isFilesGone || isAdoptedLink))) ready = undefined
  // Else the link is kept (review focus 4): the broker it names may still serve the work already
  // running, whose heartbeat and polls go on there; a new create is refused by the block.
  if (result.state === 'ready' && own === undefined) setPair({ path, root: $.plugin.root, protocol: PROTOCOL_VERSION })
  if (isFilesGone) await blockSession($, FILES_LINE)
  await update($, broker, () => result)
  noteBrokerDown($, result.state === 'failed' && !isFilesGone)
  return result
}

/** What a `runEnsure` through a cut dispatch answers: the link and the broker state are left as they were. */
const CUT_REASON = "a person's stop cut this dispatch, so its broker calls failed for that alone; the link is kept as it was"

/** What a `runEnsure` an adoption overtook answers: the adopted link's broker, its own result dropped. */
function overtaken(path: string): RosterBroker {
  if (ready === undefined) return { state: 'failed', path, reason: 'an adoption replaced the session while ensure ran' }
  return { state: 'ready', path, socket: ready.socket, buildId: '', registered: 'registered' }
}

/** Set while a reloaded instance's adoption is pending (`reload.ts` `beginAdoption`); `runEnsure` waits for it. */
let adoptionGate: Promise<void> | undefined
/** Counts adoptions, so a `runEnsure` an adoption overtook keeps the adopted link. */
let linkEpoch = 0

/**
 * The adoption's wait, bounded: `session.start` settles it once `carryAtStart` decides, and always in
 * its `finally`, so it ends; the bound only keeps a `session.start` that never returns from holding
 * every `ensure` for good. Never throws.
 */
async function bounded($: Pick<EngineInterface, 'clock'>, gate: Promise<void>): Promise<void> {
  let timer: { cancel(): void } | undefined
  try {
    await Promise.race([gate, new Promise<void>((resolve) => (timer = $.clock.after(ADOPTION_GATE_MS, () => resolve())))])
  } catch {
    // No timer: the gate alone.
  } finally {
    timer?.cancel()
  }
}

/** How long `runEnsure` waits for a pending adoption at most. */
const ADOPTION_GATE_MS = 10_000

/** `reload.ts` only: the pending adoption `runEnsure` waits for, or undefined once it is decided. */
export function setAdoptionGate(gate: Promise<void> | undefined): void {
  adoptionGate = gate
}

/**
 * Runs `ensure` again with the session's nonce hash; the link once the broker is ready, marked
 * `isStarted` when `roster-broker start` started a new broker (claude-pool step 4, T5a: a restart).
 * `ensure` itself has then marked every live Claude agent for a claim (Install, C2).
 */
export async function reEnsure($: EngineInterface, configured: unknown): Promise<(BrokerLink & { isStarted?: true }) | undefined> {
  const result = await runEnsure($, configured)
  if (result.state !== 'ready' || ready === undefined) return undefined
  if (result.registered !== 'started') return ready
  return { ...ready, isStarted: true }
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
