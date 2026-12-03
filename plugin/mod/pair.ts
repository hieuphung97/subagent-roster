// The session's pair (Install, C3; spec 5.2 the marker, 5.4; owner items 259, 260): the mod and the
// broker of one release, kept for the whole session.
//
// - The marker. `<plugin root>/release.json`, written only by the release script, holds the release
//   number, its version `0.N.0` and the source commit. With it the default broker is the one shipped
//   in the plugin folder, `<plugin root>/broker/roster-broker`; without it, the development build
//   (`ensure.ts` `brokerPath`).
// - The links. Before every `start` of a shipped broker (a first instance's, the pair's later ones and
//   a reload's), a symbolic link at that path, a real path outside the plugin root's real path, and a
//   path whose `stat` the rules refused or that fails for a reason other than a missing file are
//   refused, and not started (`checkShipped`). No answer is kept.
// - The executable bit. Before the first `start` of a shipped broker, the mod checks the bit with
//   `/bin/test -x` and, if it is lost, sets it for the owner with `/bin/chmod u+x`, both through
//   `$.process.run` (`$.fs` gives no mode), once per instance, two callers awaiting one check, after
//   the links passed (`ensureExecutable`). It runs no `xattr` and strips no quarantine. A marker that
//   is there but unreadable is taken as none, and a failed start names it.
// - The pair. The broker path, the plugin root and the protocol number the session started with. A
//   first instance takes them at its first ready `ensure`; a reloaded instance takes them from the
//   record (`reload.ts`, record `v: 2`) while its own protocol number equals the record's, so after
//   `/reload-plugins` the session stays on the broker it started with, and starts it again from that
//   path if it ended idle (`link.ts` `runEnsure`). The record's path is taken only when this plugin
//   can give it (`reload.ts`).
// - The blocks. Two cases start no new agent in the session, each said once in one line on the
//   status line (after the needs active then, by `capability.ts`'s composing; V7) and in the transcript: a reload to a mod of another protocol number (`PROTOCOL_LINE`),
//   and a pair whose shipped broker file an update removed (`FILES_LINE`), read when a start fails
//   and at each create, even while that broker still runs. Only a read that answers "no file" says
//   so; a refused read is unknown (`isGone`). Nothing running is failed by either: the
//   link stays, and the heartbeat and the polls go on. Neither sends a request to a broker. The record
//   carries the lines told (`told`), so a later reload tells none of them again.
// - The update notice (`UPDATE_LINE`), once per session in all, on the status line after the needs
//   active then (V7), and in the transcript (the record carries that it was told,
//   so a reload does not tell it again): raised when a reloaded instance's own root is not the
//   record's root, or when the instance's own root holds `.orphaned_at` (Claude Code's mark on a
//   replaced version folder; M1a), read at the session's start and at a create, at most once a minute.
//   Claude Code gives a mod no event for an update (`READING-m2.md`); its own line "Plugin updated: …
//   Run /reload-plugins to apply" stays as it is.

import type { EngineInterface } from 'claude-code'

import { redrawStatus } from './capability'

/** What the release script writes into `<plugin root>/release.json`. */
export type Marker = { release: number; version: string; sourceCommit: string }

/** The broker shipped in a release's plugin folder, relative to the plugin root. */
export const BUNDLED_BROKER = 'broker/roster-broker'

/** The line of a reload to a mod that speaks another protocol number. */
export const PROTOCOL_LINE = 'Subagent Roster was updated. This session can no longer follow its running agents or start new ones. Restart Claude Code.'
/** The line of a pair whose broker file an update removed. */
export const FILES_LINE = "This session's Subagent Roster files were removed by an update. Restart Claude Code."
/** The update notice. */
export const UPDATE_LINE = 'A Subagent Roster update is installed. It takes full effect when you restart Claude Code.'

/** How often the `.orphaned_at` mark is read at most. */
export const ORPHAN_CHECK_MS = 60_000

/** The pair the session started with. */
export type Pair = { path: string; root: string; protocol: number }

type Fs = Pick<EngineInterface, 'fs'>
type Ui = Pick<EngineInterface, 'ui'>

let pair: Pair | undefined
let block: string | undefined
const said = new Set<string>()
let isUpdateTold = false
let lastOrphanCheck: number | undefined
// The bit check of each shipped path, once per instance: two `ensure` calls at once await the same one.
// The link check is never kept (`checkShipped`).
const bitChecked = new Map<string, Promise<void>>()

/** Unit rows only: a fresh module instance's pair state. */
export function resetPairForTests(): void {
  pair = undefined
  block = undefined
  said.clear()
  isUpdateTold = false
  lastOrphanCheck = undefined
  bitChecked.clear()
}

function trimRoot(root: string): string {
  return root.replace(/\/+$/, '')
}

/** Whether a path exists; false when it cannot be read. */
export async function exists($: Fs, path: string): Promise<boolean> {
  try {
    return (await $.fs.exists(path)) === true
  } catch {
    return false
  }
}

/**
 * Whether a path is provably gone: `$.fs.exists` answered false. A refused read (an `fs.*` hook,
 * managed deny rules) is unknown, not gone, so it raises no `FILES_LINE`. Never throws.
 */
export async function isGone($: Fs, path: string): Promise<boolean> {
  try {
    return (await $.fs.exists(path)) === false
  } catch {
    return false
  }
}

/** What a failed start adds when the marker was there but could not be read (it was taken as none). */
export const MARKER_UNREADABLE = 'the release marker in the plugin folder is there but could not be read, so it was taken as none and the development build was tried'

/** The marker in `root`, or undefined when there is none or it is not of the expected shape. */
export async function readMarker($: Fs, root: string): Promise<Marker | undefined> {
  return (await readMarkerState($, root)).marker
}

/**
 * The marker in `root`, and whether a marker file is there that could not be read or is not of the
 * expected shape (spec 5.2: no marker then; a failed start names it, `MARKER_UNREADABLE`).
 */
export async function readMarkerState($: Fs, root: string): Promise<{ marker: Marker | undefined; isUnreadable: boolean }> {
  const path = `${trimRoot(root)}/release.json`
  if (!(await exists($, path))) return { marker: undefined, isUnreadable: false }
  const none = { marker: undefined, isUnreadable: true }
  try {
    const m: unknown = JSON.parse(await $.fs.read(path))
    if (typeof m !== 'object' || m === null) return none
    const r = m as Record<string, unknown>
    if (!Number.isSafeInteger(r.release) || (r.release as number) < 1) return none
    if (typeof r.version !== 'string' || typeof r.sourceCommit !== 'string' || !/^[0-9a-f]{40}$/.test(r.sourceCommit)) return none
    return { marker: { release: r.release as number, version: r.version, sourceCommit: r.sourceCommit }, isUnreadable: false }
  } catch {
    return none
  }
}

/** The shipped broker's path under `root`. */
export function bundledPath(root: string): string {
  return `${trimRoot(root)}/${BUNDLED_BROKER}`
}

/** Why a shipped broker that is a symbolic link is not started (its bit would be set on another file). */
export const LINK_REFUSED = 'the broker shipped in the plugin folder is a symbolic link, so it is not started'
/** Why a shipped broker whose real path, its links followed, lies outside the plugin folder is not started. */
export const OUTSIDE_REFUSED = 'the broker shipped in the plugin folder lies outside the plugin folder once its links are followed, so it is not started'
/** Why a shipped broker whose path could not be checked (not a missing file) is not started. */
export const STAT_REFUSED = 'the broker shipped in the plugin folder could not be checked for links, so it is not started'

/** What `checkShipped` answers for a missing file: the start is left to say so. */
const MISSING = Symbol('missing')

/**
 * Before every `start` of a shipped broker, the whole path is checked, and fails closed; each refusal
 * is the answer, before any `chmod`, and the broker is not started:
 * - a `stat` the rules refused (the engine answers it with no real path), one that answers no real
 *   path, or one that fails for a reason other than a missing file (`STAT_REFUSED`);
 * - a symbolic link at the path itself (`LINK_REFUSED`);
 * - a real path, its links followed, that does not lie under the plugin root's own real path
 *   (`OUTSIDE_REFUSED`; a linked `broker/` folder).
 * A missing file is left to the `start`, which says so. No answer is kept: a link put later at a path
 * that was missing, or that passed, is checked at its own start. Never throws.
 */
export async function checkShipped($: Pick<EngineInterface, 'fs'>, path: string, root: string): Promise<string | undefined> {
  const c = await checkLinks($, path, root)
  return c === MISSING ? undefined : c
}

/**
 * Before the first `start` of a shipped broker in a session that did not reload: `checkShipped`, then,
 * once the file is there and passed, the executable bit is read by `/bin/test -x` and set for the
 * owner by `/bin/chmod u+x` when it is lost. The bit is read once per path per instance: a second
 * caller awaits the first one's read, so no `start` runs before the bit is set. Never throws: a
 * failed bit check leaves the `start` to fail with its own reason.
 */
export async function ensureExecutable($: Pick<EngineInterface, 'process' | 'fs'>, path: string, root: string): Promise<string | undefined> {
  const c = await checkLinks($, path, root)
  if (c === MISSING) return undefined
  if (c !== undefined) return c
  let bit = bitChecked.get(path)
  if (bit === undefined) {
    bit = setBit($, path)
    bitChecked.set(path, bit)
  }
  await bit
  return undefined
}

/** Whether a `$.fs` rejection names a missing file. */
function isMissing(x: unknown): boolean {
  const code = (x as { code?: unknown } | null)?.code
  return code === 'ENOENT' || /\bENOENT\b/.test(x instanceof Error ? x.message : String(x))
}

async function checkLinks($: Pick<EngineInterface, 'fs'>, path: string, root: string): Promise<string | typeof MISSING | undefined> {
  let real: string | undefined
  try {
    const at = await $.fs.stat(path, { resolve: true })
    // A look the rules refused answers no real path (and `isLink`): it could not be checked.
    if (typeof at.realPath !== 'string' || at.realPath === '') return STAT_REFUSED
    if (at.isLink === true) return LINK_REFUSED
    real = at.realPath
  } catch (x) {
    // No file there: the start says what went wrong. Any other failure fails closed.
    if (isMissing(x)) return MISSING
    return STAT_REFUSED
  }
  let realRoot: string | undefined
  try {
    realRoot = (await $.fs.stat(root, { resolve: true })).realPath
  } catch {
    return STAT_REFUSED
  }
  if (typeof realRoot !== 'string' || realRoot === '') return STAT_REFUSED
  if (!real.startsWith(`${trimRoot(realRoot)}/`)) return OUTSIDE_REFUSED
  return undefined
}

async function setBit($: Pick<EngineInterface, 'process'>, path: string): Promise<void> {
  try {
    const t = await $.process.run(['/bin/test', '-x', path], { timeoutMs: 5_000 })
    if (t.exitCode === 0) return
    await $.process.run(['/bin/chmod', 'u+x', path], { timeoutMs: 5_000 })
  } catch {
    // The start says what went wrong.
  }
}

/**
 * Whether a pair's broker is the one shipped in its plugin folder: only such a file is removed by an
 * update's clean-up of an old version folder (`FILES_LINE`). An option's broker or a development
 * build that is missing is a failed start like any other.
 */
export function isShipped(p: Pair): boolean {
  return p.path === bundledPath(p.root)
}

/** The pair the session started with, once known. */
export function currentPair(): Pair | undefined {
  return pair
}

/** Records the pair: a first instance's first ready `ensure`, or a reloaded instance's record. */
export function setPair(p: Pair): void {
  pair = p
}

/** The line that keeps new agents from starting in this session, or undefined. */
export function sessionBlock(): string | undefined {
  return block
}

/**
 * The block lines and the notice this session was already told (Install, C3): the record carries them
 * (`reload.ts`, `told`), so a later reload tells none of them again.
 */
export function toldLines(): string[] {
  return [...said]
}

/** The record says the session was told these lines: this instance does not tell them again. */
export function noteTold(lines: unknown): void {
  if (!Array.isArray(lines)) return
  for (const x of lines) if (x === PROTOCOL_LINE || x === FILES_LINE || x === UPDATE_LINE) said.add(x)
  if (said.has(UPDATE_LINE)) isUpdateTold = true
}

/**
 * At a create (Install, C3; review focus 4): a pair whose broker is the one shipped in its plugin
 * folder, and whose file an update removed, starts no new agent in this session, even while its
 * broker still runs (the line once, `FILES_LINE`). The work already running goes on. Never throws.
 */
export async function checkPairFiles($: Fs & Ui): Promise<void> {
  const p = pair
  if (p === undefined || block !== undefined || !isShipped(p)) return
  if (await isGone($, p.path)) await blockSession($, FILES_LINE)
}

/** Shows `line` once per session: on the status line, after the needs active then (V7), and in the transcript. Never throws. */
async function sayOnce($: Ui, line: string): Promise<void> {
  if (said.has(line)) return
  said.add(line)
  // The status line: the needs active then, and the line after them, by the one composing function
  // every redraw uses (UI round 2, fix round 1, V7); it never throws.
  redrawStatus($, line)
  try {
    $.ui.log(line)
  } catch {
    // No transcript line on this surface.
  }
}

/** Starts no new agent in this session from here, and says why once. */
export async function blockSession($: Ui, line: string): Promise<void> {
  block ??= line
  await sayOnce($, line)
}

/** Whether this session was already told of an update (the record carries it across a reload). */
export function updateTold(): boolean {
  return isUpdateTold
}

/** The record says the session was told: this instance does not tell it again. */
export function noteUpdateTold(): void {
  isUpdateTold = true
}

/** Tells the session once, in all, that an update is installed. */
export async function tellUpdate($: Ui): Promise<void> {
  if (isUpdateTold) return
  isUpdateTold = true
  await sayOnce($, UPDATE_LINE)
}

/**
 * Reads the instance's own root for `.orphaned_at` (Claude Code's mark on a version folder an update
 * replaced), at most once a minute, and tells the update once when it is there. Never throws.
 */
export async function checkOrphaned($: Pick<EngineInterface, 'fs' | 'clock' | 'plugin'> & Ui): Promise<void> {
  if (isUpdateTold) return
  let now: number | undefined
  try {
    now = await $.clock.now()
  } catch {
    now = undefined
  }
  if (now !== undefined && lastOrphanCheck !== undefined && now - lastOrphanCheck < ORPHAN_CHECK_MS) return
  lastOrphanCheck = now
  let root: string
  try {
    root = $.plugin.root
  } catch {
    return
  }
  if (await exists($, `${trimRoot(root)}/.orphaned_at`)) await tellUpdate($)
}
