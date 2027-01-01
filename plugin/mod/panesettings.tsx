// The pane's Settings section (pane plan, Tasks P3 and P5; decision 0009, "Mode and model"). The
// mode (Native subagents or Pool), the default model and effort for Claude and for Codex, the
// defaults per kind, the Codex models the accounts offer (read only), the return switch, and the two
// conditions a Claude worker needs. Each default reads "As Claude Code decides" ("As Codex decides"
// for Codex's) until it is set, and has `Reset` once it is. A route the broker does not have yet
// (a P2 stub) draws the older-broker line for its part, but the Codex models route (design 2).
//
// The presses (Task P5): `settingsWriteOf` turns one press into at most one write, sent by
// `pane.tsx` through `paneclient.ts`'s `writeSettings` (a `SettingsPatch`) or `setReturn` (the return
// switch, which never writes the settings). While the store holds no value, the first write sends
// the whole effective set (`rostersettings.ts` `firstPatch`), its Mode only when the press is the
// Mode's (A6, S10), so later option changes no longer apply; the difference note then names the options that differ. An unusable settings file is
// said so, and the options are used. No tool and no command argument sends a write.
//
// The drawing on Desktop (the UI round, design "Settings"; design section 7; round 2, part B1,
// owner items 411 and 415): ONE row per setting. While the settings are read, each setting is a row
// with its label at the left and its kit control at the right, the control with no label of its
// own (`st.settingSelect`, `st.settingInput`): the Select "Mode", an Input per model and Codex
// effort, a Select per Claude effort, its value or placeholder the setting's value; once a default
// is set its Reset stands beside its control. An effort's Select (Claude's, and a kind's that is not
// Codex's) has a first option "As Claude Code decides", chosen while no effort is set; choosing it
// is today's Reset while one is set and nothing while none is, and only that Select's handler knows
// its value (safety F5, at `deskControlsOf`); before a read, or after a failed one, each setting is
// one line "Label: value". The two needs are space-between rows, the state right, `warning` when not met. The return
// switch is a row, its label and a Select "On" / "Off", its help lines under it (two, then W4); a choice sends
// the chosen value, and the value already kept sends nothing; with no press, its line "Label: on"
// and its help lines. On Desktop each heading's lines ("Defaults per kind", the needs) are a
// group each (`st.group`, with its heading; no card). The Codex models' lines (pane P6) are one
// group with no heading.
//
// The drawing on the terminal (design 2, S1 and S3; owner items 343 and 346): no Select and no Input
// in the list. A blank line, then three groups, a blank line between them: "Subagents" (Mode, "New
// subagents"), "Defaults" (Claude's and Codex's model and effort), the needs; each setting ONE
// pressable row, its name, its value, " ›" (`st.settingRow`); before a read the rows are not
// pressable. The needs are "Permission mode" and "Sandbox" (`st.settingNeed`): met, a green ✔ and
// the value; not met, a yellow ! and the value with what is needed (the permission mode's value
// is not read, so it reads what is needed alone: "must be bypass permissions or auto"); not known, no mark,
// all grey. A row's press opens that setting ALONE (`opened`, this module's memory): "← Settings"
// first, its name, then its choices (`st.settingChoice`; the current one with a green ✔) or today's
// Input and Reset; then its explanation in today's words (only the return switch has one: its two
// sentences, then W4 of A3a's design, section 6); the last press's note; the hint. A choice's press goes back to the list and sends
// today's write for it: the mode's write; an effort's write, or today's Reset for "As Claude Code
// decides" / "As Codex decides"; "First usable account" and "Current account until its limit" are
// the return switch turned on and off (a press with no value: the opposite of the drawn one). The
// current choice of Mode and of an effort sends today's write too, with the settings drawn (fix
// round 1, V3; as the Select did). The current choice of "New subagents" sends nothing (its press
// would flip it), nor does "As … decides" on an unset effort (as Desktop's option of those words
// sends nothing there); either draws the view again, open, when what is kept now differs from
// what it drew. A choice the pane ignores (its lane busy) leaves the setting
// open and unchanged.
// Codex's effort lists the efforts the read models list and the value set, and keeps today's
// Input, so that any effort stays reachable. Opening and going back send nothing; a
// section change closes the opened setting (`closeSetting`, called by `pane.tsx`'s section
// choice). A kind offered (never in release 1) keeps today's drawing of the kinds' defaults,
// unchanged, under "Defaults". The last line of the list and of an opened setting is the grey hint
// (`st.hint`, O3), after a blank line; nothing on Desktop.
//
// Both surfaces (design 2): an unset Codex model or effort reads "As Codex decides" (S2). Hidden in
// release 1: "Defaults per kind" and its note while no kind is offered; the "Codex models" line
// unless the list was read with at least one model, so the older-broker sentence is never drawn for
// that route (the settings route keeps it). Long lines wrap in the style helpers; this file passes
// words only. Every style comes from `panestyle.tsx`.
//
// "From the next session" is drawn beside each setting of `FIXED_AT_START`: none in this release,
// since the mode and the defaults are read at every spawn (Task P6 adds the Agent tool's line).

import type { EngineInterface, RenderChildren } from 'claude-code'

import type { AccountsView, CodexModelsView, RosterSettings, SettingsPatch } from './contract.gen'
import type { PaneRead } from './paneclient'
import { differences, emptyPatch, firstPatch, kindNames, workerConditions, type EffectiveSettings, type WorkerConditions } from './rostersettings'
import { paneContext } from './paneidentity'
import { joinFields, type PaneStyle } from './panestyle'
import { stripUnsafe } from './safe'
import { cutList, isCodexName, MAX_LINE } from './codexname'

/** The kit controls the Settings section draws with, beside the style helpers. */
export type SettingsUi = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Input' | 'Select'>

/** The return switch's words (owner item 288 (4)). */
export const RETURN_LABEL = 'New subagents go to the first usable account'
export const RETURN_HELP = 'Off: stay on the current account until it reaches its limit, then move on.'
export const RETURN_WHEN = 'Takes effect from the next new subagent.'
/** W4 (A3a design, section 6), the owner's words: drawn after today's help of "New subagents", last. */
export const RETURN_SYSTEM_LAST = 'The System default account is always left as soon as another account is usable.'

/** What a default reads until it is set. */
export const AS_DECIDES = 'As Claude Code decides'

/**
 * Desktop's effort Selects (round 2, part B1; owner item 411): the value of their first option,
 * "As Claude Code decides", chosen while no effort is set. Only that Select's own handler knows it
 * (safety F5, at `deskControlsOf`): the handler never passes it on as an effort. Anywhere else the
 * same spelling is ordinary text: typed into an Input, or from the plugin's options, it is written
 * as any other text is.
 */
export const DECIDES_VALUE = 'roster:as-claude-code-decides'

/** Desktop's return switch (round 2, part B1; owner item 411): a Select, its value "On" or "Off". */
export const RETURN_OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
] as const

/**
 * What an unusable settings file draws. Its routing choice is unknown, so built-in agents are
 * refused until the file reads again (D1 fix round 1, D2-11; `roster.ts` `nativeVerdict`).
 */
export const UNREADABLE_LINE = "Roster's settings file cannot be used, so built-in agents are refused until it can be read again. Roster agents use the plugin's options."

/** The note beside a setting Claude Code fixes at a session's start. */
export const FROM_NEXT_SESSION = 'From the next session'

/** The settings Claude Code fixes at a session's start: none in this release (see the header). */
export const FIXED_AT_START: readonly string[] = []

/** The mode in words, as Settings and Overview draw it. */
export function modeWord(isPool: boolean): string {
  return isPool ? 'Pool' : 'Native subagents'
}

/** The mode's options, in Overview's words. */
export const MODE_OPTIONS = [
  { value: 'pool', label: modeWord(true) },
  { value: 'native', label: modeWord(false) },
] as const

/** The heading of the two needs a Claude worker has. */
export const NEEDS_HEADING = 'Needs to run Claude subagents'

/** The Claude efforts. */
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

/** The Codex agent type: its kind's effort is a Codex effort, typed. */
const CODEX_KIND = 'subagent-roster:codex'

/** One settings press: the one list of kinds is `SETTINGS_PRESSES`. */
export type SettingsPress =
  | { kind: 'mode'; value: string }
  | { kind: 'model'; vendor: 'claude' | 'codex'; value: string }
  | { kind: 'effort'; vendor: 'claude' | 'codex'; value: string }
  | { kind: 'kindModel'; name: string; value: string }
  | { kind: 'kindEffort'; name: string; value: string }
  | { kind: 'reset'; field: string }
  // `on`: the value the person chose (Desktop's Select); none: the opposite of the drawn one (the terminal's choice, today's toggle).
  | { kind: 'return'; on?: boolean }

export const SETTINGS_PRESSES = ['mode', 'model', 'effort', 'kindModel', 'kindEffort', 'reset', 'return'] as const

/** One write a settings press sends. */
export type SettingsWrite = { call: 'settings'; patch: SettingsPatch } | { call: 'return'; on: boolean }

/** A field of a first patch put back to "as Claude Code decides": the field left out. */
function dropField(p: SettingsPatch, field: string): SettingsPatch {
  const out: SettingsPatch = { ...p, reset: [] }
  const [head, ...rest] = field.split('.')
  if (head === 'mode') delete out.mode
  else if (head === 'claude' || head === 'codex') {
    const pair = { ...(out[head] ?? {}) }
    delete pair[rest[0] as 'model' | 'effort']
    out[head] = pair
  } else if (head === 'kinds') {
    const leaf = rest.at(-1) as 'model' | 'effort'
    const name = rest.slice(0, -1).join('.')
    out.kinds = (out.kinds ?? []).map((k) => {
      if (k.kind !== name) return k
      const copy = { ...k }
      delete copy[leaf]
      return copy
    })
  }
  return out
}

/** What a press writes (see the header), or undefined when it sends nothing. */
export function settingsWriteOf(read: RosterSettings | undefined, s: EffectiveSettings, accounts: AccountsView | undefined, p: SettingsPress): SettingsWrite | undefined {
  if (p.kind === 'return') {
    if (accounts === undefined) return undefined
    // The chosen value (Desktop), else the opposite of the drawn one (the terminal); the value already kept sends nothing.
    const on = p.on ?? !accounts.returnWhenIdle
    return on === accounts.returnWhenIdle ? undefined : { call: 'return', on }
  }
  if (read === undefined) return undefined
  const isFirst = !read.stored
  const patch: SettingsPatch = isFirst ? firstPatch(s, p.kind === 'mode') : emptyPatch(read.revision)
  const value = 'value' in p ? p.value.trim() : ''
  switch (p.kind) {
    case 'mode':
      return { call: 'settings', patch: { ...patch, mode: value } }
    case 'model':
    case 'effort': {
      if (value === '') return undefined
      return { call: 'settings', patch: { ...patch, [p.vendor]: { ...(patch[p.vendor] ?? {}), [p.kind]: value } } }
    }
    case 'kindModel':
    case 'kindEffort': {
      if (value === '') return undefined
      const field = p.kind === 'kindModel' ? 'model' : 'effort'
      const kinds = patch.kinds ?? []
      const had = kinds.find((k) => k.kind === p.name)
      const next = { ...(had ?? { kind: p.name }), [field]: value }
      return { call: 'settings', patch: { ...patch, kinds: [...kinds.filter((k) => k.kind !== p.name), next] } }
    }
    case 'reset':
      return { call: 'settings', patch: isFirst ? dropField(patch, p.field) : { ...patch, reset: [p.field] } }
  }
}

function shown(s: string | null | undefined, word: string = AS_DECIDES): string {
  return s === null || s === undefined || s === '' ? word : [...stripUnsafe(s)].slice(0, 64).join('')
}

/** What the Settings section draws beside the reads: the effective settings, the options, the last note, the press handler. */
export type SettingsControls = {
  effective: EffectiveSettings
  options: Readonly<Record<string, unknown>>
  note?: string
  /** Sends the press's write; `false` when the press was ignored: nothing sent, nothing changed (lane fix round 1, X1). */
  press: (p: SettingsPress) => false | void | Promise<void>
  /** What is kept now, with no request: the effective settings and the accounts view (fix round 1, V3: a current choice that sends nothing compares them with the drawn ones). */
  now?: () => { effective: EffectiveSettings; accounts: AccountsView | undefined }
}

/** What an unset Codex default reads (design 2, S2; both surfaces). */
export const AS_CODEX_DECIDES = 'As Codex decides'

/** The terminal's group headings (design 2, S1). */
export const SUBAGENTS_HEADING = 'Subagents'
export const DEFAULTS_HEADING = 'Defaults'

/** The return switch's name and its two choices on the terminal (design 2, S1): today's on, then today's off. */
export const NEW_SUBAGENTS = 'New subagents'
export const RETURN_ON_WORDS = 'First usable account'
export const RETURN_OFF_WORDS = 'Current account until its limit'

/** A need not known yet, as today. */
const NOT_KNOWN = 'not known until a spawn'

/**
 * The two needs on the terminal (design 2, S3): the name, the value when met, the value with what is
 * needed when not. The permission mode's value when met is the mode's own (A5a, T19).
 */
export const NEEDS = {
  mode: { name: 'Permission mode', met: { bypassPermissions: 'bypass permissions', auto: 'auto' }, notMet: 'must be bypass permissions or auto' },
  sandbox: { name: 'Sandbox', met: 'off', notMet: joinFields(['on', 'must be off']) },
} as const

/** The permission mode's need on Desktop (A5a, T19). */
export const MODE_NEED_LABEL = 'bypassPermissions or auto'

/** The settings a terminal view opens alone (design 2, S1). */
export type SettingName = 'mode' | 'return' | 'claude-model' | 'claude-effort' | 'codex-model' | 'codex-effort'

/** The opened setting on the terminal, if one is: this module's memory, never `$.state`. */
let opened: SettingName | undefined

/** The opened setting, if one is. */
export function openedSetting(): SettingName | undefined {
  return opened
}

/** Closes the opened setting (a section change; `pane.tsx`'s `choose`). Sends nothing. */
export function closeSetting(): void {
  opened = undefined
}

/** Unit rows only: no setting opened. */
export function resetSettingsViewForTests(): void {
  opened = undefined
}

/** The pane drawn again, when its context is set. Sends nothing. */
function redraw(): void {
  paneContext()?.redraw()
}

/** A need's state in words: met, not met, or not known until a spawn. */
function needState(isMet: boolean | undefined): { mark: 'ok' | 'attention' | undefined; words: string } {
  if (isMet === undefined) return { mark: undefined, words: NOT_KNOWN }
  return isMet ? { mark: 'ok', words: 'met' } : { mark: 'attention', words: 'not met' }
}

/** A need's row on Desktop (`st.check`): its words and its state, as today. */
function needRow(st: PaneStyle, key: string, words: string, isMet: boolean | undefined) {
  const n = needState(isMet)
  return st.check(key, n.mark, words, n.words)
}

/** A need's row on the terminal (`st.settingNeed`, design 2, S3): `met` is its value when met. */
function needLine(st: PaneStyle, key: string, need: { name: string; notMet: string }, met: string, isMet: boolean | undefined) {
  const n = needState(isMet)
  return st.settingNeed(key, n.mark, need.name, isMet === undefined ? NOT_KNOWN : isMet ? met : need.notMet)
}

/** Whether the permission mode's need is met: undefined when no finished check read it. */
function isModeMet(c: WorkerConditions | undefined): boolean | undefined {
  return c === undefined ? undefined : c.mode !== undefined
}

/** The lines over the settings: not read yet, a failed read, an unusable file (both surfaces, as today). */
function readLines(st: PaneStyle, settings: PaneRead<RosterSettings> | undefined) {
  if (settings === undefined) return [st.line('Settings: not read yet.')]
  if (!settings.ok) return [st.line(`Settings: ${settings.line}`)]
  if (!settings.body.readable) return [st.line(UNREADABLE_LINE, 'attention')]
  return []
}

/** The mark of a model another enabled account's readable list lacks (pane P6). */
export const NOT_ON_EVERY = 'not on every account'
/** The first account's list when it cannot be read (pane P6). */
export const NOT_KNOWN_YET = 'not known yet'

/**
 * The Codex models, read only (pane P6; decision 0009 section 5): the first enabled account's list,
 * a model another enabled account's readable list lacks marked "not on every account", then the
 * models only other accounts list; "not known yet" when the first account's list is unreadable, and
 * no first line when it is readable and empty.
 * Each name passes `isCodexName`; one that fails is left out, never cleaned and drawn. Nothing is
 * drawn when the route failed, or when every readable list is empty (design 2, hidden in release 1).
 */
function codexModelsLine(st: PaneStyle, models: PaneRead<CodexModelsView> | undefined) {
  if (models === undefined || !models.ok) return []
  const v = models.body
  const shown = v.models.filter((m) => isCodexName(m.slug))
  const first = shown.filter((m) => m.onFirst)
  const others = shown.filter((m) => !m.onFirst)
  const isFirstKnown = first.length > 0 || v.unreadable === 0
  if (first.length === 0 && others.length === 0 && isFirstKnown) return []
  // Each line has the description line's caps (fix 1, safety Minor 2): `MAX_LISTED` names and
  // `MAX_LINE` characters, then ", and N more".
  const firstHead = 'Codex models: '
  const othersHead = `${isFirstKnown ? 'On other accounts only' : 'On other accounts'}: `
  const firstList = first.map((m) => (m.accounts < v.readable ? `${m.slug} (${NOT_ON_EVERY})` : m.slug))
  // Release 1.1 (P9a-1; the rule `docs/_plans/pane.md:371`): with every list read, an empty first
  // list draws no first line. "Not known yet" is drawn when no model is on the first list and some
  // list could not be read. The view holds only counts of readable and unreadable lists, so an empty,
  // readable first list beside an unreadable sibling reads the same as an unreadable first list.
  const lines: ReturnType<PaneStyle['line']>[] = []
  if (first.length > 0) lines.push(st.line(`${firstHead}${cutList(firstList, MAX_LINE - firstHead.length) ?? ''}`))
  else if (!isFirstKnown) lines.push(st.line(`${firstHead}${NOT_KNOWN_YET}`))
  if (others.length > 0) lines.push(st.line(`${othersHead}${cutList(others.map((m) => m.slug), MAX_LINE - othersHead.length) ?? ''}`))
  return lines
}

/** The return switch's value on the terminal: today's on or off as its choice's words. */
function returnWords(isOn: boolean): string {
  return isOn ? RETURN_ON_WORDS : RETURN_OFF_WORDS
}

/** The label of `name` with "From the next session" when Claude Code fixes it at a start (none in this release). */
function next(name: string): string {
  return FIXED_AT_START.includes(name) ? ` (${FROM_NEXT_SESSION})` : ''
}

/** A vendor's word. */
function vendorWord(vendor: 'claude' | 'codex'): string {
  return vendor === 'claude' ? 'Claude' : 'Codex'
}

/** What an unset default of `vendor` reads (S2: Codex's own words for Codex). */
function decides(vendor: 'claude' | 'codex'): string {
  return vendor === 'claude' ? AS_DECIDES : AS_CODEX_DECIDES
}

/** The pieces both surfaces draw today's controls with: an Input, a Select, a Reset. */
function controlsOf(st: PaneStyle, kit: SettingsUi, isRead: boolean, controls: SettingsControls) {
  const { Input, Select } = kit
  return {
    reset: (field: string, isSet: boolean) => (isSet && isRead ? st.action(`reset-${field.replace(/\./g, '-')}`, 'Reset', () => controls.press({ kind: 'reset', field })) : undefined),
    /** One setting: its control once read, else its one line. */
    input: (key: string, label: string, value: string | undefined, onSubmit: (value: string) => unknown, word: string = AS_DECIDES) =>
      isRead ? <Input key={key} label={label} placeholder={shown(value, word)} submitLabel="set" onSubmit={onSubmit} /> : st.line(`${label}: ${shown(value, word)}`),
    // The terminal's kinds (today's drawing): an unset effort has no option to select there (the
    // engine draws "none"), so its label carries the default's words, "As Claude Code decides"
    // (safety F5). Desktop draws its efforts with `deskControlsOf` instead: there the first option
    // is "As Claude Code decides" (round 2, part B1). Drawing sends nothing.
    select: (key: string, label: string, options: readonly { value: string; label?: string }[], value: string | undefined, word: string, onSelect: (value: string) => unknown) =>
      isRead ? <Select key={key} label={value === undefined ? joinFields([label, word]) : label} options={options} value={value} onSelect={onSelect} /> : st.line(`${label}: ${word}`),
  }
}

/**
 * Desktop's settings rows (round 2, part B1; owner item 411): one row a setting, its label at the
 * left and its control at the right, the control with no label of its own (`st.settingSelect`,
 * `st.settingInput`); its Reset beside it once it is set. Before a read, or after a failed one,
 * each is today's one line "Label: value".
 *
 * Safety F5 (rewritten in round 2, part B1): an effort's Select has a FIRST option "As Claude Code
 * decides" (`DECIDES_VALUE`), chosen while no effort is set, so no unset value is handed to the
 * Select (a value matching no option shows the first option, probe D1). Choosing it is not a write
 * of its own: while an effort is set it is today's Reset of that field (`{ kind: 'reset' }`, the
 * very press the Reset beside it makes); while none is, it sends nothing. This is the promise of
 * the effort Select's own handler, the one place that knows the option's value: it calls its
 * effort callback only with one of the five listed efforts, so it never passes that value on as an
 * effort. `settingsWriteOf` treats every value alike, even one spelled like that value, along two
 * paths. Text typed into an Input is the text of the current press: it is trimmed
 * (`p.value.trim()`), and an empty result is ignored. On a first write, the text of a plugin option
 * is copied as it is, surrounding spaces included (`fromOptions`, `firstPatch` in
 * `rostersettings.ts`). Drawing sends nothing.
 */
function deskControlsOf(st: PaneStyle, kit: SettingsUi, isRead: boolean, controls: SettingsControls) {
  const { Input, Select } = kit
  const { reset } = controlsOf(st, kit, isRead, controls)
  return {
    /** A typed setting: today's Input (its `set`) and today's Reset of `field`. */
    input: (key: string, label: string, value: string | undefined, field: string, onSubmit: (value: string) => unknown, word: string = AS_DECIDES) =>
      isRead
        ? st.settingInput(`row-${key}`, label, <Input key={key} placeholder={shown(value, word)} submitLabel="set" onSubmit={onSubmit} />, reset(field, value !== undefined))
        : st.line(`${label}: ${shown(value, word)}`),
    /** The Mode: today's Select, no Reset. */
    mode: (label: string, value: string, word: string, onSelect: (value: string) => unknown) =>
      isRead ? st.settingSelect('row-mode', label, <Select key="mode" options={MODE_OPTIONS} value={value} onSelect={onSelect} />) : st.line(`${label}: ${word}`),
    /** An effort that is not Codex's: the Select with "As Claude Code decides" first (F5 above), and today's Reset of `field`. */
    effort: (key: string, label: string, value: string | undefined, field: string, onEffort: (value: string) => unknown) => {
      if (!isRead) return st.line(`${label}: ${shown(value)}`)
      const isSet = value !== undefined
      const onSelect = (chosen: string) => {
        if (chosen === DECIDES_VALUE) return isSet ? controls.press({ kind: 'reset', field }) : undefined
        return (CLAUDE_EFFORTS as readonly string[]).includes(chosen) ? onEffort(chosen) : undefined
      }
      const options = [{ value: DECIDES_VALUE, label: AS_DECIDES }, ...CLAUDE_EFFORTS.map((e) => ({ value: e }))]
      return st.settingSelect(`row-${key}`, label, <Select key={key} options={options} value={isSet ? value : DECIDES_VALUE} onSelect={onSelect} />, reset(field, isSet))
    },
  }
}

/** The kinds' defaults, today's drawing (never offered in release 1): nothing while no kind is (design 2). */
function kindsPart(st: PaneStyle, kit: SettingsUi, isRead: boolean, s: EffectiveSettings, controls: SettingsControls) {
  const names = kindNames(s)
  if (names.length === 0) return []
  // The heading and its lines are one group, from its first control to its last Reset.
  const kinds: RenderChildren[] = []
  if (!st.isTerminal) {
    // Desktop (round 2, part B1): one row a default, its Reset beside its control.
    const desk = deskControlsOf(st, kit, isRead, controls)
    names.forEach((name, i) => {
      const d = s.kinds.get(name) ?? {}
      const kind = shown(name)
      kinds.push(desk.input(`kind-model-${i}`, `${kind} model`, d.model, `kinds.${name}.model`, (value) => controls.press({ kind: 'kindModel', name, value })))
      const onEffort = (value: string) => controls.press({ kind: 'kindEffort', name, value })
      if (name === CODEX_KIND) kinds.push(desk.input(`kind-effort-${i}`, `${kind} effort`, d.effort, `kinds.${name}.effort`, onEffort))
      else kinds.push(desk.effort(`kind-effort-${i}`, `${kind} effort`, d.effort, `kinds.${name}.effort`, onEffort))
    })
    return [st.group('group-kinds', kinds, st.heading('Defaults per kind'))]
  }
  const { input, select, reset } = controlsOf(st, kit, isRead, controls)
  names.forEach((name, i) => {
    const d = s.kinds.get(name) ?? {}
    const kind = shown(name)
    kinds.push(input(`kind-model-${i}`, `${kind} model`, d.model, (value) => controls.press({ kind: 'kindModel', name, value })))
    kinds.push(reset(`kinds.${name}.model`, d.model !== undefined))
    const onEffort = (value: string) => controls.press({ kind: 'kindEffort', name, value })
    if (name === CODEX_KIND) kinds.push(input(`kind-effort-${i}`, `${kind} effort`, d.effort, onEffort))
    else kinds.push(select(`kind-effort-${i}`, `${kind} effort`, CLAUDE_EFFORTS.map((value) => ({ value })), d.effort, shown(d.effort), onEffort))
    kinds.push(reset(`kinds.${name}.effort`, d.effort !== undefined))
  })
  return [st.group('group-kinds', kinds, st.heading('Defaults per kind'))]
}

/** The difference note: the plugin's options that differ from the stored settings. */
function differenceNote(st: PaneStyle, s: EffectiveSettings, controls: SettingsControls) {
  const diff = differences(s, controls.options)
  return diff.length > 0 ? st.note(`The plugin's options ${diff.join(', ')} differ from the defaults stored here. Stored defaults are not applied yet. Where nothing else names a value, a Codex agent follows the plugin's options.`) : undefined
}

/** The Settings section. On the terminal the list of rows or one opened setting (design 2, S1); elsewhere today's controls. */
export function settingsSection(st: PaneStyle, kit: SettingsUi, settings: PaneRead<RosterSettings> | undefined, models: PaneRead<CodexModelsView> | undefined, accounts: AccountsView | undefined, controls?: SettingsControls) {
  if (!st.isTerminal) return desktopSection(st, kit, settings, models, accounts, controls)
  const view = opened === undefined ? undefined : openedView(st, kit, opened, settings, models, accounts, controls)
  if (view !== undefined) return st.column(view)
  opened = undefined
  return st.column(terminalList(st, kit, settings, models, accounts, controls))
}

/** The terminal's list (design 2, S1, S3): three groups of rows, the kinds' defaults when one is offered, the hint. */
function terminalList(st: PaneStyle, kit: SettingsUi, settings: PaneRead<RosterSettings> | undefined, models: PaneRead<CodexModelsView> | undefined, accounts: AccountsView | undefined, controls?: SettingsControls) {
  const parts: RenderChildren[] = [...readLines(st, settings)]
  const s = controls?.effective
  const isRead = settings?.ok === true
  const open = (name: SettingName) => () => {
    opened = name
    redraw()
  }
  // A row opens its setting only when its write can be sent: the settings read, or the accounts view for the return switch.
  const press = (name: SettingName) => (s !== undefined && controls !== undefined && isRead ? open(name) : undefined)
  const hasMode = s !== undefined && controls !== undefined
  if (hasMode || accounts !== undefined) parts.push(st.heading(SUBAGENTS_HEADING))
  if (hasMode) parts.push(st.settingRow('setting-mode', `Mode${next('mode')}`, modeWord(s.mode === 'pool'), press('mode')))
  if (accounts !== undefined) parts.push(st.settingRow('setting-return', NEW_SUBAGENTS, returnWords(accounts.returnWhenIdle), controls === undefined ? undefined : open('return')))
  if (s !== undefined && controls !== undefined) {
    parts.push(st.blank('gap-defaults'), st.heading(DEFAULTS_HEADING))
    for (const vendor of ['claude', 'codex'] as const) {
      const p = s[vendor]
      const word = vendorWord(vendor)
      parts.push(st.settingRow(`setting-${vendor}-model`, `${word} model${next(`${vendor}.model`)}`, shown(p.model, decides(vendor)), press(`${vendor}-model`)))
      parts.push(st.settingRow(`setting-${vendor}-effort`, `${word} effort${next(`${vendor}.effort`)}`, shown(p.effort, decides(vendor)), press(`${vendor}-effort`)))
    }
    // A kind offered (never in release 1): today's drawing of the kinds' defaults, unchanged, under "Defaults".
    const kinds = kindsPart(st, kit, isRead, s, controls)
    if (kinds.length > 0) parts.push(st.blank('gap-kinds'), ...kinds)
    const c = workerConditions()
    parts.push(st.blank('gap-needs'), st.heading(NEEDS_HEADING))
    parts.push(needLine(st, 'need-mode', NEEDS.mode, NEEDS.mode.met[c?.mode ?? 'bypassPermissions'], isModeMet(c)), needLine(st, 'need-sandbox', NEEDS.sandbox, NEEDS.sandbox.met, c?.sandboxOff))
    parts.push(differenceNote(st, s, controls))
  }
  parts.push(...codexModelsLine(st, models))
  if (controls?.note !== undefined && controls.note !== '') parts.push(st.line(controls.note))
  parts.push(...st.hint())
  return parts
}

/**
 * One opened setting on the terminal (design 2, S1): "← Settings" first, its name, its choices or
 * today's Input, its explanation in today's words (the return switch's two sentences and W4; no other
 * setting has one today), the last press's note, the hint. Undefined when it cannot be drawn (its
 * write could not be sent): the list is drawn instead. Opening and going back send nothing; a
 * choice's press closes the view and sends today's write for it (V3: see `stay` for the two current
 * choices that send none).
 */
function openedView(st: PaneStyle, kit: SettingsUi, name: SettingName, settings: PaneRead<RosterSettings> | undefined, models: PaneRead<CodexModelsView> | undefined, accounts: AccountsView | undefined, controls?: SettingsControls) {
  const s = controls?.effective
  if (s === undefined || controls === undefined) return undefined
  const isRead = settings?.ok === true
  if (name === 'return' ? accounts === undefined : !isRead) return undefined
  const { Input } = kit
  const back = () => {
    opened = undefined
    redraw()
  }
  /**
   * A choice's press (design 2, S1; fix round 1, V3): today's write for it, through today's handler
   * with the settings captured at this draw, then back to the list; the current choice too, as the
   * Select did (so a first write saves the settings in use, and a choice drawn for older settings
   * gets the broker's `settings-changed`). A press the pane ignores (its lane busy; lane fix round 1,
   * X1) sent nothing: the opened setting stays open and unchanged, and nothing is drawn again.
   */
  const choose = (p: SettingsPress) => () => {
    if (controls.press(p) === false) return
    back()
  }
  /**
   * A current choice whose write would not be today's (V3): the return switch's (its press with no
   * value would flip it), and an unset effort's "As … decides" (no Reset is drawn there, and
   * Desktop's option of those words sends nothing). It sends nothing. When what is kept now differs from
   * what this view drew (`isDrawn` false), the view is drawn again, open, with what is kept;
   * else it goes back to the list.
   */
  const stay = (isDrawn: () => boolean) => () => {
    if (isDrawn()) back()
    else redraw()
  }
  const body: RenderChildren[] = []
  const help: string[] = []
  let title: string
  if (name === 'mode') {
    title = `Mode${next('mode')}`
    for (const o of [MODE_OPTIONS[1], MODE_OPTIONS[0]]) body.push(st.settingChoice(`mode-${o.value}`, s.mode === o.value, o.label, choose({ kind: 'mode', value: o.value })))
  } else if (name === 'return') {
    const isOn = accounts!.returnWhenIdle
    title = NEW_SUBAGENTS
    // The current choice sends nothing; the other is the return switch's press with no value (the opposite of the drawn one).
    const isDrawn = () => controls.now === undefined || controls.now().accounts?.returnWhenIdle === isOn
    body.push(st.settingChoice('return-first', isOn, RETURN_ON_WORDS, isOn ? stay(isDrawn) : choose({ kind: 'return' })))
    body.push(st.settingChoice('return-current', !isOn, RETURN_OFF_WORDS, !isOn ? stay(isDrawn) : choose({ kind: 'return' })))
    help.push(RETURN_HELP, RETURN_WHEN, RETURN_SYSTEM_LAST)
  } else {
    const vendor = name.startsWith('claude') ? 'claude' : 'codex'
    const field = name.endsWith('model') ? 'model' : 'effort'
    const p = s[vendor]
    const value = p[field]
    const label = `${vendorWord(vendor)} ${field}${next(`${vendor}.${field}`)}`
    title = label
    const { reset } = controlsOf(st, kit, isRead, controls)
    if (field === 'effort') {
      // The first choice is the default's words: today's Reset when an effort is set; when none is, it sends nothing (V3).
      const isDrawn = () => controls.now === undefined || controls.now().effective[vendor].effort === value
      body.push(st.settingChoice(`${vendor}-effort-default`, value === undefined, decides(vendor), value === undefined ? stay(isDrawn) : choose({ kind: 'reset', field: `${vendor}.effort` })))
      // Claude's efforts are the fixed list; Codex's are the efforts the read models list, and the value set.
      const efforts: string[] = vendor === 'claude' ? [...CLAUDE_EFFORTS] : codexEfforts(models, value)
      efforts.forEach((e, i) => body.push(st.settingChoice(`${vendor}-effort-${vendor === 'claude' ? e : i}`, value === e, e, choose({ kind: 'effort', vendor, value: e }))))
    }
    // A typed value: today's Input (Codex's effort keeps it too, for an effort no read model lists), and today's Reset.
    if (field === 'model' || vendor === 'codex') {
      body.push(<Input key={`${vendor}-${field}`} label={label} placeholder={shown(value, decides(vendor))} submitLabel="set" onSubmit={(v: string) => controls.press({ kind: field, vendor, value: v })} />)
      if (field === 'model') body.push(reset(`${vendor}.model`, value !== undefined))
    }
  }
  const parts: RenderChildren[] = [st.settingBack('setting-back', 'Settings', back), st.blank('gap-title'), st.heading(title), ...body]
  if (help.length > 0) parts.push(st.blank('gap-help'), ...help.map((h) => st.note(h)))
  if (controls.note !== undefined && controls.note !== '') parts.push(st.line(controls.note))
  parts.push(...st.hint())
  return parts
}

/** Codex's effort choices: each effort a read model lists (first seen first; drawn as given, so one a strip would change is left out), then the value set if none lists it. */
function codexEfforts(models: PaneRead<CodexModelsView> | undefined, value: string | undefined): string[] {
  const out: string[] = []
  const add = (e: string) => {
    if (e !== '' && e.length <= 64 && [...stripUnsafe(e)].join('') === e && !out.includes(e)) out.push(e)
  }
  if (models?.ok === true) for (const m of models.body.models) for (const e of m.efforts) add(e)
  if (value !== undefined) add(value)
  return out
}

/** Desktop's section (design section 7; round 2's rows, parts A and B1; design 2's S2 and its hidden places apply). */
function desktopSection(st: PaneStyle, kit: SettingsUi, settings: PaneRead<RosterSettings> | undefined, models: PaneRead<CodexModelsView> | undefined, accounts: AccountsView | undefined, controls?: SettingsControls) {
  const parts: RenderChildren[] = [...readLines(st, settings)]
  const s = controls?.effective
  const isRead = settings?.ok === true
  if (s !== undefined && controls !== undefined) {
    const desk = deskControlsOf(st, kit, isRead, controls)
    // The mode and the four defaults: one group with no heading (round 2, part A: rows `gap` 1
    // apart); one row a setting, its Reset beside its control (part B1).
    const defaults: RenderChildren[] = []
    defaults.push(desk.mode(`Mode${next('mode')}`, s.mode, modeWord(s.mode === 'pool'), (value) => controls.press({ kind: 'mode', value })))
    for (const vendor of ['claude', 'codex'] as const) {
      const p = s[vendor]
      const word = vendorWord(vendor)
      defaults.push(desk.input(`${vendor}-model`, `${word} model${next(`${vendor}.model`)}`, p.model, `${vendor}.model`, (value) => controls.press({ kind: 'model', vendor, value }), decides(vendor)))
      const effortLabel = `${word} effort${next(`${vendor}.effort`)}`
      const onEffort = (value: string) => controls.press({ kind: 'effort', vendor, value })
      if (vendor === 'claude') defaults.push(desk.effort('claude-effort', effortLabel, p.effort, 'claude.effort', onEffort))
      else defaults.push(desk.input('codex-effort', effortLabel, p.effort, 'codex.effort', onEffort, AS_CODEX_DECIDES))
    }
    parts.push(st.group('group-defaults', defaults))
    // Each heading and its lines are one group.
    parts.push(...kindsPart(st, kit, isRead, s, controls))
    const c = workerConditions()
    parts.push(st.group('group-needs', [...needRow(st, 'need-mode', MODE_NEED_LABEL, isModeMet(c)), ...needRow(st, 'need-sandbox', "Claude Code's sandbox off", c?.sandboxOff)], st.heading(NEEDS_HEADING)))
    parts.push(differenceNote(st, s, controls))
  }
  // The Codex models (pane P6): one group with no heading, so its lines stand `gap` 1 apart, as a
  // group's rows do; nothing when no line is drawn.
  const modelLines = codexModelsLine(st, models)
  if (modelLines.length > 0) parts.push(st.group('group-codex-models', modelLines))
  if (accounts !== undefined) {
    // The return switch: one group with no heading. With a press (round 2, part B1; owner item 411):
    // its row, the label at the left and the Select "On" / "Off" at the right, its two sentences and W4 as
    // captions under the row; a choice carries the chosen value. With none: today's line and notes.
    const isOn = accounts.returnWhenIdle
    const { Select } = kit
    const onSelect = (chosen: string) => (chosen === 'on' || chosen === 'off' ? controls!.press({ kind: 'return', on: chosen === 'on' }) : undefined)
    const back =
      controls === undefined
        ? [st.line(`${RETURN_LABEL}: ${isOn ? 'on' : 'off'}`), st.note(RETURN_HELP), st.note(RETURN_WHEN), st.note(RETURN_SYSTEM_LAST)]
        : [st.settingSelect('return-row', RETURN_LABEL, <Select key="return" options={RETURN_OPTIONS} value={isOn ? 'on' : 'off'} onSelect={onSelect} />, undefined, [RETURN_HELP, RETURN_WHEN, RETURN_SYSTEM_LAST])]
    parts.push(st.group('group-return', back))
  }
  if (controls?.note !== undefined && controls.note !== '') parts.push(st.line(controls.note))
  return st.column(parts)
}
