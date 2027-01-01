// The Subagent Roster pane (pane plan, Task P3; decision 0009, "The pane"; the UI round, owner items
// 335 to 338). Line 1 is the title; line 2 the four sections, `Overview`, `Accounts`, `Agents` and
// `Settings`, as tabs; then the chosen section. Every style comes from `panestyle.tsx`: this file
// and the sections set no colour, weight, size, border, layout, indent, mark or background
// themselves; they only choose the helper (a group, a link, the way back).
//
// - Overview: label and value rows, one label width: "Mode" (the same words Settings uses,
//   `modeWord`), "Claude" and "ChatGPT" ("N of M accounts ready"), "Agents" ("n running · m done",
//   the mod's records), "Next reset" ("HH:MM · N account(s)", "none", or "none known"; design 2,
//   O1), "Version" (C3's `readMarker`: `0.N.0 (source <7 hex>)`, else `development build`). On the
//   terminal (design 2, O2 to O4) Mode, Claude, ChatGPT and Agents are pressable rows ending in a
//   grey " ›" whose press is their tab's own (`choose`), Version is last, grey, after a blank line,
//   and its press opens Details; the hint is the last line. On Desktop the six rows are one group
//   and "Details ›" is under it. Details is closed at first; it shows the gate's lines, the Codex
//   status words, the facts the status line no longer says while all is well (design 2, P1), the
//   capability list, the broker's state, "Check broker", "Try a version" and its verdicts, with the
//   way back "← Overview" first on both surfaces (owner item 341; on the terminal, owner item 349,
//   D1: as an open account's "← Accounts", then a blank line, and the hint last). The frame draws
//   one blank line under the tab line (terminal).
// - Accounts: `paneaccounts.tsx`. Agents: `paneagents.tsx`. Settings: `panesettings.tsx`. Each
//   section's branch below is one call into its own file.
//
// When it reads (Safety 4): at the first draw after an open (`/roster`, or a surface that draws the
// pane with nothing read yet), when a section is chosen (owner item 337: there is no Refresh), and
// every 2 s while a sign-in waits (`panesignin.tsx`); never on any other timer. A read is the plain
// accounts view, the session's agents, the settings and the Codex models (`readAll`); then the
// accounts view with `refresh=limits`, drawn when it comes. The plain view is drawn first. A
// section choice sends `refresh=limits` only when the last one this mod instance sent is at least
// `LIMITS_EVERY_MS` old (decision 0009: every enabled account's usage is read "at most once a
// minute"), so a run of choices cannot read the limits more often. When the clock cannot be read, a
// choice sends none (the safety review's F3); an open still sends it, marked untimed, and the first
// choice whose clock read succeeds starts the minute there and sends none (the re-review's N3).
//
// The lanes (owner item 345; `panelane.ts`): the accounts view and the settings each have ONE
// request out at a time, bounded by `LANE_MS` on the mod's clock. The accounts lane carries the
// plain read, the limits read, every account write and the return switch; the settings lane the
// pane's `GET /settings` and every pane `POST /settings`. The accounts lane's read is one job: the
// plain read, the clock and `keepNames`, then the limits read when due; the lane is busy until the
// job's last request answers or passes its bound; its clock read has the same bound. The session's
// agents and the Codex models are in no lane: only the newest round's answer is drawn (`epoch`),
// each when it comes, and nothing waits for them (an open, a section choice, a sign-in's end). A
// sign-in's end reads the accounts lane alone.
//
// Which read wins: none crosses another of its lane, so each reply that is not late is drawn whole
// when it comes; nothing is merged and nothing is compared. A read asked while its lane is busy (an
// open, a section choice, a sign-in's end) waits as the lane's one waiting read, sent when the lane
// is free; a second ask joins it. A failed limits read is not drawn: the plain view stays. A read
// past its bound is drawn as a failed read, "The broker could not answer.". A late reply is dropped.
//
// A write's answer: a press that sends, while its lane is busy, sends nothing and changes nothing
// (no note, no confirmation, nothing drawn, no redraw; the press tells its caller it was ignored).
// So does a press with no current successful view of its lane: a settings write needs the settings
// read drawn now to have succeeded, the return switch and the account writes the accounts view. An
// account write or the return switch, pressed on a draw whose accounts view is no longer the one
// installed, sends nothing and asks a redraw (lane fix round 2, P2). A press whose write did not go
// out (its deadline could not be armed, P3; no broker link, UI fix round 2, L1) tells its caller so,
// and is drawn once (L2). A write's ticket and the write fence are taken only when the write goes
// out (P1). A write's answer is drawn whole when it comes, at once (an account write's names are
// kept on their own, after a bounded clock read); no read follows a success, but one of a Turn on of
// the default Claude login's entry (A3b, below), and a read that
// waited behind it is sent after it and drawn after it. A write
// that passes its bound, or fails with no contract code and may have reached the broker, is
// uncertain: its line is drawn ("The broker could not answer." at the bound) and the lane reads
// once; presses send nothing until that read answers, and a failed read takes the controls away. A
// write that fails with a contract code was not done: its line is drawn and nothing is read. A
// write's late success is not drawn; it asks one read of its lane. After a success of a Turn on of
// the default Claude login's entry, in time or late, the accounts lane's read is ONE `refresh=limits`
// with no plain read before it (A3b, design 6.3: the refresh reads the login), so no failed plain
// read takes it away and it waits for no section choice's minute. What is drawn stays until it
// answers. It serves every read that waited with it; when it fails, their plain read is sent after
// it. Every settings answer the pane
// draws, a read's or a write's, goes to `rostersettings.ts`'s `noteSettings` with its ticket: the
// settings a spawn falls back to. A settings press writes against the settings its control was
// drawn from (captured at the draw), never what is kept at press time.
//
// The Remove confirmation (the safety review's F1) is dropped when the person leaves Accounts and
// when the pane opens again; it stays across a re-read that keeps the account's key. The confirm
// press acts on the newest view's account of that vendor and key, and only while the confirmation
// for that key is live; otherwise it sends nothing.
//
// Where the replies live: in this module's memory (`view`), for this mod instance only, never in
// `$.state` or `$.store`. A reload starts with nothing read. The plan allows either this or a
// component's state. The names of the accounts view read here are also kept for a toast's line
// (`keepNames`), only while that reply is the one drawn after its clock read (`keepNamesOf`), so an
// older reply never replaces a newer one's names. `/roster` (`register.tsx`) reads the count it names from here (`rosterLine`) and
// makes no broker call of its own.
//
// The pane is drawn with `Box`, `Text`, `Button` and `Input` only. The account's key is never drawn.
// The pane sends it back in a press's body only: the account presses (Task P4) go through
// `writeAccount`, one write call per press, and the answer, the accounts view after the write,
// replaces the one drawn. A failed write draws `paneclient.ts`'s line, never the broker's `error`.
// The settings presses (Task P5) go through `pressSettings` the same way; the settings this pane
// reads or writes are the ones a spawn falls back to (`rostersettings.ts`), and the Overview's mode
// is the effective one.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Register } from 'claude-code'

import type { RosterBroker, RosterGate } from '../types/index.d.ts'
import { keepNames } from './accountline'
import { agents } from './agent'
import { capabilityMatrix, coreSwapFailedNow, isCoreSwapOnNow, matrixLine, parityNow, refreshCodex, safetyStanding, stateOf, type CapabilityState } from './capability'
import { codexFeatureLines, codexMatrix, codexRowStates, codexStatusWords } from './codex'
import type { AccountView, AccountsView, CodexModelsView, RosterSettings, SessionAgentsView, SettingsPatch } from './contract.gen'
import { describeVerdict, evaluate, verdictColor } from './gate'
import { currentLink, runEnsure } from './link'
import { tryVersionField } from './register'
import { readMarker } from './pair'
import { accountId, accountsSection, hhmm, isClaudeSystem, pressOf, resetAt, type AccountWrite, type PaneUi, type PressKind } from './paneaccounts'
import { agentsSection, isDoneRow, type NativeAgent } from './paneagents'
import { clearAccount, failedLine, msOf, NO_BROKER_LINE, orderAccounts, readAccounts, readCodexModels, readSessionAgents, readSettings, removeAccount, setReturn, SIGNIN_ENDED_LINE, switchAccount, writeSettings, type PaneRead } from './paneclient'
import { paneContextOf, setPaneContext } from './paneidentity'
import { bounded, makeLane, type After, type Lane, type Outcome } from './panelane'
import { recentMoves } from './panemoves'
import { closeSetting, modeWord, settingsSection, settingsWriteOf, type SettingsPress } from './panesettings'
import { joinFields, labelColumn, paneStyle, type PaneStyle, type Tone } from './panestyle'
import { isPoolMode } from './poolmode'
import { currentSettings, effective, lastSettings, noteSettings, settingsSent, settingsWriteOut, type Ticket } from './rostersettings'
import { isRosterWorker, workerMark } from './worker'

type Options = Parameters<Register>[1]

/** The pane's id. */
export const PANE = 'roster'

/** The sections, in the order the buttons draw them. */
export const SECTIONS = ['Overview', 'Accounts', 'Agents', 'Settings'] as const
export type Section = (typeof SECTIONS)[number]

// State references are literals: the engine's scan reads them from the source, in the file that
// reads them. `register.tsx` and `link.ts` write them under the same keys.
const gate = atom({ plugin: 'subagent-roster', key: 'gate' } as const, null)
const broker = atom({ plugin: 'subagent-roster', key: 'broker' } as const, { state: 'idle' } as const)
const trial = atom({ plugin: 'subagent-roster', key: 'trial' } as const, '')

/** What the pane read, in this module's memory (never `$.state`). */
type View = {
  section: Section
  isDetailsOpen: boolean
  isRead: boolean
  accounts?: PaneRead<AccountsView>
  session?: PaneRead<SessionAgentsView>
  settings?: PaneRead<RosterSettings>
  models?: PaneRead<CodexModelsView>
  /** The open account's `accountId`, in memory only: one at a time (the UI round, part 2). */
  open: Set<string>
  /** The account whose Remove asks once more (its `accountId`, in memory only), if any. */
  confirm?: string
  /** The last press's note: "Turn it off first.", or a failed write's line. */
  note?: string
  /** The last settings press's note: a failed write's line. */
  settingsNote?: string
  /** Bumped at each read round, so an older round's session or models answer is dropped (A12). */
  epoch: number
  /** When this mod instance last sent `refresh=limits` (the clock's ms), if it has. */
  limitsAtMs?: number
  /** The last `refresh=limits` went out while the clock could not be read (the re-review's N3). */
  isLimitsUntimed: boolean
  /** An open (not a section choice) asked the accounts read that runs next: it sends the limits read. */
  isOpenAsked: boolean
  /** A Turn on of the default Claude login's entry succeeded: the accounts read that runs next is its `refresh=limits` alone (A3b). */
  isLoginAsked: boolean
  /** Another ask (an open, a section choice, a sign-in's end, a write's read) waits on the accounts read that runs next. */
  isReadAsked: boolean
  /** Bumped by `resetPaneForTests`: a reply to a request sent before it is drawn nowhere (P5). */
  life: number
}

const view: View = {
  section: 'Overview',
  isDetailsOpen: false,
  isRead: false,
  open: new Set(),
  epoch: 0,
  isLimitsUntimed: false,
  isOpenAsked: false,
  isLoginAsked: false,
  isReadAsked: false,
  life: 0,
}

/** Each lane's read job, over the newest caller's engine and options (set by `useEngine`). */
let accountsRead: (() => Promise<void>) | undefined
let settingsRead: (() => Promise<void>) | undefined

/** The accounts lane (owner item 345, rule 1): the plain and limits reads, every account write, the return switch. */
const accountsLane: Lane = makeLane(() => accountsRead?.() ?? Promise.resolve())

/** The settings lane (rule 2): the pane's `GET /settings` and every pane `POST /settings`. */
const settingsLane: Lane = makeLane(() => settingsRead?.() ?? Promise.resolve())

/** Asks `lane`'s read; the accounts lane's job then knows that a read besides the login's was asked. */
function askRead(lane: Lane): Promise<void> {
  if (lane === accountsLane) view.isReadAsked = true
  return lane.ask()
}

/** The lanes' read jobs read through the newest caller's engine and options. */
function useEngine($: EngineInterface, options: Options): void {
  accountsRead = () => readAccountsJob($, options)
  settingsRead = () => readSettingsJob($, options)
}

/** The mod's clock's timer, for a lane's bound. */
function afterOf($: EngineInterface): After {
  return (ms, fn) => $.clock.after(ms, fn)
}

/** The least time between a section choice's `refresh=limits` and the last one sent: one minute (decision 0009). */
export const LIMITS_EVERY_MS = 60_000

/** Unit rows only: a new instance's pane memory. */
export function resetPaneForTests(): void {
  view.section = 'Overview'
  view.isDetailsOpen = false
  view.isRead = false
  view.limitsAtMs = undefined
  view.isLimitsUntimed = false
  view.isOpenAsked = view.isLoginAsked = view.isReadAsked = false
  // Nothing sent before is drawn after (P5): every request out is dropped, every waiter resolved.
  view.life += 1
  accountsLane.reset()
  settingsLane.reset()
  view.accounts = view.session = view.settings = view.models = undefined
  view.open = new Set()
  view.confirm = view.note = view.settingsNote = undefined
  view.epoch += 1
  accountsRead = settingsRead = undefined
}

/** The next draw reads the broker again (an open). */
export function markPaneOpened(): void {
  view.isRead = false
  view.isDetailsOpen = false
  // An open disarms Remove (the safety review's F1).
  view.confirm = undefined
}

/** The broker's state in words. */
export function brokerLine(b: RosterBroker): string {
  switch (b.state) {
    case 'idle':
      return 'Broker: not started'
    case 'starting':
      return `Broker: starting ${b.path}`
    case 'ready':
      return `Broker: ready, build ${b.buildId} (${b.registered}) on ${b.socket}`
    case 'failed':
      return `Broker: failed: ${b.reason}`
  }
}

/** How the pane draws a capability's state: `assumed` as `unverified`, a warning. */
function stateTone(s: CapabilityState): Tone {
  return s === 'failed' ? 'error' : s === 'unverified' || s === 'assumed' ? 'attention' : 'ok'
}

/** Redraws the pane; a surface that cannot is left as it is. */
function redraw($: EngineInterface): void {
  try {
    $.ui.invalidate('ui.render')
  } catch {
    // Nothing to redraw.
  }
}

/**
 * Reads the Codex state again after a read that can start or check a Codex, and redraws Details (D2,
 * review WB3). Never throws.
 */
async function redrawCodex($: EngineInterface): Promise<void> {
  await refreshCodex($)
  redraw($)
}

/**
 * Reads the broker (an open or a section choice): asks the accounts lane's read and the settings
 * lane's (A3), and sends the session's and the models' reads at once (A12). Resolves when the two
 * lanes' reads are drawn, each bounded; the limits read is drawn when it comes. The session's and
 * the models' reads are in no lane and have no bound of the pane's: nothing waits for them. Each is
 * drawn when it comes, while its round is the newest (`epoch`), by a redraw of its own (lane fix
 * round 1, F2). A section choice (`isChoice`) asks a read that sends `refresh=limits` only when the
 * last one sent is `LIMITS_EVERY_MS` old. Never throws.
 */
async function readAll($: EngineInterface, options: Options, isChoice = false): Promise<void> {
  const epoch = ++view.epoch
  const life = view.life
  view.isRead = true
  useEngine($, options)
  if (!isChoice) view.isOpenAsked = true
  const configured = options.brokerPath
  const isRound = () => epoch === view.epoch && life === view.life
  void readSessionAgents($, configured)
    .catch(() => DOWN)
    .then((r) => {
      if (!isRound()) return
      view.session = r
      redraw($)
    })
  void readCodexModels($, configured)
    .catch(() => DOWN)
    .then((r) => {
      if (!isRound()) return
      view.models = r
      redraw($)
      return redrawCodex($)
    })
  await Promise.all([askRead(accountsLane), askRead(settingsLane)])
}

/**
 * A sign-in's `done` reads the list again (owner item 327; lane fix round 1, F1): the accounts
 * lane's read alone, asked as an open asks it (it sends the limits read), then a redraw. Bounded:
 * nothing of the session's or the models' reads is waited for. Never throws.
 */
async function signinReread($: EngineInterface, options: Options): Promise<void> {
  useEngine($, options)
  view.isOpenAsked = true
  await askRead(accountsLane)
  redraw($)
}

/**
 * The mod's clock read, bounded by `LANE_MS` (F2): undefined when it fails, passes its bound, or its
 * bound cannot be armed (then it is not read). Never throws.
 */
async function clockNow($: EngineInterface): Promise<number | undefined> {
  const o = await bounded(afterOf($), () => $.clock.now())
  return o.kind === 'reply' ? o.reply : undefined
}

/**
 * Keeps the names of the accounts reply `r` for a toast and the event log (`keepNames`), only while
 * `r` is the accounts view drawn (M4): an older reply, whose clock read answered after a newer reply
 * was drawn, keeps nothing. The caller checked its life after its last await.
 */
function keepNamesOf(r: PaneRead<AccountsView>, now: number | undefined): void {
  if (r.ok && view.accounts === r) keepNames(r.body, now ?? 0)
}

/**
 * The accounts lane's read (rule 6), one job: the plain read, drawn whole when it comes (A4); the
 * clock and `keepNames`; then, when due, `refresh=limits`, not awaited by the caller, drawn whole
 * when it comes. A failed limits read, or one past its bound, is not drawn: the plain view stays.
 * After a Turn on of the default Claude login's entry the job is that limits read alone; when it
 * fails and another read was asked with it, the plain read is asked after it (A3b).
 * A late reply is dropped (A9). Never throws.
 */
async function readAccountsJob($: EngineInterface, options: Options): Promise<void> {
  const life = view.life
  const isChoice = !view.isOpenAsked
  const { isLoginAsked, isReadAsked } = view
  view.isOpenAsked = view.isLoginAsked = view.isReadAsked = false
  if (isLoginAsked) {
    const at = await clockNow($)
    if (life !== view.life) return
    void sendLimits($, options, at).then((isDrawn) => {
      if (!isDrawn && isReadAsked && life === view.life) void askRead(accountsLane).then(() => redraw($))
    })
    return
  }
  const configured = options.brokerPath
  const plain = await accountsLane.send(afterOf($), () => readAccounts($, configured).catch(() => DOWN), () => undefined)
  if (life !== view.life) return
  const accounts = replyOf(plain)
  view.accounts = accounts
  // The clock read is bounded; at its bound it is not known, as when it fails (F2).
  const now = await clockNow($)
  if (life !== view.life) return
  // The names a toast and the event log draw (`accountline.ts`), kept from this read.
  keepNamesOf(accounts, now)
  // A choice whose time cannot be read sends no limits read (the safety review's F3); an open sends
  // it, untimed. The first choice whose time is read after an untimed one starts the minute there,
  // and sends none (the re-review's N3).
  const isLimitsDue = !isChoice || (now !== undefined && !view.isLimitsUntimed && (view.limitsAtMs === undefined || now - view.limitsAtMs >= LIMITS_EVERY_MS))
  if (isChoice && now !== undefined && view.isLimitsUntimed) {
    view.limitsAtMs = now
    view.isLimitsUntimed = false
  }
  if (!accounts.ok || !isLimitsDue) return
  // Sent inside the job: the lane stays busy until it answers or passes its bound (rule 6).
  void sendLimits($, options, now)
}

/**
 * Sends `refresh=limits` on the accounts lane, inside its read job, and draws its reply whole when it
 * comes; whether it was drawn. A failed one, or one past its bound, is not drawn. The minute is
 * marked with `now` only when it goes out (lane fix round 2, P1's class): not with no broker link,
 * which the client answers before any transport call (UI fix round 2, L1's class). Never throws.
 */
async function sendLimits($: EngineInterface, options: Options, now: number | undefined): Promise<boolean> {
  const life = view.life
  const fresh = await accountsLane.send(
    afterOf($),
    () => {
      if (currentLink() === undefined) return Promise.resolve({ ok: false as const, line: NO_BROKER_LINE })
      view.limitsAtMs = now
      view.isLimitsUntimed = now === undefined
      return readAccounts($, options.brokerPath, true).catch(() => DOWN)
    },
    () => undefined,
  )
  if (life !== view.life || fresh.kind === 'bound' || !fresh.reply.ok) return false
  view.accounts = fresh.reply
  keepNamesOf(fresh.reply, now)
  redraw($)
  void redrawCodex($)
  return true
}

/**
 * The settings lane's read: `GET /settings`, drawn whole when it comes (A4) and offered to
 * `noteSettings` with its ticket (S2). A late reply is dropped (A9). Never throws.
 */
async function readSettingsJob($: EngineInterface, options: Options): Promise<void> {
  const life = view.life
  // The ticket is taken when the read goes out, never before (lane fix round 2, P1's class).
  let ticket: Ticket | undefined
  const outcome = await settingsLane.send(
    afterOf($),
    () => {
      ticket = settingsSent('pane')
      return readSettings($, options.brokerPath).catch(() => DOWN)
    },
    () => undefined,
  )
  if (life !== view.life) return
  const r = replyOf(outcome)
  if (r.ok && ticket !== undefined) noteSettings(r.body, ticket)
  view.settings = r
}

/** A lane request's outcome as a pane read: its bound is "The broker could not answer." (A7, A10). */
function replyOf<T>(o: Outcome<PaneRead<T>>): PaneRead<T> {
  return o.kind === 'reply' ? o.reply : { ok: false, line: failedLine(undefined) }
}

/**
 * Whether a write's failure leaves it uncertain (A6): no contract code, no older-broker mark, and a
 * request that may have reached the broker. "The broker is not running yet." sent nothing, and
 * "That sign-in has ended." is a coded 404.
 */
function isUncertain(r: PaneRead<unknown>): boolean {
  return !r.ok && r.code === undefined && r.isOlder !== true && r.line !== NO_BROKER_LINE && r.line !== SIGNIN_ENDED_LINE
}

/**
 * A write's outcome as a pane read (A6 to A8). At its bound, or when uncertain, the lane's read is
 * asked at once, while the write still holds the lane: it is the one waiting read, and it is drawn
 * when it comes. A coded failure asks nothing.
 */
function written<T>($: EngineInterface, lane: Lane, o: Outcome<PaneRead<T>>): PaneRead<T> {
  const r = replyOf(o)
  if (o.kind === 'bound' || isUncertain(r)) void askRead(lane).then(() => redraw($))
  return r
}

/** A write's late reply (A9): never drawn or kept; a success asks one read of its lane. */
function lateWrite($: EngineInterface, lane: Lane): (r: PaneRead<unknown>) => void {
  return (r) => {
    if (r.ok) void askRead(lane).then(() => redraw($))
  }
}

/**
 * The names of an acknowledged account write's reply `r` (`keepNames`), kept on their own after the
 * reply is drawn (lane fix round 2, P2): the clock read is bounded (`clockNow`), and the names are
 * kept only while the pane's life is still `life` and `r` is still the accounts view drawn
 * (`keepNamesOf`). Nothing waits for it.
 */
function keepNamesLater($: EngineInterface, r: PaneRead<AccountsView>, life: number): void {
  void clockNow($).then((now) => {
    if (life === view.life) keepNamesOf(r, now)
  })
}

/**
 * Sends one write on `lane` (the caller checked it free) and hands its outcome to `then`, which
 * draws it. Undefined when the write did not go out, and `request` never ran: its deadline could
 * not be armed (M2), and `then` has the bound (lane fix round 2, P3); or, its deadline armed, there
 * is no broker link, and `then` has "The broker is not running yet.", the client's own answer then
 * (UI fix round 2, L1): so a write that cannot go out takes no ticket and no fence (`request` takes
 * them). In both cases the pane is drawn once when `then` has installed it, unless the pane was
 * reset meanwhile (UI fix round 2, L2): a disarmed Remove question is not left on screen while the
 * recovery read is out. Else the promise of `then`. A late reply goes to `onLate` alone. Never throws.
 */
function dispatch<T>($: EngineInterface, lane: Lane, request: () => Promise<PaneRead<T>>, then: (o: Outcome<PaneRead<T>>) => void, onLate: (r: PaneRead<T>) => void = lateWrite($, lane)): Promise<void> | undefined {
  const life = view.life
  let isSent = false
  const done = lane
    .send(
      afterOf($),
      () => {
        // No link: the client would answer so before any transport call (L1).
        if (currentLink() === undefined) return Promise.resolve({ ok: false as const, line: NO_BROKER_LINE })
        isSent = true
        return request()
      },
      onLate,
    )
    .then(then)
  if (isSent) return done
  void done.then(() => {
    if (life === view.life) redraw($)
  })
  return undefined
}

/** Closes each open account, and the Remove confirm, whose account `accounts` no longer lists (D3 fix C). */
function forgetGone(accounts: AccountsView): void {
  const ids = new Set(accounts.accounts.map(accountId))
  for (const id of [...view.open]) if (!ids.has(id)) view.open.delete(id)
  if (view.confirm !== undefined && !ids.has(view.confirm)) view.confirm = undefined
}

/** Sends one account write (Task P4) through its call in `paneclient.ts`. */
function writeAccount($: EngineInterface, configured: unknown, w: AccountWrite): Promise<PaneRead<AccountsView>> {
  switch (w.call) {
    case 'order':
      return orderAccounts($, configured, w.vendor, w.labels)
    case 'switch':
      return switchAccount($, configured, w.label, w.enabled)
    case 'remove':
      return removeAccount($, configured, w.label)
    case 'clear':
      return clearAccount($, configured, w.label)
  }
}

/**
 * One press on an account: at most one write; its answer is the view drawn next. Undefined when the
 * press is ignored: it sent nothing and changed nothing, so nothing is drawn again (A2; lane fix
 * round 1, F3). That is a press with no successful accounts view drawn now (after a failed read,
 * F4), a stale confirm, and a press that sends while the accounts lane is busy. A press that sends,
 * built at a draw whose accounts view (`drawnView`) is no longer the one installed, sends nothing
 * and asks a redraw (A11 for the accounts; lane fix round 2, P2): its order or its account may have
 * moved. Undefined too when its write did not go out (its deadline could not be armed; P3). Else the
 * promise of what it did, settled when its answer is drawn. Never throws.
 */
function pressAccount($: EngineInterface, options: Options, drawnView: PaneRead<AccountsView> | undefined, drawn: AccountView, kind: PressKind): Promise<void> | undefined {
  const accounts = view.accounts?.ok ? view.accounts.body : undefined
  if (accounts === undefined) return undefined
  // The confirm press (the safety review's F1): the newest view's account of that vendor and key,
  // and only while its confirmation is live; else nothing is sent.
  const newest = kind === 'confirm' ? accounts.accounts.find((x) => accountId(x) === accountId(drawn)) : drawn
  if (newest === undefined || (kind === 'confirm' && view.confirm !== accountId(newest))) return undefined
  const a = newest
  const out = pressOf(accounts, a, kind)
  if ('note' in out) {
    view.note = out.note
    return Promise.resolve()
  }
  if ('confirm' in out) {
    view.confirm = out.confirm
    view.note = undefined
    return Promise.resolve()
  }
  // A press that sends, while the lane has a request out, sends nothing and changes nothing (A2).
  if (accountsLane.isBusy()) return undefined
  // A write is sent only from the view its control was drawn for (P2).
  if (view.accounts !== drawnView) {
    redraw($)
    return undefined
  }
  view.confirm = undefined
  return sendAccountWrite($, options, out.write)
}

/** Whether `write`, answered by `r`, turned the default Claude login's entry on (A3b, design 6.3). */
function isLoginTurnedOn(write: AccountWrite, r: PaneRead<AccountsView>): boolean {
  return r.ok && write.call === 'switch' && write.enabled && r.body.accounts.some((a) => a.label === write.label && isClaudeSystem(a))
}

/** Asks the `refresh=limits` that reads the default Claude login after its entry was turned on; it draws itself (`readAccountsJob`). */
function askLogin(): void {
  view.isLoginAsked = true
  void accountsLane.ask()
}

/**
 * An account write's send (`pressAccount`, the lane checked free): its answer drawn whole when it
 * comes, at once; its names kept on their own (P2). A success of a Turn on of the default Claude
 * login's entry, in time or late, asks the login's read (`askLogin`; A3b). Undefined when the write
 * did not go out (`dispatch`). Never throws.
 */
function sendAccountWrite($: EngineInterface, options: Options, write: AccountWrite): Promise<void> | undefined {
  useEngine($, options)
  const life = view.life
  const late = lateWrite($, accountsLane)
  return dispatch(
    $,
    accountsLane,
    () => writeAccount($, options.brokerPath, write).catch(() => DOWN),
    (outcome) => {
      if (life !== view.life) return
      // The answer is drawn whole when it comes (A5).
      const r = written($, accountsLane, outcome)
      if (!r.ok) {
        view.note = r.line
        return
      }
      view.note = undefined
      view.accounts = r
      keepNamesLater($, r, life)
      // Sent once this write has left the lane.
      if (isLoginTurnedOn(write, r)) askLogin()
    },
    (r) => (isLoginTurnedOn(write, r) ? askLogin() : late(r)),
  )
}

/** A write's failed call: `paneclient.ts`'s line for a broker that cannot be reached. */
const DOWN = { ok: false as const, line: 'The broker could not be reached.' }

/**
 * One settings press (Task P5): at most one write, `POST /settings` or the return switch's route.
 * It writes against `drawn`, the settings its control was drawn from, and `accounts`, the accounts
 * view drawn with it (A11): nothing is read at press time. Undefined when the press is ignored: it
 * sent nothing and changed nothing, so nothing is drawn again (A2; lane fix round 1, F3, X1). That
 * is a press that writes nothing, a press while its lane is busy, and a press with no current
 * successful view of its lane (F4): a settings write needs the settings read now drawn to have
 * succeeded, the return switch the accounts view, so a control drawn before a failed read (after an
 * uncertain write) sends nothing. Else the promise of the write, settled when its answer is drawn.
 * Never throws.
 */
function pressSettings($: EngineInterface, options: Options, p: SettingsPress, drawn: RosterSettings | undefined, drawnAccounts: PaneRead<AccountsView> | undefined): Promise<void> | undefined {
  const accounts = drawnAccounts?.ok ? drawnAccounts.body : undefined
  const w = settingsWriteOf(drawn, effective(drawn, options), accounts, p)
  if (w === undefined) return undefined
  if (w.call === 'return') {
    // The return switch is the accounts lane's (rule 1): busy, or with no successful accounts view
    // drawn now, it sends nothing and changes nothing (A2, F4).
    if (accountsLane.isBusy() || view.accounts?.ok !== true) return undefined
    // Drawn with an accounts view no longer installed: nothing is sent, and the pane is drawn again (P2).
    if (view.accounts !== drawnAccounts) {
      redraw($)
      return undefined
    }
    return sendReturn($, options, w.on)
  }
  // The settings lane's: busy, or with no successful settings read drawn now, it sends nothing and
  // changes nothing (A2, F4).
  if (settingsLane.isBusy() || view.settings?.ok !== true) return undefined
  return sendSettings($, options, w.patch)
}

/**
 * The return switch's send (`pressSettings`, the lane checked free): its answer drawn whole when it
 * comes, at once; its names kept on their own (P2). Undefined when it did not go out (`dispatch`).
 * Never throws.
 */
function sendReturn($: EngineInterface, options: Options, on: boolean): Promise<void> | undefined {
  useEngine($, options)
  const life = view.life
  return dispatch(
    $,
    accountsLane,
    () => setReturn($, options.brokerPath, on).catch(() => DOWN),
    (outcome) => {
      if (life !== view.life) return
      const r = written($, accountsLane, outcome)
      view.settingsNote = r.ok ? undefined : r.line
      if (!r.ok) return
      view.accounts = r
      keepNamesLater($, r, life)
    },
  )
}

/**
 * A settings write's send (`pressSettings`, the lane checked free): its answer drawn whole and kept.
 * Its ticket and the write fence are taken when the write goes out, never before; only a fence
 * taken is lifted (lane fix round 2, P1). Undefined when it did not go out (`dispatch`). Never
 * throws.
 */
function sendSettings($: EngineInterface, options: Options, patch: SettingsPatch): Promise<void> | undefined {
  useEngine($, options)
  const life = view.life
  let taken: { ticket: Ticket; lift: () => void } | undefined
  return dispatch(
    $,
    settingsLane,
    () => {
      taken = { ticket: settingsSent('pane'), lift: settingsWriteOut() }
      return writeSettings($, options.brokerPath, patch).catch(() => DOWN)
    },
    (outcome) => {
      // The write fence lifts at the reply or the bound, never later (S6).
      taken?.lift()
      if (life !== view.life) return
      const r = written($, settingsLane, outcome)
      view.settingsNote = r.ok ? undefined : r.line
      if (!r.ok || taken === undefined) return
      // The acknowledged settings are drawn whole and kept at once (A5, S2).
      noteSettings(r.body, taken.ticket)
      view.settings = r
    },
  )
}

/** "N of M accounts ready" ("account" when M is 1), over `vendor`'s accounts, or every account when it is undefined. */
export function readyWords(v: AccountsView, vendor?: string): string {
  const list = v.accounts.filter((a) => vendor === undefined || a.vendor === vendor)
  const ready = list.filter((a) => a.enabled && (a.state === 'ready' || a.state === 'inUse')).length
  return `${ready} of ${list.length} ${list.length === 1 ? 'account' : 'accounts'} ready`
}

/**
 * "Next reset" (design 2, O1): over the accounts whose state is a limit, the earliest reset time
 * Accounts draws ("limit · resets HH:MM", or "limit · resets Dec 6 HH:MM" on another day), then how many accounts are at a limit ("HH:MM · N
 * account(s)"); "none" when no account is; "none known" when one is and none has a reset time.
 * Reset marks only (L1a, design 6.2): an account at its limit for a retry mark alone
 * (`retryUntilMs`) counts as at a limit and gives no time.
 */
export function nextResetLine(v: AccountsView): string {
  const limited = v.accounts.filter((a) => a.state === 'limit')
  if (limited.length === 0) return 'none'
  const times = limited.map((a) => msOf(a.limitUntilMs)).filter((ms): ms is number => ms !== undefined && hhmm(ms) !== undefined)
  if (times.length === 0) return 'none known'
  // Release 1.1, P9a-4: a reset on another day than the read's reads its day too.
  return joinFields([resetAt(Math.min(...times), msOf(v.readAtMs))!, `${limited.length} ${limited.length === 1 ? 'account' : 'accounts'}`])
}

/** The version: the release marker's version and source, else `development build`. */
export async function versionLine($: EngineInterface): Promise<string> {
  try {
    const m = await readMarker($, $.plugin.root)
    if (m !== undefined) return `${m.version} (source ${m.sourceCommit.slice(0, 7)})`
  } catch {
    // No marker read: a development build.
  }
  return 'development build'
}

/** Overview's labels, in order, and their one width. */
export const OVERVIEW_LABELS = ['Mode', 'Claude', 'ChatGPT', 'Agents', 'Next reset', 'Version'] as const
const LABEL_WIDTH = labelColumn(OVERVIEW_LABELS)

/** How many capabilities are off: not on (or drawn), or failed; every one when the gate is not read. */
export function capabilitiesOff(g: RosterGate | null): number {
  const isOn = (line: string) => {
    const m = /^[^:]*: (\w+), (on|drawn):/.exec(line)
    return m !== null && m[1] !== 'failed'
  }
  const claude = g === null ? capabilityMatrix(undefined, false).map(() => '') : capabilityMatrix(g.version, isCoreSwapOnNow(g)).map(matrixLine)
  return [...claude, ...codexMatrix()].filter((l) => !isOn(l)).length
}

/**
 * `/roster`'s one line (design section 4): the mode, once this mod instance has read the settings; the
 * accounts ready over both vendors when it already holds an accounts read; how many capabilities
 * are off; and, where the pane is not placed, that it is not shown. No broker call. Before that read it
 * names no mode: the default is not the person's choice (T7-1).
 */
export function rosterLine(g: RosterGate | null, options: Options, isPlaced = true): string {
  const accounts = view.accounts?.ok ? view.accounts.body : undefined
  return rosterWords(lastSettings() === undefined ? undefined : `${modeWord(isPoolMode(currentSettings(options)))} mode`, accounts === undefined ? undefined : readyWords(accounts), capabilitiesOff(g), isPlaced)
}

/** `/roster`'s fixed words where its pane is not placed (Y1, #228). `live/rows/broker-ensure-cli.sh` takes them too. */
export const PANE_NOT_SHOWN = 'The pane is not shown here.'

/**
 * Whether `/roster`'s pane counts as placed, by what `$.ui.open` resolved: every answer does but an object
 * whose `isPlaced` is the boolean `false`. The engine's `reason` is free text, so it is never read.
 */
export function isPaneShown(opened: unknown): boolean {
  return !(typeof opened === 'object' && opened !== null && (opened as { isPlaced?: unknown }).isPlaced === false)
}

/**
 * The line's words: what is known of the mode and of the accounts, then the count of capabilities `off`,
 * then `PANE_NOT_SHOWN` where the pane is not placed.
 */
export function rosterWords(mode: string | undefined, ready: string | undefined, off: number, isPlaced = true): string {
  const known = [mode, ready].filter((x) => x !== undefined)
  // Release 1.1, P9a-5 (answer 10): the count and a pointer; no section is named as a capability.
  const parts = [...(known.length === 0 ? [] : [`${known.join(' · ')}.`]), ...(off === 0 ? [] : [`${off === 1 ? '1 capability is' : `${off} capabilities are`} off (see Details).`]), ...(isPlaced ? [] : [PANE_NOT_SHOWN])]
  return parts.length === 0 ? 'The pane is open.' : parts.join(' ')
}

/** What Overview and its Details draw from. */
type OverviewData = {
  g: RosterGate | null
  b: RosterBroker
  tried: RosterGate | undefined
  accounts: AccountsView | undefined
  accountsLine: string | undefined
  version: string
  ensure: () => unknown
  tryField: ReturnType<typeof tryVersionField>
  toggle: () => unknown
  /** A tab's own press (`choose`): an Overview row that opens a section sends what its tab sends (design 2, O2). */
  open: (s: Section) => () => unknown
}

/**
 * The facts the status line said while all is well and that are read nowhere else (design 2, P1),
 * in its words, with core swap on: a safety capability not measured here with its outcome, those
 * checked before each use, and the parity words while the latest Roster turn asks before each
 * Codex command.
 */
function standingFacts(g: RosterGate | null): string[] {
  if (g === null || !isCoreSwapOnNow(g)) return []
  const parity = parityNow()
  return [...safetyStanding(g.version), ...(parity === undefined ? [] : [parity])]
}

/**
 * Overview, or, when open, Details and its way back ("← Overview" first on both surfaces; on the
 * terminal as `st.openView` draws an open account, D1). Terminal (design 2, O1 to O4): Mode, Claude, ChatGPT and Agents pressable rows that open
 * their section, "Next reset" plain, a blank line, Version grey and pressable (it opens Details),
 * then the hint; Details ends with the hint. Desktop: the six pairs in one group and "Details ›".
 */
function overviewSection(st: PaneStyle, isPool: boolean, d: OverviewData) {
  if (view.isDetailsOpen) {
    const { g, tried } = d
    // The way back: "← Overview" first (`st.openView`; on the terminal a blank line after it and the
    // hint last, as an open account draws; owner item 349, D1). Long lines wrap in the style helpers
    // (house rule 1); this file passes words only.
    return st.column([
      // Three groups (round 2, part A): "Details" and its lines; "Capabilities" and its lines; the
      // broker's line, its check and the version trial. On the terminal a group is its lines alone.
      ...st.openView('details-back', 'Overview', d.toggle, [
        st.group(
          'details-facts',
          [
            // The whole-branch fix (WB-7): core swap off after a failed check is said, with the
            // reason, in place of the version verdict's "core swap on".
            g === null ? st.line('Version gate: not read yet; every capability is off.', 'grey') : g.verdicts.map((v) => (v.capability === 'coreSwap' && v.isEnabled && coreSwapFailedNow() !== undefined ? st.line(coreSwapFailedNow()!, 'attention') : st.line(describeVerdict(g, v), verdictColor(v) === 'warning' ? 'attention' : 'ok'))),
            codexStatusWords() === undefined ? undefined : st.line(codexStatusWords()!, 'attention'),
            codexFeatureLines().map((l) => st.line(l, 'attention')),
            standingFacts(g).map((t) => st.line(t)),
          ],
          st.heading('Details'),
        ),
        g === null
          ? undefined
          : st.group(
              'details-capabilities',
              [
                capabilityMatrix(g.version, isCoreSwapOnNow(g)).map((r) => st.line(matrixLine(r), stateTone(stateOf(r.id, g.version)))),
                codexMatrix().map((l, i) => st.line(l, stateTone(codexRowStates()[i] ?? 'unverified'))),
              ],
              st.heading('Capabilities'),
            ),
        st.group('details-broker', [st.line(brokerLine(d.b)), st.action('ensure', 'Check broker', d.ensure), d.tryField, tried?.verdicts.map((v) => st.line(describeVerdict(tried, v), 'grey'))]),
      ]),
    ])
  }
  const mine = [...agents.values()]
  const running = mine.filter((a) => !isDoneRow(a)).length
  const done = mine.length - running
  const { accounts } = d
  const agentsWords = joinFields([`${running} running`, `${done} done`])
  const reset = accounts === undefined ? undefined : nextResetLine(accounts)
  const readLine = d.accountsLine ?? 'Accounts: not read yet.'
  if (st.isTerminal) {
    const row = (label: (typeof OVERVIEW_LABELS)[number], value: string, to?: Section) => st.overviewRow(keyOf(label), label, value, to === undefined ? undefined : d.open(to))
    return st.column([
      row('Mode', modeWord(isPool), 'Settings'),
      accounts === undefined ? st.overviewLine('overview-claude', readLine) : row('Claude', readyWords(accounts, 'claude'), 'Accounts'),
      accounts === undefined ? undefined : row('ChatGPT', readyWords(accounts, 'codex'), 'Accounts'),
      row('Agents', agentsWords, 'Agents'),
      reset === undefined ? undefined : row('Next reset', reset),
      st.blank('overview-gap'),
      // Version opens Details: its key is the one "Details ›" had.
      st.overviewRow('details', 'Version', d.version, d.toggle, true),
      ...st.hint(),
    ])
  }
  const pair = (label: (typeof OVERVIEW_LABELS)[number], value: string) => st.pair(keyOf(label), label, value, LABEL_WIDTH)
  return st.column([
    // The six pairs are one group; "Details ›" is a bare link under it.
    st.group('overview-pairs', [
      pair('Mode', modeWord(isPool)),
      accounts === undefined ? st.line(readLine) : pair('Claude', readyWords(accounts, 'claude')),
      accounts === undefined ? undefined : pair('ChatGPT', readyWords(accounts, 'codex')),
      pair('Agents', agentsWords),
      reset === undefined ? undefined : pair('Next reset', reset),
      pair('Version', d.version),
    ]),
    st.onward('details', 'Details', d.toggle),
  ])
}

/** An Overview row's key: `overview-` and its label, lowercased, its space a hyphen. */
function keyOf(label: (typeof OVERVIEW_LABELS)[number]): string {
  return `overview-${label.toLowerCase().replace(' ', '-')}`
}

/** The pane's hooks: its drawing. `/roster` (in `register.tsx`) opens it. */
export function registerPane(on: On, options: Options): void {
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    const { Box, Text, Button, Input, Select } = $.ui.resolve(e)
    const ui: PaneUi = { Box, Text, Button }
    const st = paneStyle(ui, e.surface)
    // The sign-in slot reads the list again at a sign-in's `done` (owner item 327): the accounts
    // lane's read alone, bounded (F1).
    setPaneContext(paneContextOf($, options.brokerPath, () => redraw($), () => signinReread($, options)))
    if (!view.isRead) await readAll($, options)
    const g = await read($, gate)
    const b = await read($, broker)
    const t = await read($, trial)
    const tried = t === '' ? undefined : evaluate(t)
    // The accounts view this draw is for: every account write it builds sends only while it is still the one installed (P2).
    const drawnAccounts = view.accounts
    const accounts = drawnAccounts?.ok ? drawnAccounts.body : undefined
    // D3 fix C: an open account or confirm whose account a re-read no longer lists is closed.
    if (accounts !== undefined) forgetGone(accounts)
    const accountsLine = drawnAccounts !== undefined && !drawnAccounts.ok ? drawnAccounts.line : undefined
    /** A press's answer: drawn again once it settles, unless the pane was reset meanwhile (P2). */
    const redrawAfter = (pressed: Promise<void> | undefined): Promise<void> | undefined => {
      const life = view.life
      return pressed?.then(() => {
        if (life === view.life) redraw($)
      })
    }
    // Choosing a section reads again (owner item 337: no Refresh), then draws it.
    const choose = (s: Section) => async () => {
      // Leaving Accounts disarms Remove (the safety review's F1).
      if (s !== 'Accounts') view.confirm = undefined
      view.section = s
      view.isDetailsOpen = false
      closeSetting()
      await readAll($, options, true)
      redraw($)
    }

    let body
    if (view.section === 'Accounts') {
      // The read's result, failed or not: a failed read hides nothing of a sign-in (fix round B, fix 1).
      body = accountsSection(
        st,
        drawnAccounts,
        view.open,
        // One account open at a time (the UI round, part 2): opening one closes any other.
        (key) => {
          view.open = new Set([key])
          view.confirm = view.note = undefined
          redraw($)
        },
        () => {
          view.open = new Set()
          view.confirm = view.note = undefined
          redraw($)
        },
        {
          confirm: view.confirm,
          note: view.note,
          // An ignored press draws nothing again (F3).
          press: (a, kind) => redrawAfter(pressAccount($, options, drawnAccounts, a, kind)),
        },
      )
    } else if (view.section === 'Agents') {
      let native: NativeAgent[] = []
      try {
        native = (await $.agent.list()).map((a) => ({ id: a.id, description: a.description, type: a.type, status: a.status }))
      } catch {
        // No native list: the mod's own agents only.
      }
      const session = view.session?.ok ? view.session.body : undefined
      const sessionLine = view.session !== undefined && !view.session.ok ? view.session.line : undefined
      body = agentsSection(st, [...agents.values()], native, session, sessionLine, accounts, recentMoves())
    } else if (view.section === 'Settings') {
      // The values are the kept settings; every press writes against this body, captured now (A11).
      const drawnSettings = lastSettings()
      body = settingsSection(st, { Input, Select }, view.settings, view.models, accounts, {
        effective: effective(drawnSettings, options),
        options,
        note: view.settingsNote,
        // An ignored press, or one whose write did not go out, draws nothing again, and tells its
        // caller so (F3, X1; lane fix round 2, P3).
        press: (p) => redrawAfter(pressSettings($, options, p, drawnSettings, drawnAccounts)) ?? false,
        // What is kept now, read at a press with no request (fix round 1, V3).
        now: () => ({ effective: effective(lastSettings(), options), accounts: view.accounts?.ok ? view.accounts.body : undefined }),
      })
    } else {
      body = overviewSection(st, isPoolMode(currentSettings(options)), {
        g,
        b,
        tried,
        accounts,
        accountsLine,
        version: await versionLine($),
        ensure: () => runEnsure($, options.brokerPath),
        tryField: tryVersionField(Input, (value) => update($, trial, () => value.trim())),
        toggle: () => ((view.isDetailsOpen = !view.isDetailsOpen), redraw($)),
        open: choose,
      })
    }

    // One blank line under the tab line, for every section (design 2, "Every section"; terminal only).
    return st.page([st.title('Subagent Roster'), st.tabs(SECTIONS, view.section, choose), st.blank('tabs-gap'), body])
  })
}
