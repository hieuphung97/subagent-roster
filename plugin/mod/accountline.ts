// What a pooled agent's move and skips show the person (claude-pool step 2, Task 5; rule 7(h),
// owner items 116, 129 and 132; the Codex pool, part D), and, since pane plan Task P3 (decision 0009,
// "Names and keys"), in which words where.
//
// The broker tells a move (`account/moved`) and a skipped folder (`account/skipped`) in the agent's
// own events, by key only. `transcript.ts` keeps them as notices; `noteAccountsOf` takes them right
// after each fold and tells each once. `accountLine` builds every line, in one of two forms:
// - the carrier row's line (no `nameOf`): no key and no name. A move reads `changed account: the
//   account was at its limit, resets 5pm`; a skip `an account was skipped: not signed in`; a failed
//   move `the move to another account failed; waiting on its own account`; a move stopped by a Codex
//   feature that is off (D2) `the move to another account did not run: <feature> is off: <why>;
//   waiting on its own account`, in the broker's fixed words. While a carrier call runs
//   (`servingCallId`), it is kept beside that call's id (`accountRows`, the last 8) and the call's
//   row draws it, dim (`rowLinesOf`, `register.tsx`).
// - the toast's and the event log's line (`nameOf`): each account named by its name, `account
//   <name>`, read from the accounts view (`GET /accounts`) when a toast or an event-log line needs one
//   and kept `NAMES_KEEP_MS` (Control, O16), or `another account` when it cannot be read: `account
//   <name of A> at its limit, resets 5pm; continuing on account <name of B>`. It never holds a
//   key, and never the broker's `error`.
// A move because the vendor refused the login of a Codex agent's account (`reason` `sign-in`, package
// S1b), or because a message found a Claude agent's account not signed in (the same reason, package
// B3), has its own words in both forms: `changed account: the account needs sign-in`, and `account
// <name of A> needs sign-in; continuing on account <name of B>`.
// The event log (off by default) gets the named line; a toast, `Subagent Roster: ` + the named line
// + `.`, comes for a move, for a skip at a move (`exited`, `refused`, `move-failed`,
// `codex-feature-off`), and for a create's pass-over (`limit`, `unusable`) only once per key and
// reset in this mod instance (`toastedPassOvers`, in memory: a reload starts it empty); `recorded-refused` once per key,
// `signed-out` and `duplicate` once per key and reason, a `duplicate` of the System default Claude
// account (`duplicateOfSystem`, A3c) once per key apart from it, `ineligible` once per key and mark time.
// A reset is written in Claude Code's own form, in local time (`resetWords`): `5pm`, `5:30pm`,
// `Nov 26 5pm`.
//
// A pooled agent that waits for a reset (claude-pool step 2, Task 7; owner item 139) shows the wait
// in the words of the pinned Claude Code 2.1.328 for a waiting Workflow (`waitLine`): `Paused ·
// continues after the usage limit resets at 5pm`, or `… resets Nov 26 5pm` for another day. At each
// wait taken, `noteWaitOf` writes one event-log line and raises one toast, `Subagent Roster: ` + the
// line + `.`. While a wait step's carrier call runs, the agent keeps the line beside that call's id
// (`waitLine`, not in `accountRows`), and the terminal's carrier row of that call draws it, dim
// (`waitLineOf`, `register.tsx`).
//
// A move is also kept for the pane's Agents section (`panemoves.ts`), by key, in memory only.
//
// A3a (design 5.5; words W2): the broker marks a start on the system ChatGPT account, and a move onto
// it, while the pool lists another ChatGPT account (`systemAccount` on a create's result, also one
// found by its key, and on `account/moved`). The first mark in a session raises one toast,
// `SYSTEM_NOTICE` (`noteSystemAccount`). A mark counts for the session of the agent's current turn
// (`a.from`): only when that is the instance's current session generation. The flag
// (`systemNoticeGenerations`, one for each vendor, beside `toastedPassOvers`, in memory) holds the
// generation it was raised in, so it is clear for each later generation, and a reload starts it
// empty. It is set before the toast. The words reach no step, final, tool result or transcript line.
//
// A3b (design 6.8; words W2): the same for a Claude agent that starts on the person's default Claude
// login, or moves onto it, while the pool lists another Claude account. Its words are
// `SYSTEM_NOTICE_CLAUDE`, and it has a flag of its own: one notice for each vendor in a session.
//
// A5a Task 10: a block of Auto mode (`worker/blocked`) is drawn on the carrier row as one of T20's two
// fixed lines (`noteBlocksOf`), never with anything of the event.
//
// No step, final, tool result, hand-back message, Workflow relay or TaskStop outcome reads a notice,
// `accountRows`, `waitLine` or a line built here.

import type { EngineInterface } from 'claude-code'

import { agents, eventLog, type RosterAgent } from './agent'
import { call, currentGeneration } from './broker'
import { toastSurfaces, toastText } from './capability'
import { safeClip } from './codex'
import { writeLine } from './eventlog'
import { currentLink } from './link'
import { noteMove } from './panemoves'
import { stripUnsafe } from './safe'
import type { AccountNotice } from './transcript'

/** How long an account toast stays, in milliseconds (the other toasts' time). */
export const ACCOUNT_TOAST_MS = 10_000

/** How many drawn lines an agent keeps for its carrier rows. */
export const MAX_ACCOUNT_ROWS = 8

/** The latest time a `Date` holds, in milliseconds. */
const MAX_DATE_MS = 8_640_000_000_000_000

/** The pass-over keys this mod instance has toasted (owner item 132): `label|reset`, or `label|reason` with no reset. */
const toastedPassOvers = new Set<string>()

/** A vendor whose pool ends with the person's own default login. */
type SystemVendor = 'claude' | 'codex'

/**
 * A3a (design 5.5), A3b (design 6.8): for each vendor, the session generation in which this mod
 * instance raised the notice of that vendor's system account; absent before it raised any. A flag is
 * set for the current generation alone: when the generation goes up, it reads as clear.
 */
const systemNoticeGenerations = new Map<SystemVendor, number>()

/** A3a, W2: the notice of the system ChatGPT account, word for word. */
export const SYSTEM_NOTICE = 'Subagent Roster: an agent now runs on your System default ChatGPT account.'

/** A3b, W2: the notice of the person's default Claude login, word for word. */
export const SYSTEM_NOTICE_CLAUDE = 'Subagent Roster: an agent now runs on your System default Claude account.'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * A reset in Claude Code's own form (owner item 129), in local time: both times are shifted by
 * `offsetMin` minutes, then read with UTC fields. `5pm` on the same local date, `Nov 26 5pm` on
 * another; minutes only when not zero (`5:30pm`); `12am` is midnight and `12pm` noon.
 */
export function resetWords(resetsAtMs: number, nowMs: number, offsetMin: number): string {
  const reset = new Date(resetsAtMs + offsetMin * 60_000)
  const now = new Date(nowMs + offsetMin * 60_000)
  const h = reset.getUTCHours()
  const m = reset.getUTCMinutes()
  const time = `${h % 12 === 0 ? 12 : h % 12}${m === 0 ? '' : `:${String(m).padStart(2, '0')}`}${h < 12 ? 'am' : 'pm'}`
  const sameDay = reset.getUTCFullYear() === now.getUTCFullYear() && reset.getUTCMonth() === now.getUTCMonth() && reset.getUTCDate() === now.getUTCDate()
  return sameDay ? time : `${MONTHS[reset.getUTCMonth()]} ${reset.getUTCDate()} ${time}`
}

/** The longest name a line shows. */
const MAX_NAME = 64

/** A name as a line shows it: no unsafe character, at most 64 characters. */
function shownName(name: string): string {
  return [...stripUnsafe(name)].slice(0, MAX_NAME).join('')
}

/**
 * How a toast or the event log names an account by its key (pane plan, Task P3; Control, O16):
 * `account <name>`, the name read from the accounts view, or `another account` when it cannot be read.
 */
export type NameOf = (key: string) => string | undefined

/**
 * Why a move did not run when a Codex feature it needs is off (D2): the event's `feature` and `why`,
 * which the broker makes from Codex's protocol alone, never its `error`.
 */
function featureOffWords(n: { feature?: string; why?: string }): string {
  if (n.feature === undefined || n.why === undefined) return 'a Codex feature it needs is off'
  return `${safeClip(n.feature, 40)} is off: ${safeClip(n.why, 400)}`
}

/** What a `duplicate` duplicates: the System default account (A3c), or an earlier one of the pool. */
function duplicated(n: { duplicateOfSystem?: true }): string {
  return n.duplicateOfSystem === true ? 'System default' : 'an earlier one'
}

/**
 * The line of one notice: the one builder of every account line (pane plan, Task P3; decision 0009,
 * "Names and keys").
 * - With no `nameOf`: the carrier row's line. It names no account, by key or by name: a move reads
 *   "changed account", a skip "an account was skipped: <why>". A model may read it.
 * - With `nameOf`: the toast's and the event log's line, each account named by its name, or
 *   "another account". It never holds a key.
 * A failed move's line is fixed: the event's text is never drawn, from this broker or an older one
 * (pane P3's fix round, A2).
 */
export function accountLine(n: AccountNotice, nowMs: number, offsetOf: (ms: number) => number, nameOf?: NameOf): string {
  // A reset no date holds (above 8,640,000,000,000,000 ms) is left out, as no reset is.
  const resets = n.resetsAtMs === undefined || n.resetsAtMs > MAX_DATE_MS ? '' : `, resets ${resetWords(n.resetsAtMs, nowMs, offsetOf(n.resetsAtMs))}`
  if (nameOf === undefined) {
    if (n.kind === 'moved') {
      if (n.reason === 'ineligible') return 'changed account: the account did not offer this model'
      if (n.reason === 'sign-in') return 'changed account: the account needs sign-in'
      return `changed account: the account was at its limit${resets}`
    }
    switch (n.reason) {
      case 'exited':
        return 'an account was skipped: it did not start'
      case 'refused':
      case 'recorded-refused':
        return "an account was skipped: it failed Roster's start check"
      case 'signed-out':
        return 'an account was skipped: not signed in'
      case 'ineligible':
        return 'an account was skipped: it does not offer this model'
      case 'duplicate':
        return `an account was skipped: it is signed in to the same account as ${duplicated(n)}`
      case 'limit':
        return `an account was skipped: at its limit${resets}`
      case 'unusable':
        return "an account was skipped: its folder failed its check"
      case 'move-failed':
        return 'the move to another account failed; waiting on its own account'
      case 'codex-feature-off':
        return `the move to another account did not run: ${featureOffWords(n)}; waiting on its own account`
      default:
        return 'an account was skipped'
    }
  }
  const who = (key: string): string => {
    const name = key === '' ? undefined : nameOf(key)
    return name === undefined || name === '' ? 'another account' : `account ${shownName(name)}`
  }
  if (n.kind === 'moved') {
    if (n.reason === 'ineligible') return `${who(n.from)} does not offer this model; continuing on ${who(n.to)}`
    if (n.reason === 'sign-in') return `${who(n.from)} needs sign-in; continuing on ${who(n.to)}`
    return `${who(n.from)} at its limit${resets}; continuing on ${who(n.to)}`
  }
  const label = who(n.label)
  switch (n.reason) {
    case 'exited':
      return `${label} did not start; skipped`
    case 'refused':
    case 'recorded-refused':
      return `${label} failed Roster's start check; skipped`
    case 'signed-out':
      return `${label} is not signed in; skipped`
    case 'ineligible':
      return `${label} does not offer this model; skipped`
    case 'duplicate':
      return `${label} is signed in to the same account as ${duplicated(n)}; skipped`
    case 'limit':
      return `${label} at its limit${resets}; skipped`
    case 'unusable':
      return `${label}'s folder failed its check; skipped`
    case 'move-failed':
      return `the move to ${label} failed; waiting on its own account`
    case 'codex-feature-off':
      return `the move to ${label} did not run: ${featureOffWords(n)}; waiting on its own account`
    default:
      return `${label} was skipped`
  }
}

/** How long a name read from the accounts view is kept, in milliseconds (Control, O16: "a short time"). */
export const NAMES_KEEP_MS = 60_000

/** The names last read from the accounts view, by key, and when (the mod's clock); memory only. */
let names: { atMs: number; byKey: ReadonlyMap<string, string> } | undefined

/** Keeps the names of an accounts view the mod read (the pane's read, or a toast's), by key. */
export function keepNames(view: { accounts?: unknown }, atMs: number): void {
  if (!Array.isArray(view.accounts)) return
  const byKey = new Map<string, string>()
  for (const a of view.accounts as { label?: unknown; name?: unknown; email?: unknown }[]) {
    const name = typeof a?.name === 'string' && a.name !== '' ? a.name : typeof a?.email === 'string' && a.email !== '' ? a.email : undefined
    if (typeof a?.label === 'string' && name !== undefined) byKey.set(a.label, name)
  }
  names = { atMs, byKey }
}

/** Unit rows only: no name kept. */
export function forgetNamesForTests(): void {
  names = undefined
}

/**
 * The names a toast or an event-log line needs: kept ones younger than `NAMES_KEEP_MS`, else one
 * `GET /accounts` on the current link. Undefined when they cannot be read: each account is then
 * "another account". Never throws.
 */
async function namesNow($: EngineInterface, nowMs: number): Promise<NameOf> {
  const kept = (): NameOf => {
    const m = names?.byKey
    return (key) => m?.get(key)
  }
  if (names !== undefined && nowMs - names.atMs >= 0 && nowMs - names.atMs < NAMES_KEEP_MS) return kept()
  // Names older than `NAMES_KEEP_MS` are dropped before the read (pane P3's fix round, A6): a read
  // that fails leaves none, so each account is "another account".
  names = undefined
  try {
    const link = currentLink()
    if (link === undefined) return kept()
    const r = await call<{ accounts?: unknown }>($, link, 'GET', '/accounts')
    if (r.kind === 'ok') keepNames(r.body, nowMs)
  } catch {
    // Unread: each account is "another account".
  }
  return kept()
}

/** The local time's offset from UTC at `ms`, in minutes. */
export function localOffset(ms: number): number {
  return -new Date(ms).getTimezoneOffset()
}

/**
 * Whether a notice raises its toast. A move and a skip at a move do, each once. A create's pass-over
 * does once per key in this mod instance: the key is tested and added here, with no await between,
 * so a toast that throws still marks its key and no second drain finds it missing. An unknown
 * reason word raises none.
 */
function toastsNow(n: AccountNotice): boolean {
  const key = toastKey(n)
  if (typeof key === 'boolean') return key
  if (toastedPassOvers.has(key)) return false
  toastedPassOvers.add(key)
  return true
}

/** Whether `toastsNow` would raise the notice's toast now; it changes nothing. */
function wouldToast(n: AccountNotice): boolean {
  const key = toastKey(n)
  return typeof key === 'boolean' ? key : !toastedPassOvers.has(key)
}

/** A notice's pass-over key, or whether it toasts with no key. */
function toastKey(n: AccountNotice): string | boolean {
  if (n.kind === 'moved') return true
  if (n.reason === 'exited' || n.reason === 'refused' || n.reason === 'move-failed' || n.reason === 'codex-feature-off') return true
  let key: string
  if (n.reason === 'limit' || n.reason === 'unusable') key = n.resetsAtMs === undefined ? `${n.label}|${n.reason}` : `${n.label}|${n.resetsAtMs}`
  else if (n.reason === 'duplicate' && n.duplicateOfSystem === true) key = `${n.label}|duplicate|system`
  else if (n.reason === 'recorded-refused' || n.reason === 'signed-out' || n.reason === 'duplicate') key = `${n.label}|${n.reason}`
  else if (n.reason === 'ineligible') key = `${n.label}|ineligible|${n.resetsAtMs}`
  else return false
  return key
}

/**
 * Tells each account notice of a Claude agent once (see the header), right after a fold. Takes the
 * notices whole before any await, and moves `accountSeq` past each before any await, so a drain that
 * starts meanwhile finds nothing to tell twice. Never throws. A Codex agent's notices are told
 * the same way (the Codex pool, part D).
 */
export async function noteAccountsOf($: EngineInterface, a: RosterAgent): Promise<void> {
  const t = a.transcript
  const taken = t.accounts === undefined ? [] : t.accounts.splice(0)
  t.accounts = undefined
  if (taken.length === 0) return
  const fresh: AccountNotice[] = []
  for (const n of taken) {
    if (n.seq <= (a.accountSeq ?? 0)) continue
    a.accountSeq = n.seq
    fresh.push(n)
  }
  if (fresh.length === 0) return
  const callId = a.servingCallId
  try {
    const now = await $.clock.now()
    // The names, read only when a toast or an event-log line will show one (Control, O16).
    const nameOf = fresh.some(wouldToast) || eventLog.stem !== undefined ? await namesNow($, now) : () => undefined
    for (const n of fresh) {
      // The row's line names no account; the toast's and the event log's name it by its name.
      const line = accountLine(n, now, localOffset, nameOf)
      const rowLine = accountLine(n, now, localOffset)
      // The pane's recent moves (pane plan, Task P3): the move's keys, in memory only.
      if (n.kind === 'moved') a.isMoved = true // the line's `changed account` (desktop plan, Task K1)
      if (n.kind === 'moved') noteMove({ atMs: now, agentId: a.agentId, from: n.from, to: n.to, reason: n.reason ?? 'limit', ...(n.resetsAtMs === undefined ? {} : { resetAtMs: n.resetsAtMs }) })
      await writeLine($, eventLog, { t: 'account', agentId: a.agentId, brokerId: a.brokerId ?? null, seq: n.seq, event: n.kind, line, callId: callId ?? null })
      // Track D, Task K6, site S1: the surfaces are read before the key's test.
      const surfaces = await toastSurfaces($)
      // After the event-log line is written: the key's test, its add and the toast, with no await between.
      if (toastsNow(n)) {
        try {
          $.ui.toast(toastText(`Subagent Roster: ${line}.`, surfaces), { timeoutMs: ACCOUNT_TOAST_MS })
        } catch {
          // A toast that fails never fails the fold.
        }
      }
      if (callId !== undefined) {
        const rows = (a.accountRows ??= [])
        rows.push([callId, rowLine])
        if (rows.length > MAX_ACCOUNT_ROWS) rows.splice(0, rows.length - MAX_ACCOUNT_ROWS)
      }
      // A3a, A3b: a move onto its vendor's system account, after the move's own toast.
      if (n.kind === 'moved' && n.systemAccount === true) await noteSystemMark($, a, n.seq)
    }
  } catch {
    // Telling a move never fails the hook that read it.
  }
}

/**
 * A3a (design 5.5), A3b (design 6.8): whether a mark of a turn of session generation `turnGeneration`
 * raises `vendor`'s notice now, the instance's current generation being `nowGeneration`. When it does,
 * that vendor's flag is set here, before any toast. A mark of an earlier (or another) generation
 * raises none and sets nothing.
 */
export function takeSystemNotice(vendor: SystemVendor, turnGeneration: number, nowGeneration: number): boolean {
  if (turnGeneration !== nowGeneration || systemNoticeGenerations.get(vendor) === nowGeneration) return false
  systemNoticeGenerations.set(vendor, nowGeneration)
  return true
}

/**
 * A3a (design 5.5): the mark of the move at `seq`, taken once for the agent's broker agent
 * (`a.systemMark`): a later reader of the same event raises nothing. The seq is taken before any
 * await. Never throws.
 */
async function noteSystemMark($: EngineInterface, a: RosterAgent, seq: number): Promise<void> {
  const last = a.systemMark
  if (last !== undefined && last.brokerId === a.brokerId && seq <= last.seq) return
  a.systemMark = { brokerId: a.brokerId, seq }
  await noteSystemAccount($, a)
}

/**
 * A3a (design 5.5; fix round 1, T1-6): the marks of a page that a reader takes without the carrier's
 * fold (a stop's wait for the end, the watcher, a self turn's wait, the relay's drain, an auto
 * switch's poll). Each marked `account/moved` raises the notice as `noteAccountsOf` would, once. It
 * reads the page only: it moves no cursor, folds nothing and writes no line. Never throws.
 *
 * The review of the whole branch, WB-1: every reader calls it on the whole page it received, before
 * any cut, early return or hand-off of the rest to another reader (the carrier's cut, the drain's
 * page left for the carrier, a replaced watcher's page, a park's wait that folds only its fresh
 * events, the orphan wait, the evicting poll): the broker's queue may drop the rest before another
 * reader reads it.
 */
export async function noteSystemMarks($: EngineInterface, a: RosterAgent, events: readonly { seq: unknown; data?: unknown }[]): Promise<void> {
  for (const x of events) {
    const d = x.data
    if (typeof d !== 'object' || d === null || (d as { type?: unknown }).type !== 'account/moved' || (d as { systemAccount?: unknown }).systemAccount !== true) continue
    const seq = typeof x.seq === 'string' && /^[0-9]+$/.test(x.seq) ? Number(x.seq) : typeof x.seq === 'number' ? x.seq : NaN
    if (Number.isSafeInteger(seq)) await noteSystemMark($, a, seq)
  }
}

/**
 * A3a (design 5.5; W2), A3b (design 6.8; W2): the broker's mark that the agent `a` starts on, or moved
 * onto, its vendor's system account: the system ChatGPT account, or the person's default Claude login.
 * Raises one toast for each vendor in a session, at its first mark: the mark counts for the session
 * of the agent's current turn (`a.from`; a call made with none goes as the current session). The
 * surfaces are read first; then the flag's test, its set and the toast, with no await between. The
 * words go to the toast alone. Never throws.
 */
export async function noteSystemAccount($: EngineInterface, a: RosterAgent): Promise<void> {
  try {
    const surfaces = await toastSurfaces($)
    const turnGeneration = a.from?.session.generation ?? currentGeneration()
    const vendor = a.engine === 'claude' ? 'claude' : 'codex'
    if (!takeSystemNotice(vendor, turnGeneration, currentGeneration())) return
    $.ui.toast(toastText(vendor === 'claude' ? SYSTEM_NOTICE_CLAUDE : SYSTEM_NOTICE, surfaces), { timeoutMs: ACCOUNT_TOAST_MS })
  } catch {
    // A notice that fails never fails its caller.
  }
}

/**
 * One line into the agent's view (A5a Task 8; T9, T20): added to `accountRows` beside the carrier
 * call that runs now (`servingCallId`), under the same cap as an account line, and written to the
 * event log at once. No toast. With no carrier call running (a kept worker's watcher; fix round 1,
 * T8-8), the line waits on the agent (`pendingRows`, under the same cap) and goes beside the
 * agent's next carrier call, in order (`takePendingRows`). A named limit: the waiting lines are not
 * carried over a reload, so a reload before that call drops them (the event log keeps them). Never
 * throws.
 */
export async function noteRow($: EngineInterface, a: RosterAgent, line: string): Promise<void> {
  const callId = a.servingCallId
  if (callId !== undefined) pushRow(a, callId, line)
  else {
    const waiting = (a.pendingRows ??= [])
    waiting.push(line)
    if (waiting.length > MAX_ACCOUNT_ROWS) waiting.splice(0, waiting.length - MAX_ACCOUNT_ROWS)
  }
  try {
    await writeLine($, eventLog, { t: 'noteRow', agentId: a.agentId, line, callId: callId ?? null })
  } catch {
    // A line that cannot be logged never fails its caller.
  }
}

/** A5a, T20: the line for a block of Auto mode, the first or second in a row. */
export const BLOCK_LINE = 'Auto mode blocked an action of this agent. The agent goes on without it.'
/** A5a, T20: the line for the third block in a row. */
export const BLOCKS_LINE = 'Auto mode blocked three actions in a row. This agent cannot ask you, so it goes on without them. To allow them, switch to Bypass permissions.'

/**
 * Tells each block of Auto mode the fold kept (A5a Task 10, D3; T20), in the same synchronous step
 * as the fold, before any await (fix round 1: T10-1, T10-2), so the call that serves at the fold
 * owns them: a count of 1 or 2 notes `BLOCK_LINE`, 3 notes `BLOCKS_LINE`, more
 * notes nothing. The line is fixed: nothing of the event reaches it (S27). A block folded while no
 * carrier call serves the agent waits on it as a pending row (`noteRow`; fix pass B, WB-6) and is
 * shown once, beside the agent's next carrier call (`takePendingRows`). The blocks are taken,
 * `blockSeq` moved past each, and every row pushed before any await, so a drain that starts
 * meanwhile tells none twice. No toast. Never throws.
 */
export async function noteBlocksOf($: EngineInterface, a: RosterAgent): Promise<void> {
  const t = a.transcript
  const taken = t.blocks ?? []
  t.blocks = undefined
  const lines: string[] = []
  for (const b of taken) {
    if (b.seq <= (a.blockSeq ?? 0)) continue
    a.blockSeq = b.seq
    if (b.inARow === 1 || b.inARow === 2) lines.push(BLOCK_LINE)
    else if (b.inARow === 3) lines.push(BLOCKS_LINE)
  }
  if (lines.length === 0) return
  // Each `noteRow` pushes its row (or its pending row) before its first await, so every row lands
  // beside the call that serves now, or waits for the next one.
  await Promise.all(lines.map((line) => noteRow($, a, line)))
}

/**
 * What a fold kept, told right after it (A5a Task 10, fix round 1: T10-2): the blocks first, taken
 * and given to the call that serves now in this synchronous step (`noteBlocksOf`, not awaited), then
 * the account notices, whose awaits can let another carrier start. Never throws.
 */
export async function noteFoldedOf($: EngineInterface, a: RosterAgent): Promise<void> {
  void noteBlocksOf($, a)
  await noteAccountsOf($, a)
}

/** `line` on the carrier row of `callId`, under the account lines' cap. */
function pushRow(a: RosterAgent, callId: string, line: string): void {
  const rows = (a.accountRows ??= [])
  rows.push([callId, line])
  if (rows.length > MAX_ACCOUNT_ROWS) rows.splice(0, rows.length - MAX_ACCOUNT_ROWS)
}

/**
 * The lines `noteRow` kept while no carrier call ran (fix round 1, T8-8), put beside the carrier call
 * that runs now (`servingCallId`), in order; called when it is set. Nothing with no call running.
 */
export function takePendingRows(a: RosterAgent): void {
  const callId = a.servingCallId
  const waiting = a.pendingRows
  if (callId === undefined || waiting === undefined) return
  a.pendingRows = undefined
  for (const line of waiting) pushRow(a, callId, line)
}

/** The account lines drawn on the carrier row of `toolUseId`, in order; empty when none. */
export function rowLinesOf(toolUseId: string): readonly string[] {
  for (const a of agents.values()) {
    const rows = a.accountRows
    if (rows === undefined) continue
    const lines = rows.filter(([id]) => id === toolUseId).map(([, line]) => line)
    if (lines.length > 0) return lines
  }
  return []
}

/**
 * The wait line (claude-pool step 2, Task 7): native's words for a waiting Workflow (2.1.328, `fPa`
 * and `ykn`), with the reset in Claude Code's own form: `resets at 5pm` when the time starts with a
 * digit, else `resets Nov 26 5pm`.
 */
export function waitLine(untilMs: number, nowMs: number, offsetMin: number): string {
  const t = resetWords(untilMs, nowMs, offsetMin)
  return /^[0-9]/.test(t) ? `Paused · continues after the usage limit resets at ${t}` : `Paused · continues after the usage limit resets ${t}`
}

/**
 * Tells a wait taken (claude-pool step 2, Task 7), once per wait, never at a wait step: one event-log
 * line, then one toast, `Subagent Roster: ` + the wait line + `.`. Never throws.
 */
export async function noteWaitOf($: EngineInterface, a: RosterAgent, untilMs: number): Promise<void> {
  try {
    const now = await $.clock.now()
    const line = waitLine(untilMs, now, localOffset(untilMs))
    await writeLine($, eventLog, { t: 'wait', agentId: a.agentId, brokerId: a.brokerId ?? null, turnId: a.continuing?.refusal.turnId ?? null, untilMs, wakeAtMs: a.continuing?.wakeAtMs ?? null, waits: a.waits ?? 0, line })
    // Track D, Task K6, site S2: the toast alone drops the prefix on Desktop alone.
    const surfaces = await toastSurfaces($)
    try {
      $.ui.toast(toastText(`Subagent Roster: ${line}.`, surfaces), { timeoutMs: ACCOUNT_TOAST_MS })
    } catch {
      // A toast that fails never fails the wait.
    }
  } catch {
    // Telling a wait never fails the carrier that took it.
  }
}

/** The wait line drawn on the carrier row of `toolUseId`, or undefined. */
export function waitLineOf(toolUseId: string): string | undefined {
  for (const a of agents.values()) {
    if (a.waitLine !== undefined && a.waitLine[0] === toolUseId) return a.waitLine[1]
  }
  return undefined
}
