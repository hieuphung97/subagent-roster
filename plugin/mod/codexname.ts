// Way H (decision 0009 section 5; pane plan, Task P6), as A5a and A4b changed it: a Codex model and a
// Codex-only effort are named on the first lines of a Codex call's own prompt. A `model` field and a
// Codex-only `effort` field are moved there in every permission mode, before core sees the call. Once a
// changed call ended, was not cut off, and the mod saw no spawn for it, such a call is refused outside
// Bypass (`roster.ts`, the Agent `tool.call` hook). A spawn that was seen and denied does not lead to that.
//
// - A name or effort that fails its check gives `deny`, a fixed line that never quotes it.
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
// - A5a (design D8): the first-line form. `readFirstLines` reads `[codex-model: NAME]` and
//   `[codex-effort: LEVEL]` from the first lines of a Codex call's prompt; a bad form line is refused
//   (`FIRST_LINE_DENY`, T10), never read as prompt text (S12). `withFirstLines` writes the form.
//   `moveCodexName` moves a `model` field and a Codex-only `effort` into the form, in every mode;
//   `hasCodexField` says whether a call has one. An effort is Codex-only when it is not low, medium,
//   high or xhigh (`max` is Codex-only: the lane's ruling). The refusals T10, T11 and the
//   owner's words of 2026-12-09 are fixed texts that quote nothing; `DESCRIBE_LINE` is T13.

import { isCodexFloorName } from './modelname'

/** The Codex type's name (`roster.ts` `ROSTER_TYPE`). */
const CODEX_TYPE = 'subagent-roster:codex'

/** Claude's five effort levels, as the Agent tool's schema lists them. */
export const CLAUDE_EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max']

/** T13 (A4b's design): the fixed sentence that teaches `model` and the first-line form; the whole line when no list can be read. */
export const DESCRIBE_LINE = 'For subagent_type subagent-roster:codex, name a Codex model in `model`, also when `model` lists only Claude models, or on the first line of the prompt, as [codex-model: NAME]. Leave both out for the default.'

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

/** What `moveCodexName` gives: the call core sees, and the model and effort moved into its prompt. */
export type TakenName<T> = { call: T; model?: string; effort?: string; deny?: string }

/** T10, first sentence: a bad first line (S12). It never quotes the line. */
export const FIRST_LINE_DENY = 'Subagent Roster: the first line of the prompt looks like a Codex model line but is not valid, so no Codex agent was created. Write it as [codex-model: NAME], or remove it.'
/** T10, second sentence: a `model` field and a first-line model that differ. */
export const TWO_NAMES_DENY = "Subagent Roster: this call names two different Codex models, in `model` and on the prompt's first line, so no Codex agent was created. Name one."
/** The owner's words of 2026-12-09: a Codex-only `effort` field and a first-line effort that differ. */
export const TWO_EFFORTS_DENY = "Subagent Roster: this call names two different Codex efforts, in `effort` and on the prompt's first line, so no Codex agent was created. Name one."
/** T11, first: a Codex call that names its model in `model` outside Bypass, after a changed call that ended, was not cut off, and for which the mod saw no spawn. */
export const MODEL_FIELD_DENY = 'Subagent Roster: this Codex call names its model in `model`, which cannot be used here, so no Codex agent was created. Name the Codex model on the first line of the prompt, as [codex-model: NAME], and leave `model` out.'
/**
 * T11, for an effort: the same sentence for a Codex-only effort in `effort`.
 * The design gives this text as T11's first sentence with two phrases changed.
 * This constant also changes the model's word in two more places: "Name the Codex effort" and "leave `effort` out".
 * With only the two changes, the sentence would name a model and a field the call does not have.
 * The lane's ledger holds this ruling.
 */
export const EFFORT_FIELD_DENY = 'Subagent Roster: this Codex call names its effort in `effort`, which cannot be used here, so no Codex agent was created. Name the Codex effort on the first line of the prompt, as [codex-effort: LEVEL], and leave `effort` out.'
/** The order of the two lines: it stands behind both of T11's sentences, for a call that has `model` and a Codex-only `effort`. */
export const BOTH_LINES_ORDER = "Put the model's line first and the effort's line under it."
/** T11, last sentence: the `tool.call` hook failed before it passed the call on, so the call could not be checked. */
export const UNCHECKED_DENY = 'Subagent Roster: this Codex call could not be checked, so no Codex agent was created. Name the Codex model on the first line of the prompt, as [codex-model: NAME], and leave `model` out.'
/**
 * The call was passed on and `next` was rejected, so there is no result to give back. An agent may run,
 * or may have done its work: the text says nothing of whether one was created.
 */
export const OUTCOME_UNKNOWN = "Subagent Roster could not return the result of this Codex call. Check for running and finished work: look at this session's agents, and at the work that the call asked for. Do not send the call again unless you can confirm that the work never started."

/** Claude's levels that stay in an Agent call's `effort` field (design D8). Every other value is Codex-only, `max` included. */
const FIELD_EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh']

/** Whether an Agent call's `effort` is one only Codex has: present and not one of `FIELD_EFFORTS` (`max` included). */
function isCodexOnlyEffort(effort: unknown): boolean {
  return effort !== undefined && !(typeof effort === 'string' && FIELD_EFFORTS.includes(effort))
}

/** What `readFirstLines` reads: the form's values, the prompt without the form's lines, or a refusal. */
export type FirstLines = { model?: string; effort?: string; rest: string; deny?: string }

const FORM_LINE = /^\[codex-(model|effort): (.*)\]$/s

/** A line as the form reads it: a `\r` before its end removed, then spaces and tabs around it. */
function formText(line: string): string {
  return (line.endsWith('\r') ? line.slice(0, -1) : line).replace(/^[ \t]+|[ \t]+$/g, '')
}

/**
 * The first-line form (A5a design D8). Leading empty lines are skipped. Then at most two lines,
 * one `[codex-model: NAME]` and one `[codex-effort: LEVEL]`, in either order; spaces and tabs
 * around a line are ignored and a `\r` before its end is removed. `NAME` must pass `isCodexName`
 * and `LEVEL` `isCodexEffort`. A line that, so read, starts with `[codex-` and is not one of the
 * two, or repeats one, gives `deny: FIRST_LINE_DENY` and `rest` the prompt as given (S12: nothing
 * runs on the default model in its place). The first other line ends the form. With no form,
 * `rest` is the prompt as given and no other key is set; with one, `rest` is the prompt after the
 * form's last line.
 */
export function readFirstLines(prompt: string): FirstLines {
  const lines = prompt.split('\n')
  let i = 0
  while (i < lines.length - 1 && formText(lines[i]!) === '') i++
  let model: string | undefined
  let effort: string | undefined
  let read = 0
  for (; i < lines.length; i++) {
    const text = formText(lines[i]!)
    if (!text.startsWith('[codex-')) break
    const m = FORM_LINE.exec(text)
    if (m === null) return { rest: prompt, deny: FIRST_LINE_DENY }
    const value = m[2]!
    if (m[1] === 'model') {
      if (model !== undefined || !isCodexName(value)) return { rest: prompt, deny: FIRST_LINE_DENY }
      model = value
    } else {
      if (effort !== undefined || !isCodexEffort(value)) return { rest: prompt, deny: FIRST_LINE_DENY }
      effort = value
    }
    read = i + 1
  }
  if (model === undefined && effort === undefined) return { rest: prompt }
  return { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }), rest: lines.slice(read).join('\n') }
}

/**
 * The prompt with `[codex-model: NAME]` then `[codex-effort: LEVEL]`, each on its own line, put
 * before it. A line the prompt's form already holds with the same value is not written twice; a
 * form line of another value is kept beside the new one, so the spawn's read refuses the repeat.
 * Before a bad form the prompt's leading empty lines are dropped, so the bad line stays in the
 * form and is still refused. A value that fails its check throws: a name that could break into
 * lines is never written (the caller checks first; a hook's `.catch` refuses).
 */
export function withFirstLines(prompt: string, ask: { model?: string; effort?: string }): string {
  if (ask.model !== undefined && !isCodexName(ask.model)) throw new Error('withFirstLines: a model name that fails isCodexName')
  if (ask.effort !== undefined && !isCodexEffort(ask.effort)) throw new Error('withFirstLines: an effort that fails isCodexEffort')
  if (ask.model === undefined && ask.effort === undefined) return prompt
  const read = readFirstLines(prompt)
  const out: string[] = []
  if (ask.model !== undefined) out.push(`[codex-model: ${ask.model}]`)
  if (read.deny === undefined && read.model !== undefined && read.model !== ask.model) out.push(`[codex-model: ${read.model}]`)
  if (ask.effort !== undefined) out.push(`[codex-effort: ${ask.effort}]`)
  if (read.deny === undefined && read.effort !== undefined && read.effort !== ask.effort) out.push(`[codex-effort: ${read.effort}]`)
  const body = read.deny === undefined ? read.rest : prompt.replace(/^(?:[ \t]*\r?\n)+/, '')
  return `${out.join('\n')}\n${body}`
}

/**
 * The `model` field way, in every permission mode (A5a design D8; A4b design D1): for the Codex type, a `model` and a Codex-only
 * `effort` are taken out of the fields and put in the prompt's first lines; `model` and `effort`
 * of the result name what was moved. A call with neither field, or of another type, is returned as
 * the same object. A bad `model` gives `NAME_DENY` and a bad effort `EFFORT_DENY`; a bad first
 * line `FIRST_LINE_DENY`; a `model` and a first-line model that differ `TWO_NAMES_DENY`; a
 * Codex-only effort and a first-line effort that differ `TWO_EFFORTS_DENY`. On `deny` the call is
 * the scrubbed one, with its prompt as given. An `effort` of `FIELD_EFFORTS` stays in its field.
 */
export function moveCodexName<T extends object>(given: T): TakenName<T> {
  if (!hasCodexField(given)) return { call: given }
  const e = given as Record<string, unknown>
  const scrubbed = scrubCodexCall(given)
  let model: string | undefined
  if (e.model !== undefined) {
    if (!isCodexName(e.model)) return { call: scrubbed, deny: NAME_DENY }
    model = e.model
  }
  let effort: string | undefined
  if (isCodexOnlyEffort(e.effort)) {
    if (!isCodexEffort(e.effort)) return { call: scrubbed, deny: EFFORT_DENY }
    effort = e.effort
  }
  const prompt = typeof e.prompt === 'string' ? e.prompt : ''
  const read = readFirstLines(prompt)
  if (read.deny !== undefined) return { call: scrubbed, deny: read.deny }
  if (model !== undefined && read.model !== undefined && read.model !== model) return { call: scrubbed, deny: TWO_NAMES_DENY }
  if (effort !== undefined && read.effort !== undefined && read.effort !== effort) return { call: scrubbed, deny: TWO_EFFORTS_DENY }
  if (model === undefined && effort === undefined) return { call: scrubbed }
  const ask = { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) }
  const call = { ...(scrubbed as Record<string, unknown>), prompt: withFirstLines(prompt, ask) } as T
  return { call, ...ask }
}

/** Whether an Agent call is of the Codex type and has `model`, or an `effort` only Codex has (every value but low, medium, high and xhigh). */
export function hasCodexField(given: object): boolean {
  const e = given as Record<string, unknown>
  if (e.subagent_type !== CODEX_TYPE) return false
  return Object.prototype.hasOwnProperty.call(e, 'model') || isCodexOnlyEffort(e.effort)
}

/**
 * The call with `model` and any Codex-only effort removed, for the Codex type only; the call as
 * given, the same object, when it has neither. It reads nothing it can fail on.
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
