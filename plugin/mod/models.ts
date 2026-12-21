// The Codex model and effort a Roster agent is created with (owner decision 11, decision 0002 §13).
//
// Model: the `codexModel` option when the account's `GET /models` lists it (by `model`, hidden
// entries included, the first match counting), otherwise the entry marked `isDefault`; either way
// sent explicitly, so a stale `~/.codex/config.toml` model never wins. No default and no usable
// override: nothing is sent and a line says so. A Claude alias is never translated or sent.
//
// Effort (release 1.1, owner item 446 (3)): a Codex-only effort the call named; else the Agent
// call's level when the chosen model supports it; else `codexEffort` as is when set; else that
// model's `defaultReasoningEffort`. So a call's low to xhigh comes before the option, and a level
// the local list does not offer falls back to the option.
//
// When the list cannot be read, only what the user set is sent, with a line saying so.
//
// The floor (P6 follow-up, fix 1, point 1; `modelname.ts`): a `GET /models` entry whose `model`
// fails it is left out while the mod reads the list (`roster.ts` `readModels`), and the passing
// entries keep the choice rule above. The `codexModel` option is checked on its raw value, before
// any trim and before the query is built (`configuredModel`). One that fails is used nowhere: no
// query, no create, no line quotes it. The mod then chooses as for an unset option, and one fixed
// line (`BAD_OPTION`) says the option was left out. An unset or blank option keeps its meaning.
//
// Way H (pane P6): a Codex model name the Agent call named (`codexname.ts`) takes `codexModel`'s
// place and is sent as named, listed here or not: the broker refuses a name no enabled account
// lists. Its effort: the call's Codex-only effort, else the call's level, sent as asked even when
// this list does not offer it (so the option never takes its place), else `codexEffort`, else the
// named model's default when this list holds it. A Codex-only effort the call named (`minimal`,
// `max`) is sent as named in every case: the broker judges it by the chosen model's levels, `max`
// as any other, and refuses one the model lacks with those levels.

import { isCodexEffort } from './codexname'
import { isCodexFloorName } from './modelname'
import type { ModelEntry } from './contract.gen'

/** What the mod sends, and the transcript lines that explain it. */
export type ModelChoice = {
  model?: string
  effort?: string
  lines: string[]
}

/** The account's list as the mod read it, or why it could not be read. */
export type ModelListRead = { ok: true; models: readonly ModelEntry[] } | { ok: false; why: string; isFeatureOff?: true }

/** A userConfig string, trimmed; undefined when unset or empty. */
export function setting(x: unknown): string | undefined {
  return typeof x === 'string' && x.trim() !== '' ? x.trim() : undefined
}

/** The fixed line for a `codexModel` option that fails the floor. It quotes nothing of the option. */
export const BAD_OPTION = 'The codexModel option is not a model name of the checked form (1 to 128 characters: ASCII letters, digits and . - _ : / @ +, starting with a letter or a digit), so it was left out.'

/**
 * The `codexModel` option as the mod may use it. Unset (not a string, or blank): `unset`, as
 * before. Otherwise the floor on the raw value, before any trim: `bad` when it fails, else the name.
 */
export function configuredModel(x: unknown): { kind: 'unset' } | { kind: 'bad' } | { kind: 'ok'; name: string } {
  if (setting(x) === undefined) return { kind: 'unset' }
  return isCodexFloorName(x) ? { kind: 'ok', name: x } : { kind: 'bad' }
}

/** The configured name when it passes the floor; else undefined. */
function configuredName(x: unknown): string | undefined {
  const c = configuredModel(x)
  return c.kind === 'ok' ? c.name : undefined
}

/** A `GET /models` list with each entry whose `model` fails the floor left out; the rest kept, in order. */
export function floorEntries<T extends { model: unknown }>(models: readonly T[]): T[] {
  return models.filter((m) => isCodexFloorName(m.model))
}

/**
 * A vendor's `defaultReasoningEffort`, only when it passes the effort check (`isCodexEffort`) as
 * sent; else none, so a vendor's text is never placed in a create or a log unchecked (fix 1, safety
 * Minor 5). It is not trimmed first: a value with a space or a newline around it is left out (fix 2).
 */
function vendorEffort(x: unknown): string | undefined {
  return isCodexEffort(x) ? x : undefined
}

/** The first entry whose `model` is exactly `slug`. */
export function findModel(models: readonly ModelEntry[], slug: string): ModelEntry | undefined {
  return models.find((m) => m.model === slug)
}

/** Whether a set override is missing from the list, so the mod asks for one refresh first. */
export function needsRefresh(read: ModelListRead, codexModel: unknown): boolean {
  const o = configuredName(codexModel)
  return read.ok && o !== undefined && findModel(read.models, o) === undefined
}

/**
 * Chooses model and effort. `agentEffort` is the Agent call's level (a Claude level), which is
 * used only when the chosen model lists it.
 */
export function chooseModel(read: ModelListRead, codexModel: unknown, codexEffort: unknown, agentEffort: unknown, asked: { model?: string; effort?: string } = {}): ModelChoice {
  const asLevel = typeof agentEffort === 'string' ? agentEffort : undefined
  if (asked.model !== undefined) {
    const named = read.ok ? findModel(read.models, asked.model) : undefined
    // D2: the models feature is off on that Codex, so the name is sent unchecked, and the person is told why.
    const told = !read.ok && read.isFeatureOff === true ? [`The Codex account's model list was unavailable (${read.why}); the named model was sent unchecked.`] : []
    return { model: asked.model, effort: asked.effort ?? asLevel ?? setting(codexEffort) ?? vendorEffort(named?.defaultReasoningEffort), lines: told }
  }
  const override = configuredName(codexModel)
  const effortOverride = asked.effort ?? setting(codexEffort)
  const lines: string[] = configuredModel(codexModel).kind === 'bad' ? [BAD_OPTION] : []

  if (!read.ok) {
    lines.push(
      `The Codex account's model list was unavailable (${read.why}); sent ${override === undefined ? 'no model' : `model "${override}"`} and ${effortOverride === undefined ? 'no effort' : `effort "${effortOverride}"`}, as configured.`,
    )
    return { model: override, effort: effortOverride, lines }
  }

  let entry = override === undefined ? undefined : findModel(read.models, override)
  if (entry === undefined) {
    entry = read.models.find((m) => m.isDefault === true)
    if (override !== undefined) {
      lines.push(
        entry === undefined
          ? `codexModel "${override}" is not among this Codex account's models, and the account names no default; no model was sent, so Codex resolves its own.`
          : `codexModel "${override}" is not among this Codex account's models; using the account default "${entry.model}".`,
      )
    } else if (entry === undefined) {
      lines.push("This Codex account's model list names no default; no model was sent, so Codex resolves its own.")
    }
  }

  let effort = effortOverride
  if (asked.effort === undefined && entry !== undefined) {
    effort =
      asLevel !== undefined && entry.supportedReasoningEfforts.includes(asLevel)
        ? asLevel
        : (effortOverride ?? vendorEffort(entry.defaultReasoningEffort))
  }
  return { model: entry?.model, effort, lines }
}
