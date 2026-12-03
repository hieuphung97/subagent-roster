// The shape of a `$.tool.check` answer (decision 0003 §3; the `toolCheckShape` check of the
// registry's `tool-check-answer`). Two consumers read it, and both run it through this one check
// before they act on the decision (M2c Task 2 remediation, I2):
// - the deny-rule mirror (`relay.ts mirroredCheck`): an unknown shape counts as a deny and fails
//   the mirror for the process;
// - the WebFetch probe (`settings.ts probeDecision`): an unknown shape is not an allow, and fails
//   the sandbox and network translation for the process.
//
// Data and pure code only: it imports nothing of the mod, so `settings.ts` stays free of the relay.

/** The fields of a `ToolCheckResult` (claude-code.d.ts); any other field is an unknown shape. */
export const CHECK_FIELDS: readonly string[] = ['decision', 'reason', 'rule', 'hook', 'setting', 'plugin', 'ceiling']
const CHECK_DECISIONS: readonly string[] = ['allow', 'ask', 'deny']

/** A field name as a reason shows it: identifier characters only, clipped, so it carries no text of its own. */
function fieldShown(k: string): string {
  return k.replace(/[^A-Za-z0-9_$]/g, '').slice(0, 40)
}

/**
 * Whether `$.tool.check`'s answer has its documented shape: an object whose `decision` is `allow`,
 * `ask` or `deny`, whose `reason`, `rule`, `hook`, `setting` and `plugin` are strings when present,
 * whose `ceiling` is a decision when present, and which has no other field. Undefined when it does;
 * otherwise what is off, in words.
 */
export function checkShapeError(r: unknown): string | undefined {
  if (typeof r !== 'object' || r === null || Array.isArray(r)) return 'the answer is not an object'
  const o = r as Readonly<Record<string, unknown>>
  if (typeof o.decision !== 'string' || !CHECK_DECISIONS.includes(o.decision)) return 'its decision is not allow, ask or deny'
  for (const k of ['reason', 'rule', 'hook', 'setting', 'plugin']) if (o[k] !== undefined && typeof o[k] !== 'string') return `its ${k} is not a string`
  if (o.ceiling !== undefined && (typeof o.ceiling !== 'string' || !CHECK_DECISIONS.includes(o.ceiling))) return 'its ceiling is not a decision'
  const extra = Object.keys(o).find((k) => !CHECK_FIELDS.includes(k))
  if (extra !== undefined) return `it carries a field Subagent Roster does not know (${fieldShown(extra)})`
  return undefined
}
