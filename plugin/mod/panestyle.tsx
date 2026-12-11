// The pane's one style file (owner items 335, 337 and 341; the UI round's design, sections 1, 2 and 7).
//
// What it guards: on the terminal the pane draws as Claude Code's own panels do (a bold accent
// title, the native active tab, two-space list rows, grey secondary text, a green "✔" and a yellow
// "!"), and on Desktop as the app's own panels do (a heading title, a row of pills for the tabs,
// no cards (owner item 411's "way 2": a group is its heading and its rows, spaced by `gap`),
// label-left value-right rows, caption notes). Every style choice of the pane sits here, so
// that no section sets a colour, a weight, a size, a border, an indent, a mark or a layout prop
// itself. The sections call these helpers; a helper that groups (`group`, `actions`) or orders
// (`back`, `confirm`) takes the parts it groups, so that a section only chooses the call.
//
// Each helper takes the surface (`e.surface` at `ui.render`). On `terminal` it draws the approved
// terminal design, exactly as before the Desktop part. On any other surface (`desktop`) it draws
// design section 7 (owner item 341), as round 2 part A changed it (items 409, 411, 412): every
// Button has a `label` and no children; no mark glyph (an account's or an agent's state is its word,
// grey in every state; a need of Settings keeps `warning` when not met); a group draws no border and
// no padding, its rows `gap` 1 apart, the groups `GROUP_GAP` apart; a heading is a space-between row,
// its note at the right in grey; a way back is the first control
// ("← Accounts", "← Overview"); the remove confirmation draws "Cancel" before "Remove"; an account
// and an agent are two lines (part B2): the name over a grey caption at the left, the state at the
// right; no indent of ours, and no line break of ours in a
// long field (the panel wraps it).
//
// On the terminal a text wider than 48 cells (`LINE_MAX`) goes on under its row, inside the
// SAME Text: a line break, then the indent under the row (`hang`, in `line`, `note`, `pair`, `item`
// and `move`; `hangFrom`, for a part that starts further in, in `account`'s name, `state` and
// `heading`); the words, their order, the tone and the element stay (house rule 1, every state).
// The separator between fields (`joinFields`), a label column's width (`labelColumn`), the way
// back's arrow (`backTo`) and the onward chevron (`onward`) are chosen here too, never in a section.
//
// Fix round 1 of design round 2 (V1, the contract review's finding 1): every width on the terminal is
// in terminal cells (`cellWidth`: a wide or full-width character two, a combining mark or a
// zero-width character none), and a text is cut at a grapheme boundary (`cutCells`), never inside
// a cluster; padding is in cells (`padCells`). A width counted in code points drew a name of wide
// characters past column 48.
//
// On the terminal: never `inverse`, never `variant`, never a border, never a `size`. On Desktop:
// never `backgroundColor`, `inverse` or `color="suggestion"` (they draw nothing, or blue only with
// the focus). Everywhere: never a colour that is not a theme key. A tab made active by `inverse`
// drew wrongly on the terminal (frame `02-p2-open`).
//
// Plan A2 (each account's usage limits): an account's short limits (`AccountRowEntry.limits`) are
// one grey line under its row on the terminal, starting under the name and never a press; on
// Desktop they end the grey caption under the name.

import type { EngineInterface, RenderChildren } from 'claude-code'

/** The parts the helpers draw with. */
export type StyleUi = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Text' | 'Button'>

/** How a part of a row is drawn. `error` is kept for the lines the pane drew in `error` before. */
export type Tone = 'plain' | 'grey' | 'ok' | 'attention' | 'error' | 'bold'

/** One part of a row: its words and its tone. */
export type Part = { text: string; tone: Tone }

/** The marks: `ok` usable, `attention` waits or needs the person. */
export const MARK = { ok: '✔', attention: '!' } as const

/** The helpers, bound to one surface. */
export type PaneStyle = ReturnType<typeof paneStyle>

/** The style props a tone sets on a Text: theme keys only. */
type ToneProps = { dimColor?: true; color?: 'success' | 'warning' | 'error'; bold?: true }

/** The props of a Text in `tone`. */
function toneProps(tone: Tone): ToneProps {
  switch (tone) {
    case 'grey':
      return { dimColor: true }
    case 'ok':
      return { color: 'success' }
    case 'attention':
      return { color: 'warning' }
    case 'error':
      return { color: 'error' }
    case 'bold':
      return { bold: true }
    case 'plain':
      return {}
  }
}

/** The longest line the pane draws on the terminal (design section 2, rule 10), in terminal cells. */
export const LINE_MAX = 48

/**
 * The code points that take two terminal cells: exactly the ranges of East Asian Width W (wide) and
 * F (full-width) in Unicode 16.0's `EastAsianWidth.txt` (UAX #11; its reserved code points that it
 * gives W included), merged only where two ranges touch; an ambiguous (A) code point, such as
 * U+3248 to U+324F, is not here and takes one cell (fix round 2, A1). The emoji among the W code
 * points are `\p{Emoji_Presentation}` (`twoCells`).
 */
const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f], [0x231a, 0x231b], [0x2329, 0x232a], [0x23e9, 0x23ec], [0x23f0, 0x23f0],
  [0x23f3, 0x23f3], [0x25fd, 0x25fe], [0x2614, 0x2615], [0x2630, 0x2637], [0x2648, 0x2653],
  [0x267f, 0x267f], [0x268a, 0x268f], [0x2693, 0x2693], [0x26a1, 0x26a1], [0x26aa, 0x26ab],
  [0x26bd, 0x26be], [0x26c4, 0x26c5], [0x26ce, 0x26ce], [0x26d4, 0x26d4], [0x26ea, 0x26ea],
  [0x26f2, 0x26f3], [0x26f5, 0x26f5], [0x26fa, 0x26fa], [0x26fd, 0x26fd], [0x2705, 0x2705],
  [0x270a, 0x270b], [0x2728, 0x2728], [0x274c, 0x274c], [0x274e, 0x274e], [0x2753, 0x2755],
  [0x2757, 0x2757], [0x2795, 0x2797], [0x27b0, 0x27b0], [0x27bf, 0x27bf], [0x2b1b, 0x2b1c],
  [0x2b50, 0x2b50], [0x2b55, 0x2b55], [0x2e80, 0x2e99], [0x2e9b, 0x2ef3], [0x2f00, 0x2fd5],
  [0x2ff0, 0x303e], [0x3041, 0x3096], [0x3099, 0x30ff], [0x3105, 0x312f], [0x3131, 0x318e],
  [0x3190, 0x31e5], [0x31ef, 0x321e], [0x3220, 0x3247], [0x3250, 0xa48c], [0xa490, 0xa4c6],
  [0xa960, 0xa97c], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe10, 0xfe19], [0xfe30, 0xfe52],
  [0xfe54, 0xfe66], [0xfe68, 0xfe6b], [0xff01, 0xff60], [0xffe0, 0xffe6], [0x16fe0, 0x16fe4],
  [0x16ff0, 0x16ff1], [0x17000, 0x187f7], [0x18800, 0x18cd5], [0x18cff, 0x18d08],
  [0x1aff0, 0x1aff3], [0x1aff5, 0x1affb], [0x1affd, 0x1affe], [0x1b000, 0x1b122],
  [0x1b132, 0x1b132], [0x1b150, 0x1b152], [0x1b155, 0x1b155], [0x1b164, 0x1b167],
  [0x1b170, 0x1b2fb], [0x1d300, 0x1d356], [0x1d360, 0x1d376], [0x1f004, 0x1f004],
  [0x1f0cf, 0x1f0cf], [0x1f18e, 0x1f18e], [0x1f191, 0x1f19a], [0x1f200, 0x1f202],
  [0x1f210, 0x1f23b], [0x1f240, 0x1f248], [0x1f250, 0x1f251], [0x1f260, 0x1f265],
  [0x1f300, 0x1f320], [0x1f32d, 0x1f335], [0x1f337, 0x1f37c], [0x1f37e, 0x1f393],
  [0x1f3a0, 0x1f3ca], [0x1f3cf, 0x1f3d3], [0x1f3e0, 0x1f3f0], [0x1f3f4, 0x1f3f4],
  [0x1f3f8, 0x1f43e], [0x1f440, 0x1f440], [0x1f442, 0x1f4fc], [0x1f4ff, 0x1f53d],
  [0x1f54b, 0x1f54e], [0x1f550, 0x1f567], [0x1f57a, 0x1f57a], [0x1f595, 0x1f596],
  [0x1f5a4, 0x1f5a4], [0x1f5fb, 0x1f64f], [0x1f680, 0x1f6c5], [0x1f6cc, 0x1f6cc],
  [0x1f6d0, 0x1f6d2], [0x1f6d5, 0x1f6d7], [0x1f6dc, 0x1f6df], [0x1f6eb, 0x1f6ec],
  [0x1f6f4, 0x1f6fc], [0x1f7e0, 0x1f7eb], [0x1f7f0, 0x1f7f0], [0x1f90c, 0x1f93a],
  [0x1f93c, 0x1f945], [0x1f947, 0x1f9ff], [0x1fa70, 0x1fa7c], [0x1fa80, 0x1fa89],
  [0x1fa8f, 0x1fac6], [0x1face, 0x1fadc], [0x1fadf, 0x1fae9], [0x1faf0, 0x1faf8],
  [0x20000, 0x2fffd], [0x30000, 0x3fffd],
]

/** A code point that takes no cell: a mark (`\p{Mn}`, `\p{Me}`), a format or control character, a Hangul medial vowel or final consonant. */
const NO_CELL = /^[\p{Mn}\p{Me}\p{Cf}\p{Cc}ᅠ-ᇿ]$/u

/** An emoji drawn as one (`\p{Emoji_Presentation}`): two cells. */
const EMOJI = /^\p{Emoji_Presentation}$/u

/** A code point that extends the cluster before it, where the runtime has no grapheme segmenter. */
const EXTENDS = /^[\p{M}\p{Cf}ᅠ-ᇿ]$/u

/** The runtime's grapheme segmenter (UAX #29 extended grapheme clusters), when it has one. */
const SEGMENTER = typeof Intl === 'object' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined

/**
 * `text`'s grapheme clusters, in order: the runtime's segmenter; without one, each code point with
 * the marks and joiners after it.
 */
export function graphemes(text: string): string[] {
  if (SEGMENTER !== undefined) return [...SEGMENTER.segment(text)].map((s) => s.segment)
  const out: string[] = []
  let joined = false
  for (const c of text) {
    if (out.length > 0 && (joined || EXTENDS.test(c))) out[out.length - 1] += c
    else out.push(c)
    joined = c === '‍'
  }
  return out
}

/** Whether the code point `c` takes two cells (`WIDE`, or an emoji). */
function twoCells(c: string): boolean {
  if (EMOJI.test(c)) return true
  const n = c.codePointAt(0) ?? 0
  return WIDE.some(([lo, hi]) => n >= lo && n <= hi)
}

/** An emoji base that the emoji presentation selector (U+FE0F) after it draws as an emoji: `\p{Emoji}`. */
const EMOJI_BASE = /^\p{Emoji}$/u

/**
 * The cells of one cluster: none when all its code points take none; else two when its first that
 * takes one is wide or an emoji, or is an emoji base with the emoji presentation selector (U+FE0F)
 * after it in the cluster ("☀" and U+FE0F; fix round 2, A1); else one.
 */
function clusterCells(g: string): number {
  for (const c of g) {
    if (NO_CELL.test(c)) continue
    return twoCells(c) || [...g].some((x) => EMOJI.test(x)) || (EMOJI_BASE.test(c) && g.includes('\ufe0f')) ? 2 : 1
  }
  return 0
}

/**
 * The width of `text` in terminal cells (V1): a wide or full-width character two, a combining mark
 * or a zero-width character none, any other one, counted per grapheme cluster. Every helper here
 * that fits, pads, cuts or wraps to `LINE_MAX` measures with it.
 */
export function cellWidth(text: string): number {
  let n = 0
  for (const g of graphemes(text)) n += clusterCells(g)
  return n
}

/** The longest start of `text` that ends at a grapheme boundary and takes at most `cells` cells. */
export function cutCells(text: string, cells: number): string {
  let out = ''
  let n = 0
  for (const g of graphemes(text)) {
    n += clusterCells(g)
    if (n > cells) break
    out += g
  }
  return out
}

/**
 * `text` capped at `max` code points (fix round 2, A3): its whole grapheme clusters while they hold
 * at most `max` code points, the first one always (a cluster longer than the cap is kept whole, never
 * split); when any cluster is left out, "…" after them, also when the part left out takes no cell.
 */
export function capClusters(text: string, max: number): string {
  let out = ''
  let n = 0
  for (const g of graphemes(text)) {
    n += [...g].length
    if (n > max && out !== '') return `${out}…`
    out += g
  }
  return out
}

/** `text` and spaces after it up to `cells` cells (`padEnd`, in cells). */
export function padCells(text: string, cells: number): string {
  return `${text}${' '.repeat(Math.max(0, cells - cellWidth(text)))}`
}

/**
 * `text` broken at spaces into lines: the first of at most `width` cells, the others of at most
 * `rest` (`width` when not given); a longer word is cut at a grapheme boundary; a first word that
 * fits only a further line leaves the first line empty. Joined by one space they give `text` back
 * when it has single spaces, no word is cut and the first line is not left empty.
 */
export function wrapWords(text: string, width: number, rest = width): string[] {
  const out: string[] = []
  let cur = ''
  for (let word of text.split(' ')) {
    for (;;) {
      const room = out.length === 0 ? width : rest
      if (cur === '') {
        if (cellWidth(word) <= room) {
          cur = word
          break
        }
        // A word that fits a further line, though not the first, starts there rather than be cut.
        if (out.length === 0 && cellWidth(word) <= rest) {
          out.push('')
          continue
        }
        // At least one cluster a line, so that a line narrower than one wide character still ends.
        const head = cutCells(word, room) || (graphemes(word)[0] ?? '')
        out.push(head)
        word = word.slice(head.length)
        continue
      }
      if (cellWidth(cur) + 1 + cellWidth(word) <= room) {
        cur = `${cur} ${word}`
        break
      }
      out.push(cur)
      cur = ''
    }
  }
  out.push(cur)
  return out
}

/** The separator between fields (house rule 3), on every surface. */
export const FIELD_SEP = ' · '

/** Fields joined by `FIELD_SEP`: a section passes the fields, never the separator. */
export function joinFields(fields: readonly string[]): string {
  return fields.join(FIELD_SEP)
}

/** The width of a label column for `labels`, in cells: the widest, and two spaces before the value. */
export function labelColumn(labels: readonly string[]): number {
  return Math.max(...labels.map((l) => cellWidth(l))) + 2
}

/**
 * The terminal's lines of `text` in ONE Text: the first line of at most `LINE_MAX` less `first`
 * cells, each further one after a line break and `indent` (the words wrap under their row; the
 * words, their order and the tone stay; the element is the same one). `first` is the width already
 * used on the first line.
 */
function hang(text: string, first: number, indent: string): string {
  if (cellWidth(text) <= LINE_MAX - first) return text
  return wrapWords(text, LINE_MAX - first, LINE_MAX - cellWidth(indent)).join(`\n${indent}`)
}

/**
 * `hang` for a part of a row that starts at column `col` (its own leading spaces kept): the same
 * text when it ends by `LINE_MAX`; else its words go on under the row after a line break and
 * `indent`, in the same Text. A first word that does not fit the first line starts the next one
 * when it fits there; one longer than any line is cut from the first line on.
 */
function hangFrom(text: string, col: number, indent: string): string {
  if (col + cellWidth(text) <= LINE_MAX) return text
  const lead = text.length - text.trimStart().length
  const body = text.slice(lead)
  const leadCells = cellWidth(text.slice(0, lead))
  const word = cellWidth(body.split(' ')[0] ?? '')
  // A first word too long for any line is cut from this line on, rather than leave it empty.
  if (col + leadCells + word > LINE_MAX && word <= LINE_MAX - cellWidth(indent)) return `\n${indent}${hang(body, cellWidth(indent), indent)}`
  return `${text.slice(0, lead)}${hang(body, col + leadCells, indent)}`
}

/** The column after `text` drawn from column `col` (its last line's width when it holds a break), in cells. */
function endColumn(text: string, col: number): number {
  const at = text.lastIndexOf('\n')
  return at < 0 ? col + cellWidth(text) : cellWidth(text.slice(at + 1))
}

/** Fields packed into lines of at most `width` cells, broken only at " · " (the terminal's long agent row). */
export function packFields(fields: readonly string[], width: number): string[] {
  const out: string[] = []
  for (const f of fields) {
    const last = out.at(-1)
    if (last !== undefined && cellWidth(last) + cellWidth(FIELD_SEP) + cellWidth(f) <= width) out[out.length - 1] = `${last}${FIELD_SEP}${f}`
    else out.push(f)
  }
  return out
}

/** The props of a Text in `tone` on Desktop: grey, `warning` and `error` draw; no mark's green, no bold but semibold. */
function desktopToneProps(tone: Tone): { dimColor?: true; color?: 'warning' | 'error'; weight?: 'semibold' } {
  switch (tone) {
    case 'grey':
      return { dimColor: true }
    case 'attention':
      return { color: 'warning' }
    case 'error':
      return { color: 'error' }
    case 'bold':
      return { weight: 'semibold' }
    case 'ok':
    case 'plain':
      return {}
  }
}

/** The tone of a need's state on Desktop (Settings' two needs): `warning` when not met ("!"), else grey. */
function needTone(mark: keyof typeof MARK | undefined): Tone {
  return mark === 'attention' ? 'attention' : 'grey'
}

/**
 * Desktop: the gap between two groups of a section's column (`column`), in the kit's steps; a
 * group's rows are `gap` 1 apart (`group`), which the probe drew at about 10 points. 3: the owner's
 * probe shots (block H3: groups `gap` 3, rows `gap` 1, no border) read as two clear groups.
 */
export const GROUP_GAP = 3

/** Desktop: the gap between a group's rows, and between the page's title, tabs and section (measured: about 10 points). */
const ROW_GAP = 1

/** An account's one list entry, as `account` takes it. */
export type AccountEntry = {
  /** The press's key (the terminal row's and the Desktop name Button's). */
  key: string
  /** The state line's key (the terminal's second line; the Desktop row Box). */
  stateKey: string
  /** "N." */
  lead: string
  /** The name and its plan, "name (Plan)". */
  name: string
  isOn: boolean
  mark: keyof typeof MARK | undefined
  words: string
  onPress: () => unknown
}

/** The grey hint's words, the last line of every section and opened view on the terminal (design 2, O3; 42 columns). */
export const HINT = 'ctrl+x tab focus · tab move · enter select'

/** Overview's label column on the terminal (design 2, O2): "Next reset" and two spaces. */
const OVERVIEW_COL = 12

/** Settings' label column on the terminal (design 2, S1): the name padded to it, then the value. */
const SETTING_COL = 17

/** Settings' need label column on the terminal (design 2, S3), after the mark's place. */
const NEED_COL = 18

/** An account's ONE list line on the terminal (design round 2, A1), as `accountRow` takes it. */
export type AccountRowEntry = AccountEntry & {
  /** Its position in its group. */
  number: number
  /** The widest position of its group, in characters. */
  numberWidth: number
  /** The name alone, with no plan. */
  bare: string
  /** Desktop (part B2): the name the Button's label holds after "N.", with no address and no plan; `name` when not given. */
  title?: string
  /** Desktop (part B2): the caption line under the name: the system entry's address and the plan, as the one-line row drew them after the name; none when not given or empty. */
  caption?: string
  /** Plan A2: the account's short limits, "5h 41% · 7d 12%"; none when it has no window named by its length. */
  limits?: string
}

/**
 * The name part of A1's line: "<name> (<Plan>)" (`full`) when it fits `room` cells; else the name
 * alone (`bare`); else the name cut at a grapheme boundary, ending in "…" (at least one cluster
 * before it).
 */
export function fitName(full: string, bare: string, room: number): string {
  if (cellWidth(full) <= room) return full
  if (cellWidth(bare) <= room) return bare
  return `${cutCells(bare, Math.max(1, room - 1)) || (graphemes(bare)[0] ?? '')}…`
}

/** The helpers for `surface`: the terminal design on `terminal`, design section 7 elsewhere. */
export function paneStyle(ui: StyleUi, surface: string) {
  const { Box, Text, Button } = ui
  const isTerminal = surface === 'terminal'
  /** A part's Text: its terminal tone on the terminal; its Desktop tone, with no leading space, elsewhere. */
  const partText = (p: Part) => (isTerminal ? <Text {...toneProps(p.tone)}>{p.text}</Text> : <Text {...desktopToneProps(p.tone)}>{p.text.trimStart()}</Text>)
  /** The words of parts as one label: their texts joined, no leading space. */
  const joinedText = (parts: readonly Part[]) => parts.map((p) => p.text).join('').trimStart()
  /** Desktop: a row with `left` at the start and `right` at the end. */
  const spread = (key: string | undefined, left: RenderChildren, right: RenderChildren) => (
    <Box key={key} flexDirection="row" justifyContent="space-between">
      {left}
      {right}
    </Box>
  )
  /** A bare link: a `plain` Button. Terminal: the pressed row (two spaces, the parts' Texts). Desktop: its words as the `label`, `dimColor` when `isDim`. */
  const link = (key: string, parts: readonly Part[], onPress: () => unknown, isDim = false, label?: string) => {
    if (!isTerminal) return <Button key={key} plain {...(isDim ? { dimColor: true } : {})} label={label ?? joinedText(parts)} onPress={onPress} />
    const named = label === undefined ? {} : { label }
    return (
      <Button key={key} plain onPress={onPress} {...named}>
        {parts.map((p, i) => partText(i === 0 ? { ...p, text: `  ${p.text}` } : p))}
      </Button>
    )
  }
  /** A list row (see `row`). */
  const row = (key: string, parts: readonly Part[], onPress?: () => unknown, label?: string) => {
    if (onPress !== undefined) return link(key, parts, onPress, false, label)
    if (isTerminal) return <Box key={key} flexDirection="row">{parts.map((p, i) => partText(i === 0 ? { ...p, text: `  ${p.text}` } : p))}</Box>
    const [first, ...rest] = parts
    if (first === undefined) return <Box key={key} flexDirection="row" />
    if (rest.length === 0) return <Box key={key} flexDirection="row">{partText(first)}</Box>
    return spread(key, partText(first), partText({ text: joinedText(rest), tone: rest.at(-1)?.tone ?? 'grey' }))
  }
  /** An action (see `action`). */
  const action = (key: string, label: string, onPress: () => unknown) =>
    isTerminal ? <Button key={key} plain label={`  ${label}`} onPress={onPress} /> : <Button key={key} label={label} onPress={onPress} />
  /** A continued line under a row (see `more`). */
  const more = (key: string, text: string, tone: Tone) => (isTerminal ? row(key, [{ text: `  ${text}`, tone }]) : <Box key={key} flexDirection="row">{partText({ text, tone })}</Box>)
  /** A view with its way back (see `back`). */
  const back = (key: string, label: string, onPress: () => unknown, body: readonly RenderChildren[]): RenderChildren[] =>
    isTerminal ? [...body, action(key, 'Back', onPress)] : [link(key, [{ text: label, tone: 'plain' }], onPress, true), ...body]
  /** A state line (see `state`). */
  const state = (key: string, mark: keyof typeof MARK | undefined, words: string, under?: string) => {
    if (!isTerminal) return <Box key={key} flexDirection="row">{partText({ text: words, tone: 'grey' })}</Box>
    const lead = under === undefined ? '' : ' '.repeat(2 + cellWidth(under))
    const col = lead.length + 2
    return (
      <Box key={key} flexDirection="row">
        {partText(mark === undefined ? { text: `${lead}  `, tone: 'plain' } : { text: `${lead}${MARK[mark]} `, tone: mark })}
        {partText({ text: hangFrom(words, col, ' '.repeat(col)), tone: 'grey' })}
      </Box>
    )
  }
  /** A line of words that may be long (see `wrap`). */
  const wrap = (key: string, text: string, tone: Tone) =>
    isTerminal ? (
      <Box key={key} flexDirection="column">
        {wrapWords(text, LINE_MAX - 2).map((l) => partText({ text: `  ${l}`, tone }))}
      </Box>
    ) : (
      <Box key={key} flexDirection="row">
        {partText({ text, tone })}
      </Box>
    )
  /** A blank line (design 2, "Every section"): on the terminal a Text of one space; nothing on Desktop. */
  const blank = (key: string): RenderChildren => (isTerminal ? <Text key={key}> </Text> : undefined)
  /**
   * The hint (design 2, O3): on the terminal a blank line, then `HINT` in grey, a Text and not a
   * control; the last lines of a section or an opened view. Nothing on Desktop.
   */
  const hint = (): RenderChildren[] =>
    isTerminal
      ? [
          blank('hint-gap'),
          <Text key="hint" dimColor>
            {HINT}
          </Text>,
        ]
      : []
  /** A heading with no note, as `heading` draws it. */
  const headingOf = (text: string) => (isTerminal ? <Text bold>{hangFrom(text, 0, '  ')}</Text> : <Text weight="semibold">{text}</Text>)
  /** A group of actions, as `actions` draws it. */
  const actionsOf = (key: string, children: readonly RenderChildren[]): RenderChildren =>
    isTerminal ? [...children] : (
      <Box key={key} flexDirection="row" flexWrap="wrap" gap={1}>
        {children}
      </Box>
    )
  // Part B2 (desktop round 2; owner items 411, 412, 415): the two-line rows of accounts and agents.
  /**
   * Desktop's two-line row (the probe's J1, measured at 280 points): a space-between row; at the left
   * a column Box `flexShrink` 1, `minWidth` 0, holding `name` and, under it, `caption` when there is
   * one; at the right, when `right` is not empty, ONE grey Text inside a Box `flexShrink` 0 (the
   * state stays whole and at the right edge; the left side shrinks and the panel wraps it).
   */
  const twoLine = (key: string, name: RenderChildren, caption: RenderChildren | undefined, right: string): RenderChildren => (
    <Box key={key} flexDirection="row" justifyContent="space-between">
      <Box flexDirection="column" flexShrink={1} minWidth={0}>
        {name}
        {caption}
      </Box>
      {right === '' ? undefined : (
        <Box flexShrink={0}>
          <Text dimColor>{right}</Text>
        </Box>
      )}
    </Box>
  )
  /** A caption line: ONE caption-size grey Text with no `wrap` prop (the panel wraps it; the probe's block E and J1). */
  const captionText = (text: string) => (
    <Text size="caption" dimColor>
      {text}
    </Text>
  )
  /**
   * `accountRow`'s Desktop row (J1 with L3b): the `plain` name Button, labelled "N. name" whole
   * (`dimColor` when off), and under it the caption (`caption`) inside a Box `paddingLeft` "xs", so
   * that its left edge meets the Button's label; the short state at the right, grey in every state
   * (item 412). With no caption the row is one line. Plan A2: the short limits (`limits`) end the
   * caption, after what it holds (" · " between), or are the caption when it holds nothing.
   */
  const accountTwoLine = (a: AccountRowEntry): RenderChildren[] => {
    const caption = joinFields([a.caption ?? '', a.limits ?? ''].filter((f) => f !== ''))
    return [
      twoLine(
        a.stateKey,
        <Button key={a.key} plain {...(a.isOn ? {} : { dimColor: true })} label={`${a.lead} ${a.title ?? a.name}`} onPress={a.onPress} />,
        caption === '' ? undefined : <Box paddingLeft="xs">{captionText(caption)}</Box>,
        a.words,
      ),
    ]
  }
  /**
   * `item`'s Desktop row (J4's name in J1's frame): the name a Text, no press; under it the
   * `under` fields joined by " · ", one caption Text with no padding (the two lines share the left
   * edge); at the right the `right` fields joined by " · ". An empty side is not drawn.
   */
  const itemTwoLine = (key: string, name: string, under: readonly string[], right: readonly string[]): RenderChildren =>
    twoLine(key, <Text>{name}</Text>, under.length === 0 ? undefined : captionText(under.join(' · ')), right.join(' · '))
  return {
    /** Line 1: the pane's title. Terminal: bold accent. Desktop: heading size, semibold. */
    title: (text: string) =>
      isTerminal ? (
        <Text bold color="suggestion">
          {text}
        </Text>
      ) : (
        <Text size="heading" weight="semibold">
          {text}
        </Text>
      ),

    /**
     * Line 2: the sections, keys `section-<name lowercased>`. Terminal: one `plain` Button each, two
     * spaces apart; the active one is the native active tab: ` Name `, bold, `inverseText` on
     * `suggestion`. Desktop: a row of Buttons, `gap` 1, that wraps (`flexWrap`; the probe's G2, part
     * B2), each with its bare name as `label` and no child; the active one a default Button (the grey
     * pill), the others `plain`.
     */
    tabs: <N extends string>(names: readonly N[], active: N, onPress: (name: N) => () => unknown) =>
      isTerminal ? (
        <Box flexDirection="row" gap={2}>
          {names.map((n) => (
            <Button key={`section-${n.toLowerCase()}`} plain onPress={onPress(n)}>
              {n === active ? (
                <Text bold color="inverseText" backgroundColor="suggestion">
                  {` ${n} `}
                </Text>
              ) : (
                <Text>{n}</Text>
              )}
            </Button>
          ))}
        </Box>
      ) : (
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {names.map((n) => (n === active ? <Button key={`section-${n.toLowerCase()}`} label={n} onPress={onPress(n)} /> : <Button key={`section-${n.toLowerCase()}`} plain label={n} onPress={onPress(n)} />))}
        </Box>
      ),

    /**
     * A group heading. Terminal: bold, then the note after two spaces in grey; a heading longer than
     * `LINE_MAX` goes on under itself, two spaces in, in the same Texts. Desktop: semibold; with a
     * note, a space-between row, the text left and the note right, grey, ONE Text.
     */
    heading: (text: string, note?: string) => {
      const shown = isTerminal ? hangFrom(text, 0, '  ') : text
      const strong = isTerminal ? <Text bold>{shown}</Text> : <Text weight="semibold">{text}</Text>
      if (note === undefined) return strong
      return isTerminal ? (
        <Box flexDirection="row">
          {strong}
          {partText({ text: hangFrom(`  ${note}`, endColumn(shown, 0), '  '), tone: 'grey' })}
        </Box>
      ) : (
        spread(undefined, strong, partText({ text: note, tone: 'grey' }))
      )
    },

    /**
     * A list row. Terminal: with `onPress`, one `plain` Button whose children are the parts' Texts;
     * without, a row Box; it starts with two spaces. Desktop: with `onPress`, the bare link (`link`);
     * without, one part alone in its tone, or the first part left and the others' words right, in
     * the last one's tone (space-between).
     */
    row,

    /** A bare link. Terminal: the pressed row. Desktop: a `plain` Button labelled with the parts' words (`dimColor` when `isDim`). */
    link,

    /**
     * A label and its value. Terminal: the label padded to `width`, then the value, one Text; a value
     * that would pass `LINE_MAX` goes on under its row, two spaces in, in the same Text.
     * Desktop: a space-between row, the label left, the value right in grey (`warning` for the tone
     * `attention`).
     */
    pair: (key: string, label: string, value: string, width: number, tone: Tone = 'grey') =>
      isTerminal ? <Text key={key}>{`${padCells(label, width)}${hang(value, width, '  ')}`}</Text> : spread(key, <Text>{label}</Text>, partText({ text: value, tone })),

    /** An action. Terminal: a `plain` Button, two spaces before its label. Desktop: a default Button (the grey pill). */
    action,

    /** A group of actions. Terminal: the actions, one row each, as given. Desktop: ONE row of pills, `gap` 1, that wraps (`flexWrap`). */
    actions: (key: string, children: readonly RenderChildren[]): RenderChildren =>
      isTerminal ? [...children] : (
        <Box key={key} flexDirection="row" flexWrap="wrap" gap={1}>
          {children}
        </Box>
      ),

    /**
     * A group: its heading (`head`, when it has one; a `heading`) and its rows. Terminal: the heading
     * and the rows and nothing else. Desktop: a column, the heading then the rows, `gap` 1; no
     * border and no padding (no card; owner item 411).
     */
    group: (key: string, children: readonly RenderChildren[], head?: RenderChildren): RenderChildren =>
      isTerminal ? (head === undefined ? [...children] : [head, ...children]) : (
        <Box key={key} flexDirection="column" gap={ROW_GAP}>
          {head}
          {children}
        </Box>
      ),

    /**
     * A view with its way back. Terminal: the body, then the action "Back" last. Desktop: the bare
     * link `label` ("← Accounts", "← Overview"), `dimColor`, first, then the body. One key, one press.
     */
    back,

    /** `back` with the way back's words built here: "← " and the view it goes back to (`to`). */
    backTo: (key: string, to: string, onPress: () => unknown, body: readonly RenderChildren[]) => back(key, `← ${to}`, onPress, body),

    /** A link onward ("Details ›"): `link` with the words, then " ›" in grey. */
    onward: (key: string, words: string, onPress: () => unknown) => link(key, [{ text: words, tone: 'plain' }, { text: ' ›', tone: 'grey' }], onPress),

    /** The remove confirmation's two presses. Terminal: "Remove" then "Cancel". Desktop: "Cancel" then "Remove". */
    confirm: (remove: RenderChildren, cancel: RenderChildren): RenderChildren[] => (isTerminal ? [remove, cancel] : [cancel, remove]),

    /**
     * An account's entry in a list. Terminal: two lines, as part 2 drew them: the pressed row ("N."
     * grey, then the name, grey when off; a name that would pass `LINE_MAX` goes on under the row,
     * four spaces in, in the same Text), then its state line under the name (`state`). Desktop:
     * ONE space-between row: left a `plain` Button labelled "N. name" (`dimColor` when off), right
     * the state's words, grey in every state (owner item 412).
     */
    account: (a: AccountEntry): RenderChildren[] =>
      isTerminal
        ? [
            row(a.key, [{ text: a.lead, tone: 'grey' }, { text: hangFrom(` ${a.name}`, 2 + cellWidth(a.lead), '    '), tone: a.isOn ? 'plain' : 'grey' }], a.onPress),
            state(a.stateKey, a.mark, a.words, `${a.lead} `),
          ]
        : [
            spread(
              a.stateKey,
              <Button key={a.key} plain {...(a.isOn ? {} : { dimColor: true })} label={`${a.lead} ${a.name}`} onPress={a.onPress} />,
              partText({ text: a.words, tone: 'grey' }),
            ),
          ],

    /**
     * An account's list entry, design round 2 (A1). Terminal: ONE pressed row (a `plain` Button):
     * two spaces, the mark in its tone (or a space), a space, the number right-aligned in
     * `numberWidth` (grey), two spaces, the name (`fitName`: with its plan, without, or cut with
     * "…"), then the state in grey, right-aligned at column `LINE_MAX`, at least one space after the
     * name; an entry that is off has no mark and is all grey. Desktop (part B2): two lines, as the
     * probe's J1 with L3b: the name Button "N. `title`" over the grey caption (`caption`), the state
     * at the right, grey (`accountTwoLine`), the short limits ending the caption.
     *
     * Plan A2, on the terminal: when `limits` is set, ONE grey Text under the row, starting under
     * the name (`4 + numberWidth + 2` spaces), in a column Box keyed `limits-<vendor>-<n>` (from
     * `stateKey`), as `wrap` keys its line. It is not a Button and not inside the row's; a press on
     * the row opens the account.
     */
    accountRow: (a: AccountRowEntry): RenderChildren[] => {
      if (!isTerminal) return accountTwoLine(a)
      const lead = 4 + a.numberWidth + 2
      const room = LINE_MAX - lead - 1 - cellWidth(a.words)
      const name = fitName(a.name, a.bare, room)
      const pad = Math.max(1, LINE_MAX - lead - cellWidth(name) - cellWidth(a.words))
      const mark: Part = a.mark === undefined ? { text: '    ', tone: 'plain' } : { text: `  ${MARK[a.mark]} `, tone: a.mark }
      return [
        <Button key={a.key} plain onPress={a.onPress}>
          {partText(mark)}
          {partText({ text: `${String(a.number).padStart(a.numberWidth)}  `, tone: 'grey' })}
          {partText({ text: name, tone: a.isOn ? 'plain' : 'grey' })}
          {partText({ text: `${' '.repeat(pad)}${a.words}`, tone: 'grey' })}
        </Button>,
        ...(a.limits === undefined
          ? []
          : [
              <Box key={a.stateKey.replace(/^state-/, 'limits-')} flexDirection="column">
                {partText({ text: `${' '.repeat(lead)}${a.limits}`, tone: 'grey' })}
              </Box>,
            ]),
      ]
    },

    /**
     * An opened account, design round 2 (K1), and Details (fix round 2, D1): terminal: "← <to>"
     * first (a `plain` Button at the margin), a blank line, the body, a blank line and the hint.
     * Desktop: exactly `backTo`.
     */
    openView: (key: string, to: string, onPress: () => unknown, body: readonly RenderChildren[]): RenderChildren[] =>
      isTerminal ? [<Button key={key} plain label={`← ${to}`} onPress={onPress} />, blank(`${key}-gap`), ...body, ...hint()] : back(key, `← ${to}`, onPress, body),

    /**
     * An open account's head, design round 2 (K3). Terminal: the name, bold (it wraps, never cut);
     * then, grey and two spaces in, `details` (the organisation and the plan) when there is one.
     * Desktop: the heading `withPlan` ("name (Plan)"), as before.
     */
    accountHead: (name: string, withPlan: string, details: string | undefined): RenderChildren[] => {
      if (!isTerminal) return [headingOf(withPlan)]
      return details === undefined ? [headingOf(name)] : [headingOf(name), wrap('open-details', details, 'grey')]
    },

    /**
     * An open account's body (design round 2, K2; fix round 1, V4). Terminal: the facts, the note
     * (a press's answer, a failed write's line) with them, then a blank line and the actions when
     * there are any. Desktop: as before: the facts, the actions, the note.
     */
    accountBody: (facts: readonly RenderChildren[], note: RenderChildren, acts: readonly RenderChildren[]): RenderChildren[] =>
      isTerminal ? [...facts, note, ...(acts.length === 0 ? [] : [blank('facts-gap'), ...acts])] : [...facts, ...acts, note],

    /**
     * An open account's actions, design round 2 (K2). Terminal: `acts` one row each; then, after a
     * blank line, `remove` apart, then the confirm's parts. Desktop: as before: ONE row of pills,
     * `acts` with `remove` at `removeAt`, then the confirm's parts.
     */
    accountActions: (acts: readonly RenderChildren[], remove: RenderChildren | undefined, removeAt: number, confirmParts: readonly RenderChildren[]): RenderChildren[] => {
      if (isTerminal) return [...acts, ...(remove === undefined ? [] : [blank('remove-gap'), remove]), ...confirmParts]
      const all = remove === undefined ? [...acts] : [...acts.slice(0, removeAt), remove, ...acts.slice(removeAt)]
      return all.length === 0 ? [...confirmParts] : [actionsOf('account-actions', all), ...confirmParts]
    },

    /**
     * A row of Overview (design 2, O2 and O4). Terminal only (nothing on Desktop): two spaces, the
     * label padded to Overview's column, the value; all grey when `isGrey` (Version). With
     * `onPress`, ONE `plain` Button and a grey " ›" after the value; without, a row Box ("Next
     * reset"). A value that would pass `LINE_MAX` goes on under itself, in the value column, in the
     * same Text; the " ›" ends the last line.
     */
    overviewRow: (key: string, label: string, value: string, onPress?: () => unknown, isGrey = false): RenderChildren => {
      if (!isTerminal) return undefined
      const tone: Tone = isGrey ? 'grey' : 'plain'
      const lead = `  ${padCells(label, OVERVIEW_COL)}`
      const lines = wrapWords(value, LINE_MAX - cellWidth(lead) - (onPress === undefined ? 0 : 2))
      const text = `${lead}${lines.join(`\n${' '.repeat(cellWidth(lead))}`)}`
      if (onPress === undefined) return <Box key={key} flexDirection="row">{partText({ text, tone })}</Box>
      const chevron = partText({ text: ' ›', tone: 'grey' })
      // A wrapped value: the " ›" goes inside its Text, so that it ends the last line.
      return (
        <Button key={key} plain onPress={onPress}>
          {lines.length === 1 ? [partText({ text, tone }), chevron] : <Text {...toneProps(tone)}>{text}{chevron}</Text>}
        </Button>
      )
    },

    /** A line of Overview with no label (a failed accounts read; design 2, O2). Terminal: two spaces in, going on under itself two spaces in, one Text. Desktop: `line`. */
    overviewLine: (key: string, text: string): RenderChildren =>
      isTerminal ? <Text key={key}>{`  ${hang(text, 2, '  ')}`}</Text> : <Text key={key}>{text}</Text>,

    /** A blank line (design 2, "Every section"): on the terminal a Text of one space; nothing on Desktop. */
    blank,

    /** The hint (design 2, O3): on the terminal a blank line, then `HINT` in grey, a Text and no control. Nothing on Desktop. */
    hint,

    /**
     * A row of a name and its fields, not a press (Agents). Terminal: one line when both fit
     * `LINE_MAX` (the two leading spaces counted), the fields grey after two spaces; else the fields
     * on the lines below, indented, broken at " · " (`packFields`); a name or a field longer than
     * its line goes on under itself, in the same Text; the fields are `fields`, then `right`.
     * Desktop (part B2): two lines (`itemTwoLine`): the name a Text over `fields` as one grey caption,
     * `right` at the right in grey.
     */
    item: (key: string, name: string, under: readonly string[], right: readonly string[] = []): RenderChildren[] => {
      if (!isTerminal) return [itemTwoLine(key, name, under, right)]
      const fields = [...under, ...right]
      const joined = fields.join(' · ')
      const head = row(key, [{ text: hang(name, 2, '    '), tone: 'plain' }])
      if (joined === '') return [head]
      if (2 + cellWidth(name) + 2 + cellWidth(joined) <= LINE_MAX) return [row(key, [{ text: name, tone: 'plain' }, { text: `  ${joined}`, tone: 'grey' }])]
      return [head, ...packFields(fields, LINE_MAX - 4).map((l, i) => more(`${key}-more-${i}`, hang(l, 4, '    '), 'grey'))]
    },

    /**
     * A need, met or not (Settings). Terminal: the mark in its tone (none when not known), the words,
     * then " · state" in grey; the state on the next line, indented, when the row would pass
     * `LINE_MAX`. Desktop: a space-between row, the words left, the state right, grey, or `warning`
     * when not met (a need is not a state word: it keeps its tone); no mark.
     */
    check: (key: string, mark: keyof typeof MARK | undefined, words: string, stateWords: string): RenderChildren[] => {
      if (!isTerminal) return [spread(key, <Text>{words}</Text>, partText({ text: stateWords, tone: needTone(mark) }))]
      const head: Part[] = [...(mark === undefined ? [] : [{ text: `${MARK[mark]} `, tone: mark } as Part]), { text: words, tone: 'plain' }]
      const width = 2 + head.reduce((n, p) => n + cellWidth(p.text), 0) + 3 + cellWidth(stateWords)
      if (width <= LINE_MAX) return [row(key, [...head, { text: ` · ${stateWords}`, tone: 'grey' }])]
      return [row(key, head), more(`${key}-more`, stateWords, 'grey')]
    },

    /** Whether these helpers draw the terminal (Settings draws its list of rows there, and today's controls elsewhere; design 2, S1). */
    isTerminal,

    // ---- Desktop round 2, part B1: Settings' rows (owner items 411, 412, 415; the probe's K1, K2, L1, C2) ----

    /**
     * A setting's row with a Select (`control`), and its `reset` when it has one. Terminal: the
     * control, then the Reset, as given (the terminal's sections do not call it). Desktop: a
     * space-between row (probe K1): the label's Text in a Box `flexShrink` 1 `minWidth` 0 at the
     * left; at the right a row Box `flexShrink` 0, `gap` 1 (probe L1), holding the control and its
     * Reset. Each of `captions` is a caption-size grey Text UNDER the row, at the pane's full width,
     * with no `wrap` (probe K2); with captions the row and they are one column Box with no gap.
     */
    settingSelect: (key: string, label: string, control: RenderChildren, reset?: RenderChildren, captions: readonly string[] = []): RenderChildren => {
      if (isTerminal) return [control, reset]
      const line = (
        <Box key={captions.length === 0 ? key : `${key}-row`} flexDirection="row" justifyContent="space-between">
          <Box flexShrink={1} minWidth={0}>
            <Text>{label}</Text>
          </Box>
          <Box flexDirection="row" flexShrink={0} gap={1}>
            {control}
            {reset}
          </Box>
        </Box>
      )
      if (captions.length === 0) return line
      return (
        <Box key={key} flexDirection="column">
          {line}
          {captions.map((c, i) => (
            <Text key={`${key}-caption-${i}`} size="caption" dimColor>
              {c}
            </Text>
          ))}
        </Box>
      )
    },

    /**
     * A setting's row with an Input (`control`, its `set` its own), and its `reset` when it has one.
     * Terminal: the control, then the Reset, as given (the terminal's sections do not call it).
     * Desktop: a space-between row (probe C2): the label's Text at the left, the Input at the right,
     * NOT in a never-shrinking Box (on a narrow pane the label wraps and the Input shrinks). With a
     * Reset, the Input and the Reset stand in a row Box with `gap` 1 at the right (not measured).
     */
    settingInput: (key: string, label: string, control: RenderChildren, reset?: RenderChildren): RenderChildren => {
      if (isTerminal) return [control, reset]
      return (
        <Box key={key} flexDirection="row" justifyContent="space-between">
          <Text>{label}</Text>
          {reset === undefined ? (
            control
          ) : (
            <Box flexDirection="row" gap={1}>
              {control}
              {reset}
            </Box>
          )}
        </Box>
      )
    },

    // ---- end of part B1's block ----

    /**
     * A setting in Settings' list (design 2, S1). Terminal only (nothing on Desktop): two spaces, the
     * name padded to the label column, the value; with `onPress`, ONE `plain` Button and a grey " ›"
     * after the value. A value that would pass `LINE_MAX` goes on under itself, in the value column,
     * one Text a line; the " ›" ends the last line.
     */
    settingRow: (key: string, label: string, value: string, onPress?: () => unknown): RenderChildren => {
      if (!isTerminal) return undefined
      const lead = `  ${padCells(label, SETTING_COL)}`
      const chevron = onPress === undefined ? [] : [partText({ text: ' ›', tone: 'grey' })]
      const lines = wrapWords(value, LINE_MAX - cellWidth(lead) - (onPress === undefined ? 0 : 2))
      const text = `${lead}${lines.join(`\n${' '.repeat(cellWidth(lead))}`)}`
      // A wrapped value: the " ›" goes inside its Text, so that it ends the last line.
      const body =
        lines.length === 1 ? (
          [partText({ text, tone: 'plain' }), ...chevron]
        ) : (
          <Text>
            {text}
            {chevron}
          </Text>
        )
      if (onPress === undefined) return <Box key={key} flexDirection="row">{body}</Box>
      return (
        <Button key={key} plain onPress={onPress}>
          {body}
        </Button>
      )
    },

    /**
     * A need in Settings (design 2, S3). Terminal only (nothing on Desktop): the mark in its tone
     * (green ✔ met, yellow ! not met), the name padded to its column, the value in grey; not known:
     * no mark and the whole row grey. A value that would pass `LINE_MAX` goes on under itself.
     */
    settingNeed: (key: string, mark: keyof typeof MARK | undefined, label: string, value: string): RenderChildren => {
      if (!isTerminal) return undefined
      const tone: Tone = mark === undefined ? 'grey' : 'plain'
      return (
        <Box key={key} flexDirection="row">
          {partText(mark === undefined ? { text: '    ', tone } : { text: `  ${MARK[mark]} `, tone: mark })}
          {partText({ text: padCells(label, NEED_COL), tone })}
          {partText({ text: wrapWords(value, LINE_MAX - 4 - NEED_COL).join('\n'), tone: 'grey' })}
        </Box>
      )
    },

    /**
     * A choice of an opened setting (design 2, S1). Terminal only (nothing on Desktop): ONE `plain`
     * Button, two spaces, a green "✔ " on the current choice (two spaces on the others), the words.
     */
    settingChoice: (key: string, isCurrent: boolean, label: string, onPress: () => unknown): RenderChildren =>
      isTerminal ? (
        <Button key={key} plain onPress={onPress}>
          {partText(isCurrent ? { text: `  ${MARK.ok} `, tone: 'ok' } : { text: '    ', tone: 'plain' })}
          {partText({ text: wrapWords(label, LINE_MAX - 4).join('\n'), tone: 'plain' })}
        </Button>
      ) : undefined,

    /** An opened setting's way back (design 2, S1): its first row, "← " and the list's name, at the margin. Terminal only (nothing on Desktop). */
    settingBack: (key: string, to: string, onPress: () => unknown): RenderChildren =>
      isTerminal ? (
        <Button key={key} plain onPress={onPress}>
          {partText({ text: `← ${to}`, tone: 'plain' })}
        </Button>
      ) : undefined,

    /**
     * A move (Agents' "Recent moves"). Terminal (design round 2, G1): ONE grey row, the two parts
     * joined by " · " (`joinFields`); a row longer than `LINE_MAX` goes on under itself, four spaces
     * in, in the same Text (house rule 1: every word stays). Desktop: two caption lines, the second
     * grey.
     */
    move: (key: string, first: string, second: string): RenderChildren[] =>
      isTerminal
        ? [row(key, [{ text: hang(joinFields([first, second]), 2, '    '), tone: 'grey' }])]
        : [
            <Text key={key} size="caption">
              {first}
            </Text>,
            <Text key={`${key}-more`} size="caption" dimColor>
              {second}
            </Text>,
          ],

    /** A line continued under a row. Terminal: a row indented two more spaces, in `tone`. Desktop: the words in `tone`, no indent. */
    more,

    /**
     * A section's column: the parts given, top to bottom. Terminal: no gap. Desktop: `GROUP_GAP`
     * between two parts (its groups stand farther apart than a group's rows).
     */
    column: (children: RenderChildren[]) => (isTerminal ? <Box flexDirection="column">{children}</Box> : <Box flexDirection="column" gap={GROUP_GAP}>{children}</Box>),

    /** The pane's page: the title, the tabs and the section, top to bottom. Terminal: no gap. Desktop: `gap` 1. */
    page: (children: RenderChildren[]) => (isTerminal ? <Box flexDirection="column">{children}</Box> : <Box flexDirection="column" gap={ROW_GAP}>{children}</Box>),

    /** A note. Terminal: a grey line; a longer one goes on under itself, in the same Text. Desktop: caption size, grey. */
    note: (text: string) =>
      isTerminal ? (
        partText({ text: hang(text, 0, '  '), tone: 'grey' })
      ) : (
        <Text size="caption" dimColor>
          {text}
        </Text>
      ),

    /**
     * A line in a tone the pane drew on every surface before this file (Details: the gate's
     * verdicts, the capability states, the tried version's verdicts): drawn so on both surfaces. On
     * the terminal a line longer than `LINE_MAX` goes on under itself, two spaces in, in the same
     * Text (design section 2, rule 10); Desktop's panel wraps it.
     */
    line: (text: string, tone: Tone = 'plain') => <Text {...toneProps(tone)}>{isTerminal ? hang(text, 0, '  ') : text}</Text>,

    /**
     * A line of words that may be long (an open account's lines, a confirm's sentences). Terminal:
     * two spaces, then the words in `tone`, broken at spaces into lines of at most `LINE_MAX`
     * characters (design section 2, rule 10; the words are not changed). Desktop: one Text in
     * `tone` (grey, `warning`, `error`), no indent; the panel wraps it.
     */
    wrap,

    /**
     * An open account's window ("5-hour limit: 100% used, …"). Terminal: exactly `wrap(key, text,
     * 'grey')`. Desktop: a space-between row, as `pair`: the window's name with its ":" left, the
     * rest right in grey; a sentence with no ": " is one grey Text. No word is added or dropped.
     */
    windowLine: (key: string, text: string) => {
      const at = text.indexOf(': ')
      if (isTerminal || at < 0) return wrap(key, text, 'grey')
      return spread(key, <Text>{text.slice(0, at + 1)}</Text>, partText({ text: text.slice(at + 2), tone: 'grey' }))
    },

    /**
     * A state line (part 2, owner item 338). Terminal: the mark, then the words in grey; `under` is
     * the text of the row it sits under ("1. "): the line starts under that row's name (two spaces
     * and the lead's width); with no `under` at the margin; `mark` undefined draws two spaces in the
     * mark's place. Desktop: the words alone, grey in every state (owner item 412); no glyph and no
     * indent.
     */
    state,
  }
}
