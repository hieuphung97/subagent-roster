// Roster's settings as the mod uses them (pane plan, Task P5; decision 0009, "Mode and model").
//
// The broker keeps the settings in its store (`settings.rs`); the mod reads them at every spawn
// (`readForSpawn`) and resume (`refreshSettings`), called by `roster.ts`, so a change applies to the
// next agent. While
// the store holds no value (`stored: false`), the plugin's options are read (`codexModel`,
// `codexEffort`); once the pane writes, the store wins. No option names the Mode: with no stored
// Mode it is "Pool" (A6, design D1). An unusable file (`readable: false`) is never written by the
// broker: the options are used, and the pane says so.
//
// - `effective(stored, options)`: what applies, and its source: `store`, `options` or `unreadable`.
// - `readForSpawn($, options, signal)`: a new spawn's read (A6, "Mechanism" 2). It sends `GET /settings` over
//   the link the mod holds, raced against `SETTINGS_READ_MS` on `$.clock`. With no link, or when no
//   broker ran the request, it tries one start of the broker (`link.ts` `reEnsureTold`), which that
//   bound does not hold, and sends once more. `read` is its outcome (`SpawnRead`): the choice its own
//   answer names (`spawnReadOf`), `noBroker` when its own start showed that no broker runs, or
//   `unknown`, also when the hook's `signal` was aborted by the start's end. No kept answer is ever an
//   outcome (S13).
// - `refreshSettings($, options)`: a resume's one `GET /settings` through C2's `retryUnreached`
//   (`paneclient.ts` `readSettings`), raced against `SETTINGS_READ_MS` on `$.clock`. With no link it
//   starts no broker, and its `read` is never `noBroker`.
// - Both are in no lane and never wait on a pane request (the lane design, rule 5). The read's own
//   successful answer is what that spawn routes by (S1); it is also offered to `noteSettings`. With
//   no answer in the bound, or a failed one, the kept settings apply; with none, the options (S3).
//   A late answer is dropped. No send is waited for longer, and neither read throws. Its answer
//   says whether the routing choice was read (`isModeRead`; D1, design 5.3, issue #134): only the
//   spawn's own answer, when the store holds no value, holds a readable file with no mode ("Pool"
//   applies: D1 fix round 1, D2-7; A6, D1), or holds a readable mode, reads it. A read that
//   failed, timed out, found the store's file unreadable or found a mode it does not know does not,
//   whatever is kept: the spawn hook then refuses a call it would hand to native (`roster.ts`
//   `nativeVerdict`). Only a call positively known to be native runs natively ("Không chắc thì
//   chặn").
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
//   option), so later option changes no longer apply; the Mode only at a press on the Mode, so the
//   mod never writes a Mode that the person did not press (A6, S10). `differences` names the options
//   that differ from the stored values (the pane's difference note).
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

import type { BrokerLink } from './broker'
import type { KindDefaultPatch, ModelDefaultPatch, RosterSettings, SettingsPatch } from './contract.gen'
import { configuredModel } from './models'
import { currentLink, reEnsureTold } from './link'
import { readSettings, sendSettingsRead, type SettingsSend } from './paneclient'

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
 * What applies with no store: the Mode "Pool" (A6, design D1; no option names it) and the Codex
 * default the plugin's options set (`codexModel`, `codexEffort`). The `codexModel` option passes the same check as at the create (`models.ts`
 * `configuredModel`: the floor on its raw value); one that fails is left out here, so it is never
 * shown, put in a patch or named as a difference, and the Codex default reads as unset.
 */
export function fromOptions(options: Options): Omit<EffectiveSettings, 'source'> {
  const model = configuredModel(options.codexModel)
  return {
    mode: 'pool',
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

/** What the Claude pool's file lists: no Claude entry, one or more, or it cannot be used (A6, D2's R1 and R3). */
export type ClaudeEntries = 'none' | 'some' | 'unusable'

/** What a spawn's own read came to (A6, D2): the choice it read, certain that no broker answers, or not known. */
export type SpawnRead =
  | { readonly kind: 'native' }
  | { readonly kind: 'pool'; readonly claude: ClaudeEntries }
  | { readonly kind: 'noBroker' }
  | { readonly kind: 'unknown' }

/** A spawn's settings, whether its own read read the routing choice (D1, design 5.3; see the header), and its outcome. */
export type SpawnSettings = EffectiveSettings & { readonly isModeRead: boolean; readonly read: SpawnRead }

/**
 * Whether a store's answer names the routing choice: it holds no value, or a readable file with no
 * mode ("Pool" applies either way), or a readable mode. Saving only a model, or resetting
 * the mode, keeps the choice read (D1 fix round 1, D2-7). An unreadable file, or a mode it does not
 * know, does not.
 */
export function isModeReadIn(s: RosterSettings): boolean {
  if (!s.stored) return true
  return s.readable && (s.mode === undefined || s.mode === null || s.mode === 'pool' || s.mode === 'native')
}

/**
 * The outcome an answer names. A reply that says nothing of the Claude pool, or a word this mod does
 * not know, counts as one with an entry listed (S4): the side that never spends the session's account
 * by mistake.
 */
export function spawnReadOf(body: RosterSettings, options: Options): SpawnRead {
  if (!isModeReadIn(body)) return { kind: 'unknown' }
  if (effective(body, options).mode === 'native') return { kind: 'native' }
  const listed = body.claudeEntries
  return { kind: 'pool', claude: listed === 'none' || listed === 'unusable' ? listed : 'some' }
}

/** One send of a spawn's read over `link`, inside the bound, with its ticket. A later reply is dropped. */
async function sendInBound($: EngineInterface, link: BrokerLink): Promise<{ sent: SettingsSend; ticket: Ticket }> {
  const ticket = settingsSent('spawn')
  const late: SettingsSend = { kind: 'failed' }
  const sent = await Promise.race([
    sendSettingsRead($, link),
    $.clock.sleep(SETTINGS_READ_MS).then(
      () => late,
      () => late,
    ),
  ])
  return { sent, ticket }
}

/**
 * A new spawn's read of the settings (see the header): its own answer's outcome, else the kept settings
 * with `noBroker` or `unknown`. `signal`: the hook's own. Aborted once the start ended, the engine left
 * the hook and may have cut the start with it, so the start's failure shows nothing, whatever name its
 * rejection carries (T5-5). Never throws.
 */
export async function readForSpawn($: EngineInterface, options: Options, signal?: AbortSignal): Promise<SpawnSettings> {
  let kind: 'noBroker' | 'unknown' = 'unknown'
  try {
    const link = currentLink()
    let r = link === undefined ? undefined : await sendInBound($, link)
    if (r === undefined || r.sent.kind === 'unreached') {
      // The start keeps its own bounds: it is not raced.
      const again = await reEnsureTold($, options.brokerPath)
      if (again.noBroker && signal?.aborted !== true) kind = 'noBroker'
      r = again.link === undefined ? undefined : await sendInBound($, again.link)
    }
    if (r?.sent.kind === 'ok') {
      const { body } = r.sent
      const settings = effective(body, options)
      noteSettings(body, r.ticket)
      const read = spawnReadOf(body, options)
      if (read.kind !== 'unknown') return { ...settings, isModeRead: true, read }
    }
  } catch {
    // Not known: the kept settings apply to everything but the route.
  }
  return { ...currentSettings(options), isModeRead: false, read: { kind } }
}

/** A resume's read of the settings, once, bounded (see the header): its own answer, else the kept settings. Never throws. */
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
      return { ...effective(r.body, options), isModeRead: isModeReadIn(r.body), read: spawnReadOf(r.body, options) }
    }
  } catch {
    // The kept settings apply.
  }
  // The routing choice was not read: the kept settings apply to everything else (D1, #134).
  return { ...currentSettings(options), isModeRead: false, read: { kind: 'unknown' } }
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

/** The first write's patch, against revision 0: the whole effective set, its Mode only when `withMode` (A6, S10). */
export function firstPatch(s: EffectiveSettings, withMode: boolean): SettingsPatch {
  const kinds: KindDefaultPatch[] = [...s.kinds].map(([kind, p]) => ({ kind, ...patchPair(p) }))
  return {
    revision: '0',
    ...(withMode ? { mode: s.mode } : {}),
    ...(s.claude.model === undefined && s.claude.effort === undefined ? {} : { claude: patchPair(s.claude) }),
    ...(s.codex.model === undefined && s.codex.effort === undefined ? {} : { codex: patchPair(s.codex) }),
    ...(kinds.length === 0 ? {} : { kinds }),
    reset: [],
  }
}

/** The options whose value differs from the stored one, by name: the pane's difference note. No option names the Mode. */
export function differences(s: EffectiveSettings, options: Options): string[] {
  if (s.source !== 'store') return []
  const o = fromOptions(options)
  const out: string[] = []
  if (o.codex.model !== undefined && o.codex.model !== s.codex.model) out.push('codexModel')
  if (o.codex.effort !== undefined && o.codex.effort !== s.codex.effort) out.push('codexEffort')
  return out
}
