// The pane's identity slot (pane plan, Task P9; decision 0009, S3; owner item 286). At the add's
// last step the sign-in (P10) asks the broker once for the new account's identity
// (`POST /accounts/identity`) and the slot draws "Signed in as <email> · <organization> · <plan>"
// from the reply, an absent part left out with its " · ". On `identity-changed` it asks once more;
// a second `identity-changed` draws `failedLine("identity-changed")`. The line lives in this
// module's memory, never `$.state`, and reaches no model: no tool result, notice, transcript line,
// `context` entry or agent row. The Accounts section draws the stored name and asks nothing at an
// open (Control, O5).
//
// The slot reaches the broker through the pane's context (`setPaneContext`), which the pane's
// draw sets (`paneContextOf`): closures over the engine interface and the configured broker option,
// its redraw and its list read (`reread`, the read Refresh made).
//
// One result, the newest attempt's (the UI round's fix round B, fix 3): the sign-in passes
// `isCurrent`, and a reply that comes after a newer sign-in began is kept nowhere and asks no more.
// The line is drawn by `panestyle.tsx`'s `wrap`: on the terminal no line passes 48 characters, and
// its words joined are the line (fix 5).

import type { EngineInterface } from 'claude-code'

import type { IdentityReply, IdentityView, SigninView, StartSignin } from './contract.gen'
import { cancelSignin, failedLine, readIdentity, readSignin, startSignin, type PaneRead } from './paneclient'
import type { PaneStyle } from './panestyle'
import { stripUnsafe } from './safe'

/**
 * What the slots reach the broker with: closures over the pane draw's engine interface, the
 * configured broker option and its redraw. P10's vendor `Select` is gone (the UI round, part 2).
 * The engine refuses a hooks module that puts `$` itself in an object, so the context holds
 * closures, never `$`.
 */
export type PaneContext = {
  redraw: () => void
  /** The pane's read of the broker, the one Refresh makes, then a redraw (owner item 327). Never throws. */
  reread: () => Promise<void>
  identity: (label: string) => Promise<PaneRead<IdentityReply>>
  start: (body: StartSignin) => Promise<PaneRead<SigninView>>
  read: (id: string) => Promise<PaneRead<SigninView>>
  cancel: (id: string) => Promise<PaneRead<SigninView>>
  after: (ms: number, fn: () => void) => { cancel: () => void }
  /** The session's config folder; undefined when the variable is not set. Rejects when the read fails. */
  configDir: () => Promise<string | undefined>
}

/** The slots' context of one draw (the pane's draw calls it). */
export function paneContextOf($: EngineInterface, configured: unknown, redraw: () => void, reread: () => Promise<void> = async () => {}): PaneContext {
  return {
    redraw,
    reread,
    identity: (label) => readIdentity($, configured, label),
    start: (body) => startSignin($, configured, body),
    read: (id) => readSignin($, configured, id),
    cancel: (id) => cancelSignin($, configured, id),
    after: (ms, fn) => $.clock.after(ms, fn),
    // A failed read rejects: the sign-in tells it apart from "not set" (fix round 2, N4).
    configDir: async () => {
      const d = await $.env.get('CLAUDE_CONFIG_DIR')
      return typeof d === 'string' && d !== '' ? d : undefined
    },
  }
}

let context: PaneContext | undefined

/** Sets the slots' context (the pane's draw). */
export function setPaneContext(c: PaneContext | undefined): void {
  context = c
}

/** The slots' context, when the pane's draw set one. */
export function paneContext(): PaneContext | undefined {
  return context
}

/** The longest part drawn. */
const MAX_PART = 80

function part(s: string | null | undefined): string | undefined {
  if (typeof s !== 'string') return undefined
  const t = [...stripUnsafe(s)].slice(0, MAX_PART).join('').trim()
  return t === '' ? undefined : t
}

/** "Signed in as <email> · <organization> · <plan>": an absent part is left out with its " · ". */
export function signedInLine(id: Pick<IdentityView, 'email' | 'organization' | 'plan'>): string {
  const parts = [part(id.email), part(id.organization), part(id.plan)].filter((p): p is string => p !== undefined)
  return `Signed in as ${parts.join(' · ')}`
}

const state: { line?: string } = {}

/** Unit rows only: no line drawn. */
export function resetIdentityForTests(): void {
  state.line = undefined
}

/** The line the slot draws now, if any. */
export function identityLine(): string | undefined {
  return state.line
}

/** Clears the line (a new add starts). */
export function clearIdentity(): void {
  state.line = undefined
}

/**
 * The add's last step: asks the identity of `label` once, and once more on `identity-changed`.
 * Keeps the line and redraws, while `isCurrent` holds: a reply that comes after a newer sign-in
 * began asks no more and is kept nowhere (fix round B, fix 3). Never throws.
 */
export async function askIdentity(c: PaneContext, label: string, isCurrent: () => boolean = () => true): Promise<string> {
  const down = { ok: false as const, line: 'The broker could not be reached.' }
  let r = await c.identity(label).catch(() => down)
  if (isCurrent() && !r.ok && 'code' in r && r.code === 'identity-changed') r = await c.identity(label).catch(() => down)
  const line = r.ok ? signedInLine(r.body.identity) : 'code' in r && r.code === 'identity-changed' ? failedLine('identity-changed') : r.line
  if (!isCurrent()) return line
  state.line = line
  c.redraw()
  return line
}

/** The identity slot: the last step's line, when there is one, wrapped on the terminal (fix 5). */
export function identitySlot(st: PaneStyle) {
  return state.line === undefined ? undefined : st.wrap('identity-line', state.line, 'plain')
}
