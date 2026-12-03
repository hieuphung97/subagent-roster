// One character class for every place Codex's text reaches the person (integration review M4;
// Task 5h.C2 and its review M4; Task 5j.B re-review m1): the approve card's input and its check
// reason, every relay line, the auto-switch line and the still-running note.
//
// Every character here is written as an escape, never raw, so no line of the source is reordered
// on display (Task 5h.C2 re-review R3).

/**
 * What a reader cannot see, or what reorders or hides the text around it:
 * - control characters (`\p{Cc}`: C0, DEL, C1);
 * - format characters (`\p{Cf}`: bidi embeddings, overrides, isolates and marks, zero-width
 *   characters, the soft hyphen, the invisible operators, interlinear annotation, the tag
 *   characters, which can carry hidden text);
 * - every default-ignorable code point (`\p{Default_Ignorable_Code_Point}`): the rest of the tag
 *   block, variation selectors, the Mongolian free variation selectors, the combining grapheme
 *   joiner, the blank Hangul fillers, the Khmer inherent vowels and the unassigned ones;
 * - blank characters of other categories: the blank braille pattern (U+2800), U+16FE4, U+1D159 and
 *   U+1DA9B.
 */
export const UNSAFE = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800\u{16FE4}\u{1D159}\u{1DA9B}]/gu

/** `UNSAFE` without the line feed and the tab, which a card shows as layout. */
const UNSAFE_ON_CARD = /(?![\n\t])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800\u{16FE4}\u{1D159}\u{1DA9B}]/gu

/**
 * A backtick and what normalizes to one: U+1FEF (Greek varia, canonically a backtick) and U+FF40
 * (the fullwidth grave accent, one under NFKC). Each would end a code span.
 */
export const BACKTICKS = /[`\u1FEF\uFF40]/g

/** Text with every `UNSAFE` character stripped (lines, notes). */
export function stripUnsafe(s: string): string {
  return s.replace(UNSAFE, '')
}

/** A backtick, or one of its look-alikes, made an apostrophe: the text cannot end a code span. */
export function noBackticks(s: string): string {
  return s.replace(BACKTICKS, "'")
}

/**
 * Text for the approve card's input (Codex's command, paths, cwd and reason): every `UNSAFE`
 * character but the line feed and the tab is shown as `<U+XXXX>`, so the person sees that it is
 * there and in which place, in the order the text runs. Nothing is dropped: what the person approves
 * is what Codex runs, written so it can be read.
 */
export function shownOnCard(s: string): string {
  return s.replace(UNSAFE_ON_CARD, (c) => `<U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}>`)
}
