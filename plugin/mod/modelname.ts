// The model-name floor (P6 follow-up, points 2 and 4; a safety contract the owner approved word for
// word), as the broker's `modelname.rs` holds it: one common floor, and a rule per engine on top of
// it. Codex's rule is the floor alone (`isCodexFloorName`). No other engine uses this file yet.
//
// The floor: 1 to 128 characters; only ASCII letters of either case, digits and the marks `.` `-`
// `_` `:` `/` `@` `+`; the first character a letter or a digit. So no space, quote, backslash,
// control, format, bidi or other non-ASCII character passes, and a name never starts with a mark.
// Names are compared exactly: `GPT-A` and `gpt-a` are two models.

/** The longest model name the floor takes. */
export const NAME_MAX = 128

const FLOOR = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/

/** The common floor. */
export function isFloorName(x: unknown): x is string {
  return typeof x === 'string' && x.length <= NAME_MAX && FLOOR.test(x)
}

/** Codex's rule: the floor alone. */
export function isCodexFloorName(x: unknown): x is string {
  return isFloorName(x)
}
