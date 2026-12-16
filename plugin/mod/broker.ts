// Session-authenticated calls to the broker (decision 0002 §14): `Authorization: Bearer <nonce>`
// over the socket `ensure` named. A call never throws: a dropped connection is `down`, a 401 is
// `unauthorized` (both mean the broker restarted or forgot the session: re-ensure), any other
// status is `http` with the contract's error code and message.

import type { EngineInterface } from 'claude-code'

import { safeClip } from './codex'

/** The broker as the session reaches it now. */
export type BrokerLink = { socket: string; nonce: string }

export type Reply<T = unknown> =
  | { kind: 'ok'; status: 200; body: T }
  | { kind: 'http'; status: number; code?: string; message: string; safe?: string; safeWhole?: string; accountPosition?: number; untilMs?: string; otherAccounts?: boolean; off?: { feature: string; why: string } }
  | { kind: 'unauthorized'; status: 401; code?: string; message: string; safe?: string }
  | { kind: 'down'; message: string; cut?: true }

type Host = Pick<EngineInterface, 'http'>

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

/** Calls the broker; `body` is sent as JSON. Success is exactly status 200 with a JSON object. */
export async function call<T = unknown>($: Host, link: BrokerLink, method: string, path: string, body?: unknown): Promise<Reply<T>> {
  let res
  try {
    res = await $.http.fetch(`http://roster-broker${path}`, {
      method,
      socketPath: link.socket,
      headers:
        body === undefined
          ? { Authorization: `Bearer ${link.nonce}` }
          : { Authorization: `Bearer ${link.nonce}`, 'Content-Type': 'application/json' },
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
  // A 401 keeps its `safe` too (pane P3's fix round, A3): `describe` names it by the same rule.
  if (res.status === 401) return { kind: 'unauthorized', status: 401, message: text, ...(code === undefined ? {} : { code }), ...(safe === undefined ? {} : { safe }) }
  const said = res.status === 200 ? `a 200 reply that is not a JSON object` : text
  // A5a: `accountPosition` (a start refused `claude-no-auto`) when it is a positive integer,
  // `untilMs` (`accounts-out`, `codex-system-limit`) when it is a string, and `otherAccounts`
  // (`codex-system-limit`) when it is a boolean, in both forms.
  const pos = obj?.accountPosition
  const extra = {
    ...(typeof pos === 'number' && Number.isInteger(pos) && pos > 0 ? { accountPosition: pos } : {}),
    ...(typeof obj?.untilMs === 'string' ? { untilMs: obj.untilMs } : {}),
    ...(typeof obj?.otherAccounts === 'boolean' ? { otherAccounts: obj.otherAccounts } : {}),
    // D2: the Codex feature that is off, and why, when the broker names one.
    ...(typeof obj?.feature === 'string' && typeof obj.why === 'string' ? { off: { feature: obj.feature, why: obj.why } } : {}),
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
  'codex-system-limit', 'codex-too-old', 'codex-incompatible', 'codex-feature-off',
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
