// The approval relay (decision 0002 §4, plan M2b Task 2): a Codex approval request reaches the
// person as Claude Code's own card, with only Allow once and Deny, through the mod tool `approve`.
//
// - Binding. The Roster step that emits an `approve` call records `tool_use_id → {agentId,
//   approvalId, input}` (`bindApproval`). The `approve` hooks first deny any call that is not one of
//   these, or whose agentId or input differs: a forged call gets no card, no question and no
//   broker answer. The approval answered is the recorded one, never one read off the call.
// - The check (`checkApprove`). Claude Code's deny rules are mirrored: a command is queried as
//   Bash, raw and (when Codex wrapped it as `<shell> -c|-lc <one argument>`) unwrapped; each path
//   of a file change is queried as Edit. A deny names the rule. On an engine version whose pass
//   signal is not measured, it is a deny naming the version, so no card is drawn. Otherwise the
//   hook's `approver` decides: `person` or `host` get the mod's own ask (a card with only Allow
//   once and Deny, row 69); with no approver nobody can be asked, so it is a deny. The check
//   records its verdict on the binding. Every reason it gives starts with the mod's own prefix and
//   never echoes Codex's text verbatim (`scrub`): core makes a check's reason the call's error
//   text, which the serving hook reads next.
// - The serving `tool.call` (`serveApprove`). It calls `next(e)`. It answers the broker `allow`
//   only when the mod's own check asked for this call and core's pass signal came back (an
//   `isError` whose whole text is core's sentence for a registered tool no hook served, row 65,
//   pinned per engine version, and holds no string of the recorded input: integration review I1);
//   anything else is `deny`. It races the request's `timeoutMs` with
//   `$.clock.after`: when the broker's own decline comes first, no answer is sent and a line says
//   the person's answer was not used. Where the check asked but nobody was shown the call (core
//   hands the ask's own reason back), the request is denied with the reason shown: decision 0002
//   §4's `$.ui.ask` fallback is retired, since a plugin beneath can answer `$.ui.ask` with no
//   person (row 168; owner decision 34). The mod raises no `$.ui.ask` anywhere.
// - An answer that cannot go from the call's own dispatch (Task 5h.B, row 128). On 2.1.321 a
//   `$.http.fetch` dies with the dispatch that made it, and Desktop's Deny or ctrl+x ctrl+k aborts
//   the `approve` call's. When its signal has aborted, nothing is posted from it; when its POST
//   comes back `down`, nothing is assumed. Either way a deny is queued on the agent, never an
//   allow, and the binding is kept: the turn's abort (`turn.complete`, before its Interrupt) or the
//   agent's next step sends it (`flushAnswers`). The turn's abort also waits for an answer still in
//   flight and sends a deny in its place when it was not delivered; the whole flush is bounded by
//   one `ANSWER_ON_ABORT_MS`. The abort is read again immediately before an answer's POST. An
//   unclaimed binding is answered deny at the turn's abort or the next turn's first step, never
//   dropped. An answer is sent at most once (`answerApproval` is idempotent).
// - The queue. While the card is pending, a drain poll keeps reading the agent's events, so the
//   broker's 4096-event queue never drops them; they are summarized when the step resumes. When
//   the drain reads the turn's end (or the agent's), the request is void (Codex fails it itself,
//   row 87): the card is settled at once, with a line, and no answer is sent. A page that ends the
//   turn at a usage limit is left unread for the carrier's poll, whose continue follows the turn
//   the broker moved it to (dogfood E4, fix round 2).
// - Requests that are not relayed. `input/requested` is answered at once with the method's
//   fail-closed body; an approval for an agent whose latest mode was `auto` is denied at once
//   (row 62: no verdict reaches a synthetic call there). Each gets a line.
// - The sandbox escape forbidden (owner decision 29 as amended; M2c Task 2b and its remediation).
//   While the turn's settings keep a Codex command in its sandbox (`settings.ts` `escapeOf`, read at
//   each spawn and resume: `sandbox.allowUnsandboxedCommands: false` with Claude's sandbox enabled,
//   or a value or `sandbox` the mod cannot read), a command escalation (rows 26-27) is denied at
//   once, from any thread of the agent (a Codex sub-agent's too), with no card and the reason in a
//   line, as Claude Code ignores `dangerouslyDisableSandbox` there. A file change outside the
//   writable roots (row 85) is no command escape: it is relayed as without the key. Two
//   modes would leave the sandbox with no relayed request, `auto` (Codex's own review decides, row
//   30) and `bypassPermissions` under Claude's sandbox (it holds `":root" = write` already); the
//   mod sends both as `default` (`settings.ts` `modeOf`), with a line. In an auto session (the
//   parent in auto, or auto switched on during the turn) the turn is never continued in auto, where
//   Codex's review would decide its commands too, and a file change auto mode gave no verdict is
//   denied with the reason shown (`autoFileChangeWhy`; owner decision 29 as amended again, rows
//   165-168): auto mode cannot judge it, and `$.ui.ask` is no approval, since a plugin beneath can
//   answer it with no person. No question is raised. That deny is the fallback of the auto-session
//   card (below) and the outcome when auto mode was switched on during the turn.
// - The auto-session card (M2c Task 2g; owner decision 35 and its outcome, rows 171-180). For a
//   turn whose parent ran in auto mode under the prohibition, a file change is raised by the
//   engine's own model step (`roster.ts` `modelApproveStep`, `approvestep.ts`) on the mod's own ask:
//   Claude Code draws its person-only card, or a host answers `can_use_tool`; Claude Code's own
//   permission policy can answer it too (a `PermissionRequest` hook, an installed plugin's permission
//   verdict: owner decision 34 as amended twice, rows 180, 181). Only core's whole pass sentence
//   after that ask allows; a decline, an altered input, nobody to ask (the check's deny)
//   and auto mode's classifier block (its text, a deny with the reason shown) deny, each with one
//   line. It is a safety capability (`autoCard`): while `unverified` or `failed`, the mod's own step
//   relays the request and the deny above stands.
// - Auto mode switched on during a turn (Task 5j.B, row 137; owner decision 16). When the person
//   switches the session to auto while a turn the mod started in another mode waits on a relayed
//   request, core answers the `approve` call with auto mode's classifier: no verdict, a deny that a
//   retry cannot change (row 62). The serving hook tells it by core's whole measured sentence at
//   the text's start (`isNoVerdict`; the hooks the mod registers carry no mode, and whether a typed
//   `classic.*` event with `permission_mode` fires for the no-verdict is not measured).
//   It answers nothing and forwards none of that text: it posts the Interrupt from the call's own
//   dispatch and records the switch (`a.autoSwitch`); the agent's next step (`roster.ts`) continues
//   the turn on the same agent in auto mode with `SWITCH_MESSAGE`, a fixed notice that carries no
//   text of Codex's and approves nothing, where Codex's auto review decides whatever Codex requests
//   again (measured, row 145: Codex requested the action again and its review approved it at risk
//   low; its short low-risk answer states no authorization, which the record reports as `unknown`,
//   so that is no judgment of the notice; the same task started in auto read `high`). Nothing is
//   started once the turn ended or was aborted, the agent is stopping or the session ended. At most
//   once per Claude turn: a second no-verdict, or one in a turn already in auto, is denied with the
//   mod's own reason naming the switch; an Interrupt that fails is too (`SWITCH_FALLBACK`).
// - Capability classes (decision 0003 §3, `capability.ts`). The approval relay, the deny-rule mirror
//   and the auto switch are safety capabilities: each acts only when `measured` or `checked`. The
//   relay stays pinned to `PASS_SIGNAL_VERSIONS` (row 164: the structural signal is not available,
//   and the confirm-only probe is advisory), so it has no run-time check: off the list it is
//   `unverified` and denies every request at the check, naming the version. The mirror checks each
//   `$.tool.check` answer's shape (`toolCheckShape`): an unknown shape counts as a deny and fails the
//   mirror for the process. The auto switch matches core's whole no-verdict sentence
//   (`isNoVerdict`, which makes it `checked`); a text that carries its words but is not the sentence
//   is answered as a deny with the reason shown and fails the switch for the process. No text
//   learned at run time is ever adopted.

import type { EngineInterface, Timer, ToolCheckResult } from 'claude-code'

import { absorb, agents, eventLog, logCall, type RosterAgent } from './agent'
import { callAgent, describe, type BrokerLink } from './broker'
import { MAX_WAIT_SECS, SHAPES, type AgentEventsPage, type ApprovalRequested } from './contract.gen'
import { mismatch } from './ensure'
import { writeLine } from './eventlog'
import { currentEngineVersion, currentLink } from './link'
import { noBackticks, shownOnCard, stripUnsafe } from './safe'
import { canAct, markChecked, markFailed, noteCodexOf, whyOf } from './capability'
import { measuredOn } from './registry'
import { PASS_SIGNAL_VERSIONS } from './versions.gen'
import { checkShapeError } from './toolcheck'
import { codexRelayDenial, codexStampProblem } from './codex'
import type { Escape } from './settings'
import { approverShapeError, isApproveStepOn, logApproveStep, shown } from './approvestep'
import { owesContinue } from './transcript'
import { noteFacts } from './facts'
import { noteBlocksOf, noteSystemMarks } from './accountline'

/** The relay tool's short name; the tool is `mcp__subagent-roster__approve`. */
export const APPROVE_NAME = 'approve'
export const APPROVE = 'mcp__subagent-roster__approve'

/** The relay tool's input: what the card shows (decision 0002 §4). */
export type ApproveInput = {
  kind: 'command' | 'fileChange'
  command?: string
  cwd?: string
  reason: string
  paths?: string[]
  /** A moved file's source and destination, each also in `paths` (the integration review's A1). */
  moves?: Array<{ from: string; to: string }>
  network?: string
}

export const APPROVE_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['command', 'fileChange'] },
    command: { type: 'string' },
    cwd: { type: 'string' },
    reason: { type: 'string' },
    paths: { type: 'array', items: { type: 'string' } },
    moves: {
      type: 'array',
      items: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'], additionalProperties: false },
    },
    network: { type: 'string' },
  },
  required: ['kind', 'reason'],
  additionalProperties: false,
} as const

/**
 * Core's text on a call whose check passed and that no hook served (row 65). Undocumented, so it
 * is pinned per version, to exactly the versions it was measured on: CLI 2.1.319 and Desktop's
 * bundled 2.1.317 (row 65), 2.1.321 on both (row 123), and 2.1.322 (M2c Task 0, decision 0003
 * §2: its template read byte-identical to 2.1.321's; the card's CLI Allow once on 2.1.322 takes it
 * out of this list before release if it fails), and 2.1.323 (M2c Task 2i: the same template in
 * its binary, and a person's Allow once in its live rows), and 2.1.325 (M2c Task 7d, owner decision
 * 27: the same template in both of its binaries, the CLI's and Desktop's bundled, and the driver's
 * Allow once on each). On any other version the check denies every request, naming the version, and
 * nothing reads as a pass: 2.1.318, 2.1.320 and 2.1.324, which lie inside the gate's tested range but
 * nobody measured, and every newer patch (2.1.326 and on), which the gate admits with its
 * not-yet-tested warning (decision 0001 §6 as amended, owner decision 15). The pin is this list, never
 * a range, and it never follows the gate: a version joins it only once its pass signal is measured.
 * The list is the registry's pass sentence's versions, generated from the version table
 * (`versions/table.json`, `claudeCode.dependencies.pass-sentence`) into `versions.gen.ts`.
 */
export const PASS_SIGNAL = 'no tool.call hook answered'
export { PASS_SIGNAL_VERSIONS }

/**
 * Core's whole sentence for the `approve` call (integration review I1), from the template in the
 * 2.1.317, 2.1.319, 2.1.321 and 2.1.322 binaries, identical in each: `${plugin} registered the
 * tool ${name} but no tool.call hook answered this call: add on("tool.call", { tool:
 * "mcp__${server}__${name}" }, ($, e) => ({ result: ... })) to the plugin.`, with the plugin's
 * name, the tool's short name and the plugin's server key, all three the mod's own. The signal is this sentence and nothing
 * else (surrounding whitespace aside): a denial that quotes Codex's text, which may carry the
 * phrase `PASS_SIGNAL`, is never it. `PASS_SIGNAL` stays the phrase `scrub` takes out of every text
 * the mod does not own.
 */
export const PASS_SENTENCE = `subagent-roster registered the tool ${APPROVE_NAME} but no tool.call hook answered this call: add on("tool.call", { tool: "${APPROVE}" }, ($, e) => ({ result: ... })) to the plugin.`

/**
 * Where core's pass signal is measured, in words: `measured only on 2.1.317, 2.1.319 and 2.1.321`.
 * Since V2 Task 3 the pin lists no version (the floor is the pinned Claude Code, on which no row
 * shows it), so the words say it is measured on no version this build admits.
 */
function pinnedInWords(): string {
  const v = PASS_SIGNAL_VERSIONS
  if (v.length === 0) return 'not measured on any version this build admits'
  return `measured only on ${v.length === 1 ? v[0] : `${v.slice(0, -1).join(', ')} and ${v[v.length - 1]}`}`
}

/**
 * The prefix of every reason the mod's checks give. Core makes a check's reason the call's error
 * text, so an error that carries it is the mod's own text coming back, never core's pass signal.
 */
export const OWN_PREFIX = 'Subagent Roster'

/**
 * Why a request is denied when the mod's check asked and core answered with the check's own reason
 * (owner decision 34; the Task 2c review's O8). That is how core answers when nobody was shown the
 * call; a denier that quotes the reason reads the same, so the line states it as the mod's inference,
 * never as a fact (the Task 2e review's M3). The deny is right either way. The mod asks no other way.
 */
export const NOBODY_SHOWN =
  "Claude Code answered with Subagent Roster's own question, as it does when nobody was shown this request, so Subagent Roster takes it that nobody was (a denial that only quotes that question reads the same); Subagent Roster asks no other way, since another plugin could answer a direct question in your place, so it denied it"

/** What an approved escalation can and cannot do in a sandboxed tier (decision 0002 §4, row 91). */
export const NETWORK_NOTE =
  "Approving lets this command write outside the workspace, but it still cannot reach domains off this agent's network allowlist. To allow a domain, add it to Claude Code's sandbox settings (sandbox.network.allowedDomains); the change applies to the next new agent."

export const FORGED = "Subagent Roster: approve answers only the mod's own pending call for a Codex approval request; this call is not one, so it is denied."

const MAX_SHOWN = 200

/**
 * Core's answer to an `approve` call from auto mode's classifier: no verdict (rows 62, 137). Its
 * first sentence as measured (card pass 3), with the tool's own name. The advice after it ("Issue
 * the action again once, as-is; …") is never forwarded.
 */
export const NO_VERDICT_SENTENCE = `The server-side auto mode classifier gave no verdict for ${APPROVE}: the request that produced this action did not ask for one.`

/**
 * Whether core's text is the classifier's no-verdict: the whole measured sentence, tool name
 * included, at the text's very start (Task 5j.B review, M1). Neither Codex's text nor the mod's own
 * reason, which core may echo as the error, comes first there; a text with the mod's prefix is never
 * it. Wording is all the mod has: the hooks it registers carry no mode, and the `classic.*` events
 * typed with one are not measured here (decision 0002 §4), so something beneath that denied with
 * this very sentence first would still read as one.
 */
export function isNoVerdict(text: string): boolean {
  if (!text.startsWith(NO_VERDICT_SENTENCE) || text.includes(OWN_PREFIX)) return false
  const rest = text.slice(NO_VERDICT_SENTENCE.length)
  return rest === '' || /^\s/.test(rest)
}

/** The no-verdict's words, as `folded` spells them. */
const NO_VERDICT_WORDS = /auto ?mode ?classifier ?gave ?no ?verdict/
/** The no-verdict sentence's own opening at a text's very start, as `folded` spells it. */
const NO_VERDICT_OPENING = /^(?:the )?(?:server-side )?auto mode classifier gave no verdict/

/** A text normalised the way a denier might rewrite it: the shared class stripped, NFKC, lower case, whitespace collapsed and trimmed. */
function folded(s: string): string {
  return stripUnsafe(s).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** The shortest recorded string the canary looks for in a text (`holdsRecorded`). */
const QUOTE_MIN = 8

/**
 * Whether the text holds one of the request's recorded strings anywhere, both read as `folded`
 * spells them (Task 2b, R2). A string shorter than `QUOTE_MIN` is not compared, so a short field
 * such as `verdict`, `mode` or `gave no`, which may be a piece of core's own changed sentence, never
 * hides it from the canary.
 *
 * Residual (the Task 2b review's M4): the floor protects only pieces shorter than eight characters.
 * A recorded field whose whole text is a longer piece of core's sentence, such as `classifier`,
 * `auto mode`, `no verdict` or `server-side`, is compared, and a changed sentence holding it (for
 * example `The server-side auto mode classifier gave no verdict for this call: …`, beside a request
 * whose reason is `classifier`) does not trip the canary. The outcome is still a deny with the text
 * shown, never an allow; the switch stays `measured` where it should read `failed`. It needs a
 * request whose whole field is such a word.
 */
function holdsRecorded(text: string, s: string): boolean {
  const r = folded(s)
  return r.length >= QUOTE_MIN && folded(text).includes(r)
}

/**
 * Whether core's text opens with the no-verdict sentence's own words without being the whole
 * sentence (the auto switch's canary, decision 0003 §3): a changed sentence, which the mod must not
 * read as the switch and does not learn. Text Codex wrote never fails the switch (M2c Task 2
 * remediation, M1): `recorded` holds the strings of the request (as `isPassSignal` reads them, as
 * sent and as the card shows them), and when any of them carries the words, the canary cannot tell
 * core's text from a denier quoting Codex, so it does not fire; nor when the text holds any of them
 * anywhere (Task 2b, R2; a string of eight characters or more, `holdsRecorded`, whose comment names
 * the residual), as `isPassSignal` refuses, since core's sentence holds none of Codex's text, which
 * closes a denier that joins two fields (the reason, then the command) at its start;
 * and the words must open the text, so a denier's own words before a quote never read as core's
 * sentence. A text with the mod's prefix is the mod's own. A text that is not the canary is still
 * answered as a deny with its reason shown.
 *
 * Residual: a denier that rewrites what it quotes in a way `folded` does not read (hyphens shown as
 * spaces, shell quoting dropped) can still trip the canary. That is the strict side: the switch is
 * failed for the process and every later no-verdict is denied with its reason shown.
 */
export function looksLikeNoVerdict(text: string, recorded: readonly string[]): boolean {
  if (text.includes(OWN_PREFIX) || isNoVerdict(text)) return false
  if (recorded.some((s) => NO_VERDICT_WORDS.test(folded(s)))) return false
  if (recorded.some((s) => holdsRecorded(text, s))) return false
  return NO_VERDICT_OPENING.test(folded(text))
}

/** Why a no-verdict is denied when the auto switch failed its check in this process. */
export const SWITCH_FAILED =
  "auto mode gave this relayed request no verdict, and the auto switch failed its check in this process, so Subagent Roster denied it and did not continue the turn in auto mode"

/**
 * The continuation turn's prompt (Task 5j.B review, B1 and I1): one fixed notice. It carries no
 * text of Codex's (no command, path or reason), says who speaks, says the person gave the request
 * no answer, and approves nothing: Codex's own auto review decides whatever Codex requests again,
 * as in a turn started in auto mode.
 */
export const SWITCH_MESSAGE =
  'Automated notice from Subagent Roster, not a message from the person. The person switched this Claude Code session to auto mode while one of your approval requests was waiting. The person did not answer that request: they neither approved nor denied it, and it is void now that your turn was interrupted. From here your own auto review decides requests that need approval; this notice approves nothing. Continue the task. If it still needs an action that requires approval, request it again.'

/** The one line the person reads when a turn is continued in auto mode (Task 5j.B). */
export function switchLine(what: string): string {
  return `Auto mode was switched on during this turn, so Codex's request for ${what} got no verdict and was not answered; Subagent Roster interrupted the Codex turn and continued it in auto mode, telling Codex the request is void and approving nothing. If Codex requests it again, its own auto review decides.`
}

/** Why a no-verdict is denied once the turn was already continued in auto mode (at most one switch). */
export const SWITCHED_ONCE =
  "auto mode was switched on during this turn, and this agent's turn was continued in auto mode once already; a relayed request gets no verdict in auto mode, so Subagent Roster denied it"
/** Why a no-verdict is denied in a turn that runs in auto mode: there Codex's own auto review decides. */
export const ALREADY_AUTO = "this agent's turn runs in auto mode, where a relayed request gets no verdict and Codex's own auto review decides, so Subagent Roster denied it"
/** Why a no-verdict is denied when the turn could not be continued in auto mode (the fallback). */
export const SWITCH_FALLBACK =
  "the session switched to auto mode during this turn, where a relayed request gets no verdict; from the next turn Codex's auto review decides, so send the task again to retry"

/**
 * Why a file change auto mode gave no verdict is denied while a Codex command may not leave its
 * sandbox (owner decision 29 as amended again; rows 165-168): no question is raised and the turn is
 * not continued in auto. It is the reason in the deny's line, which holds whether the call was
 * answered, aborted (the deny is queued) or never reached a person.
 */
export function autoFileChangeWhy(escape: Escape): string {
  return `Claude Code's auto mode cannot judge a Codex file change, and Subagent Roster asks you on Claude Code's own card only for a turn that started in auto mode, on a Claude Code version where that card is known to work; ${escape.why}, so Subagent Roster did not continue this turn in auto mode either, where Codex's own review would decide its commands too, and asked nobody`
}

function clip(s: string, n = MAX_SHOWN): string {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

/**
 * Text the mod does not own (Codex's, core's or a hook's), quoted inside one of the mod's lines: the
 * shared character class stripped, every backtick and look-alike made an apostrophe, whitespace
 * collapsed, clipped (integration review M4).
 */
function safeClip(s: string, n = MAX_SHOWN): string {
  return clip(noBackticks(stripUnsafe(s.replace(/\s+/g, ' '))), n)
}

/** A denial's text in the person's line: `safeClip`, except that the mod's own reason keeps its code spans. */
function reasonShown(text: string): string {
  return text.startsWith(OWN_PREFIX) ? clip(stripUnsafe(text.replace(/\s+/g, ' '))) : safeClip(text)
}

/** The pass phrase in any case and spacing. */
const PASS_PHRASE = new RegExp(PASS_SIGNAL.replace(/\./g, '\\.').replace(/ /g, '\\s*'), 'gi')

/**
 * Text the mod does not own (Codex's command, path or reason; a rule or reason core gave) as a
 * check reason or a line may carry it: its first line only, whitespace collapsed, the shared
 * character class stripped (`safe.ts`, integration review M4), every pass phrase taken out (until
 * none is left, so a nested one cannot reassemble), backticks and their look-alikes made quotes,
 * clipped.
 */
export function scrub(s: string, n = MAX_SHOWN): string {
  const nl = s.search(/[\r\n\u2028\u2029]/)
  let one = stripUnsafe((nl < 0 ? s : `${s.slice(0, nl)} …`).replace(/\s+/g, ' '))
  for (let prev = ''; prev !== one; ) {
    prev = one
    one = one.replace(PASS_PHRASE, '…')
  }
  return clip(noBackticks(one), n)
}

/** `scrub`, in backticks: a command or a path a check reason or a line names. */
export function quoted(s: string, n = MAX_SHOWN): string {
  return `\`${scrub(s, n)}\``
}

function str(x: unknown): string | undefined {
  return typeof x === 'string' ? x : undefined
}

function obj(x: unknown): Record<string, unknown> | undefined {
  return typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined
}

function errorText(x: unknown): string {
  return (x instanceof Error ? x.message : String(x)).slice(0, 300)
}

// ---------------------------------------------------------------------------------------------
// Pure parts.

/** JSON with every object's keys sorted: two inputs are the same call when these match. */
export function canonical(x: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort)
    const o = obj(v)
    if (o === undefined) return v
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sort(o[k])]))
  }
  return JSON.stringify(sort(x)) ?? 'undefined'
}

const WRAPPED = /^(?:\/bin\/|\/usr\/bin\/)?(?:zsh|bash|sh) (?:-c|-lc) (.+)$/s

/**
 * The inner command of exactly `<zsh|bash|sh> -c|-lc <one argument>` (bare, `/bin/` or
 * `/usr/bin/`), unquoted as the shell would; undefined when the command is not wrapped that way or
 * the argument is not exactly one word whose text the shell would not expand. Undefined means only
 * the raw command is checked.
 */
export function unwrapShell(command: string): string | undefined {
  const m = WRAPPED.exec(command)
  return m === null ? undefined : oneWord(m[1]!)
}

function oneWord(s: string): string | undefined {
  let out = ''
  let i = 0
  while (i < s.length) {
    const c = s[i]!
    if (c === "'") {
      const j = s.indexOf("'", i + 1)
      if (j < 0) return undefined
      out += s.slice(i + 1, j)
      i = j + 1
    } else if (c === '"') {
      i++
      let closed = false
      while (i < s.length) {
        const d = s[i]!
        if (d === '"') {
          closed = true
          i++
          break
        }
        if (d === '\\') {
          const n = s[i + 1]
          if (n === undefined) return undefined
          if (n === '\n') i += 2
          else if ('"\\$`'.includes(n)) {
            out += n
            i += 2
          } else {
            out += '\\'
            i++
          }
          continue
        }
        // An expansion inside double quotes: the shell's text is not this text.
        if (d === '$' || d === '`') return undefined
        out += d
        i++
      }
      if (!closed) return undefined
    } else if (c === '\\') {
      const n = s[i + 1]
      if (n === undefined) return undefined
      if (n !== '\n') out += n
      i += 2
    } else if (/\s/.test(c) || /[|&;<>()$`*?[\]{}~#!]/.test(c)) {
      // A second word, or unquoted shell syntax: not one plain argument.
      return undefined
    } else {
      out += c
      i++
    }
  }
  return out
}

/** A file change's path, absolute: a relative one against `cwd`; undefined when it cannot be. */
export function resolvePath(p: string, cwd: string | undefined): string | undefined {
  if (!p.startsWith('/') && (cwd === undefined || !cwd.startsWith('/'))) return undefined
  const joined = p.startsWith('/') ? p : `${cwd}/${p}`
  const parts: string[] = []
  for (const seg of joined.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return `/${parts.join('/')}`
}

/**
 * The `approve` input for a request: what the card shows. A command escalation carries the network
 * note while the agent's network is limited (Claude's sandbox on, or plan; Task 4); unknown counts
 * as limited. A sandboxed tier with Claude's sandbox off has the network on, and full access too.
 * Codex's command, paths, cwd and reason are shown with every character of the shared class but the
 * line feed and the tab written as `<U+XXXX>` (`shownOnCard`; integration review M4): the person sees
 * what is there, in the order it runs. The mirrored deny checks read the request's own text
 * (`Binding.raw`), never this.
 */
/** The card's reason for a parity ask's command (owner decision 41): run in the sandbox, as Claude Code would ask. */
export const PARITY_COMMAND_REASON = 'Codex asks before running this command inside its sandbox, where Claude Code would ask before a sandboxed command.'
/**
 * The card's reason for a parity ask's command with Claude's sandbox off (owner decision 42, M2c Task
 * 7f, A1): native would ask before running it unsandboxed; Codex still runs it inside its own sandbox.
 */
export const PARITY_COMMAND_REASON_OFF = "Codex asks before running this command inside its sandbox, where Claude Code, whose sandbox is off, would ask before running it unsandboxed; allowed, it still runs inside the Codex agent's sandbox."
/** The card's reason for a parity ask's patch (owner decision 41). */
export const PARITY_PATCH_REASON = 'Codex asks before applying this patch, where Claude Code would ask before an edit.'

/**
 * The start the card's reason field gets when Codex wrote the reason (M2c Task 7h; the Task 7g
 * review's harness/H1): the field's start is always the mod's own text, so only the mod's parity
 * reasons begin with "Codex asks before", and a reader of the card (a person, or a driver) never
 * takes Codex's words for the mod's.
 */
export const CODEX_REASON_LEAD = "Codex's own reason: "

/** The reason field: Codex's own, after `CODEX_REASON_LEAD`, or the mod's fallback when Codex gave none. */
function reasonField(req: ApprovalRequested, fallback: string): string {
  const own = str(req.reason)
  return shownOnCard(own === undefined || own === '' ? fallback : `${CODEX_REASON_LEAD}${own}`)
}

export function approveInput(req: ApprovalRequested, isNetworkLimited: boolean | undefined, isSandboxOff?: boolean): ApproveInput {
  const rawCwd = str(req.cwd)
  const cwd = rawCwd === undefined ? undefined : shownOnCard(rawCwd)
  // A parity ask (owner decision 41): Codex asks before it runs the command, or applies the patch,
  // in its own sandbox; it is no escalation, so the card says so.
  const isParity = req.parityAsk === true
  if (req.kind === 'fileChange') {
    const reason = reasonField(req, isParity ? PARITY_PATCH_REASON : 'Codex asks to apply a patch outside its writable roots.')
    const moves = movesOf(req).map((m) => ({ from: shownOnCard(m.from), to: shownOnCard(m.to) }))
    return { kind: 'fileChange', ...(cwd === undefined ? {} : { cwd }), reason, paths: pathsOf(req).map(shownOnCard), ...(moves.length === 0 ? {} : { moves }) }
  }
  const reason = reasonField(req, isParity ? (isSandboxOff === true ? PARITY_COMMAND_REASON_OFF : PARITY_COMMAND_REASON) : 'Codex asks to run this command outside its sandbox.')
  const rawCommand = str(req.command)
  const command = rawCommand === undefined ? undefined : shownOnCard(rawCommand)
  return {
    kind: 'command',
    ...(command === undefined ? {} : { command }),
    ...(cwd === undefined ? {} : { cwd }),
    reason,
    ...(isNetworkLimited === false ? {} : { network: NETWORK_NOTE }),
  }
}

/**
 * The request in words, for transcript lines (the relay's lines and the auto-switch line): the
 * command and each path in a code span of its own (`quoted`), so neither a backtick nor a bidi or
 * zero-width character of Codex's reaches the person as the mod's text (integration review M4; Task
 * 5j.B re-review m1, PL1 to PL3).
 */
export function describeRequest(input: Pick<ApproveInput, 'kind' | 'command' | 'paths'>): string {
  if (input.kind === 'command') return `the command ${quoted(input.command ?? '(no command)')}`
  const paths = input.paths ?? []
  return `a patch to ${paths.length === 0 ? 'no named file' : paths.map((p) => quoted(p, 120)).join(', ')}`
}

/**
 * A request in words from Codex's own text, never the card's (whose hidden characters are written
 * out as `<U+XXXX>`): every line strips the shared class the same way.
 */
export function describeReq(req: Pick<ApprovalRequested, 'kind' | 'command' | 'paths' | 'changes'>): string {
  return describeRequest({ kind: req.kind === 'fileChange' ? 'fileChange' : 'command', command: str(req.command), paths: req.kind === 'fileChange' ? pathsOf(req) : req.paths })
}

/** A bound call's request in words, from Codex's own text (`describeReq`). */
export function describeBinding(b: Pick<Binding, 'input' | 'raw'>): string {
  return describeRequest({ kind: b.input.kind, command: b.raw.command, paths: b.raw.paths })
}

/**
 * True only for core's pass signal, on an engine version it was pinned for: the text is core's whole
 * sentence (`PASS_SENTENCE`; integration review I1). A text that carries the mod's own prefix is the
 * mod's check reason coming back as the error, never the signal. `recorded`, the strings of the
 * call's recorded input (Codex's command, paths, cwd and reason, as sent and as shown), refuses it
 * too when any of them is in the text: core's sentence holds none of Codex's text, so a text that
 * does is someone's denial quoting Codex. A string shorter than the pass phrase is not compared
 * (integration re-review R3): a word such as `add`, `call` or `plugin` is a piece of core's own
 * sentence, and a request carrying one is no forgery. A request field that holds the phrase never
 * gets this far: the check denied it (`holdsPassPhrase`).
 */
export function isPassSignal(r: unknown, version: string, recorded: readonly string[] = []): boolean {
  if (!PASS_SIGNAL_VERSIONS.includes(version)) return false
  const x = obj(r)
  if (x?.isError !== true) return false
  const text = textOf(x)
  if (text.trim() !== PASS_SENTENCE || text.includes(OWN_PREFIX)) return false
  return !recorded.some((s) => s.trim().length >= PASS_SIGNAL.length && text.includes(s.trim()))
}

/** An errored call's text as the model reads it (or a deny's). */
function textOf(x: Record<string, unknown> | undefined): string {
  return str(x?.text) ?? str(x?.result) ?? str(x?.deny) ?? ''
}

/** The fail-closed answer of an `input/requested` method (decision 0002 §4); undefined: unknown. */
export function failClosedBody(method: string): Record<string, unknown> | undefined {
  switch (method) {
    case 'item/tool/requestUserInput':
      return { answers: {} }
    case 'mcpServer/elicitation/request':
      return { action: 'decline', content: null, _meta: null }
    case 'item/tool/call':
      return { contentItems: [], success: false }
    default:
      return undefined
  }
}

function inputLine(method: string, params: Record<string, unknown> | undefined): string {
  switch (method) {
    case 'item/tool/requestUserInput': {
      const qs = Array.isArray(params?.questions) ? params.questions : []
      const q = str(obj(qs[0])?.question) ?? str(obj(qs[0])?.header)
      return `Codex asked for your input${q === undefined ? '' : ` ("${safeClip(q, 120)}")`} (item/tool/requestUserInput); Subagent Roster does not relay this request, so it was answered at once with no answers.`
    }
    case 'mcpServer/elicitation/request': {
      const server = str(params?.serverName)
      const message = str(params?.message)
      return `The MCP server ${server === undefined ? '(unnamed)' : safeClip(server, 80)} asked Codex for input${message === undefined ? '' : ` ("${safeClip(message, 120)}")`} (mcpServer/elicitation/request); Subagent Roster does not relay this request, so it was declined at once.`
    }
    case 'item/tool/call': {
      const tool = str(params?.tool)
      return `Codex asked the client to run the tool ${tool === undefined ? '(unnamed)' : safeClip(tool, 80)} (item/tool/call); Subagent Roster does not serve client tools, so it was answered at once with a failed result.`
    }
    default:
      return `Codex sent a request Subagent Roster does not know (${safeClip(method, 80)}); it was not answered, and the broker answers it with its fail-closed default after its timeout.`
  }
}

// ---------------------------------------------------------------------------------------------
// Bindings: the only calls the `approve` hooks answer.

export type Binding = {
  agentId: string
  approvalId: string
  input: ApproveInput
  /** The request's own text, as Codex sent it: what the mirrored deny checks read, never the card's (integration review M4). */
  raw: { command?: string; cwd?: string; reason?: string; paths: string[] }
  /** `canonical(input)`. */
  key: string
  /** When the broker declines the request itself (the `$.clock` time). */
  deadline: number
  timeoutMs: number
  /** The agent's cwd, for a relative path when the request names no cwd. */
  agentCwd?: string
  /** Set when the check asked: the text its ask carried, which core echoes when nobody was shown the call (then `NOBODY_SHOWN`). */
  askReason?: string
  /**
   * The mod's own check's verdict on this call, once it ran; a deny is final. Only `ask` lets the
   * pass signal allow: after a deny, or with no check, it is a deny.
   */
  verdict?: 'ask' | 'deny'
  /** Set when the serving hook took the call: a second call is not served. */
  isClaimed: boolean
  /** Set once an answer was sent to the broker (or is in flight); a `down` clears it again. */
  isSent: boolean
  /** The answer's POST while it is in flight, so a flush waits for it rather than post twice. */
  sending?: Promise<AnswerOutcome>
  /** Set once the broker accepted an answer (200): a flush that waited for it sends no deny after it. */
  isDelivered?: boolean
  /** Set while a deny is queued on the agent's `unsentAnswers` (Task 5h.B): why it is a deny. */
  queued?: string
  /** Set when the engine's own model step emitted this call (the auto-session card, Task 2g). */
  viaModel?: boolean
}

/** `tool_use_id` → the pending `approve` call it is. */
export const bindings = new Map<string, Binding>()

/** Records the `approve` call a step emits. */
export function bindApproval(id: string, a: RosterAgent, req: ApprovalRequested, input: ApproveInput, deadline: number): void {
  bindings.set(id, {
    agentId: a.agentId,
    approvalId: req.approvalId,
    input,
    key: canonical(input),
    deadline,
    timeoutMs: req.timeoutMs,
    raw: rawOf(req),
    agentCwd: a.cwd,
    isClaimed: false,
    isSent: false,
  })
}

/** The request's own command, cwd, reason and paths, as Codex sent them. */
function rawOf(req: ApprovalRequested): Binding['raw'] {
  return { command: str(req.command), cwd: str(req.cwd), reason: str(req.reason), paths: req.kind === 'fileChange' ? pathsOf(req) : [] }
}

/** Each change that moves a file: its source and its destination (Codex's `kind.move_path`). */
export function movesOf(req: Pick<ApprovalRequested, 'changes'>): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = []
  for (const c of Array.isArray(req.changes) ? req.changes : []) {
    const to = (c as { movePath?: unknown }).movePath
    // A destination counts whatever the change's own `path` is (M2c Task 7e; the re-review's
    // a1-moves F5): one with no string path still reaches the mirror and the card.
    if (typeof to === 'string' && to !== '') out.push({ from: typeof c.path === 'string' ? c.path : '(no path)', to })
  }
  return out
}

/**
 * Every path a file change touches: the broker's `paths` and, should a broker have left one out, each
 * moved file's destination from its `changes` (the integration review's A1). The deny-rule mirror
 * checks each, and the card names each.
 */
export function pathsOf(req: Pick<ApprovalRequested, 'paths' | 'changes'>): string[] {
  const paths = [...req.paths]
  for (const m of movesOf(req)) if (!paths.includes(m.to)) paths.push(m.to)
  return paths
}

/**
 * Whether a command run in `runsIn` reads every relative path as Claude Code's check does when it
 * reads the same text in `checkedIn` (M2c Task 7g, A1): both absolute, neither with a `..` part (one
 * after a symbolic link names the link's parent, not the lexical one), and the same once empty and
 * `.` parts are dropped. Exactly that, and no more: a subdirectory, a symbolic link to the session's
 * directory, or its realpath spelled otherwise is another directory here, so the request goes to the
 * card (the strict side). The same string resolves every relative path to the same file, whatever
 * links it holds, so no realpath is needed (and the engine gives a mod none).
 */
export function runsWhereChecked(runsIn: string | undefined, checkedIn: string | undefined): boolean {
  const parts = (d: string | undefined): string[] | undefined => {
    if (d === undefined || !d.startsWith('/')) return undefined
    const p = d.split('/').filter((x) => x !== '' && x !== '.')
    return p.includes('..') ? undefined : p
  }
  const a = parts(runsIn)
  const c = parts(checkedIn)
  return a !== undefined && c !== undefined && a.length === c.length && a.every((x, i) => x === c[i])
}

/** `PASS_PHRASE` for one test (no `g`, so no `lastIndex` carried between calls). */
const PASS_PHRASE_ONCE = new RegExp(PASS_PHRASE.source, 'i')

/**
 * Whether a request field holds the pass phrase once normalised the way a denier might rewrite it
 * before quoting it (integration re-review R1): the shared class stripped (`stripUnsafe`), NFKC,
 * case folded, whitespace collapsed; then any case and spacing of the phrase (`PASS_PHRASE`).
 */
export function holdsPassPhrase(s: string | undefined): boolean {
  if (s === undefined || s === '') return false
  const folded = stripUnsafe(s).normalize('NFKC').toUpperCase().toLowerCase().replace(/\s+/g, ' ')
  return PASS_PHRASE_ONCE.test(folded)
}

/** The request field that holds the pass phrase (`holdsPassPhrase`), in words; undefined: none. */
function fieldWithPassPhrase(b: Binding): string | undefined {
  if (holdsPassPhrase(b.raw.command)) return 'command'
  if (holdsPassPhrase(b.raw.reason)) return 'reason'
  if (b.raw.paths.some((p) => holdsPassPhrase(p))) return 'path'
  if (holdsPassPhrase(b.raw.cwd)) return 'working directory'
  return undefined
}

/** The strings of a binding's recorded input the pass signal must not hold (integration review I1). */
function recordedStrings(b: Binding): string[] {
  const shown = [b.input.command, b.input.reason, b.input.cwd, ...(b.input.paths ?? [])]
  const raw = [b.raw.command, b.raw.reason, b.raw.cwd, ...b.raw.paths]
  return [...shown, ...raw].filter((s): s is string => typeof s === 'string')
}

/** Drops one binding, whatever call id it is under. */
function dropBinding(b: Binding): void {
  for (const [id, x] of bindings) if (x === b) bindings.delete(id)
}

/** `dropBinding` for the auto-session card's step: its pre-check binding is never a call (the Task 2g review's M6). */
export const dropBindingOf = dropBinding

/** Drops the agent's pending `approve` calls: its turn ended. */
export function unbindAgent(agentId: string): void {
  for (const [id, b] of bindings) if (b.agentId === agentId) bindings.delete(id)
}

/** The binding a call is, only when its id, its loop and its input all match. */
function bound(id: unknown, agentId: unknown, input: unknown): Binding | undefined {
  if (typeof id !== 'string') return undefined
  const b = bindings.get(id)
  if (b === undefined || agentId !== b.agentId || canonical(input) !== b.key) return undefined
  return b
}

/** A `tool.call` input's own arguments: everything but the keys the engine reserves. */
export function callArgs(e: Record<string, unknown>): Record<string, unknown> {
  const { tool: _t, tool_use_id: _i, agentId: _a, consent: _c, requestMeta: _m, ...args } = e
  return args
}

function logDecision($: Pick<EngineInterface, 'fs'>, b: Binding, stage: string, decision: string, why: string): Promise<void> {
  return writeLine($, eventLog, { t: 'approve', stage, agentId: b.agentId, approvalId: b.approvalId, kind: b.input.kind, decision, why })
}

// ---------------------------------------------------------------------------------------------
// The check.

function deniedBy(what: string, r: ToolCheckResult): string {
  const by = r.rule === undefined ? "Claude Code's settings deny" : `Claude Code's rule ${scrub(r.rule, 120)} denies`
  return `${OWN_PREFIX}: ${by} ${quoted(what)}${r.reason === undefined ? '' : ` (${scrub(r.reason)})`}, so this Codex request is denied.`
}

/**
 * Mirrors Claude Code's deny rules on the recorded input (Claude Code's rules never apply to a mod
 * tool by themselves, row 61). The deny reason, or undefined when no rule denies.
 */
export async function mirrorDeny($: Pick<EngineInterface, 'tool' | 'fs'>, b: Binding, allows?: (isAllow: boolean, rule: string | undefined) => void, sessionCwd?: string): Promise<string | undefined> {
  // The request's own text, not the card's (`shownOnCard` writes hidden characters out).
  // `allows` (owner decision 41's parity asks only) is told whether Claude Code's check allowed the
  // request as native would run it: the command's last form (its unwrapped form, for a shell
  // wrapper) or every path, on a version the mirror is measured on; no form denied. For a command
  // also only where it runs in the directory Claude Code's check reads it in (`sessionCwd`, the
  // step's own `$.session.cwd()`): `$.tool.check` takes no cwd (`{ tool, input }`), so a relative
  // path is resolved against the session's directory, and the same text run elsewhere names other
  // files (M2c Task 7g, A1; the combined review's parity-41-42/F1). Elsewhere the check's allow does
  // not stand and the request goes to the card. A file change's paths are resolved against the
  // request's own cwd before the check (`resolvePath`), so the check reads the files it writes.
  let last: ToolCheckResult | undefined
  let every = true
  let rule: string | undefined
  const input = b.input
  if (input.kind === 'command') {
    const raw = b.raw.command
    if (raw === undefined || raw === '') return "Subagent Roster: Codex sent no command to check against Claude Code's rules, so this request is denied."
    const forms = [raw]
    const inner = unwrapShell(raw)
    if (inner !== undefined && inner !== raw) forms.push(inner)
    for (const [i, command] of forms.entries()) {
      const r = await mirroredCheck($, b, { tool: 'Bash', input: { command } }, i === 0 ? 'raw' : 'unwrapped')
      if (r === UNKNOWN_SHAPE) return unknownShape(command)
      if (r.decision === 'deny') return deniedBy(command, r)
      last = r
    }
    const isAllow = last?.decision === 'allow' && isMirrorMeasured()
    const inPlace = runsWhereChecked(b.raw.cwd ?? b.agentCwd, sessionCwd)
    if (allows !== undefined && isAllow && !inPlace) void writeLine($, eventLog, { t: 'parityCwd', agentId: b.agentId, approvalId: b.approvalId, readAs: 'ask', why: "the command runs in another directory than the one Claude Code's check reads it in" })
    allows?.(isAllow && inPlace, last?.rule)
    return undefined
  }
  const paths = b.raw.paths
  if (paths.length === 0) return "Subagent Roster: Codex named no file for this change, so Claude Code's rules cannot be checked; this request is denied."
  for (const [i, p] of paths.entries()) {
    const file_path = resolvePath(p, b.raw.cwd ?? b.agentCwd)
    if (file_path === undefined) return `${OWN_PREFIX}: the path ${quoted(p, 120)} cannot be resolved (no working directory), so this request is denied.`
    const r = await mirroredCheck($, b, { tool: 'Edit', input: { file_path, old_string: '', new_string: '' } }, `path ${i}`)
    if (r === UNKNOWN_SHAPE) return unknownShape(file_path)
    if (r.decision === 'deny') return deniedBy(file_path, r)
    if (r.decision !== 'allow') every = false
    rule ??= r.rule
  }
  allows?.(every && isMirrorMeasured(), rule)
  return undefined
}

// The answer's shape check is shared with the WebFetch probe (`toolcheck.ts`; remediation I2).
export { checkShapeError } from './toolcheck'

/** What `mirroredCheck` answers for an answer of an unknown shape: a deny of its own. */
const UNKNOWN_SHAPE = Symbol('unknown check answer')

/**
 * On a Claude Code version the deny-rule mirror is not measured on, an `allow` answer is read as an
 * ask (M2c Task 7e, A5; the re-review's B-RELAY-1): the request is put on the card, as on a measured
 * version, so a person decides; it never runs on that answer alone and is never denied for it. The
 * integration remediation denied it, which turned a person's own allow rule (or acceptEdits, or a
 * bypassPermissions session) into a hard deny where native runs the command and 2.1.323 asks.
 */

/** Whether the deny-rule mirror's answers were measured on the running Claude Code version. */
function isMirrorMeasured(): boolean {
  return measuredOn('denyMirror').includes(currentEngineVersion())
}

function unknownShape(what: string): string {
  return `${OWN_PREFIX}: Claude Code answered the permission check of ${quoted(what)} in a shape Subagent Roster does not know, so the deny-rule mirror failed its check and this Codex request is denied.`
}

/**
 * One mirrored `$.tool.check`, with one event-log line before and one after it (Task 5f.2), logging
 * only: the query's tool and form, then the decision and rule, or the throw (which goes on up). The
 * lines are queued without waiting, so they never delay the check; neither carries the command or
 * the path. The answer's shape is checked (decision 0003 §3): its documented shape makes the
 * deny-rule mirror `checked`; any other fails it for the process and counts as a deny.
 */
async function mirroredCheck($: Pick<EngineInterface, 'tool' | 'fs'>, b: Binding, query: { tool: 'Bash' | 'Edit'; input: Record<string, unknown> }, form: string): Promise<ToolCheckResult | typeof UNKNOWN_SHAPE> {
  const base = { t: 'mirrorDeny', agentId: b.agentId, approvalId: b.approvalId, tool: query.tool, form }
  void writeLine($, eventLog, { ...base, stage: 'before' })
  let r: ToolCheckResult
  try {
    r = await $.tool.check(query as never)
  } catch (x) {
    void writeLine($, eventLog, { ...base, stage: 'after', decision: 'error', error: scrub(x instanceof Error ? x.message : String(x), 200) })
    throw x
  }
  const wrong = checkShapeError(r)
  if (wrong !== undefined) {
    void writeLine($, eventLog, { ...base, stage: 'after', decision: 'unknown-shape', why: wrong })
    await markFailed($ as EngineInterface, 'denyMirror', 'toolCheckShape', `Claude Code's permission check answered in a shape it does not know: ${wrong}`, true, agents.get(b.agentId))
    return UNKNOWN_SHAPE
  }
  if (!isMirrorMeasured() && r.decision !== 'deny' && r.decision !== 'ask') {
    // A5: read as an ask, so the request goes to the card (`allows` reads the version too).
    void writeLine($, eventLog, { ...base, stage: 'after', decision: 'unmeasured', answered: r.decision, readAs: 'ask' })
    await markChecked($ as EngineInterface, 'denyMirror', 'toolCheckShape', "Claude Code's permission check answered in its documented shape")
    return r
  }
  void writeLine($, eventLog, { ...base, stage: 'after', decision: r.decision, rule: r.rule ?? null })
  await markChecked($ as EngineInterface, 'denyMirror', 'toolCheckShape', "Claude Code's permission check answered in its documented shape")
  return r
}

type CheckEvent = { tool_use_id?: string; agentId?: string; input: unknown; approver?: string }

/** The check's deny where no approver is named: nobody can be asked (row 177). */
export const NOBODY_TO_ASK = `${OWN_PREFIX}: nobody can be asked to approve this Codex request here, so it is denied.`

/**
 * What the mod's own check denies a bound call for before it reads who can be asked, or undefined:
 * an engine version whose pass signal is not measured, a mirrored deny rule, the mirror failed in
 * this process, or core's phrase in Codex's own text. `checkApprove` asks it first; the auto-session
 * card's step asks it before its model request, so a request the check would deny costs no model
 * step and is denied with the same reason (the Task 2g review's M6).
 */
export async function ownDenial($: Pick<EngineInterface, 'tool' | 'fs'>, b: Binding, allows?: (isAllow: boolean, rule: string | undefined) => void, sessionCwd?: string): Promise<string | undefined> {
  const version = currentEngineVersion()
  if (!PASS_SIGNAL_VERSIONS.includes(version) || !canAct('approvalRelay')) {
    const shown = version === '' ? 'an unreadable Claude Code version' : `Claude Code ${scrub(version, 40)}`
    return `${OWN_PREFIX}: on ${shown} the relay cannot tell your Allow from a denial (core's pass signal is ${pinnedInWords()}), so this Codex request is denied.`
  }
  const denied = await mirrorDeny($, b, allows, sessionCwd)
  if (denied !== undefined) return denied
  // The mirror is a safety capability: with its check failed in this process, every request is denied.
  if (!canAct('denyMirror')) {
    return `${OWN_PREFIX}: the deny-rule mirror failed its check in this process (${scrub(whyOf('denyMirror'), 200)}), so this Codex request is denied.`
  }
  // Core's phrase in Codex's own text, in any spelling a denier could rewrite into core's sentence:
  // denied here, before a card is drawn (integration re-review R1). Fields joined by a denier stay
  // a residual (decision 0002 §4).
  const field = fieldWithPassPhrase(b)
  if (field !== undefined) {
    return `${OWN_PREFIX}: this Codex request's ${field} holds the words Claude Code answers with when you allow a relayed request, so the relay could not tell your Allow from a denial; this Codex request is denied.`
  }
  return undefined
}

/**
 * Denies a request the auto-session card's step will not put to anyone, from that step (the Task 2g
 * review's M2 and M6): the check's line (`stage: 'check'`, when `isCheck`), then the deny with
 * `line`, the one line its transcript gets, written once the broker accepted it. The binding is
 * dropped first: no call is ever made for it.
 */
export async function denyFromStep($: EngineInterface, a: RosterAgent, b: Binding, why: string, line: string, isCheck: boolean): Promise<void> {
  dropBinding(b)
  if (isCheck) {
    b.verdict = 'deny'
    await logDecision($, b, 'check', 'deny', why)
  }
  await answerApproval($, a, b, 'deny', why, 'step', undefined, line)
}

/** The `approve` check: binding first, then the deny rules, then who can be asked. */
export async function checkApprove($: Pick<EngineInterface, 'tool' | 'fs'>, e: CheckEvent): Promise<ToolCheckResult> {
  const b = bound(e.tool_use_id, e.agentId, e.input)
  if (b === undefined || b.isSent) return { decision: 'deny', reason: FORGED }
  // The approver this check names is this evaluation's only: it is never kept for a later request
  // (the Task 2g re-review's N2; `RosterAgent.carrierApprover`).
  const deny = async (reason: string): Promise<ToolCheckResult> => {
    b.verdict = 'deny'
    await logDecision($, b, 'check', 'deny', reason)
    return { decision: 'deny', reason }
  }
  const denied = await ownDenial($, b)
  if (denied !== undefined) return deny(denied)
  // A call the engine's own model step emitted (the auto-session card, Task 2g) gets the same check
  // as the mod's own step: its own ask, which auto mode never allows (row 171; a person or Claude
  // Code's own permission policy answers it, owner decision 34 as amended twice), or a deny with
  // nobody to ask (row 177). Its line names who Claude Code says the approver is, and an
  // approver the d.ts does not document fails the card's check for the process (`approveStepShape`).
  if (b.viaModel === true) {
    await logApproveStep($, 'check', { agentId: b.agentId, approvalId: b.approvalId, approver: typeof e.approver === 'string' ? e.approver : null })
    const odd = approverShapeError(e.approver)
    if (odd !== undefined) {
      const a = agents.get(b.agentId)
      await markFailed($ as EngineInterface, 'autoCard', 'approveStepShape', odd, true, a)
      return deny(`${OWN_PREFIX}: ${scrub(odd, 200)}, so the auto-session card failed its check and this Codex request is denied.`)
    }
  }
  if (e.approver === 'person' || e.approver === 'host') {
    const what = b.input.kind === 'command' ? `the command ${quoted(b.input.command ?? '')}` : `a patch to ${(b.input.paths ?? []).map((p) => quoted(p, 120)).join(', ')}`
    const reason = `${OWN_PREFIX} relays Codex approval ${scrub(b.approvalId, 80)}: ${what}. ${scrub(b.input.reason, 300)}`
    // A deny is final: a later check of the same call cannot turn it into an ask, and records no
    // ask reason, so that reason coming back is read as any other denial (re-review M1).
    if (b.verdict !== 'deny') {
      b.verdict = 'ask'
      b.askReason = reason
    }
    await logDecision($, b, 'check', 'ask', e.approver)
    return { decision: 'ask', reason }
  }
  return deny(NOBODY_TO_ASK)
}

/** The check's `.catch`: a thrown or overrunning check is a deny. */
export function checkCaught(): ToolCheckResult {
  return { decision: 'deny', reason: CHECK_FAILED }
}

/** The reason a thrown or overrunning check denies with (`checkCaught`, and the card step's pre-check: the Task 2g re-review's N1). */
export const CHECK_FAILED = 'Subagent Roster: the approval check failed, so this Codex request is denied.'

// ---------------------------------------------------------------------------------------------
// Answering the broker.

/**
 * Where an answer is sent from (Task 5h.B): the `approve` call's own dispatch, the turn's abort
 * (`turn.complete`), or the agent's next step.
 */
export type AnswerVia = 'tool.call' | 'turn.complete' | 'step'

/**
 * How an answer went: `sent` (the broker answered, ok or not), `queued` (its POST came back `down`, so
 * a deny is queued), `unsent` (no broker), `already` (an answer was sent or is in flight already).
 */
export type AnswerOutcome = 'sent' | 'queued' | 'unsent' | 'already'

/** How long a deny sent from the turn's abort or its next step is waited for (Task 5h.B). */
export const ANSWER_ON_ABORT_MS = 1_000

/**
 * Queues a deny for the binding on its agent (Task 5h.B, row 128): sent at the turn's abort or its
 * next step. A queued answer is always a deny, whatever was decided: it never becomes an allow.
 */
function queueDeny(a: RosterAgent, b: Binding, why: string): void {
  b.queued ??= why
  const q = (a.unsentAnswers ??= [])
  if (!q.includes(b)) q.push(b)
}

/**
 * Sends `AnswerApproval` and writes the line its outcome needs. Idempotent: an answer already sent
 * or in flight is not sent again. A POST that comes back `down` (on 2.1.321 the fetch of an
 * aborted dispatch, row 128) clears `isSent` and queues a deny. `isAborted` is the sending
 * dispatch's abort, read immediately before the POST: once it aborted, nothing is posted and a deny
 * is queued, whatever was decided (Task 5h.B review, finding 4). `okLine`, when given, is the one
 * line written once the broker accepted the answer, in place of the usual one (a deny sent from the
 * step that decided it, which says why and when: the Task 2f review's M8). Never throws.
 */
export async function answerApproval(
  $: EngineInterface,
  a: RosterAgent,
  b: Binding,
  decision: 'allow' | 'deny',
  why: string,
  via: AnswerVia = 'tool.call',
  isAborted?: () => boolean,
  okLine?: string,
): Promise<AnswerOutcome> {
  if (b.isSent) return 'already'
  b.isSent = true
  const sending = sendAnswer($, a, b, decision, why, via, isAborted, okLine)
  b.sending = sending
  try {
    return await sending
  } finally {
    if (b.sending === sending) b.sending = undefined
  }
}

async function sendAnswer($: EngineInterface, a: RosterAgent, b: Binding, decision: 'allow' | 'deny', why: string, via: AnswerVia, isAborted?: () => boolean, okLine?: string): Promise<AnswerOutcome> {
  const what = describeBinding(b)
  await logDecision($, b, 'answer', decision, why)
  const link = currentLink()
  if (link === undefined || a.brokerId === undefined) {
    a.transcript.lines.push(`The answer to Codex's request for ${what} could not be sent (the broker is unavailable); the broker declines the request after its timeout.`)
    return 'unsent'
  }
  // The last abort check, with no await between it and the POST (review finding 4): an abort that
  // came while the line above was written turns the answer, an allow too, into a queued deny.
  if (isAborted?.() === true) {
    b.isSent = false
    queueDeny(a, b, 'the approval call was aborted')
    await logDecision($, b, 'answer', 'deny', `queued: the approval call was aborted before its ${decision} was posted`)
    return 'queued'
  }
  const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/approvals/${b.approvalId}`, { decision }, a.from)
  if (r.kind === 'down') {
    // Queued before the line is written, so a flush that reads the bindings meanwhile finds it (review finding 1).
    b.isSent = false
    queueDeny(a, b, why)
  }
  await logCall($, a, 'AnswerApproval', r, { approvalId: b.approvalId, decision, via })
  if (r.kind === 'ok') {
    b.isDelivered = true
    if (okLine !== undefined) a.transcript.lines.push(okLine)
    else if (decision === 'allow') a.transcript.lines.push(`Codex's request for ${what}: allowed once.`)
    else if (via === 'tool.call') a.transcript.lines.push(`Codex's request for ${what}: denied (${why}); the Codex turn continues.`)
    else a.transcript.lines.push(`Codex's request for ${what}: denied (${why}); the deny was sent when ${via === 'turn.complete' ? 'this agent was aborted' : "this agent's next step started"}.`)
    return 'sent'
  }
  if (r.kind === 'down') {
    // Not delivered, and the broker may still hold the request: a deny goes at the turn's abort or
    // its next step, from a dispatch of its own (row 128). Never an allow, whatever was decided.
    // It was queued above, before the line.
    a.transcript.lines.push(`The ${decision} answer to Codex's request for ${what} was not delivered (${describe(r)}); a deny is sent in its place when this agent is aborted or takes its next step.`)
    return 'queued'
  }
  if (decision === 'allow' && r.kind === 'http' && r.status === 409 && r.code === 'codex-untested') {
    // R4 (M2c Task 3 remediation): the broker held the request and declined it for Codex's state.
    a.transcript.lines.push(`Your Allow for ${what} had no effect: the broker declined the request because the Codex approval relay does not act on this Codex (${describe(r)}), so Codex did not run it.`)
    return 'sent'
  }
  if (decision === 'allow' && r.kind === 'http' && (r.status === 404 || r.status === 409)) {
    a.transcript.lines.push(`Your Allow for ${what} had no effect: the broker no longer held the request (${describe(r)}), so Codex did not run it with your approval.`)
    return 'sent'
  }
  a.transcript.lines.push(`The ${decision} answer to Codex's request for ${what} was not delivered (${describe(r)}); the broker declines the request after its timeout.`)
  return 'sent'
}

const LATE = Symbol('late')

/** `p`'s value, or `LATE` once `ms` passed on `$.clock`. */
async function within<T>($: Pick<EngineInterface, 'clock'>, p: Promise<T>, ms: number): Promise<T | typeof LATE> {
  let timer: Timer | undefined
  const late = new Promise<typeof LATE>((resolve) => {
    timer = $.clock.after(ms, () => resolve(LATE))
  })
  try {
    return await Promise.race([p, late])
  } finally {
    timer?.cancel()
  }
}

/**
 * Where a flush runs: the turn's abort (`turn.complete`), the first step of the agent's next turn
 * (`turn start`), or a later step of the same turn (`step`). Its answers' lines say `turn.complete`
 * or `step`.
 */
export type FlushPoint = 'turn.complete' | 'turn start' | 'step'

/**
 * The answers a flush sends: the agent's queued denies, and every binding of the agent with no
 * answer sent. At a later step of the same turn, only those an `approve` call took: an unclaimed
 * one is the step's own to answer, as a refused call. At the turn's abort and at the next turn's
 * first step, an unclaimed one too, so none is dropped unanswered (review finding 5). At the
 * turn's abort, also one whose answer is in flight: the flush waits for that POST and sends a deny
 * when it was not delivered (review finding 1).
 */
function dueAnswers(a: RosterAgent, at: FlushPoint): Binding[] {
  const due: Binding[] = [...(a.unsentAnswers ?? [])]
  for (const b of bindings.values()) {
    if (b.agentId !== a.agentId || due.includes(b)) continue
    const isOpen = !b.isSent || (at === 'turn.complete' && b.sending !== undefined)
    if (isOpen && (at !== 'step' || b.isClaimed)) due.push(b)
  }
  return due
}

/** Whether the agent has an answer to flush (`dueAnswers`). */
export function hasUnsentAnswers(a: RosterAgent, at: FlushPoint): boolean {
  return dueAnswers(a, at).length > 0
}

/**
 * Sends the agent's unsent answers (`dueAnswers`) as denies (Task 5h.B, row 128), from a dispatch
 * that is not the aborted `approve` call's. The whole flush, every POST and every wait for one in
 * flight, is bounded by one `ANSWER_ON_ABORT_MS` (review finding 1): what is not settled by then is
 * logged `answerUnconfirmed` and never holds the caller (the Interrupt, `next(e)`). A flush only
 * ever sends `deny`. Never throws.
 */
export async function flushAnswers($: EngineInterface, a: RosterAgent, at: FlushPoint): Promise<void> {
  const due = dueAnswers(a, at)
  a.unsentAnswers = undefined
  if (due.length === 0) return
  const via = at === 'turn.complete' ? 'turn.complete' : 'step'
  const deadline = (await $.clock.now()) + ANSWER_ON_ABORT_MS
  for (const b of due) {
    try {
      await flushOne($, a, b, via, deadline)
    } catch {
      // Logging failed: the next flush point, or the broker's own timeout, answers it.
    }
  }
}

async function flushOne($: EngineInterface, a: RosterAgent, b: Binding, via: Exclude<AnswerVia, 'tool.call'>, deadline: number): Promise<void> {
  const unconfirmed = (stage: string) => writeLine($, eventLog, { t: 'answerUnconfirmed', agentId: b.agentId, approvalId: b.approvalId, via, stage, boundMs: ANSWER_ON_ABORT_MS })
  const remaining = async () => Math.max(0, deadline - (await $.clock.now()))
  // The `approve` call's own answer is in flight: wait for it rather than answer twice. When it
  // was not delivered (a `down`, which queued it, or any other failure), a deny goes in its place.
  if (b.sending !== undefined) {
    if ((await within($, b.sending, await remaining())) === LATE) return unconfirmed('in flight')
    if (b.isSent && b.isDelivered !== true) {
      b.isSent = false
      b.queued ??= "the approval call's answer was not delivered"
    }
  }
  if (b.isSent) {
    if (b.queued === undefined) dropBinding(b)
    return
  }
  const why = b.queued ?? 'this agent was aborted before the answer was sent'
  b.queued = undefined
  const outcome = await within($, answerApproval($, a, b, 'deny', why, via), await remaining())
  if (outcome === LATE) return unconfirmed('sent')
  // A `down` queued it again, for the next flush point.
  if (outcome === 'queued') return
  dropBinding(b)
  const left = a.unsentAnswers?.filter((x) => x !== b)
  a.unsentAnswers = left === undefined || left.length === 0 ? undefined : left
}

/** Answers what the relay does not put to the person, and queues the approvals it does. */
export async function answerRequests($: EngineInterface, a: RosterAgent, link: BrokerLink): Promise<void> {
  const t = a.transcript
  const reqs = t.requests.splice(0, t.requests.length)
  for (const data of reqs) {
    if (data.type === 'input/requested') await answerInput($, a, link, data)
    else await takeApproval($, a, link, data)
  }
}

async function answerInput($: EngineInterface, a: RosterAgent, link: BrokerLink, data: Record<string, unknown>): Promise<void> {
  const wrong = mismatch(SHAPES.InputRequested, data)
  if (wrong !== undefined) {
    a.transcript.lines.push(`Codex sent an input request outside the broker's contract (${wrong}); it was not answered, and the broker answers it with its fail-closed default after its timeout.`)
    return
  }
  const method = data.method as string
  const inputId = data.inputId as string
  const body = failClosedBody(method)
  a.transcript.lines.push(inputLine(method, obj(data.params)))
  if (body === undefined) {
    await writeLine($, eventLog, { t: 'input', agentId: a.agentId, inputId, method, answered: false })
    return
  }
  const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/inputs/${inputId}`, { result: body }, a.from)
  await logCall($, a, 'AnswerInput', r, { inputId, method })
  if (r.kind !== 'ok') a.transcript.lines.push(`That answer was not delivered (${describe(r)}); the broker answers the request with its fail-closed default after its timeout.`)
}

/** What a moved agent's request asked for, in words; a request outside the contract is named as one. */
export function movedAsk(data: Record<string, unknown>): string {
  const isReadable = (data.kind === 'command' || data.kind === 'fileChange') && mismatch(SHAPES.ApprovalRequested, data) === undefined
  const req = data as unknown as ApprovalRequested
  return `Codex asked for ${isReadable ? describeRequest({ kind: req.kind as 'command' | 'fileChange', command: str(req.command), paths: req.kind === 'fileChange' ? pathsOf(req) : req.paths }) : 'a request'}`
}

/**
 * Denies a request of a moved agent's open turn that no engine turn follows (E2, T3-08): the card can
 * only be raised inside the agent's own turn. Whether the broker took the deny.
 */
export async function denyUnattended($: EngineInterface, a: RosterAgent, link: BrokerLink, data: Record<string, unknown>): Promise<boolean> {
  const approvalId = data.approvalId
  if (typeof approvalId !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/.test(approvalId)) return false
  await writeLine($, eventLog, { t: 'approve', stage: 'request', agentId: a.agentId, approvalId, kind: data.kind === 'command' || data.kind === 'fileChange' ? data.kind : null, decision: 'deny', why: 'unattended' })
  const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/approvals/${approvalId}`, { decision: 'deny' }, a.from)
  await logCall($, a, 'AnswerApproval', r, { approvalId, decision: 'deny', via: 'moved' })
  return r.kind === 'ok'
}

async function takeApproval($: EngineInterface, a: RosterAgent, link: BrokerLink, data: Record<string, unknown>): Promise<void> {
  const t = a.transcript
  const stamp = (data as { codexRelay?: unknown }).codexRelay
  const stampProblem = codexStampProblem(stamp)
  const approvalId = (data as { approvalId?: unknown }).approvalId
  // E2 (T3-07): taken already from the moved agent's state.
  if (typeof approvalId === 'string' && a.movedApprovals?.has(approvalId) === true) return
  if (stampProblem !== undefined && typeof approvalId === 'string' && /^[A-Za-z0-9_.:-]{1,200}$/.test(approvalId)) {
    // R5 (M2c Task 3 remediation): every request this mod's broker sends carries the Codex relay
    // state; one without it, or with a state the mod does not know, is denied now, with the reason,
    // never left to the broker's timeout or decided from an older report.
    const kind = (data as { kind?: unknown }).kind
    const what =
      (kind === 'command' || kind === 'fileChange') && mismatch(SHAPES.ApprovalRequested, { ...data, codexRelay: {} }) === undefined
        ? describeRequest({ kind, command: str((data as { command?: unknown }).command), paths: (data as { paths?: string[] }).paths })
        : 'a request'
    t.lines.push(`Codex asked for ${what}. ${codexRelayDenial(stamp)}, so Subagent Roster denied it without asking you, and the Codex turn continues.`)
    await writeLine($, eventLog, { t: 'approve', stage: 'request', agentId: a.agentId, approvalId, kind: typeof kind === 'string' ? safeClip(kind, 40) : null, decision: 'deny', why: 'codex stamp' })
    const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/approvals/${approvalId}`, { decision: 'deny' }, a.from)
    await logCall($, a, 'AnswerApproval', r, { approvalId, decision: 'deny', via: 'tool.call' })
    return
  }
  const wrong = mismatch(SHAPES.ApprovalRequested, data)
  if (wrong !== undefined) {
    t.lines.push(`Codex sent an approval request outside the broker's contract (${wrong}); it was not put to you, and the broker declines it after its timeout.`)
    return
  }
  const req = data as unknown as ApprovalRequested
  // What came (M2c Task 7e, B4): whether the broker stamped it a parity ask, and whether it had a reason.
  void writeLine($, eventLog, { t: 'approvalSeen', agentId: a.agentId, approvalId: req.approvalId, kind: req.kind, parityAsk: req.parityAsk === true, hasReason: typeof req.reason === 'string' && req.reason !== '', isRoot: a.threadId === undefined ? null : req.threadId === a.threadId, inCwd: runsWhereChecked(str(req.cwd) ?? a.cwd, a.cwd) })
  // Once per request: an agent's events may bring the same request again.
  if (a.approvals.some((q) => q.req.approvalId === req.approvalId) || [...bindings.values()].some((b) => b.approvalId === req.approvalId && b.agentId === a.agentId)) return
  const deny = async (line: string, why: string) => {
    t.lines.push(line)
    await writeLine($, eventLog, { t: 'approve', stage: 'request', agentId: a.agentId, approvalId: req.approvalId, kind: req.kind, decision: 'deny', why })
    const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/approvals/${req.approvalId}`, { decision: 'deny' }, a.from)
    await logCall($, a, 'AnswerApproval', r, { approvalId: req.approvalId, decision: 'deny', via: 'tool.call' })
  }
  const what = req.kind === 'command' || req.kind === 'fileChange' ? describeRequest({ kind: req.kind, command: str(req.command), paths: req.kind === 'fileChange' ? pathsOf(req) : req.paths }) : `a ${safeClip(req.kind, 40)} request`
  // E2 (T3-13): a moved agent's turn, where what this session forbids is not known, or it asks nobody.
  if (a.relayRefusal !== undefined) {
    return deny(`Codex asked for ${what}. ${a.relayRefusal}, so Subagent Roster denied it without asking you, and the Codex turn continues.`, 'moved')
  }
  if (a.mode === 'auto' && a.isAutoSwitched === true) {
    // The continuation of a turn auto mode was switched on during (Task 5j.B): at most one switch.
    return deny(
      `Codex asked for ${what}. This agent's turn was continued in auto mode once already, after auto mode was switched on during it; a relayed request gets no verdict there, so Subagent Roster denied it and the Codex turn continues; Codex's own auto review decides in auto mode.`,
      'auto mode (switched)',
    )
  }
  if (a.mode === 'auto') {
    return deny(
      `Codex asked for ${what}. This agent's latest turn runs in auto mode, where a relayed request gets no verdict, so Subagent Roster denied it and the Codex turn continues; in auto mode Codex's own auto review decides.`,
      'auto mode',
    )
  }
  if (req.kind !== 'command' && req.kind !== 'fileChange') {
    return deny(`Codex asked for ${what}, which Subagent Roster does not relay; it was denied and the Codex turn continues.`, 'unknown kind')
  }
  if (req.threadId === t.rootThread && req.turnId !== t.turnId) {
    // Codex fails a request pending at a turn transition itself (row 87); nobody declines it.
    t.lines.push(`Codex's request for ${what} came from a turn that is over; it was not put to you: Codex ended that turn, so the request is void.`)
    return
  }
  // Owner decision 23 (M2c Task 3): on an unmeasured Codex the relay acts only when its protocol
  // subset matched and its sandbox canary passed; otherwise every request is denied, with the reason.
  const untested = codexRelayDenial((data as { codexRelay?: unknown }).codexRelay)
  if (untested !== undefined) {
    return deny(`Codex asked for ${what}. ${untested}, so Subagent Roster denied it without asking you, and the Codex turn continues.`, 'codex untested')
  }
  const escape = a.turnSettings?.escape
  // A parity ask (owner decision 41; `parityAsk`) is Codex asking before a command it runs in its
  // sandbox, never an escape: the prohibition does not deny it.
  if (escape !== undefined && req.kind === 'command' && req.parityAsk !== true) {
    // Owner decision 29 as amended: a command escalation, from any thread of the agent, is the
    // escape Claude Code's settings forbid (`settings.ts` `escapeOf`). Denied before any card, as
    // Claude Code ignores `dangerouslyDisableSandbox` there. A file change is not one: it goes on.
    return deny(`Codex asked to run ${what} outside its sandbox. ${escape.why}, so Subagent Roster denied it without asking you, and the Codex turn continues.`, escape.tag)
  }
  a.approvals.push({ req, deadline: (await $.clock.now()) + req.timeoutMs })
}

// ---------------------------------------------------------------------------------------------
// The serving `tool.call`.

const TIMED_OUT = Symbol('timed out')
type Settled<T> = { value: T } | { error: unknown }

/** What a call settles with, a synchronous throw included; it never rejects. */
function settled<T>(start: () => Promise<T>): Promise<Settled<T>> {
  try {
    return start().then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    )
  } catch (error) {
    return Promise.resolve({ error })
  }
}

/** A promise `$.clock.after` resolves at the request's deadline, and its cancel. */
function deadlineTimer($: Pick<EngineInterface, 'clock'>, ms: number): { fired: Promise<typeof TIMED_OUT>; cancel: () => void } {
  let fire: (x: typeof TIMED_OUT) => void = () => undefined
  const fired = new Promise<typeof TIMED_OUT>((resolve) => {
    fire = resolve
  })
  const timer: Timer = $.clock.after(ms, () => fire(TIMED_OUT))
  return { fired, cancel: () => timer.cancel() }
}

const TURN_OVER = Symbol('turn over')

/**
 * Keeps reading the agent's events while a card is pending, so the broker's queue never drops
 * them. `over` resolves once it has read the end of the turn or of the agent: the request is void
 * then (Codex fails it itself, row 87). `stop` ends it after the poll in flight, whose page is
 * folded in too. `halt` starts no new poll from now on, without waiting: the serving hook calls it
 * once its decision is made, before the answer goes out, so the answer's reply never races the
 * loop into a fresh long-poll that `stop` would then wait out (Task 5h.B).
 */
function startDrain($: EngineInterface, a: RosterAgent, model: string): { over: Promise<typeof TURN_OVER>; halt: () => void; stop: () => Promise<void> } {
  let isStopped = false
  let end: (x: typeof TURN_OVER) => void = () => undefined
  const over = new Promise<typeof TURN_OVER>((resolve) => {
    end = resolve
  })
  const done = (async () => {
    while (!isStopped && a.brokerId !== undefined) {
      if (a.final !== undefined || a.isEnded) {
        end(TURN_OVER)
        return
      }
      const link = currentLink()
      if (link === undefined) return
      const after = a.transcript.cursor
      const r = await callAgent<AgentEventsPage>($, link, 'GET', `/agents/${a.brokerId}/events?after=${after}&wait=${MAX_WAIT_SECS}`, undefined, a.from)
      // Anything but a page is left to the next carrier poll, which handles errors and restarts.
      if (r.kind !== 'ok' || mismatch(SHAPES.AgentEventsPage, r.body) !== undefined) return
      // Dogfood E4, fix round 2: a page that ends the turn at a usage limit is left unread for the
      // carrier's poll, whose continue follows the turn the broker moved it to; the request is void.
      if (a.wokenTurn === undefined && owesContinue(a.transcript, r.body.events)) {
        // A3a (the review of the whole branch, WB-1): the page left unread has its marks noted here:
        // the broker's queue may drop them before the carrier's poll.
        await noteSystemMarks($, a, r.body.events)
        end(TURN_OVER)
        return
      }
      // A4 (feature fix round 1, I2): this page moves the cursor the carrier reads from, so its facts are noted here.
      noteFacts(a, r.body.events, after)
      absorb(a, after, r.body, model)
      // A5a Task 10 (fix round 1): every fold takes its blocks in its own step (none for a Codex agent).
      void noteBlocksOf($, a)
      // A3a (fix round 1, T1-6): a marked move on this page raises its notice, once.
      await noteSystemMarks($, a, r.body.events)
      await noteCodexOf($, a)
      await answerRequests($, a, link)
    }
  })().catch(() => undefined)
  return {
    over,
    halt: () => {
      isStopped = true
    },
    stop: async () => {
      isStopped = true
      await done
    },
  }
}

type ToolEvent = { tool: string; tool_use_id?: string; agentId?: string } & Record<string, unknown>
/**
 * The `approve` call's answer: a deny, or the decision as a short string. A tool registered with
 * `$.tool.register` answers a string or content blocks; core refuses an object (row 95).
 */
type Answer = { deny: string } | { result: 'allow' | 'deny' | 'timeout' | 'void' | 'auto' }

/**
 * Starts the switch to auto mode (Task 5j.B) from the `approve` call's own dispatch: the Interrupt,
 * read for its outcome. True when the broker accepted it: then nothing is answered (Codex fails the
 * pending request at the turn's end itself, row 87) and the agent's next step continues the turn
 * in auto mode. False when there is no broker, or the Interrupt failed: the caller denies.
 */
async function startSwitch($: EngineInterface, a: RosterAgent, b: Binding): Promise<boolean> {
  const link = currentLink()
  if (link === undefined || a.brokerId === undefined) return false
  const turnId = a.transcript.turnId
  const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/interrupt`, undefined, a.from)
  await logCall($, a, 'Interrupt', r, { reason: 'auto switch', approvalId: b.approvalId })
  if (r.kind !== 'ok') return false
  a.autoSwitch = { binding: b, turnId }
  a.isAutoSwitched = true
  // The binding is settled by the switch: no flush answers it.
  b.isSent = true
  await logDecision($, b, 'answer', 'switch', 'no verdict: auto mode was switched on during this turn')
  return true
}

/**
 * The serving `tool.call` of `approve`. `next(e)` raises the check and the card beneath; only the
 * pass signal after the mod's own ask allows. The broker's own deadline, and the turn's end read
 * by the drain, win over a late answer.
 */
export async function serveApprove($: EngineInterface, e: ToolEvent, next: ((e: ToolEvent) => Promise<unknown>) & { readonly signal?: AbortSignal }, model: string): Promise<Answer> {
  const id = e.tool_use_id
  const b = bound(id, e.agentId, callArgs(e))
  const a = b === undefined ? undefined : agents.get(b.agentId)
  if (id === undefined || b === undefined || a === undefined || b.isClaimed) return { deny: FORGED }
  b.isClaimed = true
  // Read afresh at each point: the dispatch may abort while anything here waits.
  const isAborted = (): boolean => next.signal?.aborted === true
  if (a.approveCallId === id) a.approveCallId = undefined
  const what = describeBinding(b)
  const timer = deadlineTimer($, Math.max(0, b.deadline - (await $.clock.now())))
  const drain = startDrain($, a, model)
  const timedOut = async (): Promise<Answer> => {
    a.transcript.lines.push(`Codex's request for ${what}: the broker declined this request after ${Math.round(b.timeoutMs / 1000)} s; your answer was not used.`)
    await logDecision($, b, 'answer', 'none', 'the broker declined it at its timeout')
    return { result: 'timeout' }
  }
  // Returning with `next(e)` pending aborts what runs beneath it: the card closes.
  const turnOver = async (): Promise<Answer> => {
    a.transcript.lines.push(`Codex's request for ${what}: Codex ended that turn, so the request is void; your answer was not used.`)
    await logDecision($, b, 'answer', 'none', 'Codex ended the turn')
    return { result: 'void' }
  }
  // This call's dispatch was aborted (Desktop's Deny, ctrl+x ctrl+k, row 128): on 2.1.321 a POST
  // from it is cut, so nothing is posted here. A deny is queued, never an allow, and the binding is
  // kept; the turn's abort (`turn.complete`) or its next step sends it. One those already sent is
  // not queued again.
  const aborted = async (): Promise<Answer> => {
    if (!b.isSent) queueDeny(a, b, 'the approval call was aborted')
    await logDecision($, b, 'answer', 'deny', b.isSent ? 'the approval call was aborted; the deny was already sent' : 'queued: the approval call was aborted')
    return { result: 'deny' }
  }
  try {
    // The approve step probe (kept for the measurement rows, Task 2g): the clock is read only under it
    // (Task 2d review, M1; pinned by a row since the Task 2f review, M3), and so is the verdict line.
    const isProbed = isApproveStepOn()
    const startedAt = isProbed ? await $.clock.now() : 0
    const first = await Promise.race([settled(() => next(e)), timer.fired, drain.over])
    if (first === TIMED_OUT) return await timedOut()
    if (first === TURN_OVER) return await turnOver()
    // A deny is queued for this call already (its answer came back `down`, or the turn's abort
    // flushed one that did): it stays a deny, and no second answer goes (integration review M1, FQ3).
    if (isAborted() || b.queued !== undefined) return await aborted()
    let decision: 'allow' | 'deny' = 'deny'
    let why = 'Claude Code denied it'
    if ('error' in first) {
      why = `the permission check failed: ${safeClip(errorText(first.error), 300)}`
    } else if (isPassSignal(first.value, currentEngineVersion(), recordedStrings(b)) && b.verdict === 'ask') {
      // Core's pass signal counts only after the mod's own check asked for this very call: after
      // a deny, or with no check at all, the same text is a deny (review F1).
      decision = 'allow'
      why = 'allowed once'
    } else {
      const text = textOf(obj(first.value))
      if (b.verdict === 'ask' && looksLikeNoVerdict(text, recordedStrings(b))) {
        // Words of the no-verdict that are not its whole sentence (decision 0003 §3): the switch's
        // canary fails it for the process, and the text is answered as a deny with the reason shown.
        await markFailed($, 'autoSwitch', 'noVerdictSentence', "auto mode's no-verdict did not read as core's whole sentence", true, a)
        why = reasonShown(text)
      } else if (b.verdict === 'ask' && isNoVerdict(text)) {
        // Auto mode was switched on during this turn (Task 5j.B, row 137): the classifier's text is
        // never forwarded. Once per turn, in a turn not already in auto, the turn is continued in
        // auto mode; otherwise a deny with the mod's own reason. The whole-sentence match is the
        // switch's run-time check (decision 0003 §3); a switch that failed it earlier does not act.
        await markChecked($, 'autoSwitch', 'noVerdictSentence', "auto mode's no-verdict read as core's whole sentence")
        const escape = a.turnSettings?.escape
        if (escape !== undefined) {
          // Owner decision 29 as amended again (rows 165-168): a continuation in auto would hand
          // Codex's own review every later request of the turn, its command escapes included. The
          // request (a file change: a command was denied before any card) is denied with the reason
          // shown. Auto mode cannot judge it (row 167), and `$.ui.ask` is no approval: a plugin
          // beneath can answer it with no person (row 168; decision 0003, Alternatives). The deny
          // goes through the common path below, so an aborted call queues it (its line then says
          // when it was sent).
          why = autoFileChangeWhy(escape)
        } else if (!canAct('autoSwitch')) why = SWITCH_FAILED
        else if (a.mode === 'auto') why = ALREADY_AUTO
        else if (a.isAutoSwitched === true) why = SWITCHED_ONCE
        else {
          if (isAborted()) return await aborted()
          drain.halt()
          if (await startSwitch($, a, b)) return { result: 'auto' }
          why = SWITCH_FALLBACK
        }
      } else if (b.verdict === 'ask' && b.askReason !== undefined && obj(first.value)?.isError === true && text.includes(b.askReason)) {
        // The check asked, but nobody was shown the call: core handed the ask's own reason back.
        // Denied with the reason shown (owner decision 34; the Task 2c review's O8). Decision 0002
        // §4's `$.ui.ask` fallback is retired: a plugin beneath can answer `$.ui.ask` with no person
        // (row 168), so nothing here asks again. The ask's reason is not shown as the denial's: it
        // is the mod's own question, not why the request was denied.
        why = NOBODY_SHOWN
      } else if (text !== '') {
        // The classifier's text is never forwarded, whatever the check said (Task 5j.B). Any other
        // text is core's, a hook's or the mod's own check reason echoed: it reaches the person's
        // line only, never Codex or the broker, made safe there, since it may quote Codex's request
        // (integration review M4; 5j.B m6). The mod's own reason keeps its code spans, whose
        // contents `quoted` already made safe; any other text has its backticks made quotes.
        why = isNoVerdict(text) ? 'auto mode gave this relayed request no verdict, so Subagent Roster denied it' : reasonShown(text)
      }
    }
    if (isProbed) {
      // The approve step probe: core's answer is logged, and the probe never allows (measurement only).
      const value = 'error' in first ? undefined : obj(first.value)
      const text = 'error' in first ? `thrown: ${errorText(first.error)}` : textOf(value)
      await logApproveStep($, 'verdict', {
        agentId: a.agentId,
        approvalId: b.approvalId,
        kind: b.input.kind,
        viaModel: b.viaModel === true,
        checkVerdict: b.verdict ?? null,
        isError: value?.isError === true,
        isPass: decision === 'allow',
        isPassSentence: 'error' in first ? false : isPassSignal(first.value, currentEngineVersion(), recordedStrings(b)),
        isNoVerdict: isNoVerdict(text),
        text: shown(text),
        ms: (await $.clock.now()) - startedAt,
        relay: { decision, why: shown(why, 300) },
      })
      if (decision === 'allow') why = 'the approve step probe never allows; Claude Code allowed this call'
      decision = 'deny'
    }
    if (isAborted() || b.queued !== undefined) return await aborted()
    drain.halt()
    const outcome = await answerApproval($, a, b, decision, why, 'tool.call', isAborted)
    // Queued after a `down`, or after an abort read just before the POST (finding 4), or answered meanwhile from the turn's abort: either way a deny.
    return { result: outcome === 'queued' || outcome === 'already' ? 'deny' : decision }
  } finally {
    timer.cancel()
    await drain.stop()
    // A queued deny keeps its binding until a flush sends it.
    if (b.queued === undefined) bindings.delete(id)
  }
}

/** The serving hook's `.catch`: a recorded call is answered `deny` at once; anything else is denied. */
export async function serveCaught($: EngineInterface, e: ToolEvent): Promise<Answer> {
  const id = e.tool_use_id
  const b = bound(id, e.agentId, callArgs(e))
  const a = b === undefined ? undefined : agents.get(b.agentId)
  if (id === undefined || b === undefined || a === undefined) return { deny: FORGED }
  bindings.delete(id)
  if (!b.isSent) await answerApproval($, a, b, 'deny', 'the relay failed')
  return { result: 'deny' }
}
