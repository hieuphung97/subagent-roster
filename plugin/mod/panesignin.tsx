// The pane's sign-in (pane plan, Task P10; decision 0009, S1 to S9; the UI round, part 2, owner
// items 337 and 338). The Accounts section draws its rows: `addAction` under each vendor's list,
// `againAction` inside an open account, and `signinSlot` for the wait and the end.
//
// - "+ Add account…" (`addAction`, keys `signin-add-claude` and `signin-add-codex`), one under each
//   vendor's list, starts THAT vendor's sign-in at once: ONE `POST /signins` with `again` false, no
//   key, and the session's own config folder as `configDir` (`$.env.get`, as `roster.ts` reads it),
//   or no `configDir` for the default login. No identity is asked for or sent with it (S6). There
//   is no vendor step and no `Select`. Neither the pane nor the `accounts add` command shows a
//   pool note (owner items 337, 419, 420); the broker's checks of the sign-in (S1, S2) are unchanged.
// - "Sign in again…" (`againAction`), drawn only inside an open account that is not a system
//   entry, sends ONE `POST /signins` with `again` true and that account's key, read from the view.
//   The key is never drawn. Its press closes the open account: the sign-in's end draws the lists.
// - While a sign-in waits, the section draws only this slot (`isSigninWaiting`), in place of the
//   lists: "Sign in in the browser tab that opened. If none opened, cancel and try again." and the
//   row `Cancel`, which sends at most ONE `POST /signins/{id}/cancel` (below).
// - It reads `GET /signins/{id}` every 2 s (`POLL_MS`, on `$.clock.after`) only while a sign-in
//   waits, and stops at every end it sees: a phase that is no longer under way, `signin-unknown`
//   ("That sign-in has ended."), or any other failed read (its line is drawn; with a Cancel
//   waiting, that Cancel is sent instead, below).
// - At `done` (an add or a sign-in again), the pane reads the list again ONCE, the read Refresh made
//   (`PaneContext.reread`; owner item 327). Any other end reads nothing more.
// - The end: the lists again, and ONE line under them. At `done` it is P9's "Signed in as …"
//   (`askIdentity`, drawn by `paneidentity.tsx`); the new account is drawn once, by the list. Any
//   other end draws its reason by code from `SIGNIN_WHY`, this module's one table of the closed set
//   (the owner's words, item 315; `browserFailed` the plan's). The broker's `why.text` is never
//   drawn: an unknown code draws `failedLine(undefined)`. `vendorFailed`'s number is taken from the
//   reply's text, digits only; with none, it draws `failedLine(undefined)` too. A new sign-in
//   clears the last one's line.
// - One request out per attempt (owner item 345; the lane design's G1 to G12): an attempt is a
//   lane. It has at most ONE request out: its start, a poll or its Cancel. `isSending` is that
//   request out. A request is out from its send until its reply comes or `REQUEST_MS` (30 s, on
//   `$.clock.after`) passes, whichever is first (`within`). A reply after that is late: it is
//   never drawn and never kept.
// - One sign-in at a time (the UI round's fix round B, fix 2; G1): each start path ("+ Add
//   account…" of each vendor, "Sign in again…") takes the guard (`isSending`) BEFORE its first
//   await (the config folder's read). A press sends nothing while the guard is taken or a sign-in
//   waits. The guard is given back at the start's end, or, while the sign-in waits, once no poll
//   or Cancel is out. After `done` it is held until the identity call has answered or passed its
//   bound (D5).
// - One result, the newest attempt's (fix 3): each start is a new attempt (`attempt`). A reply of
//   an older attempt touches nothing of a newer one (G10). After `done` the reread and the identity
//   belong to their attempt (`askIdentity`'s `isCurrent`).
// - The config folder's read before a start (fix round 2, N4, N5; G2): a read that fails, or does
//   not answer within 5 s (`LOOKUP_MS`, through `within`), sends no start. The attempt ends with
//   "The broker could not be reached." (the line of a start whose request fails) and the guard is
//   given back. A late answer sends nothing. A read that answers "not set" starts as for the
//   default login.
// - The bound (G7 to G9, D5): a start, a poll, a Cancel or an identity call that passes
//   `REQUEST_MS` ends the attempt with "The broker could not answer." (`failedLine(undefined)`),
//   except a poll with a Cancel waiting (G6, below). A late start that says the sign-in still runs
//   gets ONE Cancel for its own id, in no lane: its reply is dropped and it touches no state of a
//   newer attempt (G9, D4). Every other late reply is dropped, except a `done` (F6): a late start,
//   poll or Cancel, or the late start's cleanup Cancel, that says `done` asks ONE read of the
//   accounts list (`c.reread`), so that the list draws the account the broker recorded after the
//   pane's failure line. It draws nothing else, asks no identity, and touches no newer attempt.
// - A deadline is armed BEFORE its request is sent (M2), in `within`. When the mod's clock refuses
//   it, nothing is sent: the attempt ends with the line that request draws at its bound ("The
//   broker could not answer."; the config folder's read: "The broker could not be reached.") and
//   the guard is given back. A poll whose 2 s timer is refused ends the same way (`arm`).
// - The poll is serial (G3): the next poll is armed only after the last reply was taken, and only
//   while the sign-in waits and no Cancel waits or is out.
// - Cancel (G4 to G8, G12): it acts only on the attempt and id captured at its draw (N7). Between
//   polls it stops the timer and sends ONE `POST /signins/{id}/cancel`. While a poll is out it sends
//   nothing and marks one waiting Cancel (`cancelWaits`); the wait and Cancel stay drawn. When the
//   poll answers: a terminal answer (`done`, an ended phase, `signin-unknown`) is taken as today and
//   the waiting Cancel is dropped; an answer that it still runs, a failure or the bound sends the
//   waiting Cancel then, once, and draws nothing for the poll. Cancel's reply is taken as any
//   reply: `done` reads the list and asks the identity; an answer that it still runs keeps the
//   wait and arms the poll, and Cancel works again. A press while a Cancel waits or is out sends
//   nothing and changes nothing.
// - `resetSigninForTests` settles every request out as late and every bound waiter at once (P5):
//   no waiter is left pending. It begins a new generation (lane fix round 2, Q1): a reply that was
//   out then asks no read and sends no Cancel when it comes.
// - Cancelling a timer is best effort (Q2, `timerOf`): a timer whose `cancel` throws strands no
//   waiter and keeps no guard.
// - Every style comes from `panestyle.tsx`. The pane draws no link and no key. The state lives in
//   this module's memory, never `$.state`. Nothing here reaches a model.

import type { AccountView, SigninView, StartSignin } from './contract.gen'
import type { PaneStyle } from './panestyle'
import { SIGNIN_ENDED_LINE, failedLine, type PaneRead } from './paneclient'
import { askIdentity, clearIdentity, paneContext, type PaneContext } from './paneidentity'

/** The pane reads a waiting sign-in this often (plan, "Global constraints"). */
export const POLL_MS = 2_000

/** The config folder's read before a start ends here, as a failure, on the same clock (fix round 2, N5). */
export const LOOKUP_MS = 5_000

/**
 * A start, a poll, a Cancel or an identity call is out until its reply comes or this passes, on the
 * same clock (owner item 345, G7 to G9, D5). The same value as the accounts lane's `LANE_MS`.
 */
export const REQUEST_MS = 30_000

/** The line of a start that could not be sent: the one `send` draws when the start's request fails. */
const DOWN_LINE = 'The broker could not be reached.'

/** The words of the wait (the plan's, owner item 315). */
export const WAIT_NOTE = 'Sign in in the browser tab that opened. If none opened, cancel and try again.'

/** Each `SigninWhy` code and its fixed text: the closed set of `signin.rs`'s `WHY`, word for word. */
export const SIGNIN_WHY: Readonly<Record<string, string>> = {
  apiKey: 'This sign-in is an API key. The pool takes subscription accounts only.',
  console: 'This is a Console account. The pool takes subscription accounts only.',
  mainAccount: "This is the main session's own login folder.",
  duplicate: 'This account is already in the pool.',
  systemAccount: 'This is your System default account. It is already in the pool.',
  otherAccount: "This sign-in ended on another account than this entry's.",
  browserFailed: 'The browser could not be opened.',
  badLink: 'The sign-in link was not one Roster opens.',
  vendorFailed: "The vendor's sign-in did not finish (code N).",
  statusUnreadable: "The vendor's status answer could not be read.",
  notChecked: 'Roster could not check which account this sign-in ended on.',
  cancelled: 'The sign-in was cancelled.',
  timedOut: 'The sign-in ended after ten minutes.',
  sessionEnded: 'The sign-in ended with its Claude Code session.',
  brokerStopped: 'The sign-in ended because the broker stopped.',
  busy: 'This account is in use now. Try again when no agent runs on it.',
}

/** The phases under which a sign-in still runs: the pane keeps reading. */
const UNDER_WAY = new Set(['waiting', 'checking', 'recording'])

/** The words of an ended sign-in's reason: by code from `SIGNIN_WHY`, never the broker's text. */
export function whyLine(why: { code: string; text: string } | null | undefined): string {
  if (why == null || !Object.hasOwn(SIGNIN_WHY, why.code)) return failedLine(undefined)
  const t = SIGNIN_WHY[why.code]!
  if (why.code !== 'vendorFailed') return t
  const n = /\(code (-?[0-9]{1,20})\)/.exec(typeof why.text === 'string' ? why.text : '')?.[1]
  return n === undefined ? failedLine(undefined) : t.replace('(code N)', `(code ${n})`)
}

type Step = 'idle' | 'waiting'

const state: {
  step: Step
  id?: string
  /** The end's line: a reason (none at `done`, where P9's line is drawn). */
  last: string[]
  timer?: { cancel: () => void }
  /**
   * The attempt's one request out (G1): from a start press, before its first await, to the start's
   * end; a poll or a Cancel while the sign-in waits; after `done`, the reread and the identity (D5).
   * A start press sends nothing while it holds.
   */
  isSending: boolean
  /** The newest attempt's number: a reply of an older one draws nothing. */
  attempt: number
  /** Cancel was pressed and its reply is not taken yet: it waits for the poll out, or it is out (G5). */
  cancelWaits: boolean
} = { step: 'idle', last: [], isSending: false, attempt: 0, cancelWaits: false }

/** The bound waiters not settled yet: `resetSigninForTests` settles each (P5). */
const waiters = new Set<() => void>()

/** `resetSigninForTests` begins a new generation: a late callback of an older one does nothing (Q1). */
let generation = 0

/**
 * Unit rows only: no sign-in, no timer, no request out, no waiter pending (P5); a reply that was
 * out asks nothing and sends nothing when it comes (Q1).
 */
export function resetSigninForTests(): void {
  generation += 1
  state.timer?.cancel()
  state.step = 'idle'
  state.id = undefined
  state.last = []
  state.timer = undefined
  state.isSending = false
  state.attempt += 1
  state.cancelWaits = false
  for (const drop of [...waiters]) drop()
}

function stopPoll(): void {
  state.timer?.cancel()
  state.timer = undefined
}

/** Ends the sign-in drawn now with `lines`. */
function ended(lines: string[]): void {
  stopPoll()
  state.step = 'idle'
  state.id = undefined
  state.last = lines
  state.cancelWaits = false
}

/** Gives the guard back, while attempt `attempt` is the newest. */
function free(attempt: number): void {
  if (state.attempt === attempt) state.isSending = false
}

/**
 * `c.after(ms, fn)`, or undefined when the mod's clock refuses the timer (M2): its caller sends nothing.
 * Its `cancel` never throws (Q2): cancelling is best effort, as in the accounts lane. A timer that
 * cannot be cancelled fires into a race already finished, or a poll no longer wanted: nothing.
 */
function timerOf(c: PaneContext, ms: number, fn: () => void): { cancel: () => void } | undefined {
  let t: { cancel: () => void }
  try {
    t = c.after(ms, fn)
  } catch {
    return undefined
  }
  return {
    cancel: () => {
      try {
        t.cancel()
      } catch {
        // Best effort: see above.
      }
    },
  }
}

/**
 * `fn`, of this generation (Q1): once `resetSigninForTests` begins a new one, it does nothing. A
 * late reply after its bound, in production, keeps its callback, also while a newer attempt waits.
 */
function ofGeneration<A>(fn: (a: A) => void): (a: A) => void {
  const g = generation
  return (a) => {
    if (g === generation) fn(a)
  }
}

/**
 * `send()`, raced against `ms` on the mod's clock: its value when it comes first, `ok` false at the
 * bound. The deadline is armed BEFORE `send` is called (M2): when the clock refuses it, `send` is
 * never called and the answer is `ok` false at once, as at the bound. A value after the bound is
 * late: it goes to `onLate` only. `send` must not reject (each caller turns a rejection into a
 * value); one that does, or that throws, settles at the bound. `resetSigninForTests` settles it at
 * once, as at the bound, and its value turns late; after a reset `onLate` is never called (Q1).
 */
function within<T>(c: PaneContext, ms: number, send: () => Promise<T>, late: (v: T) => void): Promise<{ ok: true; value: T } | { ok: false }> {
  const onLate = ofGeneration(late)
  return new Promise((done) => {
    let isDone = false
    let timer: { cancel: () => void } | undefined
    const drop = () => {
      if (isDone) return
      isDone = true
      waiters.delete(drop)
      timer?.cancel()
      done({ ok: false })
    }
    timer = timerOf(c, ms, drop)
    if (timer === undefined) return drop()
    if (isDone) return
    waiters.add(drop)
    let p: Promise<T>
    try {
      p = send()
    } catch (e) {
      p = Promise.reject(e)
    }
    p.then(
      (value) => {
        if (isDone) return onLate(value)
        isDone = true
        waiters.delete(drop)
        timer?.cancel()
        done({ ok: true, value })
      },
      () => {},
    )
  })
}

/** A request's reply, or `DOWN_LINE` when it rejects. */
function caught<T>(p: Promise<PaneRead<T>>): Promise<PaneRead<T>> {
  return p.catch(() => ({ ok: false as const, line: DOWN_LINE }))
}

/** A reply that ends the sign-in: an ended phase, `done`, or `signin-unknown` (G6). */
function isEnd(r: PaneRead<SigninView>): boolean {
  return r.ok ? !UNDER_WAY.has(r.body.phase) : r.line === SIGNIN_ENDED_LINE
}

/**
 * What a reply of a sign-in route, of attempt `attempt`, does to the slot. The caller holds the
 * guard for `attempt`; this gives it back (after `done`, once the identity call settled: D5).
 */
async function take(c: PaneContext, r: PaneRead<SigninView>, attempt: number): Promise<void> {
  if (!r.ok) {
    ended([r.line])
    free(attempt)
    return
  }
  const s = r.body
  if (UNDER_WAY.has(s.phase)) {
    state.step = 'waiting'
    state.id = s.id
    free(attempt)
    arm(c, attempt)
    return
  }
  if (s.phase === 'done') {
    ended([])
    c.redraw()
    // The list is read again once, as Refresh reads it, so the new account is in it (owner item 327).
    await c.reread()
    // Fix 3: after a newer attempt began, this one asks nothing more and draws nothing.
    const isCurrent = () => state.attempt === attempt
    if (!isCurrent()) return
    await askIdentity(boundedIdentity(c), s.label, isCurrent)
    free(attempt)
    return
  }
  ended([whyLine(s.why)])
  free(attempt)
}

/** `c` whose identity call is bounded by `REQUEST_MS`: at the bound it fails as "The broker could not answer." (D5). */
function boundedIdentity(c: PaneContext): PaneContext {
  return {
    ...c,
    identity: async (label) => {
      const w = await within(c, REQUEST_MS, () => caught(c.identity(label)), () => {})
      return w.ok ? w.value : { ok: false as const, line: failedLine(undefined) }
    },
  }
}

/**
 * Arms the next read, 2 s on, while the sign-in of attempt `attempt` waits and no Cancel waits (G3).
 * When the clock refuses that timer, no poll can go (M2): the sign-in ends as a poll at its bound
 * ends, with "The broker could not answer.", and the guard is given back.
 */
function arm(c: PaneContext, attempt: number): void {
  stopPoll()
  const id = state.id
  if (id === undefined || state.cancelWaits) return
  const timer = timerOf(c, POLL_MS, () => {
    // A timer that could not be cancelled (Q2) leaves a newer one in place.
    if (state.timer === timer) state.timer = undefined
    if (!isWaiting(attempt, id) || state.isSending || state.cancelWaits) return
    state.isSending = true
    void pollOnce(c, attempt, id)
  })
  state.timer = timer
  if (state.timer !== undefined) return
  ended([failedLine(undefined)])
  free(attempt)
}

/** One poll of sign-in `id`, under the guard `arm` took (G3, G6, G7). */
async function pollOnce(c: PaneContext, attempt: number, id: string): Promise<void> {
  const w = await within(c, REQUEST_MS, () => caught(c.read(id)), (r) => lateDone(c, r))
  if (!isWaiting(attempt, id)) return
  if (state.cancelWaits) {
    // G6: a terminal answer is taken and the waiting Cancel dropped; anything else sends it now.
    if (w.ok && isEnd(w.value)) {
      state.cancelWaits = false
      await take(c, w.value, attempt)
    } else await sendCancel(c, attempt, id)
  } else if (w.ok) await take(c, w.value, attempt)
  else {
    ended([failedLine(undefined)])
    free(attempt)
  }
  c.redraw()
}

/** Sends Cancel of sign-in `id`, under the guard, and takes its reply (G8). */
async function sendCancel(c: PaneContext, attempt: number, id: string): Promise<void> {
  state.cancelWaits = true
  const w = await within(c, REQUEST_MS, () => caught(c.cancel(id)), (r) => lateDone(c, r))
  if (!isWaiting(attempt, id)) return
  state.cancelWaits = false
  if (w.ok) await take(c, w.value, attempt)
  else {
    ended([failedLine(undefined)])
    free(attempt)
  }
  c.redraw()
}

/**
 * The session's own config folder (`dir` undefined for the default login), or `ok` false when the
 * read failed or did not answer within `LOOKUP_MS` (fix round 2, N4 and N5). A late answer is dropped.
 */
async function configDirOf(c: PaneContext): Promise<{ ok: true; dir: string | undefined } | { ok: false }> {
  const w = await within(
    c,
    LOOKUP_MS,
    () =>
      c.configDir().then(
        (dir) => ({ ok: true as const, dir }),
        () => ({ ok: false as const }),
      ),
    () => {},
  )
  return w.ok ? w.value : { ok: false }
}

/**
 * A late reply of a start, a poll or a Cancel, or the reply of a late start's cleanup Cancel (F6):
 * the broker may record a sign-in after the pane drew its failure line. When the reply says `done`,
 * ONE read of the accounts list (`c.reread`), so that the list draws the account. Nothing else: no
 * line, no identity call, and no state, wait, Cancel or text of a newer attempt is touched.
 */
function lateDone(c: PaneContext, r: PaneRead<SigninView>): void {
  if (r.ok && r.body.phase === 'done') void c.reread()
}

/**
 * A late start's reply (G9, D4): when it says the sign-in still runs, ONE Cancel for its own id, in
 * no lane. That Cancel's reply, and any other late reply, is dropped, except a `done` (F6, `lateDone`).
 */
function lateStart(c: PaneContext, r: PaneRead<SigninView>): void {
  lateDone(c, r)
  if (r.ok && UNDER_WAY.has(r.body.phase)) void caught(c.cancel(r.body.id)).then(ofGeneration((x: PaneRead<SigninView>) => lateDone(c, x)))
}

/**
 * A new sign-in (fix 2): the guard is taken here, before the config folder's read; then the last
 * one's line goes and a new attempt begins. Undefined when a request or a sign-in holds it:
 * nothing is sent.
 */
function begin(): number | undefined {
  if (state.step !== 'idle' || state.isSending) return undefined
  state.isSending = true
  state.attempt += 1
  state.cancelWaits = false
  clearIdentity()
  state.last = []
  return state.attempt
}

/**
 * A start: its body, once the config folder is read, under the guard `begin` took. A failed or
 * unanswered read sends no start (N4, N5): the attempt ends with `DOWN_LINE` and the guard is given
 * back. A start that passes `REQUEST_MS` ends with "The broker could not answer." (G9).
 */
async function start(c: PaneContext, bodyOf: (configDir: string | undefined) => StartSignin): Promise<void> {
  const attempt = begin()
  if (attempt === undefined) return
  const look = await configDirOf(c)
  if (state.attempt !== attempt) return
  if (!look.ok) {
    ended([DOWN_LINE])
    free(attempt)
    c.redraw()
    return
  }
  const w = await within(c, REQUEST_MS, () => caught(c.start(bodyOf(look.dir))), (r) => lateStart(c, r))
  if (state.attempt !== attempt) return
  if (w.ok) await take(c, w.value, attempt)
  else {
    ended([failedLine(undefined)])
    free(attempt)
  }
  c.redraw()
}

/** A new add, of `vendor`, at once (no vendor step). */
function add(c: PaneContext, vendor: string): Promise<void> {
  return start(c, (configDir) => (configDir === undefined ? { vendor, again: false } : { vendor, again: false, configDir }))
}

/** Sign in again, on `a`, by its key. */
function again(c: PaneContext, a: AccountView): Promise<void> {
  return start(c, (configDir) => (configDir === undefined ? { vendor: a.vendor, again: true, label: a.label } : { vendor: a.vendor, again: true, label: a.label, configDir }))
}

/** The sign-in `id` of attempt `attempt` still waits. */
function isWaiting(attempt: number, id: string): boolean {
  return state.step === 'waiting' && state.id === id && state.attempt === attempt
}

/**
 * Cancel of the sign-in it was drawn for (N7, G12: `attempt` and `id` captured at the draw).
 * Between polls it stops the timer and sends ONE Cancel (G4). While a poll is out it sends nothing
 * and marks one waiting Cancel (G5). While a Cancel waits or is out, it does nothing.
 */
async function cancel(c: PaneContext, attempt: number, id: string): Promise<void> {
  if (!isWaiting(attempt, id) || state.cancelWaits) return
  if (state.isSending) {
    state.cancelWaits = true
    return
  }
  stopPoll()
  state.isSending = true
  await sendCancel(c, attempt, id)
}

/** A sign-in waits: the section draws only `signinSlot`, in place of the lists (point 6). */
export function isSigninWaiting(): boolean {
  return state.step === 'waiting' && paneContext() !== undefined
}

/**
 * The action row "+ Add account…" under `vendor`'s list (the UI round, part 2, point 5): its
 * press starts that vendor's sign-in at once. `close` closes what the section has open (its note,
 * a confirm). None before the pane's context is set.
 */
export function addAction(st: PaneStyle, vendor: 'claude' | 'codex', close: () => void) {
  const c = paneContext()
  if (c === undefined) return undefined
  return st.action(`signin-add-${vendor}`, '+ Add account…', () => {
    close()
    void add(c, vendor)
  })
}

/**
 * The action row "Sign in again…" of the open account `a` (`paneaccounts.tsx` draws it first among
 * its actions, and only there): none for a system entry, while a sign-in waits, or before the
 * pane's context is set. Its press closes the open account (`close`: the end draws the lists) and
 * signs in again on `a` alone, by its key.
 */
export function againAction(st: PaneStyle, a: AccountView, close: () => void) {
  const c = paneContext()
  if (c === undefined || a.system || state.step !== 'idle') return undefined
  return st.action(`again-${a.vendor}-${a.position}`, 'Sign in again…', () => {
    close()
    void again(c, a)
  })
}

/** The sign-in slot: while a sign-in waits, its sentence and `Cancel`; after an end, its reason. */
export function signinSlot(st: PaneStyle) {
  const c = paneContext()
  if (c === undefined) return []
  const { attempt, id } = state
  if (state.step === 'waiting' && id !== undefined) return [st.wrap('signin-wait', WAIT_NOTE, 'plain'), st.action('signin-cancel', 'Cancel', () => void cancel(c, attempt, id))]
  return state.last.map((l, i) => st.wrap(`signin-last-${i}`, l, 'plain'))
}
