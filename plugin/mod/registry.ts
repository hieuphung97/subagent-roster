// The dependency registry (decision 0003 §3; plan M2c Task 2). Every undocumented Claude Code
// behaviour the mod relies on has one entry here, and this file is the one place a new engine
// dependency is declared: new code that depends on engine behaviour adds an entry (and, when it
// adds a feature, a capability). Codex's entries, which the broker relies on, are Task 3's.
//
// - A capability is a feature the person can lose. Its class decides what it does when it is not
//   known to work (`capability.ts`): a safety capability acts when `measured` or `checked`, and
//   also when `assumed` (a release version; decision 0007 §1, D2) unless it is the
//   approval relay or the auto-session card, and otherwise takes its fail-closed outcome, visibly;
//   a cost capability runs unless `failed`, labelled "not yet tested on this version" while
//   `assumed` or `unverified`; a render capability always runs.
// - A dependency names the strings or shapes it relies on, its measurement rows (`row N` of
//   docs/research/measurements/m2-codex-process-model.md), the Claude Code versions it was measured
//   on (`versions`, with `basis` saying how: a live row, a card pass, or a binary reading checked by
//   a second reader, as decision 0003 §2 admitted 2.1.322), its run-time check, and its fail-closed
//   outcome. An entry with a run-time check lists no version: its check decides on every version
//   (V2). The one exception is an entry whose check runs only where its capability acts
//   (`checkOnlyWhereMeasured`: the auto-session card's `model-step-ask-card`), since such a check
//   cannot decide a version the capability is not measured on; it keeps its list. Core swap's
//   `session-version` has a check from V2 Task 6's fix round 1 (`sessionVersionReply`) and keeps its
//   list until V2's Task 3 empties it; the list decides nothing meanwhile.
//   D1 (design 5.3) gave the other four core swap entries their in-use checks (`stepShape`,
//   `spawnBinding`, `agentToolFields`, `foreignAgent`), so every core swap entry is decided by its
//   check on every version. A capability is
//   `measured` on a version only when every dependency that decides it with no run-time check, or
//   with such a check, lists that version (`measuredOn`); one whose every deciding dependency has a
//   check that decides is measured on no version, and its check alone moves its state. V2 deleted the entries
//   that were recorded but decided no capability's state (`decides: false`), with the branches only
//   their versions selected; git keeps them. Codex's entries keep the field.
// - Every version list here comes from the version table, `versions/table.json` (decision 0004 call
//   25), through the generated `versions.gen.ts`: each entry's `versions` by its id
//   (`DEPENDENCY_VERSIONS`). `TESTED.coreSwap` (gate.ts) is not computed: it is the table's pin,
//   `gate.claudeCli`, as both floor and top (V2).
//   `PASS_SIGNAL_VERSIONS` (relay.ts) is the pass sentence's, the same generated array;
//   `registry.test.ts` asserts both. The lists are records of what was measured; every list stays
//   hand-raised, in the table: a version joins it only after it is measured (row 164: the
//   structural pass signal is not available, so the list stays the approval relay's gate, and the
//   confirm-only probe is advisory). A text learned at run time is never adopted.
//
// The registry is data only: it imports nothing of the mod but the generated `versions.gen.ts`
// (which imports nothing), so the gate, the relay, the pane and the tests read the same entries.

import { DEPENDENCY_VERSIONS, MEASURED_CODEX_VERSIONS } from './versions.gen'

/** The engine a dependency belongs to. Codex's entries are the broker's (M2c Task 3: `CODEX_DEPENDENCIES`). */
export type EngineName = 'claude-code' | 'codex'

/** What a capability does when it is not known to work (decision 0003 §3, owner decision 21). */
export type CapabilityClass = 'safety' | 'cost' | 'render'

/** A feature whose state is tracked per process. Core swap itself is the version gate's (gate.ts). */
export type CapabilityId = 'approvalRelay' | 'autoSwitch' | 'autoCard' | 'denyMirror' | 'sandbox' | 'governance' | 'handback' | 'steer' | 'stopKill' | 'park' | 'carrierRows'

/**
 * A run-time check (it can make a capability `checked`, and its disagreement `failed`) or an in-use
 * canary (it can only make one `failed`):
 * - `settingsShape`: every key under `sandbox`, `sandbox.network`, `sandbox.filesystem` and
 *   `permissions`, and every policy switch, is one the measured binaries' schema has and the mod
 *   reads as known, of its documented type (`settings.ts` `shapeError` and its key tables, where a
 *   key that narrows something the mod does not translate is named deliberately unknown with its
 *   reason, and read by value where only some of its values narrow: Task 2b, R3); re-run at every
 *   spawn and resume, so a later read that passes moves the capability back to `checked`;
 * - `toolCheckShape`: `$.tool.check`'s answer is `{decision: allow|ask|deny}` with only the
 *   documented fields; an unknown shape counts as a deny and fails the deny-rule mirror for the
 *   process;
 * - `noVerdictSentence`: auto mode's no-verdict text matched as core's whole sentence; a text that
 *   opens with its words but is not the sentence fails the auto switch for the process, unless the
 *   request's own text carries those words (Codex wrote them; remediation M1);
 * - `handbackCanary`: at a new auto-mode agent's first step, its messages carry the hand-back
 *   reminder or its countermand; neither fails the hand-back for the process;
 * - `killedStatusCanary`: after an aborted turn, the agent's `$.agent.list()` status is a documented
 *   `AgentStatus` or absent (a continuation, row 163); anything else fails the stop and kill
 *   mapping for the process;
 * - `toolListShape`: every entry of `$.tool.list()` has a string `name`; an entry without one fails
 *   the sandbox and network translation for the process (remediation M4);
 * - `turnReasonCanary`: `turn.complete`'s `reason` is one of `answer`, `aborted`, `refusal` and
 *   `error`; any other fails the stop and kill mapping for the process (remediation M4).
 *
 * - `approveStepShape`: the auto-session card's model step (M2c Task 2g, owner decision 35): every
 *   chunk the engine's model request streamed is one of the documented `TurnStepChunk` kinds, and the
 *   relay's check of the call it emitted names an approver Claude Code documents (`person`, `host`)
 *   or none; anything else fails the card for the process, and the request is denied. It runs only
 *   where the card acts (`measured` or `checked`), so on a version the card was not measured on it
 *   never makes it `checked`: whether Claude Code treats a model step's call on the mod's own ask as
 *   person-only (row 171) cannot be read at run time, so such a version stays on the strict side.
 *
 * - `sessionVersionReply`: core swap's `session-version` (V2 Task 6, fix round 1, T6-1). At each
 *   session start, `$.session.version()`'s reply is an object whose `version` reads as
 *   `major.minor.patch` (`gate.ts` `readVersionReply`, which reads it once for the check and the gate). It fails where the gate reads the version as
 *   unreadable, and the gate then turns core swap off. Core swap is the gate's, so no capability
 *   state moves; `/roster doctor` shows the result.
 *
 * Core swap's four in-use checks (D1, design 5.3). Each runs where its dependency is used, on every
 * version. A shape check that fails is a broken engine contract: it fails that turn or call with the
 * reason and turns core swap off for the process (`link.ts` `failCoreSwap`); the next Agent call is
 * refused under Pool and runs natively only when the routing choice was read as native (V2's M3-3).
 * Agents already routed, and their steps, stay the mod's. `/roster doctor` shows each result.
 * - `stepShape`: core swap's `core-swap-step`. A step of an agent the mod may own has a non-empty
 *   string `agentId`, a string `turnId` and a whole `index` from 0. Another shape fails the turn
 *   (`roster.ts` `stepShapeProblem`).
 * - `spawnBinding`: core swap's `spawn-binding`. A step 0 binds to its spawn by today's rules. A
 *   step 0 of an agent listed with a Roster type, while no spawn of its engine is on record, fails
 *   its turn and the check. An ambiguous binding refuses that turn only and fails nothing (D1,
 *   design 5.3, Control's call). A step 0 with no agent id on a subagent's turn, or listed with a
 *   type that is not a string, fails the check too. A step 0 whose agent is not listed, or whose
 *   list read throws, is refused and fails nothing: the mod cannot tell whose step it is.
 * - `agentToolFields`: core swap's `agent-tool-fields`. An `agent.spawn` the mod routes has a
 *   non-empty string `subagentType` and `tool_use_id`; a new spawn a string `prompt`; a resume a
 *   non-empty string `agentId`; and `description` and `name`, when present, are strings. A missing or
 *   mistyped one refuses the call with the reason and fails the check (`roster.ts`
 *   `spawnFieldProblem`). Every other field passes untouched.
 * - `foreignAgent`: core swap's `foreign-agent`. A resume of an agent this process has no record of
 *   resolves its owner: the broker, the mark and the agent list. While the broker cannot be reached,
 *   or the list cannot be read, the resume is refused with the reason; that fails nothing.
 *
 * `toolCheckShape` has two consumers: the deny-rule mirror, and the WebFetch probe of the sandbox
 * and network translation, whose unknown answer is no allow and fails the translation (I2).
 */
export type CheckId = 'settingsShape' | 'toolCheckShape' | 'noVerdictSentence' | 'handbackCanary' | 'killedStatusCanary' | 'toolListShape' | 'turnReasonCanary' | 'approveStepShape' | 'sessionVersionReply' | 'stepShape' | 'spawnBinding' | 'agentToolFields' | 'foreignAgent'

export type Capability = {
  readonly id: CapabilityId
  /** What the person reads: `approval relay`. */
  readonly label: string
  readonly class: CapabilityClass
  /** The run-time check that makes it `checked` on a version it was not measured on; none for the approval relay (row 164). */
  readonly check?: CheckId
  /**
   * Set when the check runs only where the capability acts (the auto-session card's
   * `approveStepShape`), so it never makes it `checked` on a version it was not measured on: there it
   * takes its fail-closed outcome, as a capability with no check does.
   */
  readonly checkOnlyWhereMeasured?: true
  /** The in-use canaries that move it to `failed`. */
  readonly canaries: readonly CheckId[]
  /** What it does when it does not act: the fail-closed outcome (safety), or what turning it off means (cost). */
  readonly outcome: string
  /**
   * The capability every use of this one goes through first, when there is one: the auto switch and
   * the deny-rule mirror act only on an approval the relay did not deny already, so while the relay
   * cannot act they are not reached, and the status line does not call them checked (remediation M3).
   */
  readonly reachedThrough?: CapabilityId
}

export type Dependency = {
  readonly id: string
  readonly engine: EngineName
  /** The capability it belongs to, or `coreSwap` (the version gate's own dependencies). */
  readonly capability: CapabilityId | 'coreSwap'
  /** The strings or shapes it relies on, as the mod reads them. */
  readonly reliesOn: readonly string[]
  /** Its measurement rows. */
  readonly rows: readonly number[]
  /** The Claude Code versions it was measured on (`basis` says how). */
  readonly versions: readonly string[]
  readonly basis: string
  /** Its run-time check or in-use canary, if it has one. */
  readonly check: CheckId | null
  /** What happens when it does not hold: the mod's fail-closed outcome. */
  readonly outcome: string
  /** Where the mod depends on it. */
  readonly sites: readonly string[]
  /** False for a dependency that is recorded but decides no capability's state (observed only, or handled both ways). V2 Task 4 deleted every Claude entry that set it; the Codex entries keep it. */
  readonly decides?: false
  /**
   * The versions on which its reading was measured and did not hold (decision 0003 §3: a measured
   * failure, not merely an unmeasured version): its capability is `failed` there, so a cost
   * capability does not run (the Task 5 remediation; Control's decision on the 2.1.322 claim reading).
   * `/roster doctor` prints each under the entry.
   */
  readonly failedOn?: readonly { readonly version: string; readonly reading: string; readonly basis: string }[]
  /**
   * Core values this dependency consumes that no run-time check classifies, each deliberately, with
   * the reason (remediation M4): what an unknown value is read as, and why that is safe.
   */
  readonly unclassified?: readonly { readonly value: string; readonly why: string }[]
}

/** The capabilities, in the order the matrix draws them: safety, then cost, then render. */
export const CAPABILITIES: readonly Capability[] = [
  {
    id: 'approvalRelay',
    label: 'approval relay',
    class: 'safety',
    canaries: [],
    outcome: 'every relayed Codex approval request is denied, naming the version',
  },
  {
    id: 'autoSwitch',
    label: 'auto switch',
    class: 'safety',
    check: 'noVerdictSentence',
    canaries: ['noVerdictSentence'],
    outcome: "auto mode's no-verdict is answered as a deny, with the reason shown, and the turn is not continued in auto mode",
    reachedThrough: 'approvalRelay',
  },
  {
    id: 'autoCard',
    label: 'auto-session card',
    class: 'safety',
    check: 'approveStepShape',
    checkOnlyWhereMeasured: true,
    canaries: ['approveStepShape'],
    outcome:
      'a Codex file change outside its writable roots, in an auto session where a Codex command may not leave its sandbox, is denied with the reason shown and put to nobody',
    reachedThrough: 'approvalRelay',
  },
  {
    id: 'denyMirror',
    label: 'deny-rule mirror',
    class: 'safety',
    check: 'toolCheckShape',
    canaries: ['toolCheckShape'],
    outcome: "a permission check answer of a shape the mod does not know counts as a deny, so the Codex request is denied",
    reachedThrough: 'approvalRelay',
  },
  {
    id: 'sandbox',
    label: 'sandbox and network translation',
    class: 'safety',
    check: 'settingsShape',
    canaries: ['toolCheckShape', 'toolListShape'],
    outcome: 'the Codex agent runs sandboxed with the network off',
  },
  {
    id: 'governance',
    label: 'governance refusal',
    class: 'safety',
    check: 'settingsShape',
    canaries: [],
    outcome: "the Codex agent runs sandboxed with the network off, and a managed-settings refusal stands",
  },
  {
    id: 'handback',
    label: 'hand-back',
    class: 'cost',
    canaries: ['handbackCanary'],
    outcome: "the hand-back state is read as unknown: the final ends the turn, and the report is handed back only once Claude Code bounces it",
  },
  {
    id: 'steer',
    label: 'steer and held messages',
    class: 'cost',
    canaries: [],
    outcome: 'a message to a running Codex agent is held for its next turn',
  },
  {
    id: 'stopKill',
    label: 'stop and kill mapping',
    class: 'cost',
    canaries: ['killedStatusCanary', 'turnReasonCanary'],
    outcome: 'a killed agent only has its Codex turn interrupted; its Codex agent runs until TaskStop or the end of the session',
  },
  {
    // M2c Task 4 (decision 0003 §4; owner decision 21: park is cost class).
    id: 'park',
    label: 'park',
    class: 'cost',
    canaries: [],
    outcome: 'a kill or a TaskStop stops the Codex agent for good, as before M2c: its thread is archived, and a later resume answers that it ended',
  },
  {
    id: 'carrierRows',
    label: 'carrier rows',
    class: 'render',
    canaries: [],
    outcome: "Claude Code draws the carrier's rows itself",
  },
]

// Each entry's `versions` comes from the table by its id (`DEPENDENCY_VERSIONS`). The groups the
// readings below name: the four versions whose templates read byte-identical, 2.1.317, 2.1.319,
// 2.1.321 and 2.1.322 (rows 150, and 123 for 2.1.317 and 2.1.319); the four and 2.1.323, admitted by
// M2c Task 2i where its reading held (decision 0003 §2's pattern).
const BINARY_FOUR =
  'live on 2.1.321 (card passes, rows 147-148) and 2.1.322 (rows 151, 164); binary reading of 2.1.317, 2.1.319, 2.1.321 and 2.1.322 checked by a second reader (rows 124, 150)'
/** How M2c Task 2i read 2.1.323: its evidence folder holds each reading beside 2.1.322's. */
const T2I_BINARY = "2.1.323: the same text in M2c Task 2i's binary reading beside 2.1.322's (`task2i/evidence/binary/texts-<version>.txt`)"
const T2I_LIVE = "2.1.323: M2c Task 2i's live rows on the PATH Claude Code 2.1.323 and its plugin test kit (996 rows)"
// The five, and 2.1.325, were admitted by M2c Task 7d (owner decision 27) on the seven deciding
// entries of core swap and the approval relay only: `core-swap-step`, `session-version`,
// `spawn-binding`, `agent-tool-fields`, `foreign-agent`, `pass-sentence` and `mod-ask-card`. Every
// other entry keeps its own versions until it is read on 2.1.325. Desktop bundles 2.1.325, and its
// CLI binary is a different file, so both were read.
/** How M2c Task 7d read 2.1.325: each literal's windows on both binaries against 2.1.323's (`task7d/evidence/`). */
const T7D_BINARY =
  "2.1.325: the same text in M2c Task 7d's binary reading of the CLI's and Desktop's bundled 2.1.325 (two different files) beside 2.1.323's (`task7d/evidence/stage1.md`, `readings/`)"
const T7D_LIVE = "2.1.325: M2c Task 7d's automated card at the admission commit, `auto-tui` on the CLI 2.1.325 and `auto-desktop` on Desktop's bundled 2.1.325, in the scratch home"

// V2 Task 6 (the plan's amendment, item 753): no gate row, automated row or kit row shows any of the
// 14 entries measured on each version on the pinned Claude Code 2.1.346. The kit's rows read the stub's
// answers, not the engine's. Thirteen bases end with this sentence. V2's Task 3 cut their lists to
// `[]` (the floor was the pin then, so each version they listed was below it; D2 has no floor), and `docs/named-limits.md`
// names them as not measured on 2.1.346. The fourteenth, `session-version`, is decided by its
// run-time check from fix round 1 (T6-1); its own basis says so, and its list is `[]` too.
// `model-step-ask-card` keeps its list (2.1.322 and 2.1.323) by the hard rule on the auto-session
// card, though both are below the pin: it is not measured on the pin.
const V2_PIN = "; 2.1.346: no gate, automated or kit row shows it (`docs/research/measurements/2026-12-v2-pin.md`); the kit's rows read the stub, not the engine"

/** Every Claude Code dependency of the mod (the inventory of 2026-11-11, with the skeptics' additions). */
export const DEPENDENCIES: readonly Dependency[] = [
  // ---- The version gate's own dependencies (core swap). Their versions are records: the gate reads its floor, the pin, from the table.
  {
    id: 'core-swap-step',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: [
      '`turn.step` answering a Roster step with synthetic chunks and stops',
      '`$.agent.register` and `agent.offer`',
      'a `$.tool.register` tool result as a string, content blocks or nothing (row 95)',
      'the stand-in model taking a step no hook answers',
    ],
    rows: [53, 95, 118, 123, 151],
    versions: DEPENDENCY_VERSIONS['core-swap-step'],
    basis: `live mod rows on 2.1.319, 2.1.321 (row 123) and 2.1.322 (row 151); Desktop 2.1.317 card steps (rows 110, 116); ${T2I_LIVE}; ${T7D_BINARY} (\`"turn.step"\`, \`agent.register\`, \`agent.offer\`, whose 2.1.325 offer list is first filtered by the managed \`strictPluginOnlyCustomization\`, which spares a plugin's agent but \`skills-dir\`'s, and the output-shape refusal); ${T7D_LIVE}` + V2_PIN,
    check: 'stepShape',
    outcome: 'a step in another shape fails its turn with the reason, and core swap is off for the process (D1, design 5.3)',
    sites: ['roster.ts turn.step', 'roster.ts startRoster', 'roster.ts stepShapeProblem'],
  },
  {
    id: 'session-version',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: ['`$.session.version()` answering `{version, base, builtAt}` with `version` spelled `major.minor.patch`'],
    rows: [123, 139],
    versions: DEPENDENCY_VERSIONS['session-version'],
    basis: `read at every session start of the live rows and card passes on each version (2.1.323: M2c Task 2i's live rows); ${T7D_BINARY} (\`builtAt\`); ${T7D_LIVE}; 2.1.346: no row shows it; its run-time check \`sessionVersionReply\` decides it on every version (\`docs/research/measurements/2026-12-v2-pin.md\`)`,
    check: 'sessionVersionReply',
    outcome: 'an unreadable version turns core swap off, with the reason shown',
    sites: ['register.tsx readGate', 'gate.ts parseVersion'],
  },
  {
    id: 'spawn-binding',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: ['`agent.spawn` and the Agent `tool.call` share `tool_use_id`', "a step 0 matched to its spawn by `turn.start`'s text"],
    rows: [53],
    versions: DEPENDENCY_VERSIONS['spawn-binding'],
    basis: `live mod rows on each version (2.1.323: M2c Task 2i's live rows); ${T7D_BINARY} (\`"agent.spawn"\`); ${T7D_LIVE}` + V2_PIN,
    check: 'spawnBinding',
    outcome: "a step 0 with no recorded spawn fails its turn: 'no spawn or message was recorded'; with no spawn of its engine on record, core swap is off for the process; an unknown step 0 is refused, never handed on (D1, design 5.3)",
    sites: ['roster.ts rosterAgentOf', 'roster.ts turn.step'],
  },
  {
    id: 'agent-tool-fields',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: ['the Agent call\'s `name`, `effort`, `isolation` and `run_in_background`, which a server-side flag changes (rows 122, 133)'],
    rows: [110, 122, 133],
    versions: DEPENDENCY_VERSIONS['agent-tool-fields'],
    basis: `live rows and card passes; the fields vary by feature flag, not by version (2.1.323: M2c Task 2i's live rows); ${T7D_BINARY} (\`run_in_background:\`, \`isolation:\`); ${T7D_LIVE}` + V2_PIN,
    check: 'agentToolFields',
    outcome: "a field the mod needs to route or bind, missing or mistyped, refuses the call with the reason, and core swap is off for the process (D1, design 5.3); a missing name falls back to the engine's own name, a missing effort to the model's default (logged)",
    sites: ['roster.ts tool.call Agent', 'roster.ts agent.spawn spawnFieldProblem', 'steer.ts resolveAgent'],
  },
  {
    id: 'foreign-agent',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: ['a resume of an agent another process started reaches `agent.spawn` with `resume` (rows 111, 127, 143, 162, 163)'],
    rows: [111, 127, 143, 162, 163],
    versions: DEPENDENCY_VERSIONS['foreign-agent'],
    basis: `card passes on 2.1.321 and the owner measurement on 2.1.322; 2.1.323: the plugin test kit's engine rows (roster.test.ts, an agent this process has no record of), M2c Task 2i; 2.1.325: a resume of an agent another process started reached the mod's \`agent.spawn\` live in M2c Task 7a's \`probe-handover-claim\` with both processes on 2.1.325 (row 216) and M2c Task 7c's unpinned takeover rows, and ${T7D_BINARY.slice('2.1.325: '.length)} (\`"agent.spawn"\`); ${T7D_LIVE}` + V2_PIN,
    check: 'foreignAgent',
    outcome: "the turn fails closed with the 'another process' answer, and no broker call is made; a resume whose owner cannot be resolved is refused with the reason (D1, design 5.3)",
    sites: ['roster.ts serveSpawn', 'roster.ts FOREIGN'],
  },

  // ---- Approval relay (safety).
  {
    id: 'pass-sentence',
    engine: 'claude-code',
    capability: 'approvalRelay',
    reliesOn: [
      'core\'s whole sentence on a registered tool no hook served: `subagent-roster registered the tool approve but no tool.call hook answered this call: …` (relay.ts PASS_SENTENCE)',
    ],
    rows: [65, 123, 148, 150, 164],
    versions: DEPENDENCY_VERSIONS['pass-sentence'],
    basis: `a person's Allow once: CLI 2.1.319 and Desktop 2.1.317 (row 65), CLI and Desktop 2.1.321 (rows 123, 148), CLI 2.1.322 (row 164); ${T2I_BINARY}, and a person's Allow once on CLI 2.1.323 in M2c Task 2i's live rows; ${T7D_BINARY}, the confirm-only probe's allow answered with the whole sentence on both 2.1.325 binaries (the Task 7 review's confirm-read.out.txt; no measurement row records it yet), and ${T7D_LIVE.slice('2.1.325: '.length)}: the driver's Allow once on each` + V2_PIN,
    check: null,
    outcome: 'every relayed Codex approval request is denied at the check, naming the version (relay.ts checkApprove)',
    sites: ['relay.ts isPassSignal', 'relay.ts checkApprove'],
    unclassified: [
      {
        value: "a text near the pass sentence that is not the whole sentence",
        why: "a deny with its text shown: the approval relay is pinned to PASS_SIGNAL_VERSIONS and has no run-time check (row 164), a canary could not tell a changed sentence from a hook's or a person's denial that quotes it, and a learned text is never adopted (owner decision 22)",
      },
    ],
  },
  {
    id: 'mod-ask-card',
    engine: 'claude-code',
    capability: 'approvalRelay',
    reliesOn: [
      '`approver` `person` or `host` on the check',
      "the mod's own ask draws Claude Code's card with only Allow once and Deny, and saves no rule (rows 68, 69)",
      'a hook\'s ask is denied headless (rows 63, 64)',
    ],
    rows: [61, 63, 64, 67, 68, 69, 148, 156, 164],
    versions: DEPENDENCY_VERSIONS['mod-ask-card'],
    basis: `card passes on Desktop 2.1.317, CLI 2.1.319, CLI and Desktop 2.1.321, CLI 2.1.322; the host deny probe (row 156); CLI 2.1.323: the card in M2c Task 2i's live rows; ${T7D_BINARY} (the approver, the plugin ask made person-only, the combiner's texts, the headless deny; \`cc-plugin-privacy\`, hooked on every \`mcp__\` tool since 2.1.325, runs \`next\` first and can only turn a verdict into a deny), and ${T7D_LIVE.slice('2.1.325: '.length)}: the driver's Allow once and Deny on each` + V2_PIN,
    check: null,
    outcome: "no approver: 'nobody can be asked', a deny",
    sites: ['relay.ts checkApprove'],
  },

  // ---- Auto switch (safety).
  {
    id: 'no-verdict-sentence',
    engine: 'claude-code',
    capability: 'autoSwitch',
    reliesOn: [
      "core's whole sentence at the text's start: `The server-side auto mode classifier gave no verdict for mcp__subagent-roster__approve: the request that produced this action did not ask for one.` (relay.ts NO_VERDICT_SENTENCE)",
    ],
    rows: [62, 137, 145, 147, 150],
    versions: DEPENDENCY_VERSIONS['no-verdict-sentence'],
    basis: `${BINARY_FOUR}; ${T2I_BINARY}`,
    check: 'noVerdictSentence',
    outcome:
      "a text that is not the whole sentence is answered as a deny with the reason shown; one that opens with the sentence's words but is not the sentence fails the auto switch for the process, unless the request's own text (Codex's) carries those words",
    sites: ['relay.ts isNoVerdict', 'relay.ts serveApprove'],
  },

  // ---- Auto-session card (safety; M2c Task 2g, owner decision 35 and its outcome).
  {
    id: 'model-step-ask-card',
    engine: 'claude-code',
    capability: 'autoCard',
    reliesOn: [
      "the engine's own model request for a Roster agent's step (`next(e)`) emits one `approve` call with exactly the input the carrier's result gives (row 173: 10 of 11 exact, the eleventh a decline)",
      "Claude Code never lets auto mode allow the mod's own ask for that call: in the TUI it draws its Yes/No card, headless (`-p`, no approver) the mod's check denies, and auto mode's classifier can block it with its reason but never allows it (rows 171, 177, 179)",
      "that card is answered by a person or by Claude Code's own permission policy, never by an answer that is not a permission decision (owner decision 34 as amended twice): the user's own `PermissionRequest` hook (project or user settings) and an installed plugin's permission verdict, a plugin above the mod whose `tool.check` answers allow after `next(e)` let the mod ask and a plugin-shipped classic `PermissionRequest` hook, answer it with core's pass sentence (rows 175, 180, 181); a plugin's `tool.check` that allows without `next(e)` leaves the mod's check unrun, so its pass sentence is a deny, and one beneath the mod is never reached (rows 175, 180); a `PreToolUse` hook (project or user), a `permissions.allow` rule naming the tool (project or local) and a `bypassPermissions` session do not answer it (row 180); a plugin's `tool.call` that imitates the pass sentence above the mod changes nothing the mod already sent, beneath it is decision 0002 §4's residual, and a plugin answering AskUserQuestion is never reached, since the mod raises no question (rows 175, 180, 181); hooks passed through `--managed-settings` are left out of the policy tier on an account with an administrator's managed settings, so a policy-source hook is unmeasured (row 180)",
      "the card shows the path and Codex's reason, never the patch's content (rows 171, 175)",
    ],
    rows: [171, 173, 175, 177, 178, 179, 180, 181],
    versions: DEPENDENCY_VERSIONS['model-step-ask-card'],
    basis: "live TUI and headless rows on CLI 2.1.322 (M2c Tasks 2d, 2f and 2g); on CLI 2.1.323, M2c Task 2i's live TUI row, since deleted (the card's Yes allows, Esc denies) and the plugin test kit's card rows",
    check: 'approveStepShape',
    outcome:
      "the file change is denied with the reason shown, as before (owner decision 29 as amended again): the mod's own step relays it, auto mode gives no verdict, and nobody is asked",
    sites: ['approvestep.ts usesModelStep', 'roster.ts modelApproveStep', 'relay.ts checkApprove', 'relay.ts serveApprove'],
  },
  {
    id: 'host-can-use-tool',
    engine: 'claude-code',
    capability: 'autoCard',
    reliesOn: [
      "a stream-json host (Desktop's protocol) receives the mod's ask as `can_use_tool` for `mcp__subagent-roster__approve`; its Allow once reaches the mod as core's whole pass sentence after the ask, and its Deny as an aborted call (row 176)",
    ],
    rows: [176],
    versions: DEPENDENCY_VERSIONS['host-can-use-tool'],
    basis: "the host row on CLI 2.1.322 and on Desktop's bundled 2.1.321 by its path (M2c Task 2f), and on CLI 2.1.323 (M2c Task 2i's live host row, since deleted); what real Desktop draws is the owner's checklist" + V2_PIN,
    check: null,
    outcome: 'a host that answers otherwise gives no pass sentence after the ask, so the request is denied',
    sites: ['relay.ts serveApprove'],
  },

  // ---- Deny-rule mirror (safety).
  {
    id: 'tool-check-answer',
    engine: 'claude-code',
    capability: 'denyMirror',
    reliesOn: ["`$.tool.check` answering `{decision: 'allow'|'ask'|'deny', reason?, rule?, hook?, setting?, plugin?, ceiling?}` (row 55)"],
    rows: [55, 104, 151, 211, 263, 267],
    versions: DEPENDENCY_VERSIONS['tool-check-answer'],
    basis: "the live approval row on 2.1.319 (row 104), 2.1.321 (row 123), 2.1.322 (row 151) and 2.1.323 (row 211, M2c Task 7a's live rows on Claude Code 2.1.323 through a scratch shim (`task7a/<label>.log` in the Run folder)): a Bash rule and an Edit rule are named. 2.1.325 (M2c Task 7f, B1, row 263; `task7f/evidence/readings/b1-combiner.txt`): a plugin's `$.tool.check` still answers the core evaluation's own behavior (`decision`, `reason`, `rule`, `hook`; the same code in 2.1.322, 2.1.323 and both 2.1.325 binaries, minifier names aside), and the combiner's changes only turn an allow into an ask (`wholeToolRuleDoesNotCover`; the server-hook floor on a real call only, never on the mirrored query: M2c Task 7g) or hold a plugin's verdict on a real call (`serverJudgesToolCalls`, `planModeWriteFloor`); live on the CLI 2.1.325 (row 267) a matching allow rule lets a parity ask run with no card and a deny rule denies",
    check: 'toolCheckShape',
    outcome:
      "an unknown answer counts as a deny, and the deny-rule mirror fails for the process: every relayed request is denied; the WebFetch probe's unknown answer is no allow, and fails the sandbox and network translation (`settings.ts` `probeDecision`)",
    sites: ['relay.ts mirroredCheck', 'settings.ts probeDecision (the WebFetch probe, through roster.ts serveSpawn)', 'toolcheck.ts checkShapeError'],
  },
  {
    id: 'mirror-input-shapes',
    engine: 'claude-code',
    capability: 'denyMirror',
    reliesOn: ['a Bash query `{command}`, raw and unwrapped from `<shell> -c|-lc <arg>`', 'an Edit query `{file_path, old_string, new_string}` (decision 0002 §4: the Edit shape is not measured beyond the live rule)'],
    rows: [55, 104, 151, 211, 263, 267],
    versions: DEPENDENCY_VERSIONS['mirror-input-shapes'],
    basis: "the live approval row on each version names a Bash rule and an Edit rule (2.1.323: row 211); 2.1.325 (M2c Task 7f, B1): the Bash tool's `{command}` and the Edit tool's `{file_path, old_string, new_string}` schemas read the same as 2.1.323's (`task7e/evidence/readings/mirror-325.txt`), the combiner's changes only tighten (row 263), and the live parity rows on the CLI 2.1.325 (row 267) read an allow rule and a deny rule through the Bash query" + V2_PIN,
    check: null,
    outcome:
      "a throw is a deny (`checkCaught`); on a version this entry is not measured on (2.1.324, 2.1.326) an `allow` is read as an ask, so the request goes to the card and never runs on it (M2c Task 7e, A5), and a parity ask is never allowed from it. Not closed there (the re-review's B-RELAY-2): a deny rule the engine no longer matched against a mirrored query would read `ask`, so the request goes to the card and the person decides; the mirror is not fail-closed on an unmeasured version. On 2.1.325 (Task 7f, B2) `wholeToolRuleDoesNotCover`'s setter is not in the binary's strings (only its read sites) and core applies it in its own answer, so a call it covers reads `ask` and goes to the card. The server-origin PreToolUse hooks' floor (`eHe`, `hookAskFloor`) and `serverJudgesToolCalls` (`rke`) never apply to a plugin's mirrored query: the floor is set only where a hook ran and asked, and no hook runs on the query (M2c Task 7g; the combined review's mirror-325/F1 corrects Task 7f's reading that core applies the floor in its own answer). Where a server registered such hooks, a native call meets them and the mirrored check does not; the mod cannot read that condition, so since M2c Task 7g a parity ask's allow from the check stands only where the session draws on exactly one local surface (terminal, or desktop), and nowhere a settings PreToolUse hook may match the tool (`roster.ts` allowWontStand). A classic PreToolUse hook a plugin registers in its own hooks file still runs on a real call and never on the mirrored query, as on every version (decision 0002 §4's residual), and since M2c Task 7i (A1) a plugin hook that may match Bash cards a parity allow (`pluginhooks.ts`)",
    sites: ['relay.ts mirrorDeny'],
  },

  // ---- Sandbox and network translation (safety).
  {
    id: 'settings-read',
    engine: 'claude-code',
    capability: 'sandbox',
    reliesOn: ['`$.settings.read({source})` answering each settings file raw, per source (row 56)'],
    rows: [56, 105, 151, 211],
    versions: DEPENDENCY_VERSIONS['settings-read'],
    basis: "the live network row on 2.1.319, 2.1.321 (row 123), 2.1.322 (row 151) and 2.1.323 (row 211) records the settings it read; 2.1.323's one new `permissions` key is in the table since M2c Task 7a (read by value, row 212)",
    check: 'settingsShape',
    outcome:
      'a key no measured binary has, or one named deliberately unknown (it narrows something the mod does not translate) at a restrictive value or a value of another type, under `sandbox`, `sandbox.network`, `sandbox.filesystem` or `permissions`, or a known key of another type: the agent runs sandboxed with the network off',
    sites: ['settings.ts readLayers', 'settings.ts shapeError', 'roster.ts serveSpawn'],
  },
  {
    id: 'sandbox-merge',
    engine: 'claude-code',
    capability: 'sandbox',
    reliesOn: [
      "Claude Code's own sandbox merging `WebFetch(domain:D)` allows into its network allowlist; a WebFetch deny is a network deny; an ask or a bare WebFetch deny narrows nothing (rows 105-109)",
    ],
    rows: [105, 106, 107, 108, 109],
    versions: DEPENDENCY_VERSIONS['sandbox-merge'],
    basis: "Claude Code's own Bash under its sandbox, 2.1.319 only; later versions' network rows check what the mod sends, not Claude Code's own enforcement",
    check: 'settingsShape',
    outcome: 'not checkable at run time without a network command; the shape check stands in, and a shape it does not know turns the network off',
    sites: ['settings.ts sandboxOf'],
  },
  {
    id: 'webfetch-tool',
    engine: 'claude-code',
    capability: 'sandbox',
    reliesOn: ['`$.tool.list()` naming WebFetch when it is a session tool, each entry with a string `name`; `$.tool.check(WebFetch)` throws when it is not (row 101)'],
    rows: [101, 151, 211],
    versions: DEPENDENCY_VERSIONS['webfetch-tool'],
    basis: 'the live network row on each version records whether WebFetch was a session tool (2.1.323, row 211: absent, as on 2.1.319)',
    check: 'toolListShape',
    outcome:
      'a list that cannot be read probes every WebFetch domain, and a probe that throws leaves its domain off; an entry with no name is an unknown shape: the list is read as unknown and the translation fails for the process',
    sites: ['settings.ts webFetchPresence', 'roster.ts serveSpawn'],
  },

  // ---- Governance refusal (safety).
  {
    id: 'policy-settings',
    engine: 'claude-code',
    capability: 'governance',
    reliesOn: ['`$.settings.read({source: "policy"})` answering the managed settings raw: `permissions.deny`, `permissions.ask`, `hooks` and the other policy keys'],
    rows: [56],
    versions: DEPENDENCY_VERSIONS['policy-settings'],
    basis: 'not measured live (no managed settings on the measuring machine); the shape check decides',
    check: 'settingsShape',
    outcome:
      'a policy switch (`allowManaged…`, `disable…`, `strict…`, `deny…`) that `POLICY_TABLE` does not hold, or holds as deliberately unknown (`allowManagedPermissionRulesOnly` at `true`, or a value of another type): the agent runs sandboxed with the network off, and a refusal stands',
    sites: ['settings.ts policyRefusal', 'settings.ts shapeError'],
  },

  // ---- Hand-back (cost).
  {
    id: 'handback-contract',
    engine: 'claude-code',
    capability: 'handback',
    reliesOn: [
      'the reminder `Your final report is delivered through SubagentHandback` and the countermand `SubagentHandback is not available in this run`, merged into the prompt\'s user message',
      '`[handback-send-enforce]` with at most 3 bounces',
      "the tool's result `{success: true, message: 'Report delivered to your caller.'}`; an empty message refused (errorCode 9)",
      '`$.session.messages({agentId, as: "api"})`',
    ],
    rows: [124, 125, 150, 151],
    versions: DEPENDENCY_VERSIONS['handback-contract'],
    basis: `${BINARY_FOUR}; ${T2I_BINARY}`,
    check: 'handbackCanary',
    outcome: 'a new auto-mode agent whose messages carry neither the reminder nor its countermand fails the hand-back for the process: the state is read as unknown from then on',
    sites: ['handback.ts stateOf', 'roster.ts detectHandback', 'roster.ts postFinalStep'],
    unclassified: [
      {
        value: "the `SubagentHandback` call's result (`isDelivered`)",
        why: "anything but `success: true` reads as not delivered: the next re-entry hands the report back again, at most once per try, and the engine's own bounce limit ends the turn, so an unknown result costs at most a repeated report, never a lost one or a Codex action",
      },
    ],
  },
  {
    id: 'handback-ends-turn',
    engine: 'claude-code',
    capability: 'handback',
    reliesOn: ['a delivered `SubagentHandback` ends the run (`endsTurn`), so usage on its tool_use stop starts no paid compaction (row 49)'],
    rows: [49, 124, 147, 151],
    versions: DEPENDENCY_VERSIONS['handback-ends-turn'],
    basis: `${BINARY_FOUR}; ${T2I_BINARY} (the tool's result with \`endsTurn: true\`)` + V2_PIN,
    check: null,
    outcome: 'a re-entry after a hand-back ends on end_turn with no usage',
    sites: ['roster.ts finalStep', 'roster.ts postFinalStep'],
  },

  // ---- Steer and held messages (cost).
  {
    id: 'sendmessage-hook',
    engine: 'claude-code',
    capability: 'steer',
    reliesOn: [
      "a `tool.call` hook on the main loop's `SendMessage` answered `{success, message}` while the carrier is in flight (row 51)",
      'a SendMessage to a completed agent fires `agent.spawn` with `resume` (row 52)',
      "the engine's own agent name in `$.agent.list()`",
    ],
    rows: [51, 52, 120, 132, 211],
    versions: DEPENDENCY_VERSIONS['sendmessage-hook'],
    basis: 'live steer-resume rows on 2.1.319, 2.1.321 (row 123), 2.1.322 (row 151) and 2.1.323 (row 211: steer by agentId and by name, the resume and the recall); Desktop 2.1.317 and 2.1.321 card steps (rows 120, 132); 2.1.325 by M2c Task 7g\'s binary reading (strings(1) of the CLI\'s and Desktop\'s bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e\'s reading had needles that matched nothing, the combined review\'s continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325clear` (Task 7d part 2: the model\'s SendMessage steered the carried running agent)' + V2_PIN,
    check: null,
    outcome: 'a steer that fails is held for the next turn, or answered `{success: false}`',
    sites: ['steer.ts serveSendMessage'],
  },

  // ---- Stop and kill mapping (cost).
  {
    id: 'killed-status',
    engine: 'claude-code',
    capability: 'stopKill',
    reliesOn: ["`$.agent.list()` reading `killed` for an agent whose turn ended `aborted` by a kill, 1-2 ms before the Interrupt is answered; no entry after a continuation (row 163)"],
    rows: [114, 126, 157, 160, 163, 191, 199, 211],
    versions: DEPENDENCY_VERSIONS['killed-status'],
    basis: "card passes on 2.1.321 (row 126); the owner measurement and the system-kill probe on 2.1.322 (rows 157, 160, 163); on 2.1.323 the system-kill probe (row 211: the late-bind, worker_epoch and person interrupts each read `killed` at the aborted `turn.complete`) and, for its second half, the continuation rows (rows 191, 199: the old instance's first read at a continuation held no entry for the agent, or threw that no session is bound, which `listStatus` reads `unknown`, so the abort only interrupts, as no entry does); 2.1.325 by M2c Task 7g's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e's reading had needles that matched nothing, the combined review's continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325a` and the integration remediation's `tui325` (`park`: Esc in the view read `killed` and parked), `desk325bundled` (Desktop's Deny)",
    check: 'killedStatusCanary',
    outcome: 'a status that is neither a documented AgentStatus nor absent fails the stop and kill mapping for the process: a killed agent then only has its Codex turn interrupted',
    sites: ['steer.ts listStatus', 'steer.ts onTurnComplete'],
  },
  {
    id: 'turn-complete-reason',
    engine: 'claude-code',
    capability: 'stopKill',
    reliesOn: ["`turn.complete`'s `reason`: one of `answer`, `aborted`, `refusal` and `error` (the d.ts type), `aborted` for every kind of stop (row 114)"],
    rows: [114, 126, 160],
    versions: DEPENDENCY_VERSIONS['turn-complete-reason'],
    basis:
      "card passes on CLI 2.1.319 and Desktop 2.1.317 (row 114) and on 2.1.321 (row 126); the owner measurement on 2.1.322 (row 160); 2.1.323: the same reason expression beside 2.1.322's in M2c Task 2i's binary reading (`task2i/evidence/binary/turn-reason-<version>.txt`), and the same `TurnCompleteReason` in its declarations (`validator/apiprobe-result.txt`); 2.1.325 by M2c Task 7g's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e's reading had needles that matched nothing, the combined review's continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325a` and `tui325` (`park`), `desk325bundled` (`stop`, `deny`): every stop read `aborted`",
    check: 'turnReasonCanary',
    outcome: 'a reason outside the four fails the stop and kill mapping for the process; that turn is read as not aborted, as before, so nothing is interrupted or stopped for it',
    sites: ['steer.ts onTurnComplete'],
  },

  // ---- Park (cost; M2c Task 4, decision 0003 §4). Every kill, TaskStop included, parks the Codex
  // agent (owner decision 18 as amended): the broker ends its processes and keeps its thread, and
  // the next resume that reaches the mod starts a normal turn on it. The trigger is the stop and
  // kill mapping's (`killed-status`); what park itself relies on is who may resume and how.
  {
    id: 'typed-resume',
    engine: 'claude-code',
    capability: 'park',
    reliesOn: ["a person's typing into a stopped agent's view (reached through `/tasks`) resumes it, and that resume reaches the mod as `agent.spawn {resume: {agentId}}` and `step0 {resume: true}` (rows 134, 161)"],
    rows: [134, 161],
    versions: DEPENDENCY_VERSIONS['typed-resume'],
    basis: 'the owner measurement on CLI 2.1.322 (rows 160, 161: the Roster agents `mesc` and `mall`) and the native control on 2.1.322 (row 134); 2.1.325 read against 2.1.322 too, the version measured, by M2c Task 7h (the Task 7g review\'s lifecycle/REV6): its needle the same (`task7h/evidence/readings/rev6-322-vs-325.txt`); and by M2c Task 7g\'s binary reading (strings(1) of the CLI\'s and Desktop\'s bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e\'s reading had needles that matched nothing, the combined review\'s continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325` (`park`: the person\'s typed resume started a normal turn) and `tui325b` (`reload`: the parked agent\'s typed resume ran as Roster)' + V2_PIN,
    check: null,
    outcome: 'a parked agent the person cannot resume stays parked until its session ends, as a stopped native agent does (Desktop, row 161); the park has already ended its processes',
    sites: ['roster.ts resumeStep', 'roster.ts resumeParked'],
  },
  {
    id: 'resume-admission',
    engine: 'claude-code',
    capability: 'park',
    reliesOn: ["Claude Code refuses a model's SendMessage resume of an agent a person stopped (`stoppedByUser`) and admits it after a model's TaskStop, Desktop's Deny and a system interrupt (`finished: true`), so the mod adds no rule of its own (owner decision 18 as amended)"],
    rows: [157, 160],
    versions: DEPENDENCY_VERSIONS['resume-admission'],
    basis: "the system-kill probe and the owner measurement on CLI 2.1.322 (rows 157, 160); Desktop's Deny on Desktop 5.1231.2, which bundles 2.1.321 (row 160). 2.1.325 not admitted (M2c Task 7h, the Task 7g review's lifecycle/REV6): read against 2.1.322, the version measured, its `stoppedByUser` code grew from 47 windows to 52, with new observer paths (`task7h/evidence/readings/rev6-322-vs-325.txt`), so the comparison with 2.1.323, which this entry never listed, does not carry; before that, M2c Task 7g's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e's reading had needles that matched nothing, the combined review's continuation-lifecycle/F5) and the live rows on 2.1.325: `desk325bundled` (`stop`: core refused the model's SendMessage after the stop square; `deny`: after Desktop's Deny it resumed the parked agent)" + V2_PIN,
    check: null,
    outcome: 'whatever resume Claude Code admits starts a normal turn on the parked agent, as a native subagent resumes; one it refuses never reaches the mod',
    sites: ['roster.ts resumeStep'],
  },

  // ---- Carrier rows (render).
  {
    id: 'render-props',
    engine: 'claude-code',
    capability: 'carrierRows',
    reliesOn: ['`ui.render` ToolUse and ToolResult props (`tool`, `isRunning`, `isExpanded`, `isErrored`, `isInterrupted`) and the surface names; Desktop never asks for the carrier\'s rows (rows 129, 138)'],
    rows: [119, 129, 138, 147],
    versions: DEPENDENCY_VERSIONS['render-props'],
    basis: 'card passes: CLI 2.1.319 and 2.1.321, Desktop bundling 2.1.317 and 2.1.321' + V2_PIN,
    check: null,
    outcome: 'Claude Code draws its own row',
    sites: ['register.tsx ui.render', 'render.ts'],
  },
]

/** A capability by id. */
export function capabilityOf(id: CapabilityId): Capability {
  const c = CAPABILITIES.find((x) => x.id === id)
  if (c === undefined) throw new Error(`no capability ${id}`)
  return c
}

/** The dependencies of a capability (or of the gate's `coreSwap`). */
export function dependenciesOf(id: CapabilityId | 'coreSwap'): readonly Dependency[] {
  return DEPENDENCIES.filter((d) => d.capability === id)
}

/**
 * A deciding dependency's measured failure on `version` (`failedOn`), or undefined: the capability is
 * `failed` there (the Task 5 remediation).
 */
export function failureOn(id: CapabilityId, version: string): { id: string; reading: string; basis: string } | undefined {
  for (const d of dependenciesOf(id).filter((x) => x.decides !== false)) {
    const f = d.failedOn?.find((x) => x.version === version)
    if (f !== undefined) return { id: d.id, reading: f.reading, basis: f.basis }
  }
  return undefined
}

/**
 * The versions a capability is measured on: those every dependency that decides it with no
 * run-time check that decides lists (`isDecidedByCheck`). An entry with such a check lists no
 * version: its check decides on every version (V2). A capability with no other dependency is
 * measured on no version: its state comes from its check alone (`capability.ts` `stateOf`).
 */
export function measuredOn(id: CapabilityId | 'coreSwap'): readonly string[] {
  const deciding = dependenciesOf(id).filter((d) => d.decides !== false && !isDecidedByCheck(d))
  if (deciding.length === 0) return []
  return deciding.map((d) => d.versions).reduce((a, b) => a.filter((v) => b.includes(v)))
}

/**
 * Whether a dependency's run-time check decides it on every version, so it lists no version (V2
 * Task 4): it has a check, and its capability's check is not one that runs only where the capability
 * acts (`checkOnlyWhereMeasured`, the auto-session card's): such a check cannot decide a version the
 * card is not measured on, so `model-step-ask-card` keeps its list, and the card stays off elsewhere.
 */
export function isDecidedByCheck(d: Dependency): boolean {
  if (d.check === null) return false
  // Core swap's checked entries: `session-version` (V2 Task 6, fix round 1), whose reply the gate
  // reads as its check does, and the four in-use checks (D1, design 5.3). Each decides its entry on
  // every version.
  if (d.capability === 'coreSwap') return true
  return capabilityOf(d.capability).checkOnlyWhereMeasured !== true
}

/** The pass sentence's versions: the approval relay's pin, the same array as `PASS_SIGNAL_VERSIONS` (relay.ts). */
export function passSignalVersions(): readonly string[] {
  return DEPENDENCIES.find((d) => d.id === 'pass-sentence')?.versions ?? []
}


// ---- Codex (M2c Task 3; decision 0003 §3, "Codex at run time"; owner decisions 21 and 23) --------
//
// The broker relies on these Codex behaviours. Their run-time checks run in the broker
// (`broker/crates/roster-broker/src/codex.rs`), which reports the classes they decide in `/health`
// and `codex/state` (`codex.ts`). A Codex capability is `measured` on a Codex version every deciding
// dependency lists, `checked` when the broker's checks passed on another, `failed` when one
// disagreed, and `unverified` until they ran. Their versions are Codex versions, never Claude Code's.
//
// Since V2's re-pin of 2026-12-13 the measured Codex is the pinned 0.177.3 (0.172.0 from the re-pin
// of 2026-11-28, 0.170.0 from S1-W2a-1). Each entry's `basis`, `reliesOn` and `outcome` name the
// build each reading was taken on. The re-pin of 2026-11-28 read on 0.172.0 the schema snapshot, the
// field table against 0.170.0 and the gate's real-Codex rows, and they are cited as such. It ran no
// Codex session: the canary and the `config/read` readings keep 0.170.0. V2's re-pin read the same
// three on 0.177.3, against 0.172.0, ran `roster-broker codex-canary` on 0.177.3 (passed), and
// repeated row 187's `config/read` reading on 0.177.3 and 0.172.0 (it holds on both;
// `test/codex-schema/0.177.3/README.md`, step 1). A reading not repeated on 0.170.0 keeps "measured
// on 0.167.0".

/**
 * The Codex versions the broker was measured on: its `MEASURED_VERSIONS`. Both come from the table's
 * `codex.measured` (`test/versions.test.ts` and `test/codex-registry.test.ts` assert it).
 */
export { MEASURED_CODEX_VERSIONS }

/** The two Codex classes the broker reports. */
export type CodexCapabilityId = 'codexRelay' | 'codexProtocol'

/**
 * A Codex run-time check, run by the broker:
 * - `subsetFingerprint`: on an unmeasured Codex, `app-server generate-json-schema --experimental`
 *   under an empty private `CODEX_HOME`, each method the broker sends, answers or reads, the
 *   requests reserved for a later sender, the entries not read yet and the client notifications it
 *   sends, hashed with every definition it reaches (descriptions dropped), compared with the
 *   measured Codex's (the
 *   pinned 0.177.3's since 2026-12-13; 0.172.0's from 2026-11-28; 0.170.0's from S1-W2a-1; 0.167.0's before); kept by the identity
 *   of the binary that serves the app-server (and of the file `--codex-bin` resolves to), counted
 *   only for the same version, and compared again with the build's measured subset (remediation R1);
 * - `sandboxCanary`: whenever the user agent or that binary identity changes, a short-lived
 *   app-server with two `-c` profiles (`srplain`, the default, and `srcanary`, which grants a
 *   directory and denies one file in it): `command/exec` of `/bin/cat` on that file is refused by the
 *   sandbox under `srcanary`, its granted sibling is read under the same profile, and the file is
 *   read under the read-only policy (row 159; remediation R2); no model runs, so no token is spent,
 *   and the canary's app-server runs under an empty private `CODEX_HOME`;
 * - `projectsMap`: `config/read` answers a readable `projects` map (on a measured Codex, `null` with
 *   layers that show no `[projects]` table reads as empty: remediation R3), or the trust check fails
 *   closed, naming a remedy;
 * - `knownServerRequests`: a server request the broker does not handle is answered with a JSON-RPC
 *   error and reported as a `codex/anomaly`.
 */
export type CodexCheckId = 'subsetFingerprint' | 'sandboxCanary' | 'projectsMap' | 'knownServerRequests'

export type CodexCapability = {
  readonly id: CodexCapabilityId
  readonly label: string
  readonly class: CapabilityClass
  readonly checks: readonly CodexCheckId[]
  readonly outcome: string
}

export type CodexDependency = Omit<Dependency, 'engine' | 'capability' | 'check'> & {
  readonly engine: 'codex'
  readonly capability: CodexCapabilityId
  readonly check: CodexCheckId | null
}

/** The Codex capabilities, safety first. */
export const CODEX_CAPABILITIES: readonly CodexCapability[] = [
  {
    id: 'codexRelay',
    label: 'Codex approval relay',
    class: 'safety',
    checks: ['subsetFingerprint', 'sandboxCanary'],
    outcome: 'every relayed Codex approval request is denied, with the reason shown',
  },
  {
    id: 'codexProtocol',
    label: 'Codex protocol',
    class: 'cost',
    checks: ['subsetFingerprint'],
    outcome: 'a Codex agent on it is refused, with the reason shown',
  },
]

const CODEX_BASIS =
  "rows 1-159 and M2c Task 3's live row, measured on Codex 0.167.0; on 0.170.0, S1-W2a-1's reading: that version's schema snapshot, its field table against 0.167.0, and the gate's real-Codex rows (`codex-tools`, `codex-rerun`, `codex-registry`); the live rows on 0.170.0 are S1-W3's; on 0.172.0, the re-pin of 2026-11-28 read the same three: the snapshot (`test/codex-schema/0.172.0/`), its field table against 0.170.0 (every change an addition) and the same rows; on 0.177.3, V2's re-pin of 2026-12-13 read the same three: the snapshot (`test/codex-schema/0.177.3/`), its field table against 0.172.0 (fourteen changes: optional fields added, a choice of answer shapes whose first is the old one, number formats dropped, and one `Config` field the broker neither reads nor sets dropped) and the same rows"

/** Every Codex dependency of the broker. */
export const CODEX_DEPENDENCIES: readonly CodexDependency[] = [
  {
    id: 'codex-user-agent',
    engine: 'codex',
    capability: 'codexProtocol',
    reliesOn: ['`initialize.userAgent` spelled `<client>/<major.minor.patch> (…) …`, which names the Codex version (row 155, measured on 0.167.0; the same spelling on 0.170.0 in S1-W2a-1\'s `config/read` reading; not read again on 0.172.0; the same spelling on 0.177.3 in V2\'s `config/read` reading)'],
    rows: [155],
    versions: MEASURED_CODEX_VERSIONS,
    basis: "row 155 (probe-engine) and M2c Task 3's live row on Codex 0.167.0; on 0.170.0, S1-W2a-1's `config/read` reading (user agent `<client>/0.170.0 (…) …`), with `InitializeResponse` unchanged in the 0.170.0 snapshot; the live rows on 0.170.0 are S1-W3's; `InitializeResponse` is unchanged again in the 0.172.0 snapshot, whose user-agent reading is Control's live row; on 0.177.3, V2's `config/read` reading (user agent `<client>/0.177.3 (…) …`), with `InitializeResponse` unchanged in the 0.177.3 snapshot",
    check: null,
    outcome: 'an unreadable version is not measured: both Codex classes stay unverified, so the relay denies every relayed request, and the mod says "Codex version unreadable" beside the gate (remediation R4)',
    sites: ['broker codex.rs version_of', 'broker agents.rs on_engine_init', 'capability.ts noteCodexReport'],
  },
  {
    id: 'codex-protocol-subset',
    engine: 'codex',
    capability: 'codexProtocol',
    reliesOn: [
      'the client requests the broker sends, the server requests it answers and the notifications it reads, with the requests reserved for a later sender, the entries not read yet and the client notifications it sends, as `app-server generate-json-schema --experimental` emits them (row 155, on 0.167.0: 470 files with `--experimental`, 322 without; on 0.170.0, S1-W2a-1: 479 and 329; on 0.172.0, the re-pin of 2026-11-28: 483 and 331; on 0.177.3, V2\'s re-pin of 2026-12-13: 495 and 333)',
    ],
    rows: [87, 155],
    versions: MEASURED_CODEX_VERSIONS,
    basis: CODEX_BASIS,
    check: 'subsetFingerprint',
    outcome: 'a changed subset that still serves every field Roster uses is compatible; a gap in the core refuses every Codex agent on that Codex and denies its relayed requests; a gap only one feature meets turns off that feature alone (D2)',
    sites: ['broker codex.rs compatible', 'broker agents.rs codex_check', 'codex.ts codexFeatureLines'],
  },
  {
    id: 'codex-approval-shapes',
    engine: 'codex',
    capability: 'codexRelay',
    reliesOn: [
      '`item/commandExecution/requestApproval` and `item/fileChange/requestApproval` answered `{decision: accept|decline}`; `item/permissions/requestApproval` answered with the empty turn grant (rows 26, 27, 84-87, measured on 0.167.0; the three requests and their answers are unchanged in the 0.170.0 snapshot, S1-W2a-1\'s field table, and again in the 0.172.0 snapshot and in the 0.177.3 snapshot, V2\'s field table)',
    ],
    rows: [26, 27, 84, 85, 86, 87],
    versions: MEASURED_CODEX_VERSIONS,
    basis: CODEX_BASIS,
    check: 'subsetFingerprint',
    outcome: 'every relayed Codex approval request is denied, with the reason shown; the broker answers an allow that reaches it with Codex decline',
    sites: ['broker agents.rs on_request', 'broker agents.rs answer_approval', 'relay.ts takeApproval'],
  },
  {
    id: 'codex-sandbox-canary',
    engine: 'codex',
    capability: 'codexRelay',
    reliesOn: ['`command/exec` with `permissionProfile` naming a `-c` profile, beside `default_permissions` (rows 155, 159): a profile that grants a directory and denies one file in it refuses that file with the sandbox\'s "Operation not permitted" and reads its sibling (M2c Task 3 remediation, measured on 0.167.0; S1-W2a-1\'s `codex-canary` passed on 0.170.0; not run on 0.172.0, whose macOS sandbox launcher changed: Control\'s live row; V2\'s re-pin ran `roster-broker codex-canary` on 0.177.3, which passed)'],
    rows: [155, 159],
    versions: MEASURED_CODEX_VERSIONS,
    basis: "row 159 (probe-engine after the Task 1c fix) and M2c Task 3's live row on Codex 0.167.0; S1-W2a-1's `roster-broker codex-canary` on the pinned 0.170.0 (passed), with `command/exec`'s request and response unchanged in the 0.170.0 snapshot and again in the 0.172.0 and 0.177.3 ones; the canary on 0.172.0 is Control's live row; `roster-broker codex-canary` passed on 0.177.3 in V2's re-pin (`test/codex-schema/0.177.3/README.md`, step 1)",
    check: 'sandboxCanary',
    outcome: 'on an unmeasured Codex a canary that does not pass keeps the relay denying every relayed request; on a measured one it is recorded only',
    sites: ['broker codex.rs canary', 'broker agents.rs codex_check'],
  },
  {
    id: 'codex-notices',
    engine: 'codex',
    capability: 'codexProtocol',
    reliesOn: ['`deprecationNotice {summary, details}`, `configWarning {summary, details, path}`, `warning {message, threadId?}` and `error {error, threadId, willRetry}`'],
    rows: [87],
    versions: MEASURED_CODEX_VERSIONS,
    basis: "the pinned schema snapshot, read on 0.167.0 and again on 0.170.0 (S1-W2a-1's field table: `deprecationNotice`, `configWarning` and `warning` unchanged; `error` gains only a `codexErrorInfo` variant, which `forward_notice` does not read), and on 0.172.0 (the re-pin's field table: the same three unchanged; `codexErrorInfo` gains four values), and on 0.177.3 (V2's field table: all four unchanged)",
    check: null,
    outcome: 'a notice of another shape is forwarded with what can be read of it; the subset fingerprint fails on a changed shape',
    sites: ['broker agents.rs forward_notice', 'transcript.ts noticeLine'],
    decides: false,
  },
  {
    id: 'codex-server-requests',
    engine: 'codex',
    capability: 'codexProtocol',
    reliesOn: ["the server requests of row 87; any other is answered with JSON-RPC error -32601 and reported as `codex/anomaly`"],
    rows: [87],
    versions: MEASURED_CODEX_VERSIONS,
    basis: "row 87 (measured on 0.167.0, where Codex reads the error as a refusal) and the pinned schema snapshot: 0.167.0's, and 0.170.0's, whose `ServerRequest.json` adds no method (S1-W2a-1's field table), and 0.172.0's, whose `ServerRequest.json` holds the same methods (the experimental output drops the unused `currentTime/read`), and 0.177.3's, whose `ServerRequest.json` holds the same ten methods (V2's field table: `item/tool/call`'s params gain the optional `supportedResultFormat`, and `mcpServer/elicitation/request`'s number schema drops its `double` formats)",
    check: 'knownServerRequests',
    outcome: 'an unknown request is declined (fail-closed) and shown as an anomaly line',
    sites: ['broker agents.rs on_request', 'broker agents.rs anomaly', 'transcript.ts anomalyLine'],
    decides: false,
  },
  {
    id: 'codex-projects-map',
    engine: 'codex',
    capability: 'codexRelay',
    reliesOn: ["`config/read`'s `config.projects`, a map of path to `{trust_level}` (decision 0002 §10, row 12)"],
    rows: [12],
    versions: MEASURED_CODEX_VERSIONS,
    basis: "row 12 and the trust rows of M2a Task 6, on 0.167.0; S1-W2a-1 repeated row 187's `config/read` reading on the pinned 0.170.0 (no `[projects]` table, and one entry; `includeLayers` false and true) and got the same answers; on 0.172.0 only the schema is read (`config.projects` unchanged), and the reading is Control's live row; V2's re-pin repeated row 187's `config/read` reading on 0.177.3 and on 0.172.0 (no `config.toml`, one with only `approval_policy`, one trusted `[projects]` entry and an empty `[projects]` table; `includeLayers` false and true), and both gave the same answers (`test/codex-schema/0.177.3/README.md`, step 1); V2's field table: `Config` drops `client_search_provider`, which the broker neither reads nor sets",
    check: 'projectsMap',
    outcome: 'no readable map refuses the agent (403 project-trust-unresolved, naming a remedy); on any Codex version a null map whose layers show no [projects] table reads as empty, decided by the shape of the answer (remediation R3, measured on 0.167.0; the same shapes read on 0.170.0 by S1-W2a-1; D1, bug #139: never by the version)',
    sites: ['broker trust.rs check', 'broker agents.rs trust'],
    decides: false,
  },
  {
    id: 'codex-guardian-threads',
    engine: 'codex',
    capability: 'codexProtocol',
    reliesOn: [
      '`thread/list {sourceKinds: ["subAgentOther"], archived: false}` (not `useStateDbOnly`, which lists none of the guardians) returns each auto-review guardian with `parentThreadId` (the reviewed root or child) and `source {subAgent: {other: "guardian"}}`, before and after its root is archived, and `thread/archive` of a guardian id that was never resumed moves its rollout to `archived_sessions` (row 154, measured on 0.167.0; decision 0003 §6)',
    ],
    rows: [154],
    versions: MEASURED_CODEX_VERSIONS,
    basis: "row 154 (probe-guardian) and M2c Task 6's live probe-guardian rerun on Codex 0.167.0; on 0.170.0 only the schema is read (S1-W2a-1's field table: `thread/list`'s params and `Thread` gain fields the sweep neither sends nor reads; `source` and `parentThreadId` unchanged); the live listing on 0.170.0 is S1-W3's; on 0.172.0 also only the schema is read (`thread/list`'s params gain `includedThreadIds` and `Thread` gains `daybreakProgramPropagationEnrolled`, neither sent nor read); on 0.177.3 also only the schema is read (V2's field table: `thread/list`'s params and `Thread` unchanged; its response changes only inside `Turn` and `ThreadItem`, which the sweep does not read)",
    check: null,
    outcome: 'a guardian the listing does not show that way is left in `sessions` (a rollout, no process); the sweep runs after `agent/ended`, its failure is logged and changes nothing else, and it never resumes a guardian; the subset fingerprint fails on a changed `thread/list` shape',
    sites: ['broker agents.rs sweep_guardians', 'broker agents.rs guardians_of', 'broker agents.rs drive_orphan'],
    decides: false,
  },
]

/** A Codex capability by id. */
export function codexCapabilityOf(id: CodexCapabilityId): CodexCapability {
  const c = CODEX_CAPABILITIES.find((x) => x.id === id)
  if (c === undefined) throw new Error(`no Codex capability ${id}`)
  return c
}
