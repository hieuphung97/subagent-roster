// Way H (decision 0009 section 5; pane plan, Task P6): a Codex model named in the Agent call's own
// `model` field, and an effort only Codex has, taken out before core sees the call.
//
// - `takeCodexName` reads an Agent call. For `subagent_type: subagent-roster:codex` only, any `model`
//   is taken out and kept as a Codex name, and an `effort` that is `max` or not one of Claude's five
//   levels is taken out and kept. Every other call is returned as it came, key for key.
// - A kept name or effort that fails its check gives `deny`, a fixed line that never quotes it.
// - `isCodexName` is the one check of a Codex name the mod places in text: Codex's rule, the name
//   floor alone (`modelname.ts`; the broker's `codexmodels::valid_name`): 1 to 128 characters of
//   ASCII letters, digits and `. - _ : / @ +`, the first a letter or a digit. It admits no control,
//   format or bidi character, no space, no quote and no newline.
// - `describeLine` is the line the Agent tool's description gets: the fixed sentence, then the
//   Codex model names `GET /codex-models` gave, each checked, sorted, at most `MAX_LISTED` names
//   and `MAX_LINE` characters. A name that fails the check is left out, never cleaned and shown.
// - `unlistedLine` and `effortLine` rebuild the broker's refusals that carry names (the pool's and a
//   sandboxed create's system home's unlisted sentence, and the effort sentence), from the names
//   checked the same way. P6 follow-up, point 1: they list every name and level that passes, with
//   no cap. A list an older broker cut ends `, and N more`, or `, and others` when its count cannot
//   be read as plain digits; never a cut list that reads as whole. The pane's two lines keep the
//   description line's caps (`cutList`).

import { isCodexFloorName } from './modelname'

/** The Codex type's name (`roster.ts` `ROSTER_TYPE`). */
const CODEX_TYPE = 'subagent-roster:codex'

/** Claude's five effort levels, as the Agent tool's schema lists them. */
export const CLAUDE_EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max']

/** The plan's fixed sentence: the whole line when no list can be read. */
export const DESCRIBE_LINE = 'For subagent_type subagent-roster:codex, `model` is a Codex model name; leave it out for the default.'

/** At most this many names are listed in the description's line and the pane's: a Codex account lists about ten today. Never a refusal's cap. */
export const MAX_LISTED = 32
/** The length cap of the description's line, the fixed sentence included (the Agent tool's description is in every request), and of the pane's. Never a refusal's cap. */
export const MAX_LINE = 1200

/** The refusal of a bad `model` (the broker's `codex-model-invalid` words): it never quotes the name. */
export const NAME_DENY =
  "Subagent Roster: the Codex model name is not valid: a name is 1 to 128 characters of ASCII letters, digits and '.', '-', '_', ':', '/', '@', '+', starting with a letter or a digit."
/**
 * The refusal of a malformed Codex-only `effort`: the mod's own, so nothing malformed leaves the mod.
 * The broker has no code of its own for it: it answers any effort the chosen model lacks, a
 * malformed one too, with `codex-effort-refused` and the model's levels. This refusal comes before
 * the model is known, so it names no levels (a listed deviation of P6's mod half; contract M1).
 */
export const EFFORT_DENY = 'Subagent Roster: the Codex effort is not valid: an effort is 1 to 16 characters of a-z.'

/** The create refused when the binding cannot tell its Agent call from another (contract I2): it never runs on the other's name. */
export const CODEX_UNSURE =
  'Subagent Roster could not tell this Agent call from another one with the same prompt that names another Codex model or effort, so no Codex agent was created. Give each call its own description, or send them one at a time.'

const EFFORT = /^[a-z]{1,16}$/

/** Whether `x` is a Codex model name the mod may place in text: Codex's rule, the floor alone. */
export function isCodexName(x: unknown): x is string {
  return isCodexFloorName(x)
}

/** Whether `x` is an effort level the mod may place in text. */
export function isCodexEffort(x: unknown): x is string {
  return typeof x === 'string' && x.length <= 16 && EFFORT.test(x)
}

/** What `takeCodexName` gives: the call core sees, and what was kept from it. */
export type TakenName<T> = { call: T; model?: string; effort?: string; deny?: string }

/**
 * Takes a Codex name and a Codex-only effort out of an Agent call. The call it gives never holds
 * either; on `deny` the call is still the scrubbed one.
 */
export function takeCodexName<T extends object>(given: T): TakenName<T> {
  const e = given as Record<string, unknown>
  if (e.subagent_type !== CODEX_TYPE) return { call: given }
  const hasModel = Object.prototype.hasOwnProperty.call(e, 'model')
  const effort = e.effort
  const isKeptEffort = effort !== undefined && (typeof effort !== 'string' || effort === 'max' || !CLAUDE_EFFORTS.includes(effort))
  if (!hasModel && !isKeptEffort) return { call: given }
  const call = scrubCodexCall(given)
  const out: TakenName<T> = { call }
  if (hasModel && e.model !== undefined) {
    if (!isCodexName(e.model)) return { call, deny: NAME_DENY }
    out.model = e.model
  }
  if (isKeptEffort) {
    if (!isCodexEffort(effort)) return { call, deny: EFFORT_DENY }
    out.effort = effort
  }
  return out
}

/**
 * The call with `model` and any effort `takeCodexName` keeps removed, for the Codex type only. It
 * reads nothing it can fail on, so the hook's `.catch` builds the call core sees with it.
 */
export function scrubCodexCall<T extends object>(given: T): T {
  const e = given as Record<string, unknown>
  if (e.subagent_type !== CODEX_TYPE) return given
  // Nothing to remove: the same object, so a call with nothing kept is never a changed call (fix 1, safety Minor 4).
  const isKeptEffort = e.effort !== undefined && !(typeof e.effort === 'string' && e.effort !== 'max' && CLAUDE_EFFORTS.includes(e.effort))
  if (!Object.prototype.hasOwnProperty.call(e, 'model') && !isKeptEffort) return given
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(e)) {
    if (k === 'model') continue
    if (k === 'effort' && !(typeof e.effort === 'string' && e.effort !== 'max' && CLAUDE_EFFORTS.includes(e.effort))) continue
    out[k] = e[k]
  }
  return out as T
}

/** What a call kept (`takeCodexName`), as an agent carries it (`codexAsk`); undefined when nothing was kept. */
export function codexAskOf(taken: TakenName<unknown>): { model?: string; effort?: string } | undefined {
  if (taken.model === undefined && taken.effort === undefined) return undefined
  return { ...(taken.model === undefined ? {} : { model: taken.model }), ...(taken.effort === undefined ? {} : { effort: taken.effort }) }
}

/** The checked names of a list, sorted and without duplicates; every failing name left out. */
export function checkedNames(names: readonly unknown[]): string[] {
  return [...new Set(names.filter(isCodexName))].sort()
}

/** The suffix reserved for a refusal's cut list: `, and N more` with N of up to ten digits. */
const MORE_ROOM = ', and 9999999999 more'.length

/**
 * The first of `items`, as many as fit `MAX_LISTED` and `room` characters joined by ", " with
 * `reserve` characters left for a suffix; and how many were left out.
 */
function fit(items: readonly string[], room: number, reserve: number): { shown: string[]; left: number } {
  const shown: string[] = []
  let length = 0
  for (const item of items) {
    const next = shown.length === 0 ? item.length : length + 2 + item.length
    if (shown.length === MAX_LISTED || next + reserve > room) break
    shown.push(item)
    length = next
  }
  return { shown, left: items.length - shown.length }
}

/**
 * `names` joined by ", ", as many as fit `MAX_LISTED` and `room` characters; "and others" when
 * some were left out for the cap. Undefined when none fits.
 */
function joined(names: readonly string[], room: number): string | undefined {
  const more = ', and others'
  const { shown, left } = fit(names, room, more.length)
  if (shown.length === 0) return undefined
  return left === 0 ? shown.join(', ') : `${shown.join(', ')}${more}`
}

/**
 * The line the Agent tool's description gets. `names` undefined (no list read): the fixed
 * sentence. A list with no name that passes the check: the fixed sentence too.
 */
export function describeLine(names: readonly unknown[] | undefined): string {
  if (names === undefined) return DESCRIBE_LINE
  const head = `${DESCRIBE_LINE} Codex model names now: `
  const list = joined(checkedNames(names), MAX_LINE - head.length - 1)
  return list === undefined ? DESCRIBE_LINE : `${head}${list}.`
}

/** The pool's unlisted refusal with no name (a placed create, or none with no pool file). */
export const UNLISTED_FIXED = 'No enabled Codex account lists this model.'
/** A sandboxed create's unlisted refusal with no name: it runs on the system home, which alone decides it. */
export const HOME_FIXED = 'The system Codex home, where this agent runs, does not list this model.'
/** The unlisted refusal of a text of neither shape: it names no cause the mod cannot read. */
export const UNLISTED_UNKNOWN = 'The Codex model is not listed where this agent would run.'
/** The effort refusal with no name: an unexpected text, or no `safe` on the reply. */
export const EFFORT_FIXED = 'The Codex model does not offer this effort.'

/** The broker's two `codex-model-unlisted` texts with names, each with its fixed sentence. */
const UNLISTED_SHAPES: readonly { head: string; fixed: string }[] = [
  { head: `${UNLISTED_FIXED} The models they list: `, fixed: UNLISTED_FIXED },
  { head: `${HOME_FIXED} The models it lists: `, fixed: HOME_FIXED },
]

/**
 * A broker list cut at its own bound (`a, b and 12 more`): the items, and how many it left out.
 *
 * The suffix is found first: it starts at the first ` and ` of the text, whatever follows it. A
 * checked name holds no space, so no name the mod shows can hold ` and `. A list with no ` and `
 * is whole. Then the count is read: exactly `N more` with N of 1 to 9 plain digits gives N; any
 * other suffix (a count with a space, a sign, an exponent or a control character; no ` more`; a
 * count past nine digits, which `MORE_ROOM`'s ten digits could not hold with the mod's own cut
 * added) gives `others`. Every item before the suffix is kept for the check (fix 2).
 */
function items(list: string): { items: string[]; more: number | 'others' } {
  const at = list.indexOf(' and ')
  if (at < 0) return { items: list.split(', '), more: 0 }
  const count = /^([0-9]{1,9}) more$/.exec(list.slice(at + ' and '.length))
  return { items: list.slice(0, at).split(', '), more: count === null ? 'others' : Number(count[1]) }
}

/**
 * `list` cut to the caps, then `, and N more` (N: the broker's count and what the mod's own cap
 * left out) or `, and others` (the broker's count unreadable). Undefined when no item fits.
 */
export function cutList(list: readonly string[], room: number, more: number | 'others' = 0): string | undefined {
  const { shown, left } = fit(list, room, MORE_ROOM)
  if (shown.length === 0) return undefined
  const rest = more === 'others' ? more : more + left
  return rest === 0 ? shown.join(', ') : rest === 'others' ? `${shown.join(', ')}, and others` : `${shown.join(', ')}, and ${rest} more`
}

/**
 * A refusal's list (P6 follow-up, point 1): every item, joined by ", ", with no cap; then
 * `, and N more` or `, and others` for what an older broker's cut left out. Undefined when there is
 * no item.
 */
export function wholeList(list: readonly string[], more: number | 'others' = 0): string | undefined {
  if (list.length === 0) return undefined
  const shown = list.join(', ')
  return more === 0 ? shown : more === 'others' ? `${shown}, and others` : `${shown}, and ${more} more`
}

/**
 * The fixed sentence of a `codex-model-unlisted` refusal read with no names (no `safe`, or a text
 * the mod cannot rebuild): its cause read from the broker's text, the system home or the pool, and
 * no name. A text of neither shape names no cause.
 */
export function unlistedFixed(text: string): string {
  return UNLISTED_SHAPES.find((s) => text.startsWith(s.fixed))?.fixed ?? UNLISTED_UNKNOWN
}

/**
 * The `codex-model-unlisted` refusal as the person and the model read it: the broker's words, the
 * pool's or a sandboxed create's system home's, with its names checked, every one (no cap). A text of
 * another shape gives the fixed sentence.
 */
export function unlistedLine(text: string): string {
  const shape = UNLISTED_SHAPES.find((s) => text.startsWith(s.head))
  if (shape === undefined || !text.endsWith('.')) return unlistedFixed(text)
  const rest = text.slice(shape.head.length, -1)
  if (rest === 'none') return `${shape.head}none.`
  const got = items(rest)
  const list = wholeList(checkedNames(got.items), got.more)
  return list === undefined ? shape.fixed : `${shape.head}${list}.`
}

const EFFORT_HEAD = /^The Codex model (\S+) does not offer this effort\. Its levels: (.*)\.$/s

/** The `codex-effort-refused` refusal, its model name and levels checked; another shape gives no name. */
export function effortLine(text: string): string {
  const m = EFFORT_HEAD.exec(text)
  if (m === null || !isCodexName(m[1])) return EFFORT_FIXED
  const head = `The Codex model ${m[1]} does not offer this effort. Its levels: `
  if (m[2] === 'none') return `${head}none.`
  const got = items(m[2]!)
  const list = wholeList([...new Set(got.items)].filter(isCodexEffort), got.more)
  return list === undefined ? EFFORT_FIXED : `${head}${list}.`
}
