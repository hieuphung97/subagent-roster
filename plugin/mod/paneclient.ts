// The pane's calls to the broker (pane plan, Task P3; decision 0009, "The routes"). One thin typed
// call per route of the pane contract, the write routes later tasks press included. Each goes
// through C2's `retryUnreached` (`link.ts`) with the engine host and the configured broker option,
// so a broker that ended idle is started again and the read goes on.
//
// What a call answers is a `PaneRead`: the reply's body, or one line a person reads.
// - An uncoded 404 on a pane route means a broker older than the pane (P2's deviation 11):
//   `OLDER_BROKER_LINE`.
// - `signin-unknown`, the one coded 404: `SIGNIN_ENDED_LINE`.
// - `codex-feature-off`, or a code this mod does not know (D2): the broker's `safe`, its prepared line
//   with no key and no name, scrubbed.
// - `accounts-refused` and `signin-busy` (Y1): the broker's `safe` too, scrubbed. With none, or one
//   that the scrub leaves empty, the line of the next point.
// - Any other failure: `FAILED_LINE` with the contract's code when it names one. The broker's own
//   `error` text is never drawn: it may name an account by its key.
//
// Nothing here reaches a model. No command argument reaches a call: every caller passes values it
// read from a reply, or none.

import type { EngineInterface } from 'claude-code'

import { call, type BrokerLink, type Reply } from './broker'
import { safeClip } from './codex'
import { currentLink, isUnreached, retryUnreached } from './link'
import { mismatch } from './ensure'
import {
  SHAPES,
  type AccountsView,
  type CodexModelsView,
  type IdentityReply,
  type RosterSettings,
  type SessionAgentsView,
  type SettingsPatch,
  type SigninView,
  type StartSignin,
} from './contract.gen'

/** What the pane draws for a broker older than the mod (decision 0009, "The routes"). */
export const OLDER_BROKER_LINE = 'This broker is older than the mod. Restart Claude Code to use the pane.'

/** What the pane draws for a sign-in the broker no longer holds (`signin-unknown`). */
export const SIGNIN_ENDED_LINE = 'That sign-in has ended.'

/** What the pane draws while no broker link exists. */
export const NO_BROKER_LINE = 'The broker is not running yet.'

/** The codes of the pane contract that a failed read may name. */
const PANE_CODES = new Set(['accounts-refused', 'pool-busy', 'settings-changed', 'settings-busy', 'identity-changed', 'signin-busy', 'signin-unknown', 'broker-stopping', 'forbidden-peer', 'codex-feature-off'])

/**
 * The two codes whose `safe` is drawn only when the scrub leaves words in it; else the code line is
 * (Y1). `codex-feature-off`, and a code this mod does not know, draw their `safe` with no such test
 * (`lineOf`).
 */
const SAFE_CODES = new Set(['accounts-refused', 'signin-busy'])

/** A failed read, in words a person reads: the code only when the contract names it. */
export function failedLine(code: string | undefined): string {
  return code !== undefined && PANE_CODES.has(code) ? `The broker could not answer (${code}).` : 'The broker could not answer.'
}

/** A pane read: the body, or one line (never the broker's own `error` text) and the contract's code when it names one (pane P9: `identity-changed` asks once more). */
export type PaneRead<T> = { ok: true; body: T } | { ok: false; line: string; isOlder?: true; code?: string }

/** What a failed reply draws (see the header). */
export function lineOf(r: Exclude<Reply, { kind: 'ok' }>): PaneRead<never> {
  if (r.kind === 'http' && r.status === 404 && r.code === undefined) return { ok: false, line: OLDER_BROKER_LINE, isOlder: true }
  if (r.kind === 'http' && r.code === 'signin-unknown') return { ok: false, line: SIGNIN_ENDED_LINE }
  if (r.kind === 'down') return { ok: false, line: 'The broker could not be reached.' }
  const code = r.kind === 'http' && r.code !== undefined && PANE_CODES.has(r.code) ? r.code : undefined
  if (r.kind === 'http' && r.code !== undefined && r.safe !== undefined) {
    const line = safeClip(r.safe, 400)
    if (code === undefined || code === 'codex-feature-off' || (SAFE_CODES.has(code) && line !== '')) return { ok: false, line, ...(code === undefined ? {} : { code }) }
  }
  return code === undefined ? { ok: false, line: failedLine(undefined) } : { ok: false, line: failedLine(code), code }
}

type Shape = keyof typeof SHAPES

/** One pane request through `retryUnreached`, checked against its envelope's shape. */
async function paneCall<T>($: EngineInterface, configured: unknown, shape: Shape, method: string, path: string, body?: unknown): Promise<PaneRead<T>> {
  const link: BrokerLink | undefined = currentLink()
  if (link === undefined) return { ok: false, line: NO_BROKER_LINE }
  let r: Reply<T>
  try {
    r = await retryUnreached($, configured, link, (at) => call<T>($, at, method, path, body))
  } catch {
    return { ok: false, line: 'The broker could not be reached.' }
  }
  if (r.kind !== 'ok') return lineOf(r)
  if (mismatch(SHAPES[shape], r.body) !== undefined) return { ok: false, line: 'The broker answered outside the contract.' }
  return { ok: true, body: r.body }
}

/** `GET /accounts`, or `GET /accounts?refresh=limits` when `refresh`. */
export function readAccounts($: EngineInterface, configured: unknown, refresh = false): Promise<PaneRead<AccountsView>> {
  return paneCall($, configured, 'AccountsView', 'GET', refresh ? '/accounts?refresh=limits' : '/accounts')
}

/** `GET /session/agents`: this session's agents (broker ids). */
export function readSessionAgents($: EngineInterface, configured: unknown): Promise<PaneRead<SessionAgentsView>> {
  return paneCall($, configured, 'SessionAgentsView', 'GET', '/session/agents')
}

/** `GET /settings`. */
export function readSettings($: EngineInterface, configured: unknown): Promise<PaneRead<RosterSettings>> {
  return paneCall($, configured, 'RosterSettings', 'GET', '/settings')
}

/** What one send of a spawn's settings read came to: the settings; no broker ran it; or anything else. */
export type SettingsSend = { kind: 'ok'; body: RosterSettings } | { kind: 'unreached' } | { kind: 'failed' }

/**
 * `GET /settings` over `link`, once, with no second send and no start of the broker: a new spawn's read
 * runs its own (`rostersettings.ts` `readForSpawn`). Never throws.
 */
export async function sendSettingsRead($: EngineInterface, link: BrokerLink): Promise<SettingsSend> {
  let r: Reply<RosterSettings>
  try {
    r = await call<RosterSettings>($, link, 'GET', '/settings')
  } catch {
    return { kind: 'failed' }
  }
  if (isUnreached(r)) return { kind: 'unreached' }
  if (r.kind !== 'ok' || mismatch(SHAPES.RosterSettings, r.body) !== undefined) return { kind: 'failed' }
  return { kind: 'ok', body: r.body }
}

/** `GET /codex-models`. */
export function readCodexModels($: EngineInterface, configured: unknown): Promise<PaneRead<CodexModelsView>> {
  return paneCall($, configured, 'CodexModelsView', 'GET', '/codex-models')
}

// The write calls (P4, P5, P9, P10 press them). Each takes a key the pane read from a reply.

/** `POST /accounts/order`: one vendor's keys in the new order. */
export function orderAccounts($: EngineInterface, configured: unknown, vendor: string, labels: readonly string[]): Promise<PaneRead<AccountsView>> {
  return paneCall($, configured, 'AccountsView', 'POST', '/accounts/order', { vendor, labels: [...labels] })
}

/** `POST /accounts/switch`: turn one entry on or off. */
export function switchAccount($: EngineInterface, configured: unknown, label: string, enabled: boolean): Promise<PaneRead<AccountsView>> {
  return paneCall($, configured, 'AccountsView', 'POST', '/accounts/switch', { label, enabled })
}

/** `POST /accounts/remove`. */
export function removeAccount($: EngineInterface, configured: unknown, label: string): Promise<PaneRead<AccountsView>> {
  return paneCall($, configured, 'AccountsView', 'POST', '/accounts/remove', { label })
}

/** `POST /accounts/clear`: a refused record only. */
export function clearAccount($: EngineInterface, configured: unknown, label: string): Promise<PaneRead<AccountsView>> {
  return paneCall($, configured, 'AccountsView', 'POST', '/accounts/clear', { label })
}

/** `POST /accounts/return`: the return switch. */
export function setReturn($: EngineInterface, configured: unknown, on: boolean): Promise<PaneRead<AccountsView>> {
  return paneCall($, configured, 'AccountsView', 'POST', '/accounts/return', { on })
}

/** `POST /settings`. */
export function writeSettings($: EngineInterface, configured: unknown, patch: SettingsPatch): Promise<PaneRead<RosterSettings>> {
  return paneCall($, configured, 'RosterSettings', 'POST', '/settings', patch)
}

/** `POST /accounts/identity`. */
export function readIdentity($: EngineInterface, configured: unknown, label: string): Promise<PaneRead<IdentityReply>> {
  return paneCall($, configured, 'IdentityReply', 'POST', '/accounts/identity', { label })
}

/** `POST /signins`. */
export function startSignin($: EngineInterface, configured: unknown, body: StartSignin): Promise<PaneRead<SigninView>> {
  return paneCall($, configured, 'SigninView', 'POST', '/signins', body)
}

/** `GET /signins/{id}`. */
export function readSignin($: EngineInterface, configured: unknown, id: string): Promise<PaneRead<SigninView>> {
  return paneCall($, configured, 'SigninView', 'GET', `/signins/${encodeURIComponent(id)}`)
}

/** `POST /signins/{id}/cancel`. */
export function cancelSignin($: EngineInterface, configured: unknown, id: string): Promise<PaneRead<SigninView>> {
  return paneCall($, configured, 'SigninView', 'POST', `/signins/${encodeURIComponent(id)}/cancel`)
}

/**
 * A 64-bit decimal string (the contract's rule) as a number of ms, or undefined when it is not one
 * or a `Date` cannot hold it. Never drawn raw.
 */
export function msOf(s: string | null | undefined): number | undefined {
  if (typeof s !== 'string' || !/^[0-9]{1,20}$/.test(s)) return undefined
  const big = BigInt(s)
  if (big > 8_640_000_000_000_000n) return undefined
  return Number(big)
}
