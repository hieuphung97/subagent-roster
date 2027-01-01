// The pane's Accounts section (pane plan, Tasks P3 and P4; decision 0009, "The pane"; the UI round,
// part 2, owner items 334, 337 and 338). Per vendor, Claude then ChatGPT, in the person's order: a
// heading with "N of M ready", then two lines an account (one on the terminal since design round 2). The first is the press that opens it: its
// number, its name as decision 0009 S3 names it (`accountName`, unchanged) and its plan in brackets
// (`planOf`: not again when the name ends with it). The second is its mark and its short state
// (`shortState`, the owner's words of item 338). An entry that is off has no mark and both its
// lines are grey. Every style comes from `panestyle.tsx`.
//
// An open account (one at a time) is drawn IN PLACE of both lists: its name, its mark and its state
// in full words (`stateWords`), the lines of the models it does not offer, each limit window and,
// for a Codex account, its credits (`openLines`), then its actions. Under each vendor's list, also
// an empty one, the row "+ Add account…" (`panesignin.tsx`'s `addAction`) starts that vendor's
// sign-in at once. While a sign-in waits, its sentence and `Cancel` are drawn in place of the
// lists; at its end the lists come back with ONE line under them, the identity slot's "Signed in
// as …" (`paneidentity.tsx`) or the reason (`panesignin.tsx`'s `signinSlot`).
//
// The UI round's fix round B. Fix 1: the section gets the accounts read's result, and a failed
// read hides nothing of a sign-in: its line (`readLine`), then the sign-in slot (the end's line);
// while a sign-in waits, the wait and `Cancel` alone (lane fix round 2, Q4). Fix 4: the system entry's address, when the view gives one, is
// drawn beside "System default" in its row and its open heading (`shownName`), cleaned as a name
// is (`systemAddress`); `accountName`, `nameOfKey` and every toast are unchanged. Fix 5: every
// sentence the section draws (the read's line, a press's note, the confirm, the open lines, the
// identity, the sign-in's lines) goes through `panestyle.tsx`'s `wrap`, so that on the terminal
// no line passes 48 characters and the words joined are the sentence.
//
// The Desktop build, half B (design section 7, owner item 341): the section changes its call shapes
// only; every style stays in `panestyle.tsx`. An account is `st.accountRow` (two lines on Desktop since
// round 2, part B2: the name Button "N. name" over a grey caption, the system entry's address and the
// plan; the state's words right, grey in every state, no mark glyph);
// each vendor's heading and lines are `st.group` (no card on Desktop), "+ Add account…" under it; an open
// account's way back is `st.backTo` ("Back" last on the terminal, "← Accounts" first on Desktop, one
// key and one press; the style file writes the arrow); its actions are `st.actions` (one row of pills on Desktop) in part 2's order;
// the confirm's presses are `st.confirm` ("Cancel" before "Remove" on Desktop); its windows and
// credits are one `st.group` (since plan A2 every open account has one). On the terminal each draws what it drew. A
// window is `st.windowLine` (the UI round's tail, call 8: a pair on Desktop, `wrap` on the terminal).
//
// Fix round 2. Fix 1: a sign-in's end (the identity slot, the reason) is drawn under the lists
// only, never under an open account; an open account keeps its own note. Fix 3: the way back's
// arrow and the " · " between fields come from `panestyle.tsx` (`st.backTo`, `joinFields`); the
// words drawn are unchanged.
//
// Design round 2 (owner items 343 and 346; `uilook/design-2.md`). On the terminal only: an account
// is ONE line (`st.accountRow`, A1: the mark, the number right-aligned in its group's widest, the
// name with its plan, without, or cut with "…", the short state right-aligned at column 48); one
// blank line between the Claude and the ChatGPT group (A2) and before a sign-in's result; an open
// account (`st.openView`) starts with "← Accounts" (K1, the same key and press as "Back" before),
// draws the name, then its organisation and plan grey on their own line (`detailsOf`, K3), the
// state, a blank line, the actions, a blank line and "Remove…" apart with its confirm, last (K2;
// `st.accountActions`); every view of the section ends with a blank line and the grey hint (O3,
// `st.hint`). On both surfaces: an account with no window draws no Limits line in the list (K4;
// an open one draws `NO_LIMITS` since plan A2). Desktop draws as before.
//
// Fix round 1 of design round 2. V2: an open account's heading (both surfaces), the system entry's
// address there, and the Remove confirmation draw the WHOLE cleaned name (`wholeName`), wrapped; the
// list and every other display keep the cap of `MAX_NAME`. V4: on the terminal a press's note is
// drawn with the facts, above the blank line before the actions (`st.accountBody`); Desktop keeps
// it after the actions.
//
// On the terminal, a capped field keeps whole grapheme clusters. An ellipsis marks omitted text.
// Desktop list names, system addresses and plan words keep their original code-point caps.
// Item 350: the question and the open heading use the vendor and position when entries read
// alike, including when a name already contains another entry's suffix. K5: on the terminal an open
// account's bold heading is its address alone (`headOf`), and its organisation and plan stay on the
// grey line under it, when the whole name is exactly those; a name that holds any part the grey line
// does not draw keeps today's heading, the whole name. Desktop's heading is as before: the whole name
// and its plan in brackets.
//
// Plan A2 (each account's usage limits; its second plan, decisions 8 and 13): a window is named by
// its length (`windowLength`: `<n>_minute`, `<n>_hour` or `<n>_day`, `<n>` digits from 1 to 99,999
// with no leading zero, or `five` or `seven`). An account with such a window gets its short limits,
// `5h 41% · 7d 12%` (`limitsShort`), every length window the shortest first, under its row: one
// grey line on the terminal, starting under the name and never a press, holding the parts that fit
// whole in its 48 cells and none after the first that does not; the end of the grey caption on
// Desktop, every part. An account with none draws its row as before.
//
// Plan A2, Task 6: an open account names each window (`windowName`: `5-hour limit`, `7-day limit`,
// `90-minute limit`; any other kind its cleaned text, each `_` a space, `thirty day`), the length
// windows first, the shortest first, then the others in the reply's order: `<name>: <n>% used,
// resets at <t>`, an expired one `<name>: reset`.
// Each time is `resetAt` against the read's time, so a time on another day carries its day. Then
// one grey line `as of <t>` (`open-asof`), the oldest seen time of its windows; none when no seen
// time can be read. An open account with no window draws the one grey line `NO_LIMITS`
// (`open-nolimits`) where the windows go.
//
// `AccountView` is read as P2 made it (P2's handoff, fix 1): off is `enabled: false`; `state` keeps
// `refused` or `signedOut` when the entry is off; `state: "off"` is an off entry with no such
// record. Both facts are drawn. `label` carries the account's key: it is never drawn. A 64-bit time
// arrives as a decimal string and is parsed by `msOf`, never drawn raw.
//
// L1a, Task 6 (design 6.3): an account at its limit draws its reset when `limitUntilMs` gives one
// ("limit · resets HH:MM", open "limit reached, resets at HH:MM"); with only a retry mark
// (`retryUntilMs`) "limit · retry HH:MM", open "limit reached, retry at HH:MM" (the owner's words,
// item 4); with neither time "limit reached". A retry time is never drawn as a reset.
//
// The presses (Task P4): an open account offers, in this order and each by today's rule, "Sign in
// again…" (`panesignin.tsx`'s `againAction`: not for a system entry), `Move up`, `Move down` (A3a,
// design 5.3: neither on the system entry, nor across it; `canMove`), `Turn off` or `Turn on`, `Remove…` (not for the system Codex home), `Clear` (a refused record only), and
// always the way back ("← Accounts", first; design round 2, K1). `pressOf` turns one press into at
// most one write (`AccountWrite`), sent by `pane.tsx` through `paneclient.ts`'s write calls with the key read from the accounts view. Remove
// of an account that is on says "Turn it off first." and sends nothing; Remove of one that is off
// asks once more ("Remove <name>?", with the rows `Remove` and `Cancel`), and warns when it is the
// last extra Claude account (`lastClaudeWords`; A3b, D12). Nothing else sends a
// write: no tool and no command argument.
//
// A3b (design 6.9 and 7): the default Claude login's entry (`isClaudeSystem`) has words of its own for
// a login that cannot be used (`LOGIN_WORDS`). It is greyed then: dim, with no mark, and not ready.
// While it is on, one grey line stands under its row (`SYSTEM_CLAUDE_LINE`). The ChatGPT system entry
// and the pool entries keep their words.

import type { EngineInterface } from 'claude-code'

import type { AccountView, AccountsView, LimitWindow } from './contract.gen'
import { msOf, type PaneRead } from './paneclient'
import { identitySlot } from './paneidentity'
import { addAction, againAction, isSigninWaiting, signinSlot } from './panesignin'
import { capClusters, cellWidth, FIELD_SEP, joinFields, LINE_MAX, wrapWords, type MARK, type PaneStyle } from './panestyle'
import { stripUnsafe } from './safe'

/** The parts a section draws with. */
export type PaneUi = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Text' | 'Button'>

/** The name of the system Codex home. */
export const SYSTEM_NAME = 'System default'

/** The words for an account whose name cannot be read. */
export const ANOTHER_ACCOUNT = 'another account'

/** The one line of an open account with no limit window (plan A2). */
export const NO_LIMITS = 'Limits: not known yet.'

/** The credits note (decision 0009, S5). */
export const CREDITS_NOTE = "Codex may spend these credits past the plan's limit; Roster does not stop it."

/**
 * The longest name drawn in a list row, a toast or a note: it bounds how much of a string the
 * broker gives (a name, an organisation, an address) one such line takes. An open account's heading
 * and its Remove confirmation draw the whole name, wrapped (`wholeName`; fix round 1, V2).
 */
const MAX_NAME = 80

/** A vendor's accounts as a person reads them: "ChatGPT" for Codex accounts (owner item 334). */
export function vendorWord(vendor: string): string {
  return vendor === 'claude' ? 'Claude' : vendor === 'codex' ? 'ChatGPT' : 'Other'
}

/**
 * The name of an account (decision 0009, "Names and keys"): the system home's is "System default";
 * else the `name` the broker composed (task N1), else "another account" ([`ANOTHER_ACCOUNT`]). Never
 * the key, and never a stand-in built from `position`: that is the vendor position, while the
 * broker's own fallback name counts the global position `accounts list` prints.
 */
export function accountName(a: Pick<AccountView, 'vendor' | 'position' | 'system'> & { name?: unknown }): string {
  return nameOf(a, MAX_NAME)
}

/**
 * `accountName` with no cap (fix round 1, V2): the whole cleaned name, for an open account's heading
 * and its Remove confirmation. The broker adds what tells two entries apart (the organisation, the
 * plan) at the END of a name, so a cut there can draw two accounts alike.
 */
export function wholeName(a: Pick<AccountView, 'vendor' | 'position' | 'system'> & { name?: unknown }): string {
  return nameOf(a, Infinity)
}

/** A string the broker gives, cleaned for drawing: unsafe characters out (`stripUnsafe`), a line break or a tab a space, trimmed. */
function cleaned(x: string): string {
  return stripUnsafe(x).replace(/[\r\n\t]+/g, ' ').trim()
}

/** Desktop keeps its original code-point cap. The terminal marks a cut at a cluster boundary. */
function capped(text: string, max: number, terminal: boolean): string {
  return terminal ? capClusters(text, max) : [...text].slice(0, max).join('')
}

function nameOf(a: Pick<AccountView, 'system'> & { name?: unknown }, max: number, terminal = true): string {
  if (a.system) return SYSTEM_NAME
  if (typeof a.name === 'string') {
    const shown = capped(cleaned(a.name), max, terminal)
    if (shown !== '') return shown
  }
  return ANOTHER_ACCOUNT
}

/**
 * The system entry's address (fix round B, fix 4; brief 2, points 3 and A8): the view's `email`,
 * cleaned as `accountName` cleans a name, cut at `MAX_NAME` characters as a name is, or whole when `whole` (an
 * open account's heading; fix round 1, V2); undefined for any other entry or when none is given.
 */
export function systemAddress(a: Pick<AccountView, 'system'> & { email?: unknown }, whole = false, terminal = true): string | undefined {
  if (!a.system || typeof a.email !== 'string') return undefined
  const shown = capped(cleaned(a.email), whole ? Infinity : MAX_NAME, terminal)
  return shown === '' ? undefined : shown
}

/** The name the section draws: `accountName` (`wholeName` when `whole`), and the system entry's address beside it when known. */
function shownName(a: AccountView, whole = false, terminal = true): string {
  const address = systemAddress(a, whole, terminal)
  const name = whole ? wholeName(a) : nameOf(a, MAX_NAME, terminal)
  return address === undefined ? name : joinFields([name, address])
}

/** The name of the account whose key is `label` in `view`, or undefined when it is not there. */
export function nameOfKey(view: AccountsView | undefined, label: string | null | undefined): string | undefined {
  if (view === undefined || typeof label !== 'string') return undefined
  const a = view.accounts.find((x) => x.label === label)
  return a === undefined ? undefined : accountName(a)
}

/** `HH:MM` in local time, or undefined for a value that is no time. */
export function hhmm(ms: number | undefined): string | undefined {
  if (ms === undefined) return undefined
  // Local getters on the instant itself: an offset added first can leave the `Date` range (release 1.1, P9a fix 1).
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return undefined
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** The months' short names, for a reset on another day. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * A reset time as the pane draws it (release 1.1, P9a-4): `HH:MM` in local time when it falls on
 * the local day of `nowMs`, else the day and the time, `Dec 6 11:44`. With no `nowMs` (the read's
 * time not known) the day is always drawn: the pane never lets another day pass as today.
 * Undefined for a value that is no time.
 */
export function resetAt(ms: number | undefined, nowMs: number | undefined): string | undefined {
  const t = hhmm(ms)
  if (ms === undefined || t === undefined) return undefined
  const day = (x: number) => {
    const d = new Date(x)
    return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() }
  }
  const r = day(ms)
  if (nowMs !== undefined) {
    const n = day(nowMs)
    if (n.y === r.y && n.m === r.m && n.d === r.d) return t
  }
  return `${MONTHS[r.m]} ${r.d} ${t}`
}

/** Whether `a` is the default Claude login's entry (A3b). */
export function isClaudeSystem(a: Pick<AccountView, 'vendor' | 'system'>): boolean {
  return a.system && a.vendor === 'claude'
}

/** The owner's words for a default Claude login that cannot be used, by the entry's state (A3b, design 7). */
const LOGIN_WORDS: ReadonlyMap<string, string> = new Map([
  ['signedOut', 'not signed in'],
  ['apiKey', 'signed in with an API key'],
  ['notRead', 'not read yet'],
])

/** Why the default Claude login's entry is greyed; undefined when it is not, and for every other entry. */
function loginWords(a: AccountView): string | undefined {
  return isClaudeSystem(a) ? LOGIN_WORDS.get(a.state) : undefined
}

/** The state words of an account. */
export function stateWords(a: AccountView, all: readonly AccountView[]): string {
  const at = (s: string | null | undefined) => hhmm(msOf(s))
  let words: string
  switch (a.state) {
    case 'ready':
      words = 'ready'
      break
    case 'inUse':
      words = `in use (${a.inUse} ${a.inUse === 1 ? 'agent' : 'agents'})`
      break
    case 'limit': {
      const t = at(a.limitUntilMs)
      const r = at(a.retryUntilMs)
      words = t !== undefined ? `limit reached, resets at ${t}` : r !== undefined ? `limit reached, retry at ${r}` : 'limit reached'
      break
    }
    case 'signedOut':
      words = loginWords(a) ?? 'signed out'
      break
    case 'needsSignIn':
      words = 'needs sign-in'
      break
    case 'refused':
      words = 'refused'
      break
    case 'duplicate': {
      const of = all.find((x) => x.label === a.duplicateOf)
      if (of?.system === true) words = 'a duplicate of your System default account'
      else words = of === undefined ? 'a duplicate of another account' : `a duplicate of the account at position ${of.position}`
      break
    }
    case 'off':
      words = 'off'
      break
    default:
      words = loginWords(a) ?? 'state not known'
  }
  // Off with a stored record: both facts (P2's handoff, fix 1).
  if (!a.enabled && a.state !== 'off') words = `${words}; off`
  return words
}

/**
 * The mark and the short state of an account in the list (owner item 338's approved words): `ok`
 * for ready and in use, `attention` for a state that waits or needs the person, none for a state
 * not known, a greyed default Claude login (A3b) or an entry that is off (off with a record: the
 * short words, then " · off").
 */
export function shortState(a: AccountView, all: readonly AccountView[], nowMs?: number): { mark: keyof typeof MARK | undefined; words: string } {
  let mark: keyof typeof MARK | undefined = 'attention'
  let words: string
  switch (a.state) {
    case 'ready':
      mark = 'ok'
      words = 'ready'
      break
    case 'inUse':
      mark = 'ok'
      words = joinFields(['in use', `${a.inUse} ${a.inUse === 1 ? 'agent' : 'agents'}`])
      break
    case 'limit': {
      const t = resetAt(msOf(a.limitUntilMs), nowMs)
      const r = resetAt(msOf(a.retryUntilMs), nowMs)
      words = t !== undefined ? joinFields(['limit', `resets ${t}`]) : r !== undefined ? joinFields(['limit', `retry ${r}`]) : 'limit reached'
      break
    }
    case 'signedOut':
      if (loginWords(a) !== undefined) mark = undefined
      words = loginWords(a) ?? 'signed out'
      break
    case 'needsSignIn':
      words = 'needs sign-in'
      break
    case 'refused':
      words = 'refused'
      break
    case 'duplicate': {
      const of = all.find((x) => x.label === a.duplicateOf)
      if (of?.system === true) words = 'duplicate of System default'
      else words = of === undefined ? 'duplicate' : `duplicate of account ${of.position}`
      break
    }
    case 'off':
      mark = undefined
      words = 'off'
      break
    default:
      mark = undefined
      words = loginWords(a) ?? 'state not known'
  }
  if (!a.enabled) mark = undefined
  if (!a.enabled && a.state !== 'off') words = joinFields([words, 'off'])
  return { mark, words }
}

/** A percent in 0 to 100. */
function percentOf(w: LimitWindow): number {
  const p = typeof w.percent === 'number' && Number.isFinite(w.percent) ? w.percent : 0
  return Math.max(0, Math.min(100, Math.round(p)))
}

/** A window's length as the pane reads it from its kind. */
type WindowLength = { n: number; unit: 'm' | 'h' | 'd'; minutes: number }

/** The minutes of each unit a kind can end with. */
const UNIT_MINUTES = { minute: 1, hour: 60, day: 1440 } as const

/**
 * A window's length from its kind (A2's second plan, decision 13): `<number>_minute`, `_hour` or
 * `_day`. The number is digits with no leading zero, from 1 to 99,999, or the word `five` or
 * `seven`, the two the store holds. Anything else (`thirty_day`, `0_day`, `007_hour`, a number past
 * 99,999, `seven_day_opus`) has none: the open account draws it by its cleaned text.
 */
export function windowLength(kind: string): WindowLength | undefined {
  const m = /^(five|seven|[1-9][0-9]{0,4})_(minute|hour|day)$/.exec(kind)
  if (m === null) return undefined
  const n = m[1] === 'five' ? 5 : m[1] === 'seven' ? 7 : Number(m[1])
  const unit = m[2] as keyof typeof UNIT_MINUTES
  return { n, unit: unit === 'minute' ? 'm' : unit === 'hour' ? 'h' : 'd', minutes: n * UNIT_MINUTES[unit] }
}

/**
 * The list's short limits of an account (A2's second plan): every window with a length
 * (`windowLength`), the shortest first whatever the reply's order, each `<n><unit> <n>%`
 * (`5h 41% · 7d 12%`, `30d 12%`); an expired window reads `<n><unit> reset`. Any other kind is
 * left out (the open account shows it). With `room` (the terminal's cells after the lead), parts
 * are added while the joined text takes at most `room` cells; the first part that does not fit
 * ends the line, and no later part is tried (ruling 8). None when no part is in, or no `windows`.
 */
export function limitsShort(a: { windows?: readonly LimitWindow[] }, room?: number): string | undefined {
  const windows = Array.isArray(a.windows) ? a.windows : []
  const sized = windows.flatMap((w) => {
    const len = windowLength(w.kind)
    return len === undefined ? [] : [{ w, len }]
  })
  // A stable sort: two windows of one length keep the reply's order.
  sized.sort((x, y) => x.len.minutes - y.len.minutes)
  const parts: string[] = []
  for (const { w, len } of sized) {
    const word = `${len.n}${len.unit}`
    const part = w.expired ? `${word} reset` : `${word} ${percentOf(w)}%`
    if (room !== undefined && cellWidth(joinFields([...parts, part])) > room) break
    parts.push(part)
  }
  return parts.length === 0 ? undefined : joinFields(parts)
}

/**
 * An open account's lines in their parts: the models it does not offer; the limits (each window,
 * then `asOf`, the oldest seen time; `none` when it has no window, plan A2); the credits.
 */
type OpenParts = { ineligible: string[]; windows: string[]; asOf: string | undefined; none: boolean; credits: string[] }

/**
 * A window's name as the pane draws it (A2's second plan): `<n>-minute limit`, `<n>-hour limit` or
 * `<n>-day limit` for a kind with a length (`5-hour limit`, `7-day limit`, `30-day limit`); any
 * other kind its cleaned text, each `_` a space (`thirty day`, ruling 9).
 */
export function windowName(kind: string): string {
  const len = windowLength(kind)
  if (len !== undefined) return `${len.n}-${len.unit === 'm' ? 'minute' : len.unit === 'h' ? 'hour' : 'day'} limit`
  return capClusters(stripUnsafe(kind).replace(/_/g, ' '), 40)
}

/** A window's place in an open account: its length's minutes; a kind with no length after every length (a stable sort keeps the reply's order). */
function windowRank(kind: string): number {
  return windowLength(kind)?.minutes ?? Number.POSITIVE_INFINITY
}

/**
 * The lines an open account draws: models it does not offer, windows, the `as of` line or
 * `NO_LIMITS`, credits. `nowMs` is the read's time: a time on another day carries its day.
 */
export function openLines(a: AccountView, nowMs?: number): string[] {
  const p = openParts(a, nowMs)
  return [...p.ineligible, ...p.windows, ...(p.asOf === undefined ? [] : [p.asOf]), ...(p.none ? [NO_LIMITS] : []), ...p.credits]
}

/** `openLines`, its parts apart (one group holds the windows and the credits). */
function openParts(a: AccountView, nowMs: number | undefined): OpenParts {
  const lines: string[] = []
  for (const m of a.ineligible) {
    const t = hhmm(msOf(m.untilMs))
    const model = capClusters(stripUnsafe(m.model), 80)
    lines.push(t === undefined ? `does not offer ${model}` : `does not offer ${model} until ${t}`)
  }
  const windows: string[] = []
  // A reply with no `windows` key has none (as `limitsShort` reads it). A stable sort: the others keep the reply's order.
  const all = Array.isArray(a.windows) ? a.windows : []
  const ordered = [...all].sort((x, y) => windowRank(x.kind) - windowRank(y.kind))
  let oldest: number | undefined
  for (const w of ordered) {
    const seen = msOf(w.seenAtMs)
    if (seen !== undefined && hhmm(seen) !== undefined && (oldest === undefined || seen < oldest)) oldest = seen
    const name = windowName(w.kind)
    if (w.expired) {
      windows.push(`${name}: reset`)
      continue
    }
    const resets = resetAt(msOf(w.resetsAtMs), nowMs)
    windows.push(`${name}: ${percentOf(w)}% used${resets === undefined ? '' : `, resets at ${resets}`}`)
  }
  const asOf = oldest === undefined ? undefined : `as of ${resetAt(oldest, nowMs)}`
  const credits: string[] = []
  if (a.vendor === 'codex') {
    if (a.credits === undefined || a.credits === null) credits.push('Credits: not known')
    else if (a.credits.on) credits.push(`Credits: on. ${CREDITS_NOTE}`)
    else credits.push('Credits: off')
  }
  return { ineligible: lines, windows, asOf, none: all.length === 0, credits }
}

/** The address of an account's open button: its vendor and position, never its key. */
export function openKey(a: Pick<AccountView, 'vendor' | 'position'>): string {
  return `open-${a.vendor}-${a.position}`
}

/**
 * What an open account and an open Remove confirm hold (D3 fix C): the account's vendor and key, so
 * each follows its account through a re-read that reorders the list. It is held in the pane's
 * memory only: never drawn, and never a component's key, which stays `openKey` or `pressKey`
 * (decision 0009, "Names and keys").
 */
export function accountId(a: Pick<AccountView, 'vendor' | 'label'>): string {
  return `${a.vendor}:${a.label}`
}

/** The words that answer Remove on an account that is on: nothing is sent. */
export const TURN_OFF_FIRST = 'Turn it off first.'

/** The line under the default Claude login's entry while it is on (A3b, the owner's words, W1). */
export const SYSTEM_CLAUDE_LINE = 'This is your default login. A limit reached here also stops a session that runs on it.'

/** The warning of a Remove that takes the last extra Claude account while the default login's entry can take its subagents (A3b, D12). */
export const LAST_CLAUDE = 'This is your last extra Claude account. After this, Claude subagents run on your System default account.'

/** The same, while that entry is off, cannot be used, or is not in the list (A3b, D12). */
export const LAST_CLAUDE_OFF = 'This is your last Claude account. After this, Claude subagents cannot run until you add an account.'

/** The presses of an open account: the one list (S8). */
export const PRESSES = ['up', 'down', 'switch', 'remove', 'confirm', 'cancel', 'clear'] as const
export type PressKind = (typeof PRESSES)[number]

/** The button key of a press on account `a`: its vendor and position, never its key. */
export function pressKey(kind: PressKind, a: Pick<AccountView, 'vendor' | 'position'>): string {
  return `${kind}-${a.vendor}-${a.position}`
}

/** One write a press sends: the route's call and its body's values, keys read from the view. */
export type AccountWrite =
  | { call: 'order'; vendor: string; labels: string[] }
  | { call: 'switch'; label: string; enabled: boolean }
  | { call: 'remove'; label: string }
  | { call: 'clear'; label: string }

/** What a press does: one write, a note (nothing sent), or the Remove confirm opened or closed. */
export type PressOutcome = { write: AccountWrite } | { note: string } | { confirm: string | undefined }

/**
 * One vendor's accounts in the person's order, the system entry last (A3a, design 5.3): this
 * build's broker lists it last; an older broker's place for it is not followed. So the pane draws
 * it last, and an order this mod sends names it last, which a broker of either build takes.
 */
function vendorList(view: AccountsView, vendor: string): AccountView[] {
  return view.accounts.filter((a) => a.vendor === vendor).sort((x, y) => Number(x.system) - Number(y.system) || x.position - y.position)
}

/**
 * Whether the account at `at` of `list` may move one place `up` or down (A3a, design 5.3): inside
 * the list, never the system entry, and never across it. The broker refuses every other order.
 */
function canMove(list: readonly AccountView[], at: number, up: boolean): boolean {
  const to = up ? at - 1 : at + 1
  return at >= 0 && to >= 0 && to < list.length && !list[at]!.system && !list[to]!.system
}

/** Whether Remove of `a` takes the last extra Claude account: the default login's entry is no extra account (A3b, D12). */
export function isLastClaude(view: AccountsView, a: AccountView): boolean {
  if (a.vendor !== 'claude' || a.system) return false
  return !view.accounts.some((x) => x.vendor === 'claude' && !x.system && x.label !== a.label)
}

/** The states of the default Claude login's entry in which it takes the subagents of a removed last account (D12, design 6.9). */
const TAKES_OVER: ReadonlySet<string> = new Set(['notRead', 'ready', 'inUse', 'limit'])

/** The warning of the last extra Claude account's Remove, by the state of the default login's entry in `view` (A3b, D12). */
export function lastClaudeWords(view: AccountsView): string {
  return view.accounts.some((x) => isClaudeSystem(x) && x.enabled && TAKES_OVER.has(x.state)) ? LAST_CLAUDE : LAST_CLAUDE_OFF
}

/** Compare the words the surface draws, including any suffix already needed by a twin.
 * A tagged entry ends in its unique vendor and position. The original account key still selects the write.
 */
function distinctName(view: AccountsView, target: AccountView, terminal: boolean, context: 'open' | 'remove'): string {
  const remove = context === 'remove'
  const entries = view.accounts.map((account) => {
    const whole = shownName(account, true)
    let text = whole
    let details = ''
    if (remove) text = wholeName(account)
    else if (!terminal) text += planOf(account, whole, false)
    else {
      text = headOf(account, whole)
      details = detailsOf(account) ?? ''
    }
    return { account, whole, text, details }
  })
  type Entry = (typeof entries)[number]
  const tagged = new Set<Entry>()
  const wholeNames = new Map<string, Entry>()
  const visible = new Map<string, Entry>()
  // Wrapping can fold spaces. Keep the original spelling and spacing for display.
  // A blank counts as one space for each cell the pane's width table gives it (U+3000 draws two).
  const visibleCells = (line: string) => line.normalize('NFC').replace(/\p{Zs}/gu, (ch) => ' '.repeat(cellWidth(ch)))
    .replace(/[^\x00-\x7f]/gu, (ch) => cellWidth(ch) === 0 ? '' : ch)
  const canonical = (s: string) => visibleCells(s).replace(/\s+/g, ' ').trim()
  const key = (text: string, details: string) => {
    const heading = remove ? removeQuestion(text) : text
    if (!terminal) return canonical(heading)
    // accountHead hangs the heading at the margin. Its details and the question start two cells in.
    const inset = LINE_MAX - 2
    const lines = wrapWords(heading, remove ? inset : LINE_MAX, inset)
    const normalized = (words: string[]) => words.map((line) => visibleCells(line).trimEnd())
    return JSON.stringify([normalized(lines), normalized(wrapWords(details, inset))])
  }
  const record = (index: Map<string, Entry>, words: string, entry: Entry) => {
    const earlier = index.get(words)
    if (earlier) {
      tagged.add(earlier)
      tagged.add(entry)
    }
    index.set(words, entry)
  }
  for (const entry of entries) {
    record(wholeNames, canonical(entry.whole), entry)
    record(visible, key(entry.text, entry.details), entry)
  }
  const labelled = ({ text, account }: Entry) => joinFields([text, `${vendorWord(account.vendor)} ${account.position}`])
  // A literal name may already end in another entry's suffix. Set iteration visits
  // newly added entries too, so a chain of such names is resolved in one traversal.
  for (const entry of tagged) {
    const collision = visible.get(key(labelled(entry), entry.details))
    if (collision) tagged.add(collision)
  }
  const entry = entries.find(({ account }) => accountId(account) === accountId(target))!
  return tagged.has(entry) ? labelled(entry) : entry.text
}

function removeQuestion(name: string): string {
  return `Remove ${name}?`
}

/** The words of the Remove confirm for `a`: its whole name (fix round 1, V2), and its vendor and position when another entry has the same (A2). */
export function confirmWords(view: AccountsView, a: AccountView, terminal = true): string[] {
  const words = [removeQuestion(distinctName(view, a, terminal, 'remove'))]
  if (isLastClaude(view, a)) words.push(lastClaudeWords(view))
  return words
}

/** What the press `kind` on account `a` does (see the header). */
export function pressOf(view: AccountsView, a: AccountView, kind: PressKind): PressOutcome {
  const list = vendorList(view, a.vendor)
  const at = list.findIndex((x) => x.label === a.label)
  const moved = (to: number): PressOutcome => {
    const labels = list.map((x) => x.label)
    labels.splice(at, 1)
    labels.splice(to, 0, a.label)
    return { write: { call: 'order', vendor: a.vendor, labels } }
  }
  switch (kind) {
    case 'up':
      return canMove(list, at, true) ? moved(at - 1) : { note: '' }
    case 'down':
      return canMove(list, at, false) ? moved(at + 1) : { note: '' }
    case 'switch':
      return { write: { call: 'switch', label: a.label, enabled: !a.enabled } }
    case 'remove':
      if (a.system) return { note: '' }
      return a.enabled ? { note: TURN_OFF_FIRST } : { confirm: accountId(a) }
    case 'confirm':
      return a.system || a.enabled ? { note: TURN_OFF_FIRST } : { write: { call: 'remove', label: a.label } }
    case 'cancel':
      return { confirm: undefined }
    case 'clear':
      return a.state === 'refused' ? { write: { call: 'clear', label: a.label } } : { note: '' }
  }
}

/** What the Accounts section draws beside the view: the open Remove confirm, the last note, the press handler. */
export type AccountControls = {
  confirm?: string
  note?: string
  press: (a: AccountView, kind: PressKind) => void | Promise<void>
}

/** The plan in brackets, " (<Plan>)", or nothing: none known, or the name already ends with it. */
export function planOf(a: Pick<AccountView, 'plan'>, name: string, terminal = true): string {
  if (typeof a.plan !== 'string' || a.plan === '') return ''
  const plan = capped(stripUnsafe(a.plan), 20, terminal)
  const [n, w] = [name.toLowerCase(), plan.toLowerCase()]
  const ends = n === w || n.endsWith(` ${w}`) || n.endsWith(`(${w})`)
  return plan === '' || ends ? '' : ` (${plan})`
}

/**
 * An open account's second line on the terminal (design round 2, K3): its organisation and its plan,
 * joined by " · ", what there is; undefined when neither is known. Cleaned as a name is.
 */
export function detailsOf(a: Pick<AccountView, 'organization' | 'plan'>): string | undefined {
  const fields = detailFields(a)
  return fields.length === 0 ? undefined : joinFields(fields)
}

/** `detailsOf`'s fields, in order: the organisation and the plan, what there is. */
function detailFields(a: Pick<AccountView, 'organization' | 'plan'>): string[] {
  const clean = (x: unknown, max: number) => (typeof x === 'string' ? capClusters(cleaned(x), max) : '')
  return [clean(a.organization, MAX_NAME), clean(a.plan, 20)].filter((f) => f !== '')
}

/**
 * An open account's bold heading on the terminal (fix round 2, K5): its address alone, when its
 * whole name `whole` is exactly the address and the fields the grey line draws (`detailFields`,
 * each after " · "). Else `whole`, as before: an entry with no address, the system entry, and a name
 * that holds a part the grey line does not draw (an organisation or a plan longer than its cap there,
 * a field that cleans otherwise alone, an older broker's name), which K5 gives no place.
 */
function headOf(a: AccountView, whole: string): string {
  const address = typeof a.email === 'string' ? cleaned(a.email) : ''
  if (a.system || address === '' || !whole.startsWith(address)) return whole
  let rest = whole.slice(address.length)
  for (const f of detailFields(a)) {
    const part = `${FIELD_SEP}${f}`
    if (rest.startsWith(part) && (rest.length === part.length || rest.startsWith(FIELD_SEP, part.length))) rest = rest.slice(part.length)
  }
  return rest === '' ? address : whole
}

/** The key of the way back of an open account: "Back" last on the terminal, "← Accounts" first on Desktop (`st.backTo`, which writes the arrow). */
export const BACK_KEY = 'account-back'

/**
 * The action rows of an open account, in the order of the UI round's part 2, point 4: ONE group of
 * actions (`st.actions`: a row of pills on Desktop), then the confirm's sentences and its two
 * presses (`st.confirm`: "Cancel" before "Remove" on Desktop), in a group of their own. The way
 * back is `openAccount`'s (`st.backTo`).
 */
function actionRows(st: PaneStyle, view: AccountsView, a: AccountView, c: AccountControls | undefined, back: () => void) {
  const list = vendorList(view, a.vendor)
  const at = list.findIndex((x) => x.label === a.label)
  const acts = []
  const again = againAction(st, a, back)
  if (again !== undefined) acts.push(again)
  const out = []
  let remove
  let removeAt = 0
  if (c !== undefined) {
    if (canMove(list, at, true)) acts.push(st.action(pressKey('up', a), 'Move up', () => c.press(a, 'up')))
    if (canMove(list, at, false)) acts.push(st.action(pressKey('down', a), 'Move down', () => c.press(a, 'down')))
    acts.push(st.action(pressKey('switch', a), a.enabled ? 'Turn off' : 'Turn on', () => c.press(a, 'switch')))
    removeAt = acts.length
    if (!a.system) remove = st.action(pressKey('remove', a), 'Remove…', () => c.press(a, 'remove'))
    if (a.state === 'refused') acts.push(st.action(pressKey('clear', a), 'Clear', () => c.press(a, 'clear')))
    if (!a.system && c.confirm === accountId(a)) {
      for (const [i, w] of confirmWords(view, a, st.isTerminal).entries()) out.push(st.wrap(`confirm-words-${i}`, w, 'plain'))
      const yes = st.action(pressKey('confirm', a), 'Remove', () => c.press(a, 'confirm'))
      const cancel = st.action(pressKey('cancel', a), 'Cancel', () => c.press(a, 'cancel'))
      out.push(st.actions('account-confirm', st.confirm(yes, cancel)))
    }
  }
  return st.accountActions(acts, remove, removeAt, out)
}

/**
 * One open account, in place of both lists: its way back (`st.backTo`), its name, its state in full,
 * its open lines (one group, `open-head`), its actions. The windows (with their `as of` line, or
 * `NO_LIMITS` in their place; plan A2) and the credits are one group (`open-card`).
 */
function openAccount(st: PaneStyle, view: AccountsView, a: AccountView, c: AccountControls | undefined, back: () => void, noted: ReturnType<PaneStyle['wrap']> | undefined) {
  const heading = distinctName(view, a, st.isTerminal, 'open')
  const short = shortState(a, view.accounts, msOf(view.readAtMs))
  const p = openParts(a, msOf(view.readAtMs))
  const line = (l: string, i: number) => st.wrap(`open-line-${i}`, l, 'grey')
  // The windows, then the `as of` line or `NO_LIMITS` in their place (plan A2), then the credits.
  const card = [
    ...p.windows.map((l, i) => st.windowLine(`open-line-${p.ineligible.length + i}`, l)),
    ...(p.asOf === undefined ? [] : [st.wrap('open-asof', p.asOf, 'grey')]),
    ...(p.none ? [st.wrap('open-nolimits', NO_LIMITS, 'grey')] : []),
    ...p.credits.map((l, i) => line(l, p.ineligible.length + p.windows.length + i)),
  ]
  const actions = actionRows(st, view, a, c, back)
  // The facts, then the note and the actions in `st.accountBody`'s order: on the terminal the note
  // with the facts, then a blank line and the actions (design round 2, K2; fix round 1, V4).
  return st.openView(
    BACK_KEY,
    'Accounts',
    back,
    st.accountBody(
      [st.group('open-head', [...st.accountHead(heading, heading, detailsOf(a)), st.state('open-state', short.mark, stateWords(a, view.accounts)), ...p.ineligible.map(line)]), ...(card.length === 0 ? [] : [st.group('open-card', card)])],
      noted,
      actions,
    ),
  )
}

/** "N of M ready" over one vendor's list: the accounts on and ready or in use. */
function readyOf(list: readonly AccountView[]): string {
  return `${list.filter((a) => a.enabled && (a.state === 'ready' || a.state === 'inUse')).length} of ${list.length} ready`
}

/**
 * One vendor's list: one group (`st.group`), the heading and its lines, an
 * account each (`st.account`: two lines on the terminal, its row, the press, and its state; one
 * two lines on Desktop, the name over its caption at the left and the state at the right; part B2) or "No account.".
 * Under the default Claude login's row, while it is on, its one line (A3b, W1).
 */
function vendorRows(st: PaneStyle, view: AccountsView, vendor: 'claude' | 'codex', toggle: (key: string) => void, back: () => void) {
  const list = vendorList(view, vendor)
  // The group's widest number (design round 2, A1).
  const width = Math.max(1, ...list.map((a) => String(a.position).length))
  const lines =
    list.length === 0
      ? [st.row(`none-${vendor}`, [{ text: 'No account.', tone: 'grey' }])]
      : list.flatMap((a) => {
          const name = shownName(a, false, st.isTerminal)
          const plan = planOf(a, name, st.isTerminal)
          const short = shortState(a, view.accounts, msOf(view.readAtMs))
          // Desktop's two lines (part B2): the name alone on the Button; the system entry's address and the plan, as the one line drew them, under it.
          const title = nameOf(a, MAX_NAME, st.isTerminal)
          const caption = `${systemAddress(a, false, st.isTerminal) ?? ''}${plan}`.trimStart()
          const row = st.accountRow({ key: openKey(a), stateKey: `state-${a.vendor}-${a.position}`, lead: `${a.position}.`, name: `${name}${plan}`, bare: name, title, caption, limits: limitsShort(a, st.isTerminal ? LINE_MAX - (4 + width + 2) : undefined), number: a.position, numberWidth: width, isOn: a.enabled && loginWords(a) === undefined, mark: short.mark, words: short.words, onPress: () => toggle(accountId(a)) })
          return isClaudeSystem(a) && a.enabled ? [...row, st.wrap('system-claude-line', SYSTEM_CLAUDE_LINE, 'grey')] : row
        })
  const out = [st.group(`vendor-${vendor}`, lines, st.heading(vendorWord(vendor), readyOf(list)))]
  // "+ Add account…" under the list, also an empty one (point 5), outside its group.
  const add = addAction(st, vendor, back)
  if (add !== undefined) out.push(add)
  return out
}

/** The words the section draws for no accounts read yet. */
export const NOT_READ = 'Accounts: not read yet.'

/** The line of an accounts read that has no view: none yet, or the read's failure line. */
function readLine(read: PaneRead<AccountsView> | undefined): string {
  return read === undefined ? NOT_READ : read.ok ? '' : read.line
}

/**
 * The Accounts section, from the accounts read's result `read` (fix round B, fix 1). `open` holds
 * the open account's `accountId` (one at a time); `toggle` opens one; `back` closes it; `controls`
 * carries the presses (Task P4). An open account that the view lists is drawn in place of both
 * lists, with its own note and no sign-in result (fix round 2, fix 1). While a sign-in waits, its
 * sentence and `Cancel` alone, whatever the read (lane fix round 2, Q4): a failed read is kept, and
 * drawn once the wait ends. With no view (none read yet, or a failed read), its line, then the
 * sign-in slot: the reason or the identity after a sign-in ends.
 */
export function accountsSection(st: PaneStyle, read: PaneRead<AccountsView> | undefined, open: ReadonlySet<string>, toggle: (key: string) => void, back: () => void, controls?: AccountControls) {
  // On the terminal every view of the section ends in a blank line and the hint (design round 2, O3).
  // While a sign-in waits, its sentence and Cancel are drawn in place of the lists (point 6), and in
  // place of a failed read's line (Q4).
  if (isSigninWaiting()) return st.column([...signinSlot(st), ...st.hint()])
  if (read === undefined || !read.ok) return st.column([st.wrap('accounts-read', readLine(read), 'plain'), identitySlot(st), ...signinSlot(st), ...st.hint()])
  const view = read.body
  const shown = view.accounts.find((a) => open.has(accountId(a)))
  const vendors = ['claude', 'codex'] as const
  const note = controls?.note
  const noted = note === undefined || note === '' ? undefined : st.wrap('account-note', note, 'plain')
  // An open account holds its own note only: a sign-in's end is drawn under the lists, never under
  // an account (fix round 2, fix 1). A waiting sign-in returned above, in place of everything.
  if (shown !== undefined) return st.column(openAccount(st, view, shown, controls, back, noted))
  // The end of a sign-in: ONE line under the lists, P9's "Signed in as …" or the reason (point 6),
  // after a blank line on the terminal (a group of its own; design round 2).
  const result = [noted, identitySlot(st), ...signinSlot(st)].filter((x) => x !== undefined)
  // A blank line between the Claude group and the ChatGPT group (design round 2, A2).
  const [claude, codex] = vendors.map((v) => vendorRows(st, view, v, toggle, back))
  return st.column([...claude!, st.blank('vendor-gap'), ...codex!, ...(result.length === 0 ? [] : [st.blank('result-gap'), ...result]), ...st.hint()])
}
