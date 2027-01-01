// Session-authenticated calls to the broker (decision 0002 §14): `Authorization: Bearer <nonce>`
// over the socket `ensure` named. A call never throws: a dropped connection is `down`, a 401 is
// `unauthorized` (both mean the broker restarted or forgot the session: re-ensure), any other
// status is `http` with the contract's error code and message.
//
// E2 (issue #135): every call says which Claude Code session it is from, in `SESSION_HEADER`, from
// the first one on. The session is the one the call's event happened in, never the one that is
// current when the call is built or sent (fix round 1: T3-03, T3-04, T3-05):
// - an event that can start work, or that keeps a session alive, notes its session before anything is
//   awaited (`originOf`), and what it sends carries that (`call`'s `from`): a create, a turn, a
//   continue, a move, a claim, the heartbeat. A call of no agent (a list, the pane's) notes it as it
//   is made;
// - every other call on an agent goes out as that agent's session, over or not (`callAgent`);
// - a session's end and the declaration that it was succeeded are sent as that session (`callFrom`);
// - no call of a later session leaves before those were answered or failed (`holdNext`). One that was
//   not sent in its time is abandoned: it never leaves after a later session's call (T3-05);
// - an instance that a reload replaced, or whose conversation went on in another process, sends nothing
//   more but a session's end or succession (T3-06). Right before any other call leaves, the instance's
//   pulse must be fresh (`loaded.ts`) and no look may have found that its conversation is elsewhere
//   (`succession.ts`); each poll looks anew, and a look that cannot tell decides nothing (13.7 (2)).
//   The first call refused so tells the broker (`giveUp`), whose cleanup then starts at once: no lease
//   of it has to run out;
// - a call that can start work for a session this instance has left is refused here, and every call of
//   one is by the broker (409 `stale-session`); it is never sent again as another session's.

import type { EngineInterface } from 'claude-code'

import { safeClip } from './codex'
import { SESSION_HEADER } from './contract.gen'
import { isLoaded } from './loaded'
import { goneAs, isElsewhere } from './succession'

/** The broker as the session reaches it now. */
export type BrokerLink = { socket: string; nonce: string }

export type Reply<T = unknown> =
  | { kind: 'ok'; status: 200; body: T }
  | { kind: 'http'; status: number; code?: string; message: string; safe?: string; safeWhole?: string; accountPosition?: number; untilMs?: string; off?: { feature: string; why: string }; notPrompted?: true }
  | { kind: 'unauthorized'; status: 401; code?: string; message: string; safe?: string; notPrompted?: true }
  | { kind: 'down'; message: string; cut?: true }

type Host = Pick<EngineInterface, 'http' | 'session'>
/** What a call that a superseded instance may not send also reads. */
type Checked = Host & Pick<EngineInterface, 'clock' | 'process'>

/**
 * One Claude Code session of this mod instance: its generation, counted from 1, and its id once read.
 * `left`: it is over, by its `session.end`, or because a later read of the id named another session.
 * `confirmedAt`: the newest read of the id that named it (`reads`).
 */
export type Session = { readonly generation: number; id?: string; confirmedAt: number; left?: 'end' | 'change' }
let current: Session = { generation: 1, confirmedAt: 0 }
/** The sessions this instance left, by id: an end that comes late is its own session's. */
const leftById = new Map<string, Session>()
/** How many reads of the session id began: a read is older than another when its number is lower. */
let reads = 0

/** The generation of the session that is current now (A3a, design 5.5: the notice's flag counts by it). */
export function currentGeneration(): number {
  return current.generation
}

/** The session one event happened in: the one current at that moment, and the id read there. */
export type Origin = { session: Session; at: number; id: Promise<string | undefined> }

/** What the header can carry as a session id (the broker's rule). */
const STATABLE = /^[\x21-\x7e]{1,200}$/

async function readId($: Host): Promise<string | undefined> {
  try {
    const id: unknown = await $.session.id()
    return typeof id === 'string' && STATABLE.test(id) ? id : undefined
  } catch {
    return undefined
  }
}

/** The session of the event that happens now: called before the event's hook awaits anything. */
export function originOf($: Host): Origin {
  return { session: current, at: ++reads, id: readId($) }
}

function open(left: 'end' | 'change', id: string | undefined, at: number): Session {
  const was = current
  was.left = left
  if (was.id !== undefined) leftById.set(was.id, was)
  current = { generation: was.generation + 1, confirmedAt: at, ...(id === undefined ? {} : { id }) }
  return current
}

/** The session of the event `o`, with its id; undefined when it is over, or cannot be told. */
export async function sessionOf($: Host, o: Origin): Promise<Session | undefined> {
  let id = await o.id
  if (id === undefined && o.session.left === undefined) {
    // The read failed: one more, which counts only when it names the session the event was noted in.
    const at = ++reads
    id = await readId($)
    if (id === undefined || (o.session.id !== undefined && id !== o.session.id)) return undefined
    o.at = at
    o.id = Promise.resolve(id)
  }
  if (o.session.left !== undefined) {
    // The id changed with no end heard, and another event of the new session told it first: this
    // one's own read named that same session, so it is that session's. After an end, nothing is.
    if (o.session.left !== 'change' || current.generation !== o.session.generation + 1 || id === undefined || id !== current.id || id === o.session.id) return undefined
    o.session = current
  }
  const s = o.session
  if (s.id === undefined) s.id = id
  else if (s.id !== id) {
    // A read older than one that confirmed the current session names the one before it.
    if (o.at < s.confirmedAt) return undefined
    return (o.session = open('change', id, o.at))
  }
  s.confirmedAt = Math.max(s.confirmedAt, o.at)
  return s
}

/**
 * `session.end`'s entry, before it awaits anything: the session `id` is over, and what comes after is
 * the next one's, also under the same id. `isCurrent` is false for the late end of a session this
 * instance left already: nothing of the current one is touched.
 */
export function leaveSession(id?: string): { session: Session; isCurrent: boolean } {
  if (id !== undefined && STATABLE.test(id) && current.id !== id) {
    const earlier = leftById.get(id)
    if (current.id !== undefined && earlier !== undefined) return { session: earlier, isCurrent: false }
    // The id changed with no end heard and no call since: what ends is the session after the current one.
    if (current.id === undefined) current.id = id
    else open('change', id, ++reads)
  }
  const s = current
  open('end', undefined, ++reads)
  return { session: s, isCurrent: true }
}

/** What a later session's calls wait for, by the generation it belongs to (`holdNext`). */
const holds = new Set<{ readonly generation: number; readonly done: Promise<void> }>()
/** How long an earlier session's end or declaration may keep a later one's calls waiting: then it is abandoned (T3-05). */
const HOLD_MS = 5_000

/** A session's own last step, while the next one's calls wait for it. */
export type Hold = {
  /** The step is over: answered, failed, or not taken. */
  readonly release: () => void
  /** Whether the step may still be sent: never once it was released or its time passed, since a later session's call may have left by then. */
  readonly isOpen: () => boolean
}

/**
 * The end or the declaration of `s` is on its way: no call of a later session leaves before it was
 * released, or `HOLD_MS` passed. What was not sent by then is never sent.
 */
export function holdNext($: Pick<EngineInterface, 'clock'>, s: Session): Hold {
  let settle!: () => void
  const hold = { generation: s.generation, done: new Promise<void>((resolve) => (settle = resolve)) }
  holds.add(hold)
  let timer: { cancel(): void } | undefined
  const release = () => {
    holds.delete(hold)
    timer?.cancel()
    settle()
  }
  try {
    timer = $.clock.after(HOLD_MS, release)
  } catch {
    // No timer: the caller's own end releases it.
  }
  return { release, isOpen: () => holds.has(hold) }
}

/** Waits until nothing of a session before `s` is on its way. */
async function waitForEarlier(s: Session): Promise<void> {
  for (;;) {
    const earlier = [...holds].filter((h) => h.generation < s.generation)
    if (earlier.length === 0) return
    await Promise.all(earlier.map((h) => h.done))
  }
}

const NO_SESSION = 'the Claude Code session this request is from has ended, or could not be read'

function message(x: unknown): string {
  return (x instanceof Error ? x.message : String(x)).slice(0, 300)
}

/**
 * Whether a call failed because its own dispatch's abort cut it (M2c Task 7j, the Task 7i review's
 * LC7i-1): a person's stop aborts the dispatch, and every `$.http.fetch` and `$.process.run` of it
 * then rejects with an AbortError (row 128 measured the fetch; 2.1.325 passes the same signal to
 * `process.run`). Such a failure says nothing about the broker: `link.ts` `runEnsure` then changes
 * neither the link nor the broker state, and the abort's own `turn.complete`, in its own dispatch,
 * still finds the link and parks or hands over from there.
 */
export function isAbortError(x: unknown): boolean {
  return typeof x === 'object' && x !== null && (x as { name?: unknown }).name === 'AbortError'
}

/** A poll of an agent's events. */
const POLL = /^\/agents\/[^/]+\/events\?/

const STALE: Reply<never> = { kind: 'http', status: 409, code: 'stale-session', message: NO_SESSION, safe: NO_SESSION }

/**
 * Whether a `call` sent nothing: the answer is its own refusal, for a session that ended, an instance
 * that no longer acts for it, or a caller whose own last check said no. It is told by the object, since
 * a broker's 409 has the same code.
 */
export function isUnsent(r: Reply): boolean {
  return r === STALE
}

/**
 * Calls the broker as the session of the event `from`, or of now; `body` is sent as JSON. Success is
 * exactly status 200 with a JSON object. `mayGo` is the caller's own last check: it is read after every
 * wait of this call, in the same synchronous step as the send. False sends nothing (`isUnsent`).
 */
export async function call<T = unknown>($: Checked, link: BrokerLink, method: string, path: string, body?: unknown, from: Origin = originOf($), mayGo?: () => boolean): Promise<Reply<T>> {
  const s = await sessionOf($, from)
  if (s === undefined) return STALE
  await waitForEarlier(s)
  // Looked at after every wait, so nothing that happened meanwhile is missed; it may have ended too.
  if (!(await mayAct($, link, s)) || s.left !== undefined) return STALE
  if (mayGo !== undefined && !mayGo()) return STALE
  return send<T>($, link, s, method, path, body)
}

/**
 * Whether the instance still is the one that acts for `s`: loaded, and its conversation not known to be
 * elsewhere. When it is not, for good, the broker is told here, so that no lease has to run out first.
 */
async function mayAct($: Checked, link: BrokerLink, s: Session): Promise<boolean> {
  const isGone = goneAs(s.id) !== undefined
  const loaded = isGone ? 'yes' : await isLoaded($)
  if (!isGone && loaded === 'yes') return true
  if (isGone || loaded === 'no') {
    // A reload replaced every session of this instance: what ends is the one it is in.
    const over = !isGone && s.left !== undefined ? current : s
    const hold = holdNext($, over)
    // A session that is over has its own end, and a later one's calls may have left.
    if (over.left === undefined) await giveUp($, link, over, hold.isOpen)
    hold.release()
  }
  return false
}

/** What the broker answered when it was told that this instance keeps nothing of a session, by its generation. */
const givenUp = new Map<number, Promise<Reply>>()

/** Whether the broker may not have taken it: then it is told again. */
const isUntaken = (r: Reply): boolean => r === STALE || r.kind === 'down' || (r.kind === 'http' && r.status >= 500)

/**
 * This instance keeps nothing of `s` any more (T3-06): the broker is told once, and its cleanup starts
 * then. With the session's row: it was succeeded. Else a reload replaced the instance: the session ends.
 * `mayGo` as `callFrom` takes it.
 */
export async function giveUp($: Host, link: BrokerLink, s: Session, mayGo: () => boolean): Promise<Reply> {
  // The telling there is, until it failed: no await comes between its last look and the next one's set.
  for (let t = givenUp.get(s.generation); t !== undefined; t = givenUp.get(s.generation)) {
    const r = await t
    if (!isUntaken(r)) return r
    if (givenUp.get(s.generation) === t) givenUp.delete(s.generation)
  }
  const row = goneAs(s.id)
  const r = typeof row === 'object' ? callFrom($, link, s, 'POST', '/sessions/succeeded', row, mayGo) : callFrom($, link, s, 'POST', '/sessions/end', undefined, mayGo)
  givenUp.set(s.generation, r)
  return r
}

/**
 * Calls the broker about an agent, as the session of the agent's event `from`, also once that session
 * is over: a read, a stop, a park, an interrupt or an answer, which starts nothing. The broker then
 * refuses what is no longer that session's; it never goes out as the next one's. A call that can
 * start or resume work is `call`'s, which refuses it here.
 */
export async function callAgent<T = unknown>($: Checked, link: BrokerLink, method: string, path: string, body: unknown, from: Origin = originOf($)): Promise<Reply<T>> {
  // A poll keeps the lease while it is open, so it is the one call that looks first (T3-06).
  if (POLL.test(path)) await isElsewhere($)
  const s = (await sessionOf($, from)) ?? (from.session.left === undefined ? undefined : from.session)
  // Over with no id ever read: the id there is now may be the next session's.
  return s === undefined || (s.left !== undefined && s.id === undefined) ? STALE : callFrom<T>($, link, s, method, path, body, () => mayAct($, link, s))
}

/**
 * Calls the broker as the session `s`, over or not: its end, and the declaration that it was
 * succeeded. `mayGo` is read right before the request leaves: false sends nothing.
 */
export async function callFrom<T = unknown>($: Host, link: BrokerLink, s: Session, method: string, path: string, body?: unknown, mayGo?: () => boolean | Promise<boolean>): Promise<Reply<T>> {
  s.id ??= await readId($)
  if (s.id === undefined) return STALE
  await waitForEarlier(s)
  if (mayGo !== undefined && !(await mayGo())) return STALE
  return send<T>($, link, s, method, path, body)
}

async function send<T>($: Host, link: BrokerLink, s: Session, method: string, path: string, body: unknown): Promise<Reply<T>> {
  const headers = { Authorization: `Bearer ${link.nonce}`, [SESSION_HEADER]: `${s.generation} ${s.id}` }
  let res
  try {
    res = await $.http.fetch(`http://roster-broker${path}`, {
      method,
      socketPath: link.socket,
      headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch (x) {
    return isAbortError(x) ? { kind: 'down', message: message(x), cut: true } : { kind: 'down', message: message(x) }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(res.text)
  } catch {
    parsed = undefined
  }
  const obj = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined
  if (res.status === 200 && obj !== undefined) return { kind: 'ok', status: 200, body: obj as T }
  const text = typeof obj?.error === 'string' ? obj.error : res.text.slice(0, 300) || `status ${res.status}`
  const code = typeof obj?.code === 'string' ? obj.code : undefined
  // The same reason with no key, no name and no folder (pane P2's `ErrorBody.safe`), when the broker gives one.
  const wire = typeof obj?.safe === 'string' ? obj.safe : undefined
  const safe = wire?.slice(0, 300)
  // The wire's whole `safe`, when the cap cut it: only `roster.ts` `withCheckedNames` reads it, for
  // the two refusals it rebuilds from checked names and caps after the check (pane P6, fix 2).
  const whole = wire !== undefined && wire.length > 300 ? { safeWhole: wire } : {}
  // F1: the broker's word that no worker got the prompt of this create. Anything but `true` is no such word.
  const unprompted = obj?.notPrompted === true ? { notPrompted: true as const } : {}
  // A 401 keeps its `safe` too (pane P3's fix round, A3): `describe` names it by the same rule.
  if (res.status === 401) return { kind: 'unauthorized', status: 401, message: text, ...(code === undefined ? {} : { code }), ...(safe === undefined ? {} : { safe }), ...unprompted }
  const said = res.status === 200 ? `a 200 reply that is not a JSON object` : text
  // A5a: `accountPosition` (a start refused `claude-no-auto`) when it is a positive integer,
  // and `untilMs` (`accounts-out`, `codex-system-limit`) when it is a string, in both forms.
  // Only the fields named here are copied: a key the contract does not name is dropped.
  const pos = obj?.accountPosition
  const extra = {
    ...(typeof pos === 'number' && Number.isInteger(pos) && pos > 0 ? { accountPosition: pos } : {}),
    ...(typeof obj?.untilMs === 'string' ? { untilMs: obj.untilMs } : {}),
    // D2: the Codex feature that is off, and why, when the broker names one.
    ...(typeof obj?.feature === 'string' && typeof obj.why === 'string' ? { off: { feature: obj.feature, why: obj.why } } : {}),
    ...unprompted,
  }
  return safe === undefined ? { kind: 'http', status: res.status, code, message: said, ...extra } : { kind: 'http', status: res.status, code, message: said, safe, ...whole, ...extra }
}

/**
 * The error codes the contract names (`contract/schema/error-body.schema.json`, `code`): the fixed
 * sentence shows one of these, and no other code.
 */
export const CONTRACT_CODES: ReadonlySet<string> = new Set([
  'no-active-turn', 'turn-active', 'profile-mismatch', 'engine-unavailable', 'cwd-protected', 'project-untrusted',
  'project-trust-unresolved', 'forbidden-peer', 'not-owner', 'agent-ended', 'agent-parking', 'not-handed-over',
  'codex-untested', 'instance-busy', 'create-key-used', 'create-abandoned', 'create-in-flight', 'create-unknown',
  'not-claude', 'worker-refused', 'claude-unavailable', 'claude-mode-refused', 'claude-no-auto', 'auto-rules-too-long', 'agent-booting', 'not-limited', 'folder-busy',
  'self-turn-active', 'agent-detached', 'broker-stopping', 'accounts-refused', 'settings-changed', 'settings-busy',
  'identity-changed', 'signin-busy', 'signin-unknown', 'pool-busy', 'accounts-out',
  'codex-system-limit', 'account-changed', 'codex-too-old', 'codex-incompatible', 'codex-feature-off',
  'session-succeeded', 'stale-session', 'change-open', 'reload-failed',
])

/**
 * What a reply with no `safe` is named by (pane plan, Task P3; Control's call 14): a broker older
 * than the mod. Its own text, which may name an account by its key, goes nowhere.
 */
export function olderBrokerSentence(code: string | undefined): string {
  return code !== undefined && CONTRACT_CODES.has(code) ? `Subagent Roster could not run this request (${code}).` : 'Subagent Roster could not run this request.'
}

/**
 * `<code or status> — <safe>`, as a failed call is named in the transcript, a toast and the event
 * log (owner item 289). A new broker's error always carries `safe`: a prepared text where the
 * reason names an account, else the reason itself. A reply with no `safe` is an older broker's:
 * the fixed sentence, never its message. The code and the text are scrubbed as every relayed text is
 * (`safeClip`: one line, no unsafe character), whatever the code (D2). A refusal for another reason
 * that names a Codex feature that is off (an account out since its login cannot be verified; D2, review
 * WB4) says it once, after the reason; `codex-feature-off`'s own `safe` says it already.
 */
export function describe(r: Exclude<Reply, { kind: 'ok' }>): string {
  if (r.kind === 'down') return `the broker connection failed — ${r.message}`
  if (r.safe === undefined) return olderBrokerSentence(r.code)
  const off = r.kind === 'http' && r.code !== 'codex-feature-off' ? r.off : undefined
  const beside = off === undefined ? '' : ` (${safeClip(off.feature, 40)} is off: ${safeClip(off.why, 400)})`
  return `${r.code === undefined ? r.status : safeClip(r.code, 100)} — ${safeClip(r.safe, r.safe.length)}${beside}`
}
