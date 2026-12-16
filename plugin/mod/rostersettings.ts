// Roster's settings as the mod uses them (pane plan, Task P5; decision 0009, "Mode and model").
//
// The broker keeps the settings in its store (`settings.rs`); the mod reads them at every spawn and
// resume (`refreshSettings`, called by `roster.ts`), so a change applies to the next agent. While
// the store holds no value (`stored: false`), the plugin's options are read (`claudePool`,
// `codexModel`, `codexEffort`); once the pane writes, the store wins. An unusable file
// (`readable: false`) is never written by the broker: the options are used, and the pane says so.
//
// - `effective(stored, options)`: what applies, and its source: `store`, `options` or `unreadable`.
// - `refreshSettings($, options)`: a spawn's one `GET /settings` through C2's `retryUnreached`
//   (`paneclient.ts` `readSettings`), raced against `SETTINGS_READ_MS` on `$.clock`. It is in no
//   lane and never waits on a pane request (the lane design, rule 5). Its own successful answer is
//   what that spawn routes by (S1); it is also offered to `noteSettings`. With no answer in the
//   bound, or a failed one, the kept settings apply; with none, the options (S3). A late answer is
//   dropped. It never waits longer, and never throws. Its answer says whether the routing choice was
//   read (`isModeRead`; D1, design 5.3, issue #134): only the spawn's own answer, when the store
//   holds no value, holds a readable file with no mode (the option's mode applies: D1 fix round 1,
//   D2-7), or holds a readable mode, reads it. A read that failed, timed out, found the store's file
//   unreadable or found a mode it does not know does not, whatever is kept: the spawn hook then
//   refuses a call it would hand to native (`roster.ts` `nativeVerdict`). Only a call positively
//   known to be native runs natively ("Không chắc thì chặn").
// - `currentSettings(options)`: the effective settings kept (`last`), with no request.
// - Which answer is kept (owner item 345, S2, S4): every settings request, the pane's reads and
//   writes and a spawn's read, takes a ticket when it is sent (`settingsSent`), numbered in send
//   order. `noteSettings` keeps an answer only when its request was sent after the request whose
//   answer is kept now: a newer-sent answer always replaces an older-sent one, and never the other
//   way round. No revision is compared, so a store that was removed, replaced or unreadable is
//   followed in send order. A spawn's answer is kept only when no pane settings write was out at its
//   send and none was sent before its answer (the write fence, `settingsWriteOut`; S6): a spawn read
//   that overlaps a pane write may have sampled the store before the write, and it never replaces
//   the write's acknowledged settings. The fence lifts at the write's reply or its bound. Spawn reads
//   are in no lane, so a pane read sent before a spawn's can answer after it: the ticket's number
//   keeps that older sample from replacing the newer one (S5).
// - `firstPatch`: the pane's first write stores the whole effective set (the broker knows no
//   option), so later option changes no longer apply; `differences` names the options that differ
//   from the stored values (the pane's difference note); the mode only when `claudePool` is among
//   the options given, so a release, whose filter drops it, never names it.
// - The kinds (measurement 5, `.dely/local/spikes/pane-points-20261129/RUN.md`, section 5):
//   every name `agent.offer` raised in this instance (`noteKind`), and every kind with a stored
//   default.
// - The two conditions a Claude worker needs, as the last spawn's check read them (UI round 2, fix
//   round 1, V6). A spawn's check clears them when it starts (`startWorkerCheck`) and sets them
//   again only when it finishes (`noteWorkerConditions`), and only when no later check started; a
//   check that throws or returns early leaves them not known. The sandbox's is not known when the
//   translation fell back and forced the sandbox on (`roster.ts`). Drawing only: nothing here
//   decides a spawn.
//
// Everything here lives in this module's memory: a reload starts with nothing read. Release 1
// stores and shows the defaults; nothing reads them to pick a model or an effort (owner item 307;
// Task P8, release 2).

import type { EngineInterface } from 'claude-code'

import type { KindDefaultPatch, ModelDefaultPatch, RosterSettings, SettingsPatch } from './contract.gen'
import { configuredModel } from './models'
import { readSettings } from './paneclient'

/** The bound of one settings read at a spawn, in ms. */
export const SETTINGS_READ_MS = 2_000

export type Mode = 'native' | 'pool'
export type ModelDefault = { model?: string; effort?: string }
export type EffectiveSettings = {
  mode: Mode
  claude: ModelDefault
  codex: ModelDefault
  kinds: ReadonlyMap<string, ModelDefault>
  source: 'store' | 'options' | 'unreadable'
}

type Options = Readonly<Record<string, unknown>>

/** The kept settings: the answer of the newest-sent request kept (see the header), or none. */
let last: RosterSettings | undefined
/** The settings requests sent, numbered at send (`settingsSent`). */
let sent = 0
/** The number of the request whose answer `last` is (S2(a)). */
let lastN = 0
/** The pane settings writes out now, and sent ever (the write fence, S2(b)). */
let writesOut = 0
let writesSent = 0
/** Bumped by `forgetSettingsForTests`: a fence taken before it lifts nothing after. */
let life = 0
/** The kinds `agent.offer` raised in this instance. */
const offered = new Set<string>()
/** The two worker conditions as the last spawn's check read them (undefined: not known). */
let conditions: WorkerConditions | undefined
/** The number of the last spawn's check that started (V6). */
let checks = 0

/** Unit rows only: a new instance's memory. */
export function forgetSettingsForTests(): void {
  last = undefined
  // Nothing sent before is kept after.
  lastN = sent
  writesOut = 0
  life += 1
  offered.clear()
  conditions = undefined
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined
}

function pair(m: { model?: string | null; effort?: string | null } | undefined): ModelDefault {
  const model = text(m?.model)
  const effort = text(m?.effort)
  return { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) }
}

/**
 * What the plugin's options set: the mode (`claudePool`) and the Codex default (`codexModel`,
 * `codexEffort`). The `codexModel` option passes the same check as at the create (`models.ts`
 * `configuredModel`: the floor on its raw value); one that fails is left out here, so it is never
 * shown, put in a patch or named as a difference, and the Codex default reads as unset.
 */
export function fromOptions(options: Options): Omit<EffectiveSettings, 'source'> {
  const model = configuredModel(options.codexModel)
  return {
    mode: options.claudePool === true ? 'pool' : 'native',
    claude: {},
    codex: pair({ model: model.kind === 'ok' ? model.name : undefined, effort: text(options.codexEffort) }),
    kinds: new Map(),
  }
}

/** What applies: the store once it holds a value, else the options (see the header). */
export function effective(stored: RosterSettings | undefined, options: Options): EffectiveSettings {
  const o = fromOptions(options)
  if (stored === undefined || !stored.stored) return { ...o, source: 'options' }
  if (!stored.readable) return { ...o, source: 'unreadable' }
  const mode = stored.mode === 'pool' || stored.mode === 'native' ? stored.mode : o.mode
  return {
    mode,
    claude: pair(stored.claude),
    codex: pair(stored.codex),
    kinds: new Map(stored.kinds.map((k) => [k.kind, pair(k)])),
    source: 'store',
  }
}

/** A settings request's ticket: its number in send order, its kind, and the write fence at its send (S2). */
export type Ticket = { readonly n: number; readonly kind: 'pane' | 'spawn'; readonly isFenced: boolean; readonly writes: number }

/** A settings request (a pane read or write, or a spawn's read) is sent: its ticket, for `noteSettings`. */
export function settingsSent(kind: 'pane' | 'spawn'): Ticket {
  return { n: ++sent, kind, isFenced: writesOut > 0, writes: writesSent }
}

/**
 * A pane settings write is sent: the fence stands until the returned function lifts it, at the
 * write's reply or its bound (S6). Called when the write really goes out, never before (lane fix
 * round 2, P1): a write that was never sent fences nothing.
 */
export function settingsWriteOut(): () => void {
  const at = life
  writesOut += 1
  writesSent += 1
  let isLifted = false
  return () => {
    if (isLifted || at !== life) return
    isLifted = true
    writesOut -= 1
  }
}

/**
 * Keeps a settings answer to the request with ticket `t` (see the header): only when that request
 * was sent after the one whose answer is kept, and, for a spawn's read, only when no pane settings
 * write was out at its send or sent since. Returns whether it was kept.
 */
export function noteSettings(s: RosterSettings, t: Ticket): boolean {
  if (t.n <= lastN) return false
  if (t.kind === 'spawn' && (t.isFenced || t.writes !== writesSent)) return false
  last = s
  lastN = t.n
  return true
}

/** The kept settings, or none. */
export function lastSettings(): RosterSettings | undefined {
  return last
}

/** The effective settings kept, with no request. */
export function currentSettings(options: Options): EffectiveSettings {
  return effective(last, options)
}

/** A spawn's settings, and whether its own read read the routing choice (D1, design 5.3; see the header). */
export type SpawnSettings = EffectiveSettings & { readonly isModeRead: boolean }

/**
 * Whether a store's answer names the routing choice: it holds no value, or a readable file with no
 * mode (the option's mode applies either way), or a readable mode. Saving only a model, or resetting
 * the mode, keeps the choice read (D1 fix round 1, D2-7). An unreadable file, or a mode it does not
 * know, does not.
 */
export function isModeReadIn(s: RosterSettings): boolean {
  if (!s.stored) return true
  return s.readable && (s.mode === undefined || s.mode === null || s.mode === 'pool' || s.mode === 'native')
}

/** A spawn's read of the settings, once, bounded (see the header): its own answer, else the kept settings. Never throws. */
export async function refreshSettings($: EngineInterface, options: Options): Promise<SpawnSettings> {
  try {
    const t = settingsSent('spawn')
    const r = await Promise.race([
      readSettings($, options.brokerPath).catch(() => undefined),
      $.clock.sleep(SETTINGS_READ_MS).then(
        () => undefined,
        () => undefined,
      ),
    ])
    if (r !== undefined && r.ok) {
      noteSettings(r.body, t)
      // The spawn routes by its own answer (S1), kept or not.
      return { ...effective(r.body, options), isModeRead: isModeReadIn(r.body) }
    }
  } catch {
    // The kept settings apply.
  }
  // The routing choice was not read: the kept settings apply to everything else (D1, #134).
  return { ...currentSettings(options), isModeRead: false }
}

/** Notes a kind `agent.offer` raised. */
export function noteKind(kind: unknown): void {
  if (typeof kind === 'string' && kind !== '' && kind.length <= 128) offered.add(kind)
}

/** The kinds the pane's table lists: those raised in this instance, then those with a stored default. */
export function kindNames(s: EffectiveSettings): string[] {
  const names = [...offered]
  for (const k of s.kinds.keys()) if (!names.includes(k)) names.push(k)
  return names
}

/**
 * The two conditions a Claude worker needs; `sandboxOff` undefined when the sandbox's state is not
 * known. `mode` (A5a, D1): the parent's mode when it is `bypassPermissions` or `auto` and the
 * translated mode equals it; undefined otherwise, which is not met.
 */
export type WorkerConditions = { mode: 'bypassPermissions' | 'auto' | undefined; sandboxOff: boolean | undefined }

/** A spawn's check starts (V6): the two conditions are not known until it finishes. Returns its number. */
export function startWorkerCheck(): number {
  conditions = undefined
  checks += 1
  return checks
}

/** Notes the two conditions as the check numbered `check` read them, unless a later check started. */
export function noteWorkerConditions(c: WorkerConditions, check: number): void {
  if (check === checks) conditions = c
}

/** The two worker conditions, or undefined when no finished check read them (see the header). */
export function workerConditions(): WorkerConditions | undefined {
  return conditions
}

function patchPair(p: ModelDefault): ModelDefaultPatch {
  return { ...(p.model === undefined ? {} : { model: p.model }), ...(p.effort === undefined ? {} : { effort: p.effort }) }
}

/** A patch against `revision` with nothing set. */
export function emptyPatch(revision: string): SettingsPatch {
  return { revision, reset: [] }
}

/** The first write's patch: the whole effective set, against revision 0. */
export function firstPatch(s: EffectiveSettings): SettingsPatch {
  const kinds: KindDefaultPatch[] = [...s.kinds].map(([kind, p]) => ({ kind, ...patchPair(p) }))
  return {
    revision: '0',
    mode: s.mode,
    ...(s.claude.model === undefined && s.claude.effort === undefined ? {} : { claude: patchPair(s.claude) }),
    ...(s.codex.model === undefined && s.codex.effort === undefined ? {} : { codex: patchPair(s.codex) }),
    ...(kinds.length === 0 ? {} : { kinds }),
    reset: [],
  }
}

/**
 * The options whose value differs from the stored one, by name: the pane's difference note. The
 * mode is compared only when `claudePool` is among the options given (after the release filter,
 * which drops it in a release), so the note never names an option the plugin does not show.
 */
export function differences(s: EffectiveSettings, options: Options): string[] {
  if (s.source !== 'store') return []
  const o = fromOptions(options)
  const out: string[] = []
  if (Object.hasOwn(options, 'claudePool') && o.mode !== s.mode) out.push('claudePool')
  if (o.codex.model !== undefined && o.codex.model !== s.codex.model) out.push('codexModel')
  if (o.codex.effort !== undefined && o.codex.effort !== s.codex.effort) out.push('codexEffort')
  return out
}
