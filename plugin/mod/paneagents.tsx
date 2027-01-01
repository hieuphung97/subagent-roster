// The pane's Agents section, view only (pane plan, Task P3; decision 0009, "The pane"; the UI round's
// design, "Agents"). Each agent of this session, in two groups, "Running" and "Done", each drawn only
// when it has a row: its name (or its call's description's first line, cleaned, else its kind, when it has none; never its id), then in grey its vendor,
// the name of the account it runs on now, its state and its tokens. The mod's own records (`agents`,
// joined by broker `agentId` with `SessionAgentsView`), then the native agents `$.agent.list()` names
// (no account). Below: the recent moves of this session (`panemoves.ts`), in memory, two lines each,
// under "Recent moves", drawn only when there is a move (design round 2, G1; both surfaces). On the
// terminal a blank line parts two groups (`st.blank`) and the hint line ends the section (`st.hint`,
// design round 2, O3); on Desktop both draw nothing.
// A row is not a press. Every style comes from `panestyle.tsx`: a row is `st.item` (on the terminal
// the fields wrap at 48 under the name; on Desktop two lines, part B2: the name a Text over the
// engine and the account, grey; the state and the tokens at the right, grey), each
// group is `st.group`, its heading and its rows (no card on Desktop), a move is `st.move` (one grey row on the terminal,
// design round 2, G1; two caption lines on Desktop),
// and the fields' separator is `joinFields`. This file passes words and fields only: no width, no
// indent, no gap and no glyph of its own (the long names and addresses wrap in `st.item` and
// `st.move`).
//
// The broker's raw phase words are never drawn (`PHASE_WORDS`). A state of plain "running" or
// "done" is left out: the group says it.
//
// `SessionAgentsView.label` is a key: it is joined with the accounts view and drawn as the name,
// never as the key. A Claude agent on `flag` or `default` comes with no label (P2's deviation 10):
// its account part is blank, never "default". A key the accounts view does not hold draws
// "another account".

import type { RenderChildren } from 'claude-code'

import type { AccountsView, SessionAgentsView } from './contract.gen'
import { isGone, type RosterAgent } from './agent'
import { lineState } from './agentline'
import { firstLine, rowTokens } from './agentrow'
import { shownEffort, shownModel, tokenCount } from './facts'
import { ANOTHER_ACCOUNT, hhmm, nameOfKey, resetAt } from './paneaccounts'
import { msOf } from './paneclient'
import type { Move } from './panemoves'
import { joinFields, type PaneStyle } from './panestyle'
import { CLAUDE_TYPE, ROSTER_TYPE } from './roster'
import { noBackticks, stripUnsafe } from './safe'
import { withoutMark } from './succession'

export { ANOTHER_ACCOUNT }
export { packFields } from './panestyle'

/** A native agent as `$.agent.list()` gives it. */
export type NativeAgent = { id: string; description: string; type: string; status: string }

/** The broker's phases in a person's words (Control's call: "starting", "running", "waiting", "handed over", "ending", "done"). */
export const PHASE_WORDS: Readonly<Record<string, string>> = {
  booting: 'starting',
  active: 'running',
  parking: 'waiting',
  parked: 'waiting',
  handedOver: 'handed over',
  ending: 'ending',
}

/** The native statuses that put a native agent under "Done"; any other is "Running". */
const NATIVE_DONE = new Set(['completed', 'done', 'failed', 'killed', 'stopped', 'cancelled'])

/** A short text with no unsafe character. */
function shown(s: string, n: number): string {
  return [...stripUnsafe(s).replace(/[\r\n\t]+/g, ' ')].slice(0, n).join('')
}

/** A key as a name: the accounts view's name, else "another account"; blank for no key. */
export function accountPart(view: AccountsView | undefined, label: string | null | undefined): string {
  if (typeof label !== 'string' || label === '') return ''
  return nameOfKey(view, label) ?? ANOTHER_ACCOUNT
}

/**
 * A call's description as a row's name: a caller's free text, so cut before its first line break of
 * any kind (`firstLine`), then cleaned (no unsafe character, no backtick) and trimmed. Empty when
 * that first line is blank.
 */
function shownDescription(description: string | undefined): string {
  return noBackticks(shown(firstLine(withoutMark(description)) ?? '', 60)).trim()
}

/**
 * A mod agent's name: its spawn's name, else the first line of the description `$.agent.list()`
 * gives its call (release 1.1, P9a-3: two unnamed rows of one kind read apart), else its kind;
 * never its id. "Recent moves" names an agent the same way.
 */
export function agentName(a: RosterAgent, description?: string): string {
  const kind = a.kind ?? (a.engine === 'claude' ? CLAUDE_TYPE : ROSTER_TYPE)
  if (a.name !== undefined && a.name !== '') return shown(a.name, 60)
  const d = shownDescription(description)
  return d !== '' ? d : shown(kind, 60)
}

/**
 * A mod agent is under "Done" once it is ended, or once its line reads done, failed or stopped
 * (release 1.1, P9a-2): an agent whose turn ended, or that a stop parked, is kept for a later
 * message but is no longer running. A line that runs again (a woken turn) puts it back under "Running".
 */
export function isDoneRow(a: RosterAgent): boolean {
  if (isGone(a)) return true
  const s = lineState(a)
  return s === 'done' || s === 'failed' || s === 'stopped'
}

/**
 * A mod agent's state word: its line's "failed" or "stopped" once it is under "Done", else "done"
 * once done, else its phase in words, "running" with no phase; blank for a phase not known.
 */
export function stateWord(a: RosterAgent, phase: string | undefined): string {
  if (isDoneRow(a)) return a.endState === 'failed' || a.endState === 'stopped' ? a.endState : 'done'
  if (phase === undefined) return 'running'
  return PHASE_WORDS[phase] ?? ''
}

/**
 * One mod agent: its name, and its grey fields (vendor, account, model, effort, state, tokens; empty parts and a
 * plain "running" or "done" left out): `fields` all of them in order; `under` the vendor, the
 * account, the model and the effort (the engine's own, plan A4), `right` the state and the tokens (Desktop's two lines, part B2).
 */
export function agentRow(a: RosterAgent, session: SessionAgentsView | undefined, view: AccountsView | undefined, description?: string): { name: string; fields: string[]; under: string[]; right: string[] } {
  const b = a.brokerId === undefined ? undefined : session?.agents.find((x) => x.agentId === a.brokerId)
  const vendor = a.engine === 'claude' ? 'Claude' : 'Codex'
  const account = accountPart(view, b?.label)
  const state = stateWord(a, b?.phase)
  const tokens = tokenCount(a)
  const under = [vendor, account, shownModel(a), shownEffort(a)].filter((p) => p !== '')
  const right = [state === 'running' || state === 'done' ? '' : state, tokens === undefined ? '' : `${rowTokens(tokens)} tokens`].filter((p) => p !== '')
  return { name: agentName(a, description), fields: [...under, ...right], under, right }
}

/** One move's two lines: time, agent, from and to; then the reason and the reset when known. */
export function moveLines(m: Move, view: AccountsView | undefined, nameOf: (id: string) => string): [string, string] {
  const at = hhmm(m.atMs) ?? ''
  const from = nameOfKey(view, m.from) ?? ANOTHER_ACCOUNT
  const to = nameOfKey(view, m.to) ?? ANOTHER_ACCOUNT
  // Release 1.1, P9a-4: a reset on another day than the accounts read's reads its day too.
  const reset = m.resetAtMs === undefined ? [] : [`resets ${resetAt(m.resetAtMs, view === undefined ? undefined : msOf(view.readAtMs)) ?? ''}`]
  const reason = m.reason === 'ineligible' ? 'the model was not offered' : m.reason === 'limit' ? 'usage limit' : m.reason === 'sign-in' ? 'needs sign-in' : shown(m.reason, 40)
  return [`${at} ${nameOf(m.agentId)}: ${from} to ${to}`, joinFields([reason, ...reset])]
}

/** The Agents section. */
export function agentsSection(
  st: PaneStyle,
  mine: readonly RosterAgent[],
  native: readonly NativeAgent[],
  session: SessionAgentsView | undefined,
  sessionLine: string | undefined,
  view: AccountsView | undefined,
  moves: readonly Move[],
) {
  const ids = new Set(mine.map((a) => a.agentId))
  const others = native.filter((n) => !ids.has(n.id))
  const byId = new Map(mine.map((a) => [a.agentId, a]))
  const described = new Map(native.map((n) => [n.id, n.description]))
  const nameOf = (id: string) => {
    const a = byId.get(id)
    return a === undefined ? 'an agent' : agentName(a, described.get(id))
  }
  const mineRows = (isDone: boolean) =>
    mine
      .filter((a) => isDoneRow(a) === isDone)
      .flatMap((a, i) => {
        const r = agentRow(a, session, view, described.get(a.agentId))
        return st.item(`agent-${isDone ? 'done' : 'running'}-${i}`, r.name, r.under, r.right)
      })
  const nativeRows = (isDone: boolean) =>
    others
      .filter((n) => NATIVE_DONE.has(n.status) === isDone)
      .flatMap((n, i) => st.item(`native-${isDone ? 'done' : 'running'}-${i}`, shown(withoutMark(n.description) || n.type, 60), ['native'], [shown(n.status, 20)]))
  // A group: its heading and its rows (`st.group`).
  const group = (title: string, rows: RenderChildren[]): RenderChildren[] => (rows.length === 0 ? [] : [st.group(`group-${title.toLowerCase()}`, rows, st.heading(title))])
  const running = [...mineRows(false), ...nativeRows(false)]
  const done = [...mineRows(true), ...nativeRows(true)]
  // "Recent moves" is drawn only with a move (design round 2, G1).
  const recent = moves.length === 0 ? [] : [st.group('group-moves', moves.flatMap((m, i): RenderChildren[] => st.move(`move-${i}`, ...moveLines(m, view, nameOf))), st.heading('Recent moves'))]
  const top = [sessionLine === undefined ? undefined : st.note(sessionLine), mine.length + others.length === 0 ? st.note('No agent in this session.') : undefined].filter((x) => x !== undefined)
  // The groups drawn, a blank line between two (`st.blank`; the terminal's), then the hint line (`st.hint`; the terminal's).
  const parts = [top, group('Running', running), group('Done', done), recent].filter((p) => p.length > 0)
  return st.column([...parts.flatMap((p, i) => (i === 0 ? p : [st.blank(`gap-${i}`), ...p])), ...st.hint()])
}
