// The dependency registry (decision 0003 §3; plan M2c Task 2). Every undocumented Claude Code
// behaviour the mod relies on has one entry here, and this file is the one place a new engine
// dependency is declared: new code that depends on engine behaviour adds an entry (and, when it
// adds a feature, a capability). Codex's entries, which the broker relies on, are Task 3's.
//
// - A capability is a feature the person can lose. Its class decides what it does when it is not
//   known to work (`capability.ts`): a safety capability acts when `measured` or `checked`, and
//   also when `assumed` (a release at or above the floor; decision 0007 §1) unless it is the
//   approval relay or the auto-session card, and otherwise takes its fail-closed outcome, visibly;
//   a cost capability runs unless `failed`, labelled "not yet tested on this version" while
//   `assumed` or `unverified`; a render capability always runs.
// - A dependency names the strings or shapes it relies on, its measurement rows (`row N` of
//   docs/research/measurements/m2-codex-process-model.md), the Claude Code versions it was measured
//   on (`versions`, with `basis` saying how: a live row, a card pass, or a binary reading checked by
//   a second reader, as decision 0003 §2 admitted 2.1.322), its run-time check, and its fail-closed
//   outcome. A capability is `measured` on a version only when every dependency that decides it
//   lists that version (`measuredOn`); a dependency with `decides: false` is recorded but decides
//   no capability's state (it is observed only, or its failure is already handled both ways). One
//   such entry's version list still decides a behaviour of its own (`gates`: `clear-carry`, the
//   carry across `/clear`, which the mod does only on a listed version and otherwise leaves to its
//   strict side); `/roster doctor` names what it decides on the running version.
// - Every version list here comes from the version table, `versions/table.json` (decision 0004 call
//   25), through the generated `versions.gen.ts`: each entry's `versions` by its id
//   (`DEPENDENCY_VERSIONS`), and each named list this file exports. `TESTED.coreSwap` (gate.ts) is
//   not computed: it is the table's `claudeCode.floor` and `claudeCode.developedOn`.
//   `PASS_SIGNAL_VERSIONS` (relay.ts) is the pass sentence's, the same generated array;
//   `registry.test.ts` asserts both. The lists are records of what was measured; every list stays
//   hand-raised, in the table: a version joins it only after it is measured (row 164: the
//   structural pass signal is not available, so the list stays the approval relay's gate, and the
//   confirm-only probe is advisory). A text learned at run time is never adopted.
//
// The registry is data only: it imports nothing of the mod but the generated `versions.gen.ts`
// (which imports nothing), so the gate, the relay, the pane and the tests read the same entries.

import {
  ALLOWLIST_SOURCES_VERSIONS,
  CLEAR_CARRY_VERSIONS,
  DEPENDENCY_VERSIONS,
  MEASURED_CODEX_VERSIONS,
  POLICY_MARK_VERSIONS,
  SANDBOX_CLAUSE_VERSIONS,
  SANDBOX_HOLD_VERSIONS,
  TAKEOVER_VERSIONS,
  THROW_HOLD_VERSIONS,
  BYPASS_ROW_VERSIONS,
} from './versions.gen'

/** The engine a dependency belongs to. Codex's entries are the broker's (M2c Task 3: `CODEX_DEPENDENCIES`). */
export type EngineName = 'claude-code' | 'codex'

/** What a capability does when it is not known to work (decision 0003 §3, owner decision 21). */
export type CapabilityClass = 'safety' | 'cost' | 'render'

/** A feature whose state is tracked per process. Core swap itself is the version gate's (gate.ts). */
export type CapabilityId = 'approvalRelay' | 'autoSwitch' | 'autoCard' | 'denyMirror' | 'sandbox' | 'governance' | 'handback' | 'steer' | 'stopKill' | 'park' | 'handover' | 'reloadCarry' | 'carrierRows'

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
 * `toolCheckShape` has two consumers: the deny-rule mirror, and the WebFetch probe of the sandbox
 * and network translation, whose unknown answer is no allow and fails the translation (I2).
 */
export type CheckId = 'settingsShape' | 'toolCheckShape' | 'noVerdictSentence' | 'handbackCanary' | 'killedStatusCanary' | 'toolListShape' | 'turnReasonCanary' | 'approveStepShape'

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
  /** False for a dependency that is recorded but decides no capability's state (observed only, or handled both ways). */
  readonly decides?: false
  /**
   * For an entry that decides no capability but whose version list decides one behaviour (M2c Task
   * 4b remediation, R1): what the mod does on a listed version (`measured`) and on any other version
   * (`elsewhere`, the strict side). `/roster doctor` prints the one that applies under the entry.
   */
  readonly gates?: { readonly what: string; readonly measured: string; readonly elsewhere: string }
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
  /**
   * For a binary reading with no run-time check: the command a maintainer reruns on a new Claude Code
   * binary to see whether the reading still holds, and what it prints when it does (the Task 2c
   * review's M2). `/roster doctor` prints it under the entry.
   */
  readonly recheck?: string
}

/**
 * The versions whose policy read's `personWritablePolicy` mark was read (`policy-tier-mark`; the Task
 * 2e review's O9). The entry's own versions, from the table (`claudeCode.dependencies.policy-tier-mark`).
 */
export { POLICY_MARK_VERSIONS }

/**
 * The versions whose `isSandboxEnabledInSettings` was read and found to be the trusted-tier clause
 * and the merged `sandbox.enabled` alone (`sandbox-enabled-reading`). 2.1.323 is not among them: it
 * also holds the sandbox on after a settings file it read becomes unreadable (M2c Task 2i), so there
 * the reading takes its strict side (`settings.ts` `sandboxEnabled`), as on any version not listed.
 * The entry's own versions, from the table (`claudeCode.dependencies.sandbox-enabled-reading`).
 */
export { SANDBOX_CLAUSE_VERSIONS }

/**
 * The versions whose sandbox reading was read and found to hold the sandbox on when a settings file
 * newly fails to read while the sandbox was or is enabled (`isHeldOnByFailedRead`; M2c Task 2i, its
 * remediation and Task 2j). In that held state they also close the unsandboxed escape
 * (`areUnsandboxedCommandsAllowed` starts `!isHeldOnByFailedRead`;
 * `isUnsandboxedFallbackClosedByTrustedTier` and `isStrictSandboxModeConfigured` read true). The mod
 * mirrors that held state on these versions and on any version not in `SANDBOX_CLAUSE_VERSIONS`
 * (`settings.ts` `noteSandboxHold`). Not a list of measured versions: the lines name a version here
 * as read and found changed, any other unlisted version as not read. From the table
 * (`claudeCode.lists.SANDBOX_HOLD_VERSIONS`).
 */
export { SANDBOX_HOLD_VERSIONS }

/**
 * The Claude Code versions on which `/clear` was measured carrying a running agent across on the CLI
 * (`clear-carry`; row 184 and M2c Task 4b's readings; 2.1.325 by M2c Task 7d part 2's binary reading
 * and its card run). The mod carries the Roster agents across `/clear` only on these; on any other
 * version (an earlier one the gate admits, or a newer patch it keeps on) `/clear` ends them through
 * EndSession, the strict side (owner decision 36: "only where row 184 measured it"; decision 0003 §3).
 * The entry's own versions, from the table (`claudeCode.dependencies.clear-carry`).
 */
export { CLEAR_CARRY_VERSIONS }

/**
 * The Claude Code versions on which a continuation's throwing first read is held for `session.end`
 * (`continuation-throw-hold`; owner decision 39): those whose removals measured the bound
 * (`handover.ts` `THROW_HOLD_MS`). On any other version that throw takes today's path, the Interrupt.
 * From the table (`claudeCode.lists.THROW_HOLD_VERSIONS`).
 */
export { THROW_HOLD_VERSIONS }

/**
 * The Claude Code versions on which a continuation's new process takes over a resumed agent it did not
 * type (`continuation-takeover`; owner decision 40, M2c Task 7c): those whose boot order was measured
 * (rows 229, 230) and whose takeover was read live (`takeover.ts`). On any other version the agent is
 * left to today's path, with a line. From the table (`claudeCode.lists.TAKEOVER_VERSIONS`).
 */
export { TAKEOVER_VERSIONS }

/**
 * The versions whose network allowlist's sources were read (`allowlist-sources-reading`): where
 * Claude Code takes `allowedDomains` and the `WebFetch(domain:…)` allows from, under its admin
 * sandbox mandate and `strictAllowlist`. On any other version the reading takes its strict side
 * (`settings.ts` `sandboxOf`). The entry's own versions, from the table
 * (`claudeCode.dependencies.allowlist-sources-reading`).
 */
export { ALLOWLIST_SOURCES_VERSIONS }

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
    // M2c Task 5 (decision 0003 §5; owner decision 21: hand-over is cost class).
    id: 'handover',
    label: 'hand-over',
    class: 'cost',
    canaries: [],
    outcome:
      "a continuation interrupts the Codex turn as any other abort does, and the new process gives its another-process answer (it reads a resume typed `general-purpose` whose `$.agent.list()` entry names the Roster type as a Roster resume, which before M2c Task 5 reached Claude Code's own subagent and answered that no spawn or message was recorded)",
  },
  {
    // M2c Task 5d (decision 0003 §5; owner decision 38: a reload carries the broker session; cost class).
    id: 'reloadCarry',
    label: 'reload carry',
    class: 'cost',
    canaries: [],
    outcome:
      "a reload of the mod takes the path from before M2c Task 5d: the reloaded instance makes a new broker session and has no record of the Roster agents, so a running turn's next step and a resume answer that the mod was reloaded (the line names why the session was not carried), and the agents end when the old session's lease runs out",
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

/** Every Claude Code dependency of the mod (the inventory of 2026-11-11, with the skeptics' additions). */
export const DEPENDENCIES: readonly Dependency[] = [
  // ---- The version gate's own dependencies (core swap). Their versions are records: the gate reads its floor and developed-on version from the table.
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
    basis: `live mod rows on 2.1.319, 2.1.321 (row 123) and 2.1.322 (row 151); Desktop 2.1.317 card steps (rows 110, 116); ${T2I_LIVE}; ${T7D_BINARY} (\`"turn.step"\`, \`agent.register\`, \`agent.offer\`, whose 2.1.325 offer list is first filtered by the managed \`strictPluginOnlyCustomization\`, which spares a plugin's agent but \`skills-dir\`'s, and the output-shape refusal); ${T7D_LIVE}`,
    check: null,
    outcome: 'a version outside the tested minor turns core swap off, with the reason shown (decision 0001 §6)',
    sites: ['roster.ts turn.step', 'roster.ts startRoster'],
  },
  {
    id: 'session-version',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: ['`$.session.version()` answering `{version, base, builtAt}` with `version` spelled `major.minor.patch`'],
    rows: [123, 139],
    versions: DEPENDENCY_VERSIONS['session-version'],
    basis: `read at every session start of the live rows and card passes on each version (2.1.323: M2c Task 2i's live rows); ${T7D_BINARY} (\`builtAt\`); ${T7D_LIVE}`,
    check: null,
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
    basis: `live mod rows on each version (2.1.323: M2c Task 2i's live rows); ${T7D_BINARY} (\`"agent.spawn"\`); ${T7D_LIVE}`,
    check: null,
    outcome: "a step 0 with no recorded spawn fails its turn: 'no spawn or message was recorded'",
    sites: ['roster.ts rosterAgentOf'],
  },
  {
    id: 'agent-tool-fields',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: ['the Agent call\'s `name`, `effort`, `isolation` and `run_in_background`, which a server-side flag changes (rows 122, 133)'],
    rows: [110, 122, 133],
    versions: DEPENDENCY_VERSIONS['agent-tool-fields'],
    basis: `live rows and card passes; the fields vary by feature flag, not by version (2.1.323: M2c Task 2i's live rows); ${T7D_BINARY} (\`run_in_background:\`, \`isolation:\`); ${T7D_LIVE}`,
    check: null,
    outcome: "a missing name falls back to the engine's own name, a missing effort to the model's default (logged)",
    sites: ['roster.ts tool.call Agent', 'steer.ts resolveAgent'],
  },
  {
    id: 'foreign-agent',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: ['a resume of an agent another process started reaches `agent.spawn` with `resume` (rows 111, 127, 143, 162, 163)'],
    rows: [111, 127, 143, 162, 163],
    versions: DEPENDENCY_VERSIONS['foreign-agent'],
    basis: `card passes on 2.1.321 and the owner measurement on 2.1.322; 2.1.323: the plugin test kit's engine rows (roster.test.ts, an agent this process has no record of), M2c Task 2i; 2.1.325: a resume of an agent another process started reached the mod's \`agent.spawn\` live in M2c Task 7a's \`probe-handover-claim\` with both processes on 2.1.325 (row 216) and M2c Task 7c's unpinned takeover rows, and ${T7D_BINARY.slice('2.1.325: '.length)} (\`"agent.spawn"\`); ${T7D_LIVE}`,
    check: null,
    outcome: "the turn fails closed with the 'another process' answer, and no broker call is made",
    sites: ['roster.ts serveSpawn', 'roster.ts FOREIGN'],
  },
  {
    id: 'agent-list-type',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: [
      "`$.agent.list()` naming an agent's `type` (`subagent-roster:codex`) at a later step of an agent this process has no record of, as after a reload (row 118)",
      "`$.agent.list()` naming an agent's engine `name`, which SendMessage and TaskStop may address",
    ],
    rows: [118],
    versions: DEPENDENCY_VERSIONS['agent-list-type'],
    basis: 'a reload mid-turn handed the later steps to the stand-in model on 2.1.319 (row 118); the list read that fails such a step closed is checked by engine rows, not measured live',
    check: null,
    outcome: "a later step of an agent the list names as a Roster agent fails its turn; a list that throws fails it closed too",
    sites: ['roster.ts rosterAgentOf', 'steer.ts resolveAgent', 'stop.ts serveTaskStop'],
    decides: false,
    unclassified: [
      {
        value: "an entry's `type`",
        why: "compared with the mod's own type string only: an entry of another shape is not the Roster type, so that agent's later step goes to the engine as any native agent's does; that costs the stand-in model's answer, never a Codex action, and a list that cannot be read at all fails the step closed",
      },
      {
        value: "an entry's `name`",
        why: "compared with the name a SendMessage or TaskStop gave: an entry of another shape matches nothing, and the name still resolves through the mod's own spawn record, as with a list that throws (Task 3 review, T3-1)",
      },
    ],
  },
  {
    id: 'surface-attach',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: ["Desktop's `session.start` with no surface (`surface: null`), then `session.attach` with surface `desktop` (DESKTOP_LIVE.md), the path the status line and the gate's toast take on Desktop"],
    rows: [],
    versions: DEPENDENCY_VERSIONS['surface-attach'],
    basis: 'Desktop live probes (docs/research/DESKTOP_LIVE.md) on the bundled 2.1.317, and the card passes on Desktop bundling 2.1.321',
    check: null,
    outcome: 'handled both ways: the status line is drawn at `session.start` when a surface is there and on every `session.attach`',
    sites: ['register.tsx session.start', 'register.tsx session.attach'],
    decides: false,
  },
  {
    // M2c Task 4b (owner decision 36; decision 0003 §4): `/clear` on the CLI carries the agents across.
    id: 'clear-carry',
    engine: 'claude-code',
    capability: 'coreSwap',
    reliesOn: [
      "on the CLI, `/clear` fires `session.end` with reason `clear` while the process, the mod instance and its broker session go on, and Claude Code neither aborts nor ends a running background agent's turn: its steps go on and it ends `answer`; a model's SendMessage afterwards steers a running agent or resumes a finished one, under the new session id (rows 184 and Task 4b's)",
      "the CLI's REPL reads `session.start` with surface `terminal` and `isInteractive: true`, attaches no other surface, and `$.session.surfaces()` reads exactly `[\"terminal\"]` at `session.end`; Desktop starts with no surface and attaches `desktop` (`surface-attach`)",
    ],
    rows: [184, 189, 190, 249],
    versions: CLEAR_CARRY_VERSIONS,
    basis: "row 184 on the CLI 2.1.323 (native agents carried), and Task 4b's live `probe-clear-carry` on the CLI 2.1.322 and 2.1.323 with the mod's EndSession at `clear` switched off in a scratch build (Roster agents carried); 2.1.325 by M2c Task 7d part 2's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323: the `/clear` module, `clearConversation`, and its own survival rule for a backgrounded task the same but for the minifier's names and a move of the task list's directory; the `session.end` reasons, `session.start`'s surface and interactive flag and `$.session.surfaces()` the same) and `auto-tui clear` on the CLI 2.1.325 (the card's `clear` step, carried); Desktop is not measured",
    check: null,
    outcome:
      "the mod carries the agents only on a listed version (`CLEAR_CARRY_VERSIONS`; M2c Task 4b remediation, R1) and only where every reading says the CLI's terminal; on any other version, anywhere else, or where a read fails, `/clear` ends them through EndSession as before (the strict side), and the `session.end` line says why. On a listed version, should Claude Code end or abort the agents at `/clear` after all, an aborted turn is interrupted, and parked only when the agent is listed `killed` (another status only interrupts: `steer.ts` `stopWhy`), and an agent Claude Code drops holds its thread and the lease until the process ends, the lease or the broker ends it (decision 0002 §7), never a process the session's end cannot reach. After `/clear` an agent stopped before it is not offered for a resume: core refuses the model's SendMessage to it (2.1.322 and 2.1.323) and `/tasks` lists it nowhere (read on 2.1.323), so a parked agent stays parked until the session ends",
    sites: ['session.ts clearCarries', 'roster.ts session.end', 'register.tsx session.start', 'register.tsx session.attach'],
    decides: false,
    gates: {
      what: 'what /clear does',
      measured: "`/clear` carries the Roster agents across on the CLI's terminal (no EndSession); elsewhere it ends them through EndSession",
      elsewhere: '`/clear` ends the Roster agents through EndSession: carrying them across is not measured on this version',
    },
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
    basis: `a person's Allow once: CLI 2.1.319 and Desktop 2.1.317 (row 65), CLI and Desktop 2.1.321 (rows 123, 148), CLI 2.1.322 (row 164); ${T2I_BINARY}, and a person's Allow once on CLI 2.1.323 in M2c Task 2i's live rows; ${T7D_BINARY}, the confirm-only probe's allow answered with the whole sentence on both 2.1.325 binaries (the Task 7 review's confirm-read.out.txt; no measurement row records it yet), and ${T7D_LIVE.slice('2.1.325: '.length)}: the driver's Allow once on each`,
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
    basis: `card passes on Desktop 2.1.317, CLI 2.1.319, CLI and Desktop 2.1.321, CLI 2.1.322; the host deny probe (row 156); CLI 2.1.323: the card in M2c Task 2i's live rows; ${T7D_BINARY} (the approver, the plugin ask made person-only, the combiner's texts, the headless deny; \`cc-plugin-privacy\`, hooked on every \`mcp__\` tool since 2.1.325, runs \`next\` first and can only turn a verdict into a deny), and ${T7D_LIVE.slice('2.1.325: '.length)}: the driver's Allow once and Deny on each`,
    check: null,
    outcome: "no approver: 'nobody can be asked', a deny",
    sites: ['relay.ts checkApprove'],
  },
  {
    id: 'unsandboxed-commands-setting',
    engine: 'claude-code',
    capability: 'approvalRelay',
    reliesOn: [
      "`sandbox.allowUnsandboxedCommands` as `$.settings.read` answers it per source: `false` is Claude Code's restrictive value (its table of restrictive settings), where 'the dangerouslyDisableSandbox parameter is completely ignored and all commands must run sandboxed', and 'a false in managed, --settings or user settings' holds whatever the project says (owner decision 29 as amended)",
      "Claude Code decides whether a command runs sandboxed by `isSandboxingEnabled` first, so with its sandbox off `false` restricts nothing (the Task 2b review's `binary-shouldsandbox-<version>.txt`)",
      'a relayed `approval/requested` of kind `command` is an escalation that runs with `":root" = write` (rows 26-27); kind `fileChange`, a patch outside the writable roots (row 85), is no command escape',
      "`auto` leaves the sandbox through Codex's own review (row 30) and `bypassPermissions` under Claude's sandbox holds `\":root\" = write` already (`profile.rs`), so both are sent as `default`; auto mode switched on during a turn answers the relay with no verdict (rows 62, 137)",
      "in an auto session a Codex file change gets no verdict from auto mode (row 167), and `$.ui.ask` is answered by a plugin beneath with no person (row 168), so the mod's own step's call is denied (owner decision 29 as amended again); where the auto-session card acts, the file change of a turn started in auto mode is put to the person on Claude Code's own card instead (`autoCard`, M2c Task 2g)",
    ],
    rows: [26, 27, 30, 62, 85, 137, 165, 166, 167, 168],
    versions: DEPENDENCY_VERSIONS['unsandboxed-commands-setting'],
    basis:
      "binary reading: the key's schema text and Claude Code's restrictive table in the 2.1.317, 2.1.319, 2.1.321 and 2.1.322 binaries, read by the Task 2 re-review (`binary-unsandboxed.txt`, `binary-restrictive-sandbox.txt`), by Task 2b (`evidence/restrictive-reading.txt`) and by the Task 2b review (`binary-shouldsandbox-<version>.txt`); the Codex side by rows 26, 27, 30 and 85 and the broker's mode table; the mode translation is not measured live. 2.1.323 changed it, so it is not listed (the Task 2i review's I1, read again in the Task 2i remediation, `task2i/remediation-evidence/binary/`): the schema text, the restrictive table and the should-sandbox function are the same, but `areUnsandboxedCommandsAllowed`, which that function calls for `dangerouslyDisableSandbox`, starts `!isHeldOnByFailedRead` (`function zde(){return!zl()&&…&&!m3()}`, `function zl(){return sa(),Oe().isHeldOnByFailedRead}`), and `isUnsandboxedFallbackClosedByTrustedTier` (`T3(){return zl()||A3()}`) and `isStrictSandboxModeConfigured` (`m3()`, through `T3()`) read true in that held state: while a settings file newly fails to read and its sandbox was or is enabled, 2.1.323 closes the escape whatever any source says, also while another source still enables the sandbox. The mod mirrors that held state (`settings.ts` `noteSandboxHold`, `isHeld`; M2c Task 2j, the Task 2i re-review's N1, `binary/sa-body.txt`): a settings source an earlier read answered with content that now answers none, or whose read throws, is read as newly unreadable, and held is newly unreadable with the sandbox enabled at the last read that decided it, or now; in that state the escape is forbidden whatever any source says",
    check: null,
    outcome:
      "it decides no state: while a Codex command may not leave its sandbox (`false` with Claude's sandbox enabled, or a value or `sandbox` the mod cannot read, or, on 2.1.323 or a version whose sandbox-enabled reading was not measured, 2.1.323's held state, mirrored, `sandbox-enabled-reading`), a command escalation is denied at once with the reason shown and no card, `auto` and `bypassPermissions` are sent as `default` with a line, and the turn is never continued in auto mode; a file change is relayed as without the key, except in an auto session, where it is put to the person on Claude Code's own card where the auto-session card acts, and otherwise denied with the reason shown and no question; a value of another type also fails the settings shape check (the network off), and the held state sends the network off",
    sites: ['settings.ts escapeOf', 'settings.ts modeOf', 'settings.ts turnSettings', 'settings.ts noteSandboxHold', 'settings.ts isHeld', 'relay.ts takeApproval', 'relay.ts serveApprove'],
    decides: false,
  },
  {
    id: 'classic-permission-events',
    engine: 'claude-code',
    capability: 'approvalRelay',
    reliesOn: [
      '`classic.PreToolUse`, `classic.PostToolUse`, `classic.PostToolUseFailure`, `classic.PermissionDenied` and `classic.PermissionRequest` for the `approve` call, keyed by `tool_use_id` (the five the M2c probe observes)',
    ],
    rows: [156, 164],
    versions: DEPENDENCY_VERSIONS['classic-permission-events'],
    basis: "never reaches the mod on the owner's Team account: `cc-plugin-sec-default` skips the mod's classic hooks (row 164); observed only, by the M2c probe",
    check: null,
    outcome: 'never read as allow, and an absent `PermissionDenied` never counts as allow (owner decision 22)',
    sites: ['m2cprobe.ts registerClassicObservers'],
    decides: false,
  },
  {
    id: 'confirm-only-probe',
    engine: 'claude-code',
    capability: 'approvalRelay',
    reliesOn: ["`$.tool.call` of the mod's own `approve` under a nonce, answered allow, deny and ask by its own check"],
    rows: [164],
    versions: DEPENDENCY_VERSIONS['confirm-only-probe'],
    basis: "the M2c measurement: allow returned PASS_SENTENCE exactly; deny and ask returned other texts (row 164); the same on CLI 2.1.323 in M2c Task 2i's `probe-host-deny`",
    check: null,
    outcome: 'advisory: it never grants allow, and its texts are never adopted',
    sites: ['m2cprobe.ts runConfirmProbe'],
    decides: false,
  },
  {
    id: 'abort-answer-cut',
    engine: 'claude-code',
    capability: 'approvalRelay',
    reliesOn: ['`$.http.fetch` bound to the signal of the dispatch that made it (row 128)', '`turn.complete` with `reason: aborted`'],
    rows: [114, 128, 131, 240],
    versions: DEPENDENCY_VERSIONS['abort-answer-cut'],
    basis: "card passes on 2.1.321; the owner measurement on 2.1.322 (rows 160-163); on 2.1.323 the automated card's Desktop Deny (`auto-desktop` deny, `deny-answercut`, M2c Task 7, row 240): the approve call's answer cut by the abort was queued as a deny and posted from `turn.complete` before the Interrupt, never an allow",
    check: null,
    outcome: 'handled both ways: a cut answer queues a deny, never an allow',
    sites: ['relay.ts answerApproval', 'relay.ts flushAnswers'],
    decides: false,
  },
  {
    id: 'sec-default-skip',
    engine: 'claude-code',
    capability: 'approvalRelay',
    reliesOn: ['`cc-plugin-sec-default` can skip a mod\'s `tool.check` (row 117)'],
    rows: [117, 164, 232, 240],
    versions: DEPENDENCY_VERSIONS['sec-default-skip'],
    basis: "card passes on the Team login; on 2.1.323 the scratch home's automated card (`allow-secdefault`, M2c Task 7, row 240): `cc-plugin-sec-default` seated outermost (row 232) skipped the mod's `tool.check` only in an `approve` call's permission suggestions' pass, the mod's own check ran in every deciding pass, and every allow followed the mod's own ask",
    check: null,
    outcome: 'handled: a skipped check leaves no `ask` verdict on the binding, so the serving hook denies',
    sites: ['relay.ts serveApprove'],
    decides: false,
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
    basis: "live TUI and headless rows on CLI 2.1.322 (M2c Tasks 2d, 2f and 2g); on CLI 2.1.323, M2c Task 2i's `probe-card-adopted` (the card's Yes allows, Esc denies) and the plugin test kit's card rows",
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
    basis: "the host row on CLI 2.1.322 and on Desktop's bundled 2.1.321 by its path (M2c Task 2f), and on CLI 2.1.323 (M2c Task 2i's `probe-card-host-adopted`); what real Desktop draws is the owner's checklist",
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
      "an unknown answer counts as a deny, and the deny-rule mirror fails for the process: every relayed request is denied; the WebFetch probe's unknown answer is no allow, and fails the sandbox and network translation (webfetch-probe-answer)",
    sites: ['relay.ts mirroredCheck', 'settings.ts probeDecision (the WebFetch probe, through roster.ts serveSpawn)', 'toolcheck.ts checkShapeError'],
  },
  {
    id: 'mirror-input-shapes',
    engine: 'claude-code',
    capability: 'denyMirror',
    reliesOn: ['a Bash query `{command}`, raw and unwrapped from `<shell> -c|-lc <arg>`', 'an Edit query `{file_path, old_string, new_string}` (decision 0002 §4: the Edit shape is not measured beyond the live rule)'],
    rows: [55, 104, 151, 211, 263, 267],
    versions: DEPENDENCY_VERSIONS['mirror-input-shapes'],
    basis: "the live approval row on each version names a Bash rule and an Edit rule (2.1.323: row 211); 2.1.325 (M2c Task 7f, B1): the Bash tool's `{command}` and the Edit tool's `{file_path, old_string, new_string}` schemas read the same as 2.1.323's (`task7e/evidence/readings/mirror-325.txt`), the combiner's changes only tighten (row 263), and the live parity rows on the CLI 2.1.325 (row 267) read an allow rule and a deny rule through the Bash query",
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
    id: 'sandbox-enabled-reading',
    engine: 'claude-code',
    capability: 'sandbox',
    reliesOn: [
      "Claude Code's `isSandboxEnabledInSettings`: on when user settings set `sandbox.enabled: true`, no `--settings` source sets `sandbox.enabled`, and a managed or `--settings` source closes unsandboxed commands (`allowUnsandboxedCommands: false`, or a managed `sandbox.network.allowManagedDomainsOnly: true`), whatever the project and local settings say; otherwise the merged `sandbox.enabled` (owner decision 32)",
    ],
    rows: [213],
    versions: SANDBOX_CLAUSE_VERSIONS,
    basis:
      "binary reading of 2.1.317, 2.1.318, 2.1.319, 2.1.321 and 2.1.322 (M2c Task 2c's `binary-sandbox-clause.txt`; the Task 2b re-review's `binary-sandbox-trusted-<version>.txt`), the same clause in each under other minified names; not measured live. 2.1.323 changed it (M2c Task 2i, `task2i/evidence/binary/sandbox-enabled-<version>.txt`): the same clause and merged read, and besides them the sandbox held on, and the escape closed, when a settings file newly fails to read while the sandbox was or is enabled (`isHeldOnByFailedRead`), while `$.settings.read` answers that source as absent; so 2.1.323 is not listed. The held state's rule as read from 2.1.323's `isSandboxEnabledInSettings` (the Task 2i re-review's `binary/sa-body.txt`, `binary/held-all.txt` and `binary/settings-read-api.txt`, read again by M2c Task 2j): `y = h !== undefined && s.some(v => !h.includes(v))`, `if (!y) wasEnabled = E, h = s; else wasEnabled ||= E, h = h.filter(v => s.includes(v))`, `isHeldOnByFailedRead = y && wasEnabled`, with `s` the settings files whose read failed and `E` the sandbox enabled. The clause is not measured live; the held state is, on 2.1.323 (row 213, M2c Task 7a's `probe-sandbox-hold`): a project settings file that enabled the sandbox and was made unreadable mid-session (its mtime set, so the settings watch fires) kept Claude Code's sandbox on with auto-allow off (its debug line `The settings could not be read, so the sandbox stays on`), `$.settings.read` answered that source with no sandbox key, and the mod sent the next Codex agent sandboxed with the network off; a file unreadable before the session read the sandbox off in both",
    check: null,
    outcome:
      "on a listed version, read as Claude Code reads it where the policy read carries no `personWritablePolicy` mark on a version whose mark was read (`policy-tier-mark`), and otherwise on the strict side (`settings.ts` `sandboxEnabled`, `policyTier`): the policy or the flag source's `false` closes, and only a flag `enabled` keeps the clause off; where only that strict side reads the sandbox on, the reason a line gives says so (`escapeFalseStrict`); a sandbox read on sends it sandboxed and keeps a `bypassPermissions` parent in the sandboxed tier. On any other version (2.1.323 among them) the strict side, with a line naming the version: a `sandbox.enabled: true` in any source counts and a later `false` never undoes it (Control's decision A, M2c Task 2i). On such a version, and on a version in `SANDBOX_HOLD_VERSIONS`, the mod mirrors 2.1.323's held state (`isHeldOnByFailedRead`; M2c Task 2j, a Control decision of 2026-11-13 that replaces Task 2i's hold until the mod is next loaded): it keeps which settings sources an earlier read answered with content, reads one that had content and now answers none (`$.settings.read` answers a source that did not load as `{}`), or whose read throws, as newly unreadable, and holds Claude's sandbox on where a source is newly unreadable and the sandbox was enabled at the last read that decided it, or is now; with nothing newly unreadable, the current reading decides and the kept sources are reset to those with content. A `sandbox.enabled` of another type, or settings or a `sandbox` that is not an object, counts as enabled there (the Task 2i re-review's M1), and a source whose read threw is kept as one that had content. A deleted file looks the same as one that cannot be read, so there the mod is stricter than Claude Code, which follows the settings, and the line says so. While held, no command may leave the sandbox, `auto` and `bypassPermissions` are sent as `default`, and the network is off, with one line naming the version, also while another source still enables the sandbox (`unsandboxed-commands-setting`; the Task 2i re-review's N1); the held line is kept beside the `disableBypassPermissionsMode` line (M2), and it ends when those settings answer with content again, which a deleted file or a read that throws never does, so then it lasts until the mod is next loaded; with nothing newly unreadable a person who turns the sandbox off in a file that can still be read is followed, as 2.1.323 follows it, and while any source is newly unreadable that is not followed (M3; the Task 2j review's M3). The state is module state: it lasts for this load of the mod, `/clear` included, and a reload of the mod starts without it (row 118). It is noted from the raw settings, before the shape check, so a read whose settings fail that check still counts (the Task 2i review's I2), and on such a version the settings are read once at `session.start` while core swap is on, so it can begin before the first Roster spawn (the Task 2i review's M1, the re-review's M4). Not mirrored, since the mod cannot see them: a source that fails to read where no read in this load found it with content (absent or empty then, or before the mod's first read), a managed drop-in file that fails to read beside others that still read (the policy source still answers content), and a change Claude Code read between two of the mod's reads (a sandbox turned on, then a file failing, with no settings read of the mod's between). No engine surface the mod can read shows such a source, since `$.settings.read` and the `settings.read` event's layers leave out a source that failed to load as they leave out an absent one, and 2.1.323's declarations add no field there (M2c Task 2i, `validator/settingsprobe-result.txt`); reading every absent source as one that cannot be read would hold the sandbox on, with the network off, in every session that ever enabled it. Two residuals are not read. (1) The remote sandbox configuration (`th()`, `tenguSandboxGbConfig`: `forbidUnsandboxedCommands`, `disableNoSandbox`) is not a settings source; reading it as on would send every Codex agent sandboxed. In the six installed builds (2.1.317, 2.1.318, 2.1.319, 2.1.321, 2.1.322, 2.1.323) it is a memoized function that returns an empty object, so it sets neither key there; `recheck` says how to confirm that on a new build. (2) The managed tiers other than the one `$.settings.read({ source: 'policy' })` answers (`Np()`, `xNn`): `$.settings.read` names no other",
    sites: ['settings.ts sandboxEnabled', 'settings.ts noteSandboxHold', 'settings.ts escapeOf', 'settings.ts sandboxOf', 'register.tsx session.start', 'roster.ts serveSpawn'],
    decides: false,
    recheck: String.raw`perl -0777 -ne '($f)=/tenguSandboxGbConfig=\w+\(([\w\$]+)\)/ or die "no tenguSandboxGbConfig\n"; /function \Q$f\E\(\)\{(.{0,80}?)\}function [\w\$]+\(\)\{return [\w\$]+\(\)\.tenguSandboxGbConfig\(\)\}/s or die "$f: not found next to its getter\n"; print "$f() {$1}\n"' ~/.local/share/claude/versions/<version> prints "<name>() {return{}}" while the remote sandbox configuration is empty; any other body, or a die, means the residual must be read again. It shows only that configuration's body, not that forbidUnsandboxedCommands and disableNoSandbox are still read from it: a reading of the trusted-tier clause on the new build must confirm that`,
  },
  {
    id: 'auto-allow-reading',
    engine: 'claude-code',
    capability: 'sandbox',
    reliesOn: [
      "Claude Code's `isAutoAllowBashIfSandboxedEnabled`: `supported && !isHeldOnByFailedRead && (merged sandbox.autoAllowBashIfSandboxed ?? D)`, `supported` being `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` unset and not Windows, and `D` `true` on 2.1.322 and 2.1.323, an account-side gate (`!gate(\"bot_protected_tengu_compiled_pudding\")`) on both 2.1.325 binaries; 2.1.322 has no hold check",
    ],
    rows: [251],
    versions: DEPENDENCY_VERSIONS['auto-allow-reading'],
    basis:
      "binary reading (strings(1), never run) of the CLI 2.1.322, 2.1.323 and 2.1.325 and Desktop's bundled 2.1.325 (M2c Task 7e, `task7e/evidence/readings/autoallow.txt`): the function and its schema text (\"still defaults to true\" on 2.1.322 and 2.1.323, \"still defaults to false\" on 2.1.325), the same in both 2.1.325 binaries; the integration remediation's D1 (row 251) read 2.1.325's default false on the owner's account",
    check: null,
    outcome:
      "owner decision 41 (D1 parity): where Claude Code would ask before a sandboxed Bash command, a Codex agent's commands ask too (`askCommands`; `settings.ts` `askCommandsOf`): in `default`, `acceptEdits` and `dontAsk`, with Claude's sandbox read on, the key read effectively false asks. The strict side (ask) wherever it is not read exactly: a version not listed, an unset key on 2.1.325 (the gate cannot be read), the held state, the scrub variable set, a `false` in any source, a value of another type. With Claude's sandbox off (owner decision 42, M2c Task 7f, A1) the commands ask whatever the key, as native asks before every Bash command it does not read as read-only, and a command allowed on the card still runs inside the Codex agent's sandbox; where only the version's strict reading holds the sandbox on, they ask too. Auto mode, plan and bypassPermissions keep their path",
    sites: ['settings.ts askCommandsOf', 'roster.ts serveSpawn', 'roster.ts postCreate', 'roster.ts resumeStep', 'relay.ts parity asks (roster.ts parityStep)'],
    decides: false,
  },
  {
    id: 'policy-tier-mark',
    engine: 'claude-code',
    capability: 'sandbox',
    reliesOn: [
      "`$.settings.read({ source: 'policy' })` adding `personWritablePolicy: true` to the policy settings exactly when Claude Code does not count the policy source as a trusted tier (`!tle()`, the test `Ic()` reads), or when the policy is a remote one it has not verified; a policy read with no mark is a trusted tier (`Ic()` is the policy), so the trusted-tier clause, the admin sandbox mandate and the allowlist's sources are read as Claude Code reads them (the Task 2e review's O9; owner decisions 29 and 32)",
    ],
    rows: [],
    versions: POLICY_MARK_VERSIONS,
    basis:
      "binary reading of 2.1.317, 2.1.318, 2.1.319, 2.1.321 and 2.1.322 (the Task 2e review's `binary/person-writable-policy.txt`; read again in M2c Task 2h, `task2h/evidence/binary/policy-mark.txt`), and of 2.1.323 in M2c Task 2i (`task2i/evidence/binary/binread-<version>.txt`: the marking function, its wrapper and the settings read): `function k_s(e){let n=dv()===\"remote\"&&!Wf();return e!==null&&(!tle()||n)?{...e,personWritablePolicy:!0}:e}` in 2.1.322, the same in each under other minified names; not measured live",
    check: null,
    outcome:
      "on another version, with the mark, or with a policy read that is not an object, the policy tier is read on the strict side (`settings.ts` `policyTier` `unsure`): a restrictive policy value counts, a loosening one does not, the policy's own allowlist entries are left off under the mandate and `strictAllowlist`; where such a policy sets `allowManagedDomainsOnly` and the reading that does not count it restricts too (a `--settings` `allowUnsandboxedCommands: false`, or a `--settings` or user `strictAllowlist`), only the hosts both the policy and the `--settings` and user settings allow are sent (the Task 2h review's R1); and a line that states the mod's reading says it is the strict side's",
    sites: ['settings.ts policyTier', 'settings.ts sandboxEnabled', 'settings.ts escapeOf', 'settings.ts sandboxOf'],
    decides: false,
    recheck: String.raw`perl -0777 -ne 'print "$1\n" while /(function [\w\$]+\(e\)\{let n=[\w\$]+\(\)==="remote"&&![\w\$]+\(\);return e!==null&&\(![\w\$]+\(\)\|\|n\)\?\{\.\.\.e,personWritablePolicy:!0\}:e\})/g' ~/.local/share/claude/versions/<version> prints the one marking function while the reading holds; nothing, or another body, means the mark must be read again before <version> is added to POLICY_MARK_VERSIONS`,
  },
  {
    id: 'allowlist-sources-reading',
    engine: 'claude-code',
    capability: 'sandbox',
    reliesOn: [
      "Claude Code reads `sandbox.network.allowedDomains` and the `WebFetch(domain:…)` allow rules from the policy, `--settings` and user sources only, ignoring the project and local ones, under the admin sandbox mandate (a managed or `--settings` source closes unsandboxed commands: the trusted-tier clause's `La()`) and under `sandbox.network.strictAllowlist` (owner decision 33)",
    ],
    rows: [],
    versions: ALLOWLIST_SOURCES_VERSIONS,
    basis:
      "binary reading of 2.1.317, 2.1.318, 2.1.319, 2.1.321 and 2.1.322 (the M2c Task 2c review's `binary-admin-mandate-summary.txt`: `for(let J of D?Pp((ue)=>ue.network?.allowedDomains):…)`, `for(let J of D?hM():r.allow||[])` with `D=La()||ib()`; checked again in M2c Task 2e), and of 2.1.323 in M2c Task 2i (`task2i/evidence/binary/netcore-<version>.txt`, `binread2-<version>.txt`), the same code in each under other minified names; not measured live",
    check: null,
    outcome:
      "on a listed version, the mandate is read as the trusted-tier clause reads it (`settings.ts` `isAdminMandate`): as Claude Code reads it where the policy tier is `trusted` (`policy-tier-mark`), and otherwise on the strict side (the policy or the flag source's `false`, or a policy `allowManagedDomainsOnly`); under it or `strictAllowlist`, the project and local `allowedDomains` and WebFetch allows are left off with a line, and so are a policy source's own where the policy tier is not `trusted`, each line saying where that is the strict side's reading. On any other version the strict side, with a line naming the version: they are left off as under the mandate, whatever the settings say. A managed tier other than the policy source is not read (the same residual as `sandbox-enabled-reading`)",
    sites: ['settings.ts sandboxOf'],
    decides: false,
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
  {
    id: 'webfetch-probe-answer',
    engine: 'claude-code',
    capability: 'sandbox',
    reliesOn: ["`$.tool.check(WebFetch)` answering in the documented `ToolCheckResult` shape (tool-check-answer's), allow keeping a WebFetch-only domain (rows 101, 107)"],
    rows: [101, 107],
    versions: DEPENDENCY_VERSIONS['webfetch-probe-answer'],
    basis:
      "not measured: on 2.1.319 WebFetch is not a session tool and the probe throws (row 101), and no row records a probe's answer with WebFetch present; its shape check guards every use, so it decides no state",
    check: 'toolCheckShape',
    outcome: 'an answer of a shape the mod does not know is no allow, and fails the sandbox and network translation for the process: the agent runs sandboxed with the network off',
    sites: ['settings.ts probeDecision', 'roster.ts serveSpawn', 'toolcheck.ts checkShapeError'],
    decides: false,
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
    basis: `${BINARY_FOUR}; ${T2I_BINARY} (the tool's result with \`endsTurn: true\`)`,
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
    basis: 'live steer-resume rows on 2.1.319, 2.1.321 (row 123), 2.1.322 (row 151) and 2.1.323 (row 211: steer by agentId and by name, the resume and the recall); Desktop 2.1.317 and 2.1.321 card steps (rows 120, 132); 2.1.325 by M2c Task 7g\'s binary reading (strings(1) of the CLI\'s and Desktop\'s bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e\'s reading had needles that matched nothing, the combined review\'s continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325clear` (Task 7d part 2: the model\'s SendMessage steered the carried running agent)',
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
  {
    id: 'taskstop-core',
    engine: 'claude-code',
    capability: 'stopKill',
    reliesOn: ["core's own TaskStop answering `Task <id> is not running (status: …)` or `No task found with ID: …`, and its kill dispatching `turn.complete 'aborted'`"],
    rows: [115],
    versions: DEPENDENCY_VERSIONS['taskstop-core'],
    basis: `card passes on 2.1.319 and 2.1.321 (row 115); the owner measurement on 2.1.322 (row 160); ${T2I_BINARY}`,
    check: null,
    outcome: "core's answer is passed on whole, with the Codex agent's outcome appended",
    sites: ['stop.ts serveTaskStop'],
    decides: false,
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
    basis: 'the owner measurement on CLI 2.1.322 (rows 160, 161: the Roster agents `mesc` and `mall`) and the native control on 2.1.322 (row 134); 2.1.325 read against 2.1.322 too, the version measured, by M2c Task 7h (the Task 7g review\'s lifecycle/REV6): its needle the same (`task7h/evidence/readings/rev6-322-vs-325.txt`); and by M2c Task 7g\'s binary reading (strings(1) of the CLI\'s and Desktop\'s bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e\'s reading had needles that matched nothing, the combined review\'s continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325` (`park`: the person\'s typed resume started a normal turn) and `tui325b` (`reload`: the parked agent\'s typed resume ran as Roster)',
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
    basis: "the system-kill probe and the owner measurement on CLI 2.1.322 (rows 157, 160); Desktop's Deny on Desktop 5.1231.2, which bundles 2.1.321 (row 160). 2.1.325 not admitted (M2c Task 7h, the Task 7g review's lifecycle/REV6): read against 2.1.322, the version measured, its `stoppedByUser` code grew from 47 windows to 52, with new observer paths (`task7h/evidence/readings/rev6-322-vs-325.txt`), so the comparison with 2.1.323, which this entry never listed, does not carry; before that, M2c Task 7g's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e's reading had needles that matched nothing, the combined review's continuation-lifecycle/F5) and the live rows on 2.1.325: `desk325bundled` (`stop`: core refused the model's SendMessage after the stop square; `deny`: after Desktop's Deny it resumed the parked agent)",
    check: null,
    outcome: 'whatever resume Claude Code admits starts a normal turn on the parked agent, as a native subagent resumes; one it refuses never reaches the mod',
    sites: ['roster.ts resumeStep'],
  },
  {
    id: 'taskstop-not-running',
    engine: 'claude-code',
    capability: 'park',
    reliesOn: ["core answers a TaskStop of an agent that is not running itself (`Task <id> is not running (status: <status>)`; row 115), so a TaskStop of a parked agent changes nothing (decision 0003 §4)"],
    rows: [115],
    versions: DEPENDENCY_VERSIONS['taskstop-not-running'],
    basis: 'card passes on CLI 2.1.319 (row 115)',
    check: null,
    outcome: 'handled both ways: a TaskStop that does reach the mod for a parked agent sends nothing, and the agent stays parked with its thread',
    sites: ['stop.ts serveTaskStop'],
    decides: false,
  },

  // ---- Hand-over (cost; M2c Task 5, decision 0003 §5). At a continuation the old instance hands a
  // running agent's Codex agent over (no Interrupt), and the new process claims it. The trigger is
  // the old instance's first list read; the claim names the old session id the new process reads.
  {
    id: 'continuation-trigger',
    engine: 'claude-code',
    capability: 'handover',
    reliesOn: [
      "at a session continuation the old process's aborted `turn.complete` of a running agent reads an array without the agent in its first `$.agent.list()` (an empty list), while every other stop of a running Roster agent reads the agent listed at its aborted `turn.complete` (the person's Esc in the agent's view, stop-all, the model's TaskStop: rows 160, 163, 189 and the Task 5 remediation's `probe-stop-reads`; the person's Esc on the main loop aborts no background Roster agent), or throws (a person's removal of a continued session from the session list: its first read throws that no session is bound in this process, the remediation's `probe-handover-end`), and `/clear` fires no `turn.complete` on the CLI (row 189)",
    ],
    rows: [160, 163, 189],
    versions: DEPENDENCY_VERSIONS['continuation-trigger'],
    basis: "M2c Task 5's `probe-handover` and `probe-handover-claim` on CLI 2.1.323 (the continuation); the Task 5 remediation's `probe-stop-reads` (the person's and the model's stops), `probe-handover-end` (five removals, six continuations) and `probe-handover-claim` (a continuation and a removal) on CLI 2.1.323. On 2.1.322 the stops (rows 160, 163, the remediation's `probe-stop-reads`) and a continuation's first read (`probe-handover-claim`) held, but no removal of a claimed agent was produced there (the claim fails on 2.1.322: `continuation-claim`), so 2.1.322 is not listed; Desktop's Deny and a system interrupt read listed on 2.1.322 only (row 160); 2.1.325 not admitted: M2c Task 7g's binary reading (`task7g/evidence/readings/group-d.txt`, `group-d-strict.txt`; the combined review's continuation-lifecycle/F5) finds code that differs beyond minifier names around `leaveUnmarked` (2.1.325's stop() ends a kept card through `stopUnlessHeldByARun`, 2.1.323's through `end(stopped)`), so the live rows on 2.1.325 (`tui325a` and `tui325` `cont`, `contallow`) stand alone and the entry runs labelled there and the live rows on 2.1.325: `tui325a` and `tui325` (`cont`, `contallow`: the old instance read an array without the agent and handed over)",
    check: null,
    outcome: 'an abort whose list read names the agent, or answers anything else (not a list, any throw but the held one, the removal\'s held throw included once its `session.end` came, a read past its bound), takes the interrupt path; nothing else hands an agent over',
    sites: ['handover.ts handOverOnAbort', 'handover.ts listEntryOf', 'steer.ts onTurnComplete'],
  },
  {
    id: 'continuation-claim',
    engine: 'claude-code',
    capability: 'handover',
    reliesOn: [
      "the continuation's new process fires its own `session.start`; its `$.state` holds no record an earlier instance wrote; its resume of the agent reaches the mod as `agent.spawn {resume: {agentId}}` with an empty prompt, typed `general-purpose`, with `$.agent.list()` naming the agent's Roster type; and its `$.session.messages()` names the old session's id (row 163)",
    ],
    rows: [163],
    versions: DEPENDENCY_VERSIONS['continuation-claim'],
    basis: "M2c Task 5's `probe-handover` and `probe-handover-claim` on CLI 2.1.323, its new process pinned to 2.1.323 through a scratch corporate launcher (the same readings on 2.1.325, the installed launcher's version, which a continuation runs whatever the PATH names), and the Task 5 remediation's `probe-handover-claim` on CLI 2.1.323 (the mod's `instanceRead` and `spawn` lines, the probe off); row 163 (CLI 2.1.322) recorded the resume and the old session's id only; 2.1.325 not admitted: M2c Task 7g's binary reading (`task7g/evidence/readings/group-d.txt`, `group-d-strict.txt`; the combined review's continuation-lifecycle/F5) finds code that differs beyond minifier names around `continued-in` (2.1.325 parses the record through a new schema with `continuedInSessionId`), so the live rows on 2.1.325 (`tui325` `cont`, `contallow`) stand alone and the entry runs labelled there and the live rows on 2.1.325: `tui325` (`cont`, `contallow`: the new process's claims took both agents over)",
    check: null,
    outcome: 'no claim is made, or none succeeds within the window: the new process answers that another process started the agent, and the handed-over agent ends at its window (`stopped`/`handover-expired`)',
    sites: ['handover.ts claimCandidates', 'handover.ts claim', 'roster.ts serveSpawn', 'roster.ts claimStep'],
    failedOn: [
      {
        version: '2.1.322',
        reading:
          "the continuation's new process lists the running Roster agent typed `general-purpose` (`$.agent.list()` at its load) and resumes it as Claude Code's own general-purpose agent with no `agent.spawn` reaching any hook: no resume reached the mod, its task's commands came back as Claude Code's own Bash permission cards, and nothing claimed, so the handed-over Codex agents ran unfollowed until `stopped`/`handover-expired`",
        basis: "the Task 5 remediation's `probe-handover-claim` on CLI 2.1.322 both sides, the probe off (`task5/remediation-evidence/l4-claim322.log`), and its `probe-handover` on 2.1.322 with the probe on (`l9-handover322.log`)",
      },
    ],
  },
  {
    // Owner decision 39 (M2c Task 7a remediation, R2): the throwing first read held for `session.end`.
    id: 'continuation-throw-hold',
    engine: 'claude-code',
    capability: 'handover',
    reliesOn: [
      "at a continuation the old instance's aborted `turn.complete` races the REPL's unmount at the left arrow, so its first `$.agent.list()` may throw that no session is bound in this process (rows 216, 217, 219), the text a person's removal of a continued session reads; at a removal this instance's `session.end` (reason `other`) follows the throw within a second, while at a continuation none reaches it until the background session ends (rows 217, 219); a throw held `THROW_HOLD_MS` (2 s) for `session.end` is a removal when one comes and a continuation when none does",
      "the hand-over's new process runs the installed launcher's version (`~/.local/bin/claude`, a link into `~/.local/share/claude/versions/<version>`), whatever the PATH names (Task 5 \"Built\", Versions; row 216), so the old instance reads it before it hands over and hands nothing over where it cannot read it or the hand-over failed its reading there; a `processWrapper` setting or another install method can run another binary than that link names (the rows' pinned new processes ran through one), and the reading then follows the link, not the binary",
      "the handing session's `session.end` ends each agent it handed over that no claim took (`POST /agents/{id}/handover/cancel`), and the broker refuses it once a claim won",
    ],
    rows: [216, 217, 219],
    // 2.1.325 is listed since M2c Task 7e (Group D's admission, its reading re-done by Task 7g).
    versions: DEPENDENCY_VERSIONS['continuation-throw-hold'],
    basis: "rows 217 and 219: the removals of the Task 5 remediation's and M2c Task 7a's `probe-handover-end` and `probe-handover-claim`, the first read's throw to this instance's `session.end`, 290-698 ms on 2.1.323 (row 217: 21 removals by the remediation's count, 19 by the review's) and 293-323 ms over 3 removals on 2.1.325, no continuation's `session.end` within 193 s; the bound (`THROW_HOLD_MS`, 2 s) is about three times the slowest removal, `SLOWEST_MEASURED_REMOVAL_MS`. The hold itself is read live in row 219 (the M2c Task 7a remediation's six continuation rows, all green): on 2.1.323 (pinned) 7 removals' `session.end` reached the held instance after 293-698 ms and took today's path, and its held continuations saw none within the bound and were handed over and claimed; 2.1.325's readings (20 removals held 284-430 ms, its continuations alike) are the same; 2.1.325 by M2c Task 7g's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e's reading had needles that matched nothing, the combined review's continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325` (`cont`)",
    check: null,
    outcome: "a throwing first read takes today's path at once (the Interrupt): a continuation whose read came after the unmount interrupts the Codex turn, and its new process waits out the window and gives the another-process answer",
    sites: ['handover.ts handOverOnAbort', 'handover.ts waitSessionEnd', 'handover.ts launcherVersion', 'handover.ts cancelHandOvers', 'roster.ts session.end', 'session.ts endSession'],
  },
  {
    // Owner decision 40 (M2c Task 7c): a resumed agent the mod did not type is taken over.
    id: 'continuation-takeover',
    engine: 'claude-code',
    capability: 'handover',
    reliesOn: [
      "a continuation's new process may resume its running background agents before its plugin hooks host is made, so no `agent.spawn` reaches the mod and Claude Code types them `general-purpose` (rows 229, 230: 28-288 ms before the mod's instance in every scratch-home continuation, the reverse order on the owner's home); `$.agent.list()` at the mod's `session.start` names them running and typed `general-purpose`, with no `spawnedBy` and no parent (row 229, and M2c Task 7c's Stage 2)",
      "the mod's `session.start` comes about 200 ms after such a resume, and the agent's first tool call 2 s or more after it (M2c Task 7c's Stage 2, recounted by its review: 2,173-5,017 ms on 2.1.323 over 10 continuations, 2,750-4,371 ms on 2.1.325 over 6), so a `tool.check` hook in place at `session.start` sees every tool call such an agent makes in that process",
      "the broker answers a claim (`POST /agents/claim?wait=5 {claudeAgentId, fromSessionId}`, a long-poll bounded at `TAKEOVER_CLAIM_WAIT_S`) only for an open hand-over of that Claude agent from that session, so a claim is the match: an agent the mod did not hand over answers 409 `not-handed-over` once the wait passed and is left alone; the wait covers a new process that starts before the old instance hands over (its throw hold, up to 2 s: the M2c Task 7c live row on 2.1.325 met the claim 0.94 s before the hand-over), and it is given to every earlier session the messages name at once (the M2c Task 7c review's I1: a hand-over that lands late from any of them is claimed), every one named up to a bound no conversation is expected to reach, the session whose task path names the agent first (its re-review's N1)",
      "`$.tool.call({ tool: 'TaskStop', task_id })` from `session.start` stops such an agent (M2c Task 7c's Stage 2, recounted by its review: answered in 5-40 ms from `session.start`, 16 agents, before any tool call). Which path parks follows the claim's timing, not the version, on both 2.1.323 and 2.1.325 (the M2c Task 7c re-review's N2: 10 of 10 steps of its four live runs, 20 agents): where the claim was answered at once (the hand-over already open), the mod's own TaskStop hook serves that call as a Roster agent's (core's TaskStop, then the park, §4); where the claim waited for the hand-over, the hook did not serve it (the agent read `parked: false` after the TaskStop, with no mod `stop` line), and the takeover's direct park parked it. Both paths end parked; the takeover's `parked` or `park` line names which ran (`by`). Why a call made after the wait does not reach the hook was not read: it goes through `session.start`'s `$` from a detached task, after `session.start`'s own work ended",
      "a resume of the stopped agent (a person's typing into its view, the model's SendMessage) reaches the mod's `agent.spawn` hook once the hooks exist, typed `general-purpose`, and the mod serves its steps as a Roster agent's",
    ],
    rows: [229, 230, 231],
    // As `continuation-throw-hold`: 2.1.325 is listed since M2c Task 7e (Group D's admission).
    versions: DEPENDENCY_VERSIONS['continuation-takeover'],
    basis: "rows 229-231 (M2c Task 6c: the boot order in 11 scratch-home continuations, 2.1.323 pinned and 2.1.325 unpinned; the owner's home's order reversed; a `general-purpose` agent's second copy of the Codex command under an allow rule); M2c Task 7c's Stage 2 (`task7c/evidence/`: the resume to the first tool call over the kept continuations, and the measurement probe's deny and TaskStop at `session.start` before any tool call, pinned and unpinned) and its live `auto-tui cont` rows on the final tree. 2.1.325 by M2c Task 7g's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e's reading had needles that matched nothing, the combined review's continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325` (`cont`, `contallow`: both agents held and parked, none ran as general-purpose)",
    check: null,
    outcome: "a resumed agent the mod did not type runs as `general-purpose` beside its still running Codex command, which nothing follows until the hand-over's window ends it (about 160 s); with an allow rule for the task's command, the agent runs a second copy of it (row 231)",
    sites: ['takeover.ts markCandidates', 'takeover.ts decideCandidates', 'takeover.ts takeoverVerdict', 'roster.ts takeoverOff', 'roster.ts takeoverDecideOnce', 'roster.ts tool.check', 'roster.ts turn.step', 'roster.ts serveSpawn', 'register.tsx session.start'],
  },
  {
    // The Task 5 remediation, R2 (c): the reload is told from a continuation by `$.state` (decision
    // 0003 §3: new code that depends on engine behaviour adds an entry).
    id: 'reload-discriminator',
    engine: 'claude-code',
    capability: 'handover',
    reliesOn: [
      "`$.state` written by a mod instance survives a reload of the mod in the same process and is read back by the reloaded instance, which gets `session.start` replayed (Task 5's r2: an edit to the mod's hooks module, then `/reload-plugins`), while a continuation's new process starts with `$.state` empty",
    ],
    rows: [162, 185],
    versions: DEPENDENCY_VERSIONS['reload-discriminator'],
    basis: "M2c Task 5's `probe-reload` r2 on CLI 2.1.323 (the reload); the empty `$.state` of a continuation's new process on 2.1.323 (M2c Task 5's h2, c3) and 2.1.322 (the Task 5 remediation's `probe-handover-claim`); rows 162 and 185 (2.1.322) read the reload with no `$.state` record; 2.1.325 not admitted: M2c Task 7g's binary reading (`task7g/evidence/readings/group-d.txt`, `group-d-strict.txt`; the combined review's continuation-lifecycle/F5) finds code that differs beyond minifier names around `reload_plugins` (the reload machinery grew: `refuse_if_busy`, `add_plugins`), so the live rows on 2.1.325 (`tui325b` `reload`, `tui325` `cont`) stand alone and the entry runs labelled there and the live rows on 2.1.325: `tui325b` (`reload`: the reloaded instance read the record and adopted) and `tui325` (`cont`: the continuation's new process read no record). Its `reload_plugins` windows differ (29 new beside 14 gone: the reload machinery grew); what it relies on, `$.state` across a reload and an empty one in a new process, reads the same and was read live",
    check: null,
    outcome: "a reloaded instance that read no earlier record would claim: its claim finds no hand-over (a reload hands nothing over) and answers today's another-process answer after the window; a `session.start` that cannot read `$.state` counts as a reload, and a resume before that read settles never claims",
    sites: ['register.tsx session.start', 'session.ts noteReloaded', 'session.ts mayClaim', 'roster.ts serveSpawn'],
  },

  // ---- Reload carry (cost; M2c Task 5d, decision 0003 §5, owner decision 38). A reloaded instance
  // continues the same broker session from the record the mod keeps in its own `$.state`.
  {
    id: 'reload-state-carry',
    engine: 'claude-code',
    capability: 'reloadCarry',
    reliesOn: [
      "`$.state` written by a mod instance survives a reload of the mod's hooks module in the same process and is read back by the reloaded instance, whose `session.start` fires (an edit of the module, then `/reload-plugins`, or the edit alone: rows 195, 205), while a continuation's new process starts with `$.state` empty (rows 192 on 2.1.323, 198 on 2.1.322); a pane's `Client` state does not survive the reload (row 206), so the record lives in `$.state`; `$.state.set` with `ifVersion` writes only while the value stands at that version",
      "each reload loads a new module (rows 195, 205: an edit, then `/reload-plugins`, gives two new instances seconds apart), so the module's load time orders the instances: the record names its writer's load time, and an instance older than the record's writer never writes it (the Task 5d remediation, R1)",
    ],
    rows: [192, 195, 198, 205, 206, 209],
    versions: DEPENDENCY_VERSIONS['reload-state-carry'],
    basis: "M2c Task 5d's `probe-reload-carry` on CLI 2.1.323 and 2.1.322 (the record verified and adopted at each reload, one broker session throughout, no Claim); Task 5's `probe-reload` and the continuation rows for the empty `$.state` of a new process; 2.1.325 by M2c Task 7g's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e's reading had needles that matched nothing, the combined review's continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325b` (`reload`: adopted, the running agent's final delivered in the new instance, no lease expiry)",
    check: null,
    outcome: "the reloaded instance finds no record (or one it cannot verify, or one a newer instance wrote) and takes today's path, with a line that names the reason",
    sites: ['reload.ts persist', 'reload.ts stillOwns', 'reload.ts adoptSession', 'register.tsx session.start'],
  },
  {
    id: 'reload-step-moves',
    engine: 'claude-code',
    capability: 'reloadCarry',
    reliesOn: [
      "after a reload a running Roster agent's next `turn.step` reaches the reloaded instance (rows 185, 195), and the old instance gets no unload event, no `turn.complete` and no `session.end` for it (rows 195, 205); an old instance's timer may fire once after the reload (row 185); an `approve` call in flight at the reload finishes in the old instance, whose answer reaches the broker once (row 208)",
    ],
    rows: [185, 195, 205, 208, 209],
    versions: DEPENDENCY_VERSIONS['reload-step-moves'],
    basis: "M2c Task 5d's `probe-reload-carry` on CLI 2.1.323 and 2.1.322 (the running agent's turn reached its final in the new instance and no agent ended `lease-expired`; an approval card held open across a reload was answered once); Task 5d's base run at `19c6e03` (row 208); 2.1.325 by M2c Task 7g's binary reading (strings(1) of the CLI's and Desktop's bundled 2.1.325 against 2.1.323, with needles that match in all three, `task7g/evidence/readings/group-d.txt`, every differing window compared again with each short name made one, `group-d-strict.txt`: the same in both 2.1.325 binaries, and the same as 2.1.323 but for minifier names; Task 7e's reading had needles that matched nothing, the combined review's continuation-lifecycle/F5) and the live rows on 2.1.325: `tui325b` (`reload`: the running agent's next step reached the reloaded instance)",
    check: null,
    outcome: "a step that reached the old instance would be followed there until its record is superseded; an approval the old instance's call did not answer is read as still waiting from the broker (`GET /agents/{id}`'s `pending`) and put to the person from the new instance",
    sites: ['roster.ts rosterAgentOf', 'reload.ts refreshPending', 'session.ts beat'],
  },
  {
    id: 'clear-clears-state',
    engine: 'claude-code',
    capability: 'reloadCarry',
    reliesOn: [
      "a `/clear` clears the mod's `$.state` after its `session.end` dispatch, the instance mark and the broker-session record included, and fires no `session.start` (row 207); the instance whose `session.end` read the `/clear` writes both again (2 s later, else at its next heartbeat or main-loop turn), and no other instance takes the cleared record (the Task 5d remediation, R1); a store that was not cleared is written as any other",
      "an interactive `/resume` to another session in the same process does the same with `session.end {reason: resume}` (row 210): the store cleared after the dispatch (`instance`, `broker` and `brokerSession`), no `session.start`, the process going on; so every `session.end` this instance reads makes the store cleared after it this instance's to write again (M2c Task 7a; the Task 5d review's I1). The mod writes `brokerSession` and `instance` again; its `broker` key stays cleared until the next `ensure`, as after a `/clear`",
      "a cleared read supersedes no instance (M2c Task 7a remediation, R1): only a record whose writer is newer does. A record read cleared after this instance wrote, with no `session.end` of its own before it, defers the write or the action to a later read (Task 5d's R1: a newer instance that read the clear writes the record again within 2 s, and supersedes this one at its next read), and so does a read below this instance's own last written version (the engine reads one moment per dispatch: row 218, where a resume's spawn wrote the record inside `session.start`'s dispatch and that dispatch's later read, taken before it, read the store as cleared)",
    ],
    rows: [207, 210, 218],
    versions: DEPENDENCY_VERSIONS['clear-clears-state'],
    basis: "M2c Task 5d's `probe-clear-state` on CLI 2.1.323 (the state reader read `instance` and `broker` at version 0, absent, after a carried `/clear`); on 2.1.322 the built mod's `reloadRecord` line `rewritten` after the carried `/clear` of `probe-reload-carry` (written only where the record was found cleared); M2c Task 7a's `probe-resume-state` on CLI 2.1.323 and 2.1.322 (row 210: `/resume` to another session read `session.end {reason: resume}`, the reader then read `instance`, `broker` and `brokerSession` absent at version 0, no `session.start` fired, and the mod at `41b1047` was superseded at its next write, with no reload anywhere)",
    check: null,
    decides: false,
    outcome: "a reload in the seconds between a carried `/clear` and the record's rewrite reads no instance mark, so its instance reads `first`: it does not adopt, takes today's path without the reload line, and a resume there sends a Claim that the broker refuses 409 (a carried `/clear` hands nothing over), then gives the another-process answer (ruling (c)). After a `/resume` (row 210) the store stays cleared until the instance's next write (its next heartbeat or main-loop turn: the `rewritten` line came at the next `turn.start`), so a reload in that window reads `first` in the same way; and the pane and `/roster` read the broker `not started` until the next `ensure` writes the `broker` key again",
    sites: ['session.ts carrySession', 'session.ts endSession', 'reload.ts writeRecord', 'reload.ts ownership', 'reload.ts stillOwns'],
  },

  // ---- Carrier rows (render).
  {
    id: 'render-props',
    engine: 'claude-code',
    capability: 'carrierRows',
    reliesOn: ['`ui.render` ToolUse and ToolResult props (`tool`, `isRunning`, `isExpanded`, `isErrored`, `isInterrupted`) and the surface names; Desktop never asks for the carrier\'s rows (rows 129, 138)'],
    rows: [119, 129, 138, 147],
    versions: DEPENDENCY_VERSIONS['render-props'],
    basis: 'card passes: CLI 2.1.319 and 2.1.321, Desktop bundling 2.1.317 and 2.1.321',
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
 * The versions a capability is measured on: those every dependency that decides it lists. A
 * capability with no deciding dependency is measured on no version.
 */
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

export function measuredOn(id: CapabilityId | 'coreSwap'): readonly string[] {
  const deciding = dependenciesOf(id).filter((d) => d.decides !== false)
  if (deciding.length === 0) return []
  return deciding.map((d) => d.versions).reduce((a, b) => a.filter((v) => b.includes(v)))
}

/** The pass sentence's versions: the approval relay's pin, the same array as `PASS_SIGNAL_VERSIONS` (relay.ts). */
export function passSignalVersions(): readonly string[] {
  return DEPENDENCIES.find((d) => d.id === 'pass-sentence')?.versions ?? []
}

/**
 * The versions a bypassPermissions session's file change was measured on Claude Code's own card in
 * the terminal (row 180's `src-bypass`), which `settings.ts`'s bypass line names (the Task 2g
 * re-review's N5): `model-step-ask-card`'s versions that row ran on. M2c Task 2i admitted the card
 * on 2.1.323 by `probe-card-adopted`, an auto session with no bypass session; M2c Task 7a ran row
 * 180's `src-bypass` session on 2.1.323 (`probe-card-sources-bypass`: Claude Code's own card, Esc a
 * deny), so 2.1.323 is among them since.
 */
export function cardMeasuredVersions(): readonly string[] {
  const card = DEPENDENCIES.find((d) => d.id === 'model-step-ask-card')?.versions ?? []
  // The versions row 180's `src-bypass` session ran on (M2c Task 2g; 2.1.323 since M2c Task 7a),
  // from the table (`claudeCode.lists.BYPASS_ROW_VERSIONS`).
  const bypassRow: readonly string[] = BYPASS_ROW_VERSIONS
  return card.filter((v) => bypassRow.includes(v))
}

// ---- Codex (M2c Task 3; decision 0003 §3, "Codex at run time"; owner decisions 21 and 23) --------
//
// The broker relies on these Codex behaviours. Their run-time checks run in the broker
// (`broker/crates/roster-broker/src/codex.rs`), which reports the classes they decide in `/health`
// and `codex/state` (`codex.ts`). A Codex capability is `measured` on a Codex version every deciding
// dependency lists, `checked` when the broker's checks passed on another, `failed` when one
// disagreed, and `unverified` until they ran. Their versions are Codex versions, never Claude Code's.
//
// Since the re-pin of 2026-11-28 the measured Codex is the pinned 0.172.0 (0.170.0 from S1-W2a-1).
// Each entry's `basis`, `reliesOn` and `outcome` name the build each reading was taken on. The re-pin
// read on 0.172.0 the schema snapshot, the field table against 0.170.0 and the gate's real-Codex rows,
// and they are cited as such. It ran no Codex session: the canary and the `config/read` readings keep
// 0.170.0, and their live reading on 0.172.0 is Control's. A reading not repeated on 0.170.0 keeps
// "measured on 0.167.0".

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
 *   pinned 0.172.0's since 2026-11-28; 0.170.0's from S1-W2a-1; 0.167.0's before); kept by the identity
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
    outcome: 'steer is off: a message to a running Codex agent is held for its next turn',
  },
]

const CODEX_BASIS =
  "rows 1-159 and M2c Task 3's live row, measured on Codex 0.167.0; on 0.170.0, S1-W2a-1's reading: that version's schema snapshot, its field table against 0.167.0, and the gate's real-Codex rows (`codex-tools`, `codex-rerun`, `codex-registry`); the live rows on 0.170.0 are S1-W3's; on 0.172.0, the re-pin of 2026-11-28 read the same three: the snapshot (`test/codex-schema/0.172.0/`), its field table against 0.170.0 (every change an addition) and the same rows"

/** Every Codex dependency of the broker. */
export const CODEX_DEPENDENCIES: readonly CodexDependency[] = [
  {
    id: 'codex-user-agent',
    engine: 'codex',
    capability: 'codexProtocol',
    reliesOn: ['`initialize.userAgent` spelled `<client>/<major.minor.patch> (…) …`, which names the Codex version (row 155, measured on 0.167.0; the same spelling on 0.170.0 in S1-W2a-1\'s `config/read` reading; not read again on 0.172.0)'],
    rows: [155],
    versions: MEASURED_CODEX_VERSIONS,
    basis: "row 155 (probe-engine) and M2c Task 3's live row on Codex 0.167.0; on 0.170.0, S1-W2a-1's `config/read` reading (user agent `<client>/0.170.0 (…) …`), with `InitializeResponse` unchanged in the 0.170.0 snapshot; the live rows on 0.170.0 are S1-W3's; `InitializeResponse` is unchanged again in the 0.172.0 snapshot, whose user-agent reading is Control's live row",
    check: null,
    outcome: 'an unreadable version is not measured: both Codex classes stay unverified, so the relay denies every relayed request, and the mod says "Codex version unreadable" beside the gate (remediation R4)',
    sites: ['broker codex.rs version_of', 'broker agents.rs on_engine_init', 'capability.ts noteCodexReport'],
  },
  {
    id: 'codex-protocol-subset',
    engine: 'codex',
    capability: 'codexProtocol',
    reliesOn: [
      'the client requests the broker sends, the server requests it answers and the notifications it reads, with the requests reserved for a later sender, the entries not read yet and the client notifications it sends, as `app-server generate-json-schema --experimental` emits them (row 155, on 0.167.0: 470 files with `--experimental`, 322 without; on 0.170.0, S1-W2a-1: 479 and 329; on 0.172.0, the re-pin of 2026-11-28: 483 and 331)',
    ],
    rows: [87, 155],
    versions: MEASURED_CODEX_VERSIONS,
    basis: CODEX_BASIS,
    check: 'subsetFingerprint',
    outcome: 'a changed subset fails the Codex protocol (steer off) and the Codex approval relay (every relayed request denied)',
    sites: ['broker codex.rs fingerprint', 'broker agents.rs codex_check', 'steer.ts serveSendMessage'],
  },
  {
    id: 'codex-approval-shapes',
    engine: 'codex',
    capability: 'codexRelay',
    reliesOn: [
      '`item/commandExecution/requestApproval` and `item/fileChange/requestApproval` answered `{decision: accept|decline}`; `item/permissions/requestApproval` answered with the empty turn grant (rows 26, 27, 84-87, measured on 0.167.0; the three requests and their answers are unchanged in the 0.170.0 snapshot, S1-W2a-1\'s field table, and again in the 0.172.0 snapshot)',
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
    reliesOn: ['`command/exec` with `permissionProfile` naming a `-c` profile, beside `default_permissions` (rows 155, 159): a profile that grants a directory and denies one file in it refuses that file with the sandbox\'s "Operation not permitted" and reads its sibling (M2c Task 3 remediation, measured on 0.167.0; S1-W2a-1\'s `codex-canary` passed on 0.170.0; not run on 0.172.0, whose macOS sandbox launcher changed: Control\'s live row)'],
    rows: [155, 159],
    versions: MEASURED_CODEX_VERSIONS,
    basis: "row 159 (probe-engine after the Task 1c fix) and M2c Task 3's live row on Codex 0.167.0; S1-W2a-1's `roster-broker codex-canary` on the pinned 0.170.0 (passed), with `command/exec`'s request and response unchanged in the 0.170.0 snapshot and again in the 0.172.0 one; the canary on 0.172.0 is Control's live row",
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
    basis: "the pinned schema snapshot, read on 0.167.0 and again on 0.170.0 (S1-W2a-1's field table: `deprecationNotice`, `configWarning` and `warning` unchanged; `error` gains only a `codexErrorInfo` variant, which `forward_notice` does not read), and on 0.172.0 (the re-pin's field table: the same three unchanged; `codexErrorInfo` gains four values)",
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
    basis: "row 87 (measured on 0.167.0, where Codex reads the error as a refusal) and the pinned schema snapshot: 0.167.0's, and 0.170.0's, whose `ServerRequest.json` adds no method (S1-W2a-1's field table), and 0.172.0's, whose `ServerRequest.json` holds the same methods (the experimental output drops the unused `currentTime/read`)",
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
    basis: "row 12 and the trust rows of M2a Task 6, on 0.167.0; S1-W2a-1 repeated row 187's `config/read` reading on the pinned 0.170.0 (no `[projects]` table, and one entry; `includeLayers` false and true) and got the same answers; on 0.172.0 only the schema is read (`config.projects` unchanged), and the reading is Control's live row",
    check: 'projectsMap',
    outcome: 'no readable map refuses the agent (403 project-trust-unresolved, naming a remedy); on a measured Codex a null map whose layers show no [projects] table reads as empty (remediation R3, measured on 0.167.0; the same shapes read on 0.170.0 by S1-W2a-1)',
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
    basis: "row 154 (probe-guardian) and M2c Task 6's live probe-guardian rerun on Codex 0.167.0; on 0.170.0 only the schema is read (S1-W2a-1's field table: `thread/list`'s params and `Thread` gain fields the sweep neither sends nor reads; `source` and `parentThreadId` unchanged); the live listing on 0.170.0 is S1-W3's; on 0.172.0 also only the schema is read (`thread/list`'s params gain `includedThreadIds` and `Thread` gains `daybreakProgramPropagationEnrolled`, neither sent nor read)",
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
