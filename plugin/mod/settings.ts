// What a Roster agent's turn is sent from Claude Code's settings (decision 0002 §3, §11; plan M2b
// Task 4): the mode, Claude's sandbox and its network allowlist, the deny rules, the developer
// instructions, and the governance lines and refusal.
//
// - Mode. The parent's `permissionMode` from `agent.spawn` (absent: `default`). When any settings
//   source sets `disableBypassPermissionsMode`, `bypassPermissions` is sent as `default`. While a
//   Codex command may not leave its sandbox (below), `auto` and `bypassPermissions` are sent as
//   `default` too, with a line naming the setting (owner decision 29 as amended; `modeOf`).
// - Network allowlist, read per source with `$.settings.read({ source })`:
//   1. Allow: `sandbox.network.allowedDomains` merged with the `WebFetch(domain:D)` allow rules.
//      When WebFetch is a session tool (`$.tool.list()` names it), each WebFetch domain is kept
//      only when `$.tool.check(WebFetch)` answers `allow` for it (a wildcard is probed with a fixed
//      label), so the engine applies workspace trust and deny rules, which the mods API cannot
//      read. When a project-source WebFetch allow fails that probe, the project-source
//      `allowedDomains` are dropped too. When WebFetch is not a session tool (Claude Code 2.1.319,
//      row 101: `$.tool.check(WebFetch)` throws there), the WebFetch allow rules are taken as
//      written, like `allowedDomains`, with no probe; step 2 still removes what a deny matches
//      (owner decision 2026-11-09, decision 0002 §3). When the tool list cannot be read, the probe
//      runs (fails closed: a probe that throws leaves its domain off).
//   2. Deny: every entry `sandbox.network.deniedDomains` matches, from any source, is removed; deny
//      wins. A `WebFetch(domain:D)` deny rule, from any source, is a deny entry too (Task 5e: Claude
//      Code's own sandbox blocks a host a WebFetch deny names, row 106), on both WebFetch paths; a
//      WebFetch ask rule removes nothing (row 107). A bare `*` sends an empty list (network off); a
//      `host:port` deny removes the whole host; a wildcard allow that a narrower deny falls under is
//      removed. Each removal gets a line.
//   3. Source restrictions: `allowManagedDomainsOnly` in policy keeps only the policy source's
//      domains; `strictAllowlist` in policy, the flag source or user settings, and Claude Code's
//      admin sandbox mandate (a managed or `--settings` source closes unsandboxed commands:
//      `isAdminMandate`, owner decision 33), ignore the project and local `sandbox.network`
//      allowlists and their `WebFetch(domain:…)` allow rules, as Claude Code does; a line says so
//      when there was something to leave off.
//   Every entry, allow or deny, is normalised before it is matched or sent: trimmed, lower-cased,
//   a trailing dot removed, IDN labels converted to punycode with the runtime's `URL` (a non-ASCII
//   entry it cannot convert is never sent, and as a deny turns the network off). An allow entry is
//   sent only when it is a hostname of two labels or more, or `*.` and one: a bare `*`, `*.com`, a
//   scheme, a path, spaces or a single label are dropped with a line, so no entry opens every
//   host. A `:port` is stripped from an allow entry with a line, since Codex's proxy keys its table
//   on the host alone (`profile.rs`), so a deny of the host removes it whatever its port. A deny
//   entry the mod cannot read as a host turns the network off. Limit: there is no public-suffix
//   list in the mod runtime, so `*.co.uk` passes the two-label check.
//   A settings shape other than the one these keys document fails closed: the sandbox is sent on
//   with an empty allowlist (network off), and a line says why. This holds whatever key is wrong,
//   one unrelated to the sandbox included (a `permissions.allow` that is not a list), and whatever
//   the parent's mode: a `bypassPermissions` parent whose sandbox is off in every source then
//   gets the sandboxed tier (`":root" = write`) with the network off, not full access. That is the
//   narrow side by design: the mod cannot tell which sandbox setting the unread shape meant.
//   The same holds for a key the mod does not know (decision 0003 §3, the settings shape canary):
//   any key under `sandbox`, `sandbox.network` or `permissions` outside the lists below, and, in
//   the policy source, any top-level policy key (`allowManaged…`, `disable…`, `strict…`, `deny…`)
//   the mod does not know. A new Claude Code key there may narrow what Claude Code allows, which
//   the mod would not translate; so an unknown key turns the network off, and the capability
//   state (`capability.ts`) reads the sandbox translation, or the governance refusal for a policy
//   key, as `failed` for that read. A read with every key known reads `checked`. Where only some
//   values of a key narrow, the check reads the value (M2c Task 2b, R3): Claude Code's own table of
//   restrictive settings gives each key's restrictive value; a value that restricts nothing is
//   known, a restrictive one fails with the key's reason, and a value of another type fails closed.
//   A proxy port (`httpProxyPort`, `socksProxyPort`) fails whatever its value (owner decision 30).
// - The sandbox escape (owner decision 29 as amended; `escapeOf`, carried on `TurnSettings` as
//   `escape`): `sandbox.allowUnsandboxedCommands: false` in any source, with Claude's sandbox
//   enabled, makes the approval relay deny every Codex command that asks to run outside its
//   sandbox; with Claude's sandbox off it restricts nothing, as in Claude Code. A value of another
//   type, or settings or a `sandbox` that are not an object, forbid it on the strict side. The
//   network translation is unchanged. A file change is not a command escape: the relay decides it
//   as without the key, except in an auto session, where it is denied with the reason shown (owner
//   decision 29 as amended again: auto mode cannot judge it, and `$.ui.ask` is no approval).
// - Claude's sandbox enabled (owner decision 32): one reading, `sandboxEnabled`, as Claude Code
//   computes it, the trusted-tier clause included, for the escape, the network and the
//   `bypassPermissions` profile. Whether Claude Code counts the policy source as a trusted tier is
//   read from the policy read's `personWritablePolicy` mark (`policyTier`; the Task 2e review's O9):
//   with no mark, on a version whose mark was read, exactly as Claude Code reads it; otherwise on the
//   strict side of both readings, and a line that states the mod's reading says so.
// - Developer instructions: a fixed sentence when the sandbox is on and the allowlist non-empty.
// - Deny rules: every source's `permissions.deny`, merged, sent as `denyRules`.
// - Governance: the policy source's deny or ask rules, or hooks, refuse the spawn; hooks and
//   deny or ask rules elsewhere get one line per agent. Managed allow rules and
//   `disableBypassPermissionsMode` never refuse.

import type { EngineInterface } from 'claude-code'

import { canAct } from './capability'
import type { ClaudeSandbox } from './contract.gen'
import { currentEngineVersion, currentSandboxHold, releaseSandboxHoldForTests, setSandboxHold } from './link'
import { ALLOWLIST_SOURCES_VERSIONS, cardMeasuredVersions, POLICY_MARK_VERSIONS, SANDBOX_CLAUSE_VERSIONS, SANDBOX_HOLD_VERSIONS } from './registry'
import { noBackticks, stripUnsafe } from './safe'
import { checkShapeError } from './toolcheck'
import { AUTO_ALLOW_DEFAULTS, AUTO_ALLOW_READ_VERSIONS } from './versions.gen'

/** The settings sources, lowest precedence first (`SettingsSource`). */
export const SOURCES = ['user', 'project', 'local', 'flag', 'policy'] as const
export type Source = (typeof SOURCES)[number]
/** One object per source, as `$.settings.read({ source })` answered it. */
export type Layers = Readonly<Record<Source, unknown>>

/** The sources a workspace carries: an untrusted workspace's rules are not the engine's. */
const WORKSPACE: readonly Source[] = ['project', 'local']
/** The sources Claude Code reads the allowlist from under a restriction when it does not count the policy (`v0()` with `Ic()` null). */
const DUAL: readonly Source[] = ['flag', 'user']
/** The sources whose `strictAllowlist` counts. */
const STRICT_SOURCES: readonly Source[] = ['policy', 'flag', 'user']

/** The label a wildcard WebFetch allow is probed with: `*.example.com` → `roster-probe.example.com`. */
export const PROBE_LABEL = 'roster-probe'

/**
 * The developer instructions of a new agent whose network is an allowlist (row 91): a host off the
 * list makes Codex fail the whole command and replace its output.
 */
export const DEV_INSTRUCTIONS =
  "Keep each network step in its own command: this sandbox allows only some domains, and a command that contacts a host off the allowlist fails as a whole and loses all of its output, including what it fetched from allowed hosts."

/** What one spawn or resume sends, from the settings. */
export type TurnSettings = {
  /** The mode sent: the parent's, `default` in place of `bypassPermissions` when bypass is disabled. */
  mode: string
  /** Why no Codex agent starts or runs a turn under these settings (M2c Task 7h, A4: a denyWrite entry it cannot carry); the spawn is refused with it. */
  refusal?: string
  sandbox: ClaudeSandbox
  denyRules: string[]
  /** The developer instructions a create sends; undefined: none. */
  developerInstructions?: string
  /** Lines for this turn: removed domains, a shape that failed closed, a mode sent as `default`. */
  lines: string[]
  /** Lines said once per agent: hooks that do not apply, rules that apply only to approvals. */
  governance: string[]
  /**
   * Why a Codex command may not leave its sandbox this turn (`escapeOf`; owner decision 29 as
   * amended), or undefined. The relay then denies a command escape and never continues the turn in
   * auto mode. Besides the mode (`modeOf`), it changes nothing the turn sends.
   */
  escape?: Escape
  /**
   * Whether the Codex agent asks before each command it does not know to be safe (`askCommandsOf`;
   * M2c Task 7e, owner decision 41), and why. Sent as `askCommands`.
   */
  ask?: Ask
}

/** Why a Codex command may not leave its sandbox: the reason a line gives, and the event log's tag. */
export type Escape = { readonly why: string; readonly tag: string }

type Obj = Readonly<Record<string, unknown>>

function obj(x: unknown): Obj | undefined {
  return typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Obj) : undefined
}

/** What `readLayers` read: the layers, the sources whose read threw, and the first throw. */
export type Read = { layers: Layers; unreadable: Source[]; error?: { thrown: unknown } }

/**
 * Reads every source. A source whose read throws is listed in `unreadable` and the first throw is
 * kept in `error`: the caller records the sources (Task 5b), then throws it, so the governance
 * guard still refuses.
 */
export async function readLayers($: Pick<EngineInterface, 'settings'>): Promise<Read> {
  const out: Record<string, unknown> = {}
  const unreadable: Source[] = []
  let error: { thrown: unknown } | undefined
  for (const source of SOURCES) {
    try {
      out[source] = await $.settings.read({ source })
    } catch (x) {
      unreadable.push(source)
      error ??= { thrown: x }
    }
  }
  return { layers: out as Layers, unreadable, ...(error === undefined ? {} : { error }) }
}

/** Whether a value is present and not empty: a non-empty array or object, or any other value. */
function isPresent(x: unknown): boolean {
  if (x === undefined || x === null) return false
  if (Array.isArray(x)) return x.length > 0
  if (typeof x === 'object') return Object.keys(x).length > 0
  return x !== false && x !== ''
}

/**
 * Why the policy source refuses a Roster agent, or undefined (§11): deny or ask rules, or hooks.
 * Anything present under those keys refuses, whatever its shape (fails closed). A Claude spawn
 * (decision 0008 §5 (a)) is refused there as a Codex spawn is, with a text that names no Codex.
 */
export function policyRefusal(policy: unknown, isClaude = false): string | undefined {
  const p = obj(policy)
  if (p === undefined) return policy === undefined || policy === null ? undefined : 'its managed settings could not be read as an object'
  const perms = p.permissions
  const what: string[] = []
  if (perms !== undefined && obj(perms) === undefined) what.push('permission rules it cannot read')
  if (isPresent(obj(perms)?.deny)) what.push('deny rules')
  if (isPresent(obj(perms)?.ask)) what.push('ask rules')
  if (isPresent(p.hooks)) what.push('hooks')
  if (what.length === 0) return undefined
  if (isClaude) return `Subagent Roster: your organization's managed settings carry ${what.join(' and ')}, which Subagent Roster does not check for a subagent-roster:claude agent, so none was started.`
  return `Subagent Roster: your organization's managed settings carry ${what.join(' and ')}, which a Codex agent cannot honour for the commands it runs inside its sandbox, so no Codex agent was started.`
}

function isStrings(x: unknown): x is string[] {
  return Array.isArray(x) && x.every((s) => typeof s === 'string')
}

/**
 * Which values of a deliberately unknown key narrow (M2c Task 2b, R3; decision 0003 §3):
 * - `{ restrictive }`: a boolean, and Claude Code's own table of restrictive settings gives this
 *   value as the key's restrictive one, in each of the 2.1.317, 2.1.319, 2.1.321 and 2.1.322
 *   binaries (`{path:[…],restrictive:!0}`, Task 2b's `evidence/restrictive-reading.txt`); the other
 *   boolean is known. For a key the table does not list, the value is read from the key's consumer
 *   code instead, where that code compares it to one boolean (`=== true`): 2.1.323's
 *   `permissions.blockFileToolReadsOutsideWorkingDirectories` (the M2c Task 7a remediation, R4;
 *   Control's ruling);
 * - `{ empty }`: a list (or an object) the table gives no value for: empty narrows nothing and is
 *   known; any entry narrows.
 * Any other value (another type) is one the table does not describe, and fails closed.
 */
export type ValueRule = { readonly restrictive: boolean } | { readonly empty: 'list' | 'object' } | { readonly paths: true }

/**
 * How the settings shape check reads one key of the measured binaries' settings schema (M2c Task 2
 * remediation, I1): `known`, the key only widens or configures Claude Code's own sandbox, proxy or
 * features, or the mod translates it, so a Codex agent loses nothing by the mod ignoring it; or
 * deliberately unknown (`known: false`), the key narrows something the mod does not translate to a
 * Codex agent, so a source holding it fails the check like a key no binary has (the network off).
 * `why` says which, for each key. Where only some of its values narrow, `value` says which (Task 2b,
 * R3): a value that restricts nothing is known, a restrictive one fails with `why`, and a value the
 * rule does not describe fails closed.
 */
export type KeyRule = { readonly known: boolean; readonly why: string; readonly value?: ValueRule }
export type KeyTable = Readonly<Record<string, KeyRule>>

/** Claude Code's own sandbox or proxy, never a Codex agent's: it runs inside its own sandbox. */
const OWN_SANDBOX = "configures or widens Claude Code's own Bash sandbox, which a Codex agent never runs in"

/**
 * The keys under `sandbox`, as the settings schema of Claude Code 2.1.317, 2.1.319, 2.1.321 and
 * 2.1.322 lists them (16 keys in each; read from the binaries, `remediation-evidence/schema`).
 */
export const SANDBOX_TABLE: KeyTable = {
  enabled: { known: true, why: 'translated: the Codex agent is sent sandboxed' },
  network: { known: true, why: 'translated: its keys are checked one by one (NETWORK_TABLE)' },
  filesystem: { known: true, why: 'its keys are checked one by one (FILESYSTEM_TABLE)' },
  failIfUnavailable: { known: true, why: `${OWN_SANDBOX}: it makes Claude Code exit when its own sandbox cannot start` },
  autoAllowBashIfSandboxed: { known: true, why: `${OWN_SANDBOX}: it auto-allows Claude Code's own sandboxed Bash calls` },
  allowUnsandboxedCommands: {
    known: true,
    why: "translated (owner decision 29 as amended): false, Claude Code's restrictive value, with Claude Code's sandbox enabled, makes the approval relay deny every Codex command that asks to run outside its sandbox, and sends auto and bypassPermissions as default, as Claude Code then ignores dangerouslyDisableSandbox; with its sandbox off, and true, the default, it changes nothing",
  },
  ignoreViolations: { known: true, why: `${OWN_SANDBOX}: it leaves some of its violations unreported` },
  enableWeakerNestedSandbox: { known: true, why: `${OWN_SANDBOX}: Linux only, it runs without a fresh /proc` },
  allowNestedUserNamespaces: { known: true, why: `${OWN_SANDBOX}: Linux only, it lets sandboxed commands create user namespaces` },
  enableWeakerNetworkIsolation: { known: true, why: `${OWN_SANDBOX}: macOS only, it opens com.apple.trustd.agent` },
  allowAppleEvents: { known: true, why: `${OWN_SANDBOX}: macOS only, it lets sandboxed commands send Apple Events` },
  excludedCommands: { known: true, why: `${OWN_SANDBOX}: it takes some of Claude Code's own Bash commands out of it` },
  ripgrep: { known: true, why: "configures the ripgrep Claude Code's own tools run" },
  bwrapPath: { known: true, why: `${OWN_SANDBOX}: Linux only, where its bubblewrap is` },
  socatPath: { known: true, why: `${OWN_SANDBOX}: Linux only, where its proxy's socat is` },
  credentials: {
    known: false,
    why: "it configures how Claude Code's sandboxed commands see credential files and environment variables (files and envVars to deny or mask, injection and re-signing at the proxy), and Subagent Roster neither gives a Codex agent that handling nor reads its entries one by one, so on the strict side any entry fails, one that restricts nothing included (allowPlaintextInject true, as Claude Code's own table names false its restrictive value, or an empty files list); only an empty object is known",
    // The restrictive table names only its sub-keys (`allowPlaintextInject`, whose restrictive value
    // is false in all four binaries: `{path:["sandbox","credentials","allowPlaintextInject"],
    // restrictive:!1}`; `sigv4.*`), which the mod does not read: an empty object is known, any entry
    // keeps the failure, and the reason says so (the Task 2b review's M5, the re-review's RR4).
    value: { empty: 'object' },
  },
}

/** Why a proxy port is deliberately unknown (owner decision 30), whatever its value. */
const PROXY =
  "it sends Claude Code's sandboxed traffic through your own proxy, used instead of the proxy Claude Code runs, which may filter more narrowly than allowedDomains; a Codex agent does not go through that proxy, so its network could be wider than Claude Code's"

/** The keys under `sandbox.network` in the same four binaries (11 keys in each). */
export const NETWORK_TABLE: KeyTable = {
  allowedDomains: { known: true, why: 'translated: the Codex agent\'s allowlist' },
  deniedDomains: { known: true, why: 'translated: removed from the allowlist' },
  allowManagedDomainsOnly: { known: true, why: "translated: only policy's domains are kept" },
  strictAllowlist: { known: true, why: 'translated: the project and local lists are ignored' },
  // Owner decision 30: a person's own proxy may filter more narrowly than `allowedDomains`.
  httpProxyPort: { known: false, why: PROXY },
  socksProxyPort: { known: false, why: PROXY },
  tlsTerminate: { known: true, why: "configures TLS termination in Claude Code's own proxy, which a Codex agent never uses" },
  allowUnixSockets: { known: true, why: `${OWN_SANDBOX}: it opens Unix sockets` },
  allowAllUnixSockets: { known: true, why: `${OWN_SANDBOX}: it opens every Unix socket` },
  allowLocalBinding: { known: true, why: `${OWN_SANDBOX}: it lets sandboxed commands bind local ports` },
  allowMachLookup: { known: true, why: `${OWN_SANDBOX}: macOS only, it opens Mach services` },
}

/** The keys under `sandbox.filesystem` in the same four binaries (6 keys in each). */
export const FILESYSTEM_TABLE: KeyTable = {
  allowWrite: { known: true, why: `${OWN_SANDBOX}: it lets Claude Code's own Bash write more paths` },
  allowRead: { known: true, why: `${OWN_SANDBOX}: it re-allows reads inside its own denyRead regions` },
  disabled: { known: true, why: `${OWN_SANDBOX}: it skips its filesystem isolation` },
  // Lists of paths the restrictive table gives no value for: an empty list adds no path.
  // Translated since M2c Task 7e (C1) where every entry is a literal absolute or `~/` path: each is
  // read-only in the Codex agent's sandbox (`denyWriteOf`); any other entry fails closed, naming it.
  denyWrite: { known: false, why: "it keeps Claude Code's sandboxed commands from writing paths, and Subagent Roster carries to a Codex agent's sandbox only a path it resolves as Claude Code does (absolute, ~, or relative to the project or user settings root), never a glob or ~user", value: { paths: true } },
  denyRead: { known: false, why: "it keeps Claude Code's sandboxed commands from reading paths, and Subagent Roster does not carry those paths to a Codex agent's sandbox", value: { empty: 'list' } },
  allowManagedReadPathsOnly: { known: false, why: "it limits the paths Claude Code's sandbox re-allows for reading to policy's own, and Subagent Roster does not translate it", value: { restrictive: true } },
}

/** The keys under `permissions` in the same four binaries (11 in 2.1.317, 12 from 2.1.319), and 2.1.323's one more (13). */
export const PERMISSION_TABLE: KeyTable = {
  allow: { known: true, why: 'read: WebFetch allow rules are translated, the rest apply to Claude Code' },
  deny: { known: true, why: 'translated: mirrored on every relayed approval, and WebFetch deny rules narrow the allowlist' },
  ask: { known: true, why: 'read: a policy ask rule refuses the spawn' },
  defaultMode: { known: true, why: 'read through the parent\'s mode, which Claude Code applies' },
  additionalDirectories: { known: true, why: "widens Claude Code's own working directories" },
  disableBypassPermissionsMode: { known: true, why: 'translated: a bypassPermissions parent is sent as default' },
  disableAutoMode: { known: true, why: 'Claude Code applies it itself: the session never enters auto mode, so the mode the mod sends is never auto' },
  blockReadsExemptPaths: { known: true, why: 'only exempts paths from blockReadsOutsideWorkingDirectories, read from the starting program only' },
  workingDirectoriesAsGiven: { known: true, why: "spells Claude Code's own working directories, read from the starting program only" },
  blockReadsOutsideWorkingDirectories: {
    known: false,
    why: "it refuses Claude Code's own file reads outside the working directories, and Subagent Roster does not narrow a Codex agent's reads to them",
    value: { restrictive: true },
  },
  blockWritesOutsideWorkingDirectories: {
    known: false,
    why: "it refuses Claude Code's own file writes outside the working directories in every mode, and Subagent Roster does not carry it to a Codex agent in full access",
    value: { restrictive: true },
  },
  denyInsteadOfPrompting: { known: false, why: 'it denies every call that would prompt, and Subagent Roster does not carry it to its own approval ask', value: { restrictive: true } },
  // New in 2.1.323 (M2c Task 7a, read from the binary): it keeps Claude Code's own file tools (Read,
  // the search tools, edits and worktree moves) to the folders the session was launched with, and it
  // counts only in `--settings` at the launch (a settings file or managed settings is told to use
  // blockReadsOutsideWorkingDirectories, "which also covers shell commands"). Claude Code's own
  // restrictive table does not list it (2.1.323 and 2.1.325 list three `permissions` keys:
  // blockReadsOutsideWorkingDirectories, blockWritesOutsideWorkingDirectories, denyInsteadOfPrompting).
  // Its value rule is read from the key's consumer code (the M2c Task 7a remediation, R4; Control's
  // ruling: a value rule may be read from a key's consumer code when the table does not list the key):
  // the launch reader (`UBe`) and every file-tool check compare it `=== true` (`===!0`), so `true`
  // narrows and `false` restricts nothing; another type fails closed. The excerpts:
  // `task7a/remediation-evidence/binary/key-consumer.2.1.323.txt`, `restrictive-table.2.1.323.txt`.
  blockFileToolReadsOutsideWorkingDirectories: {
    known: false,
    why: "it keeps Claude Code's own file tools to the folders the session was launched with, and Subagent Roster does not narrow a Codex agent's reads to them",
    value: { restrictive: true },
  },
}

/** A top-level key of the policy source that reads as a policy switch. */
const POLICY_KEY = /^(allowManaged|disable|strict|deny)/

/** A switch of Claude Code's own features, none of which a Codex agent reaches. */
const OWN_FEATURE = "switches a Claude Code feature a Codex agent never reaches"

/**
 * Every top-level key of the same four binaries' settings schema (and its feature shapes) that the
 * policy switch rule (`POLICY_KEY`) catches, each `known` with its reason, or deliberately unknown:
 * 21 in 2.1.319 to 2.1.322, 19 in 2.1.317 (no `disableReplyCheck` or
 * `disableWindowsBashCommandSplit`). One more key is kept that no binary has at the top level:
 * `disableBypassPermissionsMode`, which the schema has only under `permissions` (Task 2b, R5).
 * A key the rule catches and this table does not hold (a switch a new release adds) fails the check.
 */
export const POLICY_TABLE: KeyTable = {
  disableBypassPermissionsMode: {
    known: true,
    why: 'no measured binary has it at the top level (the schema has it under permissions); it is kept because isBypassDisabled reads this spelling as the bypass switch too, and translates it: a bypassPermissions parent is sent as default',
  },
  disableAllHooks: { known: true, why: "a Codex agent's commands never run Claude Code hooks; the policy's own hooks refuse the spawn" },
  allowManagedHooksOnly: { known: true, why: "a Codex agent's commands never run Claude Code hooks; the policy's own hooks refuse the spawn" },
  allowManagedMcpServersOnly: { known: true, why: "a Codex agent is given no Claude Code MCP server (the hard rule on MCP configs)" },
  disabledMcpjsonServers: { known: true, why: "a Codex agent is given no Claude Code MCP server (the hard rule on MCP configs)" },
  disableClaudeAiConnectors: { known: true, why: "a Codex agent is given no Claude Code MCP server (the hard rule on MCP configs)" },
  disableAutoMode: { known: true, why: 'Claude Code applies it itself: the session never enters auto mode, so the mode the mod sends is never auto' },
  disableAgentView: { known: true, why: OWN_FEATURE },
  disableRemoteControl: { known: true, why: OWN_FEATURE },
  disableWorkflows: { known: true, why: OWN_FEATURE },
  disableArtifact: { known: true, why: OWN_FEATURE },
  disableBundledSkills: { known: true, why: OWN_FEATURE },
  disableSkillShellExecution: { known: true, why: `${OWN_FEATURE}: shell lines in Claude Code skills and commands` },
  disableReplyCheck: { known: true, why: `${OWN_FEATURE}: Claude Tag's reply check` },
  disableWindowsBashCommandSplit: { known: true, why: `${OWN_FEATURE}: Windows only, Claude Code's own Bash` },
  disableDeepLinkRegistration: { known: true, why: `${OWN_FEATURE}: the claude-cli:// handler` },
  disableCommandPluginSources: { known: true, why: `${OWN_FEATURE}: where Claude Code loads plugins from` },
  disablePluginDirectory: { known: true, why: `${OWN_FEATURE}: where Claude Code loads plugins from` },
  disableSideloadFlags: { known: true, why: `${OWN_FEATURE}: Claude Code's own command-line flags` },
  strictKnownMarketplaces: { known: true, why: `${OWN_FEATURE}: which plugin marketplaces Claude Code accepts` },
  strictPluginOnlyCustomization: { known: true, why: `${OWN_FEATURE}: where Claude Code reads customisations from` },
  allowManagedPermissionRulesOnly: {
    known: false,
    why: "it limits permission rules to policy's own, and Subagent Roster reads WebFetch allow rules from every source, so its allowlist would be wider than Claude Code's",
    value: { restrictive: true },
  },
}

/** The keys of a table the check reads as known. */
function knownOf(t: KeyTable): readonly string[] {
  return Object.keys(t).filter((k) => t[k]!.known)
}
/** The known keys of each table, for readers that want a list. */
export const SANDBOX_KEYS = knownOf(SANDBOX_TABLE)
export const NETWORK_KEYS = knownOf(NETWORK_TABLE)
export const FILESYSTEM_KEYS = knownOf(FILESYSTEM_TABLE)
export const PERMISSION_KEYS = knownOf(PERMISSION_TABLE)
export const POLICY_KEYS = knownOf(POLICY_TABLE)

/** A settings key as a line names it: the shared unsafe class stripped, backticks made quotes, clipped, quoted. */
function keyShown(k: string): string {
  return JSON.stringify(noBackticks(stripUnsafe(k)).slice(0, 60))
}

/**
 * How a deliberately unknown key's value reads (Task 2b, R3): `open` restricts nothing (known),
 * `narrow` is restrictive (a key with no value rule narrows whatever its value), and otherwise the
 * value is one the rule does not describe, named by what was expected.
 */
function valueRead(rule: KeyRule, v: unknown): 'open' | 'narrow' | { expected: string } {
  const r = rule.value
  if (r === undefined) return 'narrow'
  if ('restrictive' in r) {
    if (typeof v !== 'boolean') return { expected: 'not a boolean' }
    return v === r.restrictive ? 'narrow' : 'open'
  }
  if ('paths' in r) {
    if (!isStrings(v)) return { expected: 'not a list of strings' }
    // Relative, `.`/`..` and `~` entries are carried as Claude Code resolves them (M2c Task 7h, A4);
    // a glob or `~user` is not (the spawn is refused for it too).
    const odd = v.find((p) => /[*?[\]{}]/.test(p) || (p.startsWith('~') && p !== '~' && !p.startsWith('~/')))
    return odd === undefined ? 'open' : { expected: `an entry that is not a path Subagent Roster can carry: a ${/[*?[\]{}]/.test(odd) ? 'glob pattern' : '~user path'}` }
  }
  if (r.empty === 'list') {
    if (!Array.isArray(v)) return { expected: 'not a list' }
    return v.length === 0 ? 'open' : 'narrow'
  }
  const o = obj(v)
  if (o === undefined) return { expected: 'not an object' }
  return Object.keys(o).length === 0 ? 'open' : 'narrow'
}

/**
 * Why `where` fails the check, or undefined: the first of its keys (those `only` selects) that the
 * table does not hold (a key no measured binary has) or holds as deliberately unknown (with why),
 * read by value where the table says only some values narrow (Task 2b, R3).
 */
function unknownKey(o: Obj, table: KeyTable, holds: string, kind = 'a key', only: (k: string) => boolean = () => true): string | undefined {
  for (const k of Object.keys(o)) {
    if (!only(k)) continue
    const rule = Object.hasOwn(table, k) ? table[k] : undefined
    if (rule === undefined) return `${holds} ${keyShown(k)}, ${kind} Subagent Roster does not know`
    if (rule.known) continue
    const read = valueRead(rule, o[k])
    if (read === 'open') continue
    if (read !== 'narrow') return `${holds} ${keyShown(k)} with a value Subagent Roster cannot read (${read.expected}), so it fails closed: ${rule.why}`
    return `${holds} ${keyShown(k)}, which Subagent Roster does not translate to a Codex agent: ${rule.why}`
  }
  return undefined
}

/** The first way the layers differ from the documented settings shape, or undefined. */
export function shapeError(layers: Layers): string | undefined {
  for (const source of SOURCES) {
    const wrong = sourceShapeError(source, layers[source])
    if (wrong !== undefined) return wrong
  }
  return undefined
}

/** The first way one source differs from the documented settings shape, or undefined. */
function sourceShapeError(source: Source, raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined
  const s = obj(raw)
  if (s === undefined) return `the ${source} settings are not an object`
  if (s.sandbox !== undefined) {
    const sb = obj(s.sandbox)
    if (sb === undefined) return `${source} sandbox is not an object`
    const k = unknownKey(sb, SANDBOX_TABLE, `${source} sandbox holds`)
    if (k !== undefined) return k
    if (sb.enabled !== undefined && typeof sb.enabled !== 'boolean') return `${source} sandbox.enabled is not a boolean`
    // Translated (owner decision 29): a value of another type also forbids the escape (`escapeOf`).
    if (sb.allowUnsandboxedCommands !== undefined && typeof sb.allowUnsandboxedCommands !== 'boolean') return `${source} sandbox.allowUnsandboxedCommands is not a boolean`
    if (sb.network !== undefined) {
      const n = obj(sb.network)
      if (n === undefined) return `${source} sandbox.network is not an object`
      const nk = unknownKey(n, NETWORK_TABLE, `${source} sandbox.network holds`)
      if (nk !== undefined) return nk
      for (const k of ['allowedDomains', 'deniedDomains']) if (n[k] !== undefined && !isStrings(n[k])) return `${source} sandbox.network.${k} is not a list of strings`
      for (const k of ['allowManagedDomainsOnly', 'strictAllowlist']) if (n[k] !== undefined && typeof n[k] !== 'boolean') return `${source} sandbox.network.${k} is not a boolean`
    }
    if (sb.filesystem !== undefined) {
      const f = obj(sb.filesystem)
      if (f === undefined) return `${source} sandbox.filesystem is not an object`
      const fk = unknownKey(f, FILESYSTEM_TABLE, `${source} sandbox.filesystem holds`)
      if (fk !== undefined) return fk
    }
  }
  if (s.permissions !== undefined) {
    const p = obj(s.permissions)
    if (p === undefined) return `${source} permissions is not an object`
    const k = unknownKey(p, PERMISSION_TABLE, `${source} permissions holds`)
    if (k !== undefined) return k
    for (const k of ['allow', 'deny', 'ask']) if (p[k] !== undefined && !isStrings(p[k])) return `${source} permissions.${k} is not a list of strings`
  }
  if (source === 'policy') {
    // Only the keys that read as a policy switch: the rest of the top level is Claude Code's own.
    const k = unknownKey(s, POLICY_TABLE, 'the policy settings hold', 'a policy key', (x) => POLICY_KEY.test(x))
    if (k !== undefined) return k
  }
  return undefined
}

/**
 * The settings shape canary (decision 0003 §3), one per spawn and resume: why the sandbox
 * translation's read failed (any source's shape), and why the governance refusal's did (the policy
 * source's), each undefined when every key is known and of its documented type. A source whose read
 * threw is not judged here: the spawn is refused before.
 */
export function settingsCanary(layers: Layers): { sandbox?: string; governance?: string } {
  const sandbox = shapeError(layers)
  const governance = sourceShapeError('policy', layers.policy)
  return { ...(sandbox === undefined ? {} : { sandbox }), ...(governance === undefined ? {} : { governance }) }
}

function network(layers: Layers, source: Source): Obj {
  return obj(obj(obj(layers[source])?.sandbox)?.network) ?? {}
}

function strings(x: unknown): string[] {
  return isStrings(x) ? x : []
}

function rules(layers: Layers, source: Source, key: 'allow' | 'deny' | 'ask'): string[] {
  return strings(obj(obj(layers[source])?.permissions)?.[key])
}

function norm(d: string): string {
  return d.trim().toLowerCase().replace(/\.$/, '')
}

/** One DNS label: letters, digits and inner hyphens, at most 63 characters (punycode included). */
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
/** An allow entry the broker may send: a hostname of two labels or more, or `*.` and one. */
const ALLOW_HOST = new RegExp(`^(?:\\*\\.)?${LABEL}(?:\\.${LABEL})+$`)
/** A deny entry the mod can match: a hostname (one label is enough), or `*.` and one. */
const DENY_HOST = new RegExp(`^(?:\\*\\.)?${LABEL}(?:\\.${LABEL})*$`)

function isAscii(s: string): boolean {
  return /^[\x00-\x7f]*$/.test(s)
}

/**
 * A host in ASCII: IDN labels in punycode, through the runtime's WHATWG `URL` (its domain-to-ASCII
 * step). Undefined when the host is not ASCII and cannot be converted (no `URL`, a throw, or a
 * result still not ASCII), or when an ASCII character other than a letter, digit, dot or hyphen
 * sits beside the non-ASCII ones: `URL` would keep only the host of `bücher.example/x` or
 * `u@bücher.example`, which widens the entry. The caller fails closed.
 */
export function toAscii(host: string): string | undefined {
  if (isAscii(host)) return host
  const wild = host.startsWith('*.')
  const rest = wild ? host.slice(2) : host
  if (!/^[^\x00-\x7f]*$/.test(rest.replace(/[a-zA-Z0-9.-]/g, ''))) return undefined
  try {
    if (typeof URL !== 'function') return undefined
    const h = new URL(`http://${rest}/`).hostname.replace(/\.$/, '')
    return isAscii(h) && h !== '' ? `${wild ? '*.' : ''}${h}` : undefined
  } catch {
    return undefined
  }
}

/**
 * A domain entry normalised (M2b Task 4 review, I-1, M-1): trimmed, lower-cased, without a trailing
 * dot, IDN labels in punycode, and a trailing `:port` split off. `error` when it cannot be read.
 */
function parseEntry(raw: string): { host: string; port?: string; error?: string } {
  let s = raw.trim().toLowerCase()
  let port: string | undefined
  const m = /^(.*):([0-9]{1,5})$/.exec(s)
  if (m !== null) {
    s = m[1]!
    port = m[2]!
    if (Number(port) < 1 || Number(port) > 65535) return { host: s, port, error: `${port} is not a port` }
  }
  s = s.replace(/\.$/, '')
  const ascii = toAscii(s)
  if (ascii === undefined) return { host: s, ...(port === undefined ? {} : { port }), error: 'it is not ASCII and could not be converted to punycode' }
  return { host: ascii, ...(port === undefined ? {} : { port }) }
}

/**
 * What an allow entry sends: a hostname of two labels or more, or `*.` and one (I-2). A port is
 * dropped from the entry with a line (I-1): Codex's network proxy keys its table on the host alone
 * (`profile.rs` writes `network.domains = {host = "allow"}`) and has no per-port rule, so the host
 * is what is allowed, and what a deny of the host removes. Anything else (`*`, `*.com`, a scheme, a
 * path, spaces, a single label) is never sent: `line` says why.
 */
export function allowEntry(raw: string, what: string): { domain?: string; line?: string } {
  if (raw.trim() === '') return {}
  const p = parseEntry(raw)
  if (p.error !== undefined || !ALLOW_HOST.test(p.host) || p.host.length > 253) {
    const why = p.error ?? 'it is not a hostname of two labels or more, or *. followed by one'
    return { line: `${what} ${JSON.stringify(raw.trim())} is left off this agent's network allowlist: ${why}.` }
  }
  if (p.port !== undefined) {
    return { domain: p.host, line: `${what} ${JSON.stringify(raw.trim())} is sent as ${p.host}: Codex's network proxy has no per-port rule, so the port cannot be kept, and a deny of ${p.host} removes it.` }
  }
  return { domain: p.host }
}

/** A deny entry: every domain (`*`), a host or `*.host` (a port removes the whole host), or unreadable. */
type Deny = { kind: 'all' } | { kind: 'host'; host: string } | { kind: 'bad'; why: string }

function denyEntry(raw: string): Deny | undefined {
  const s = raw.trim()
  if (s === '') return undefined
  if (s === '*') return { kind: 'all' }
  const p = parseEntry(s)
  if (p.error !== undefined) return { kind: 'bad', why: p.error }
  if (!DENY_HOST.test(p.host)) return { kind: 'bad', why: 'it is not a hostname or *. followed by one' }
  return { kind: 'host', host: p.host }
}

/** The domain of a `WebFetch(domain:D)` rule as written, or undefined. */
export function webFetchDomain(rule: string): string | undefined {
  const m = /^WebFetch\(domain:([^)]+)\)$/.exec(rule.trim())
  return m === null ? undefined : m[1]!
}

/** The URL a domain is probed with: a wildcard gets the fixed label. */
export function probeUrl(domain: string): string {
  return `https://${domain.startsWith('*.') ? `${PROBE_LABEL}.${domain.slice(2)}` : domain}/`
}

/**
 * Whether the allow entry `a` covers all of `d` (R1: the intersection of two readings, so narrow,
 * failing closed): the same entry, or `d` (a host, or a wildcard) strictly under a wildcard `a`. A
 * wildcard is never taken to cover its apex.
 */
function covers(a: string, d: string): boolean {
  if (a === d) return true
  if (!a.startsWith('*.')) return false
  const base = a.slice(2)
  return d.startsWith('*.') ? under(d.slice(2), base) : d.endsWith(`.${base}`)
}

/** Whether `d` is `s` or a subdomain of it. */
function under(d: string, s: string): boolean {
  return d === s || d.endsWith(`.${s}`)
}

/**
 * Whether the deny entry removes the allowed entry (deny wins, failing closed): the same host; a
 * host or wildcard under a wildcard deny (its apex included); or a wildcard allow that the deny,
 * being narrower, falls under, since an allowlist cannot carve an exception out of a wildcard.
 * Both sides are normalised first, a port on either side dropped: the proxy matches hosts only.
 */
export function denies(deny: string, allowed: string): boolean {
  const dn = denyEntry(deny)
  if (dn === undefined || dn.kind === 'bad') return false
  if (dn.kind === 'all') return true
  const d = dn.host
  const p = parseEntry(allowed)
  if (p.error !== undefined) return true
  const a = p.host
  const dBase = d.startsWith('*.') ? d.slice(2) : undefined
  const aBase = a.startsWith('*.') ? a.slice(2) : undefined
  if (dBase !== undefined) return under(aBase ?? a, dBase) || (aBase !== undefined && under(dBase, aBase))
  if (aBase !== undefined) return under(d, aBase)
  return a === d
}

/** Whether a setting is on in any source: `disableBypassPermissionsMode`, at the top or under `permissions`. */
export function isBypassDisabled(layers: Layers): boolean {
  return SOURCES.some((s) => {
    const o = obj(layers[s])
    return isPresent(obj(o?.permissions)?.disableBypassPermissionsMode) || isPresent(o?.disableBypassPermissionsMode)
  })
}

/**
 * How Claude Code counts the policy source (the Task 2e review's O9; owner decisions 29 and 32: as
 * Claude Code computes it). `$.settings.read({ source: 'policy' })` answers the policy settings with
 * `personWritablePolicy: true` added exactly when Claude Code does not count the policy source as a
 * trusted (managed) tier, or when the policy came from a remote source it has not verified. Read from
 * the binaries (the registry's `policy-tier-mark`; 2.1.322's names, the same code in 2.1.317, 2.1.318,
 * 2.1.319 and 2.1.321 under others):
 *   function ZZt(e){return e==="policy"?v_s(be("policySettings")):be(q7e[e])}      // $.settings.read
 *   function v_s(e){let n=k_s(e);try{let r=E_s();return r.length===0?n:{...n,managedMcpServers:…}}catch{return{...n,managedMcpServersUnreadable:!0}}}
 *   function k_s(e){let n=dv()==="remote"&&!Wf();return e!==null&&(!tle()||n)?{...e,personWritablePolicy:!0}:e}
 *   function Ic(){return tle()?be("policySettings"):null}                          // the trusted policy tier
 * The settings read goes through the wrapper `v_s` (`mXo`, `vss`, `Sus`, `E_s` in 2.1.317, 2.1.318,
 * 2.1.319, 2.1.321), which calls the marking function first and then only adds `managedMcpServers`
 * (the Task 2h review's R6). The trust test in the mark, `tle()`, is the one `Ic()` reads, in each build.
 * - `trusted`: a policy read with no mark, on a version whose mark was read (or no policy at all):
 *   Claude Code counts it as a trusted tier (`Ic()` is the policy). The mod reads it exactly so.
 * - `unsure`: the mark is there (`true`, or a value of another type), or the version's mark was not
 *   read, or the policy read is not an object. With the mark Claude Code does not count the policy
 *   as a trusted tier, except a remote policy it has not verified, which it marks and may still
 *   count; without a read version the mark's absence proves nothing. So the mod reads the strict
 *   side of both: a restrictive policy value counts, a loosening one does not, and the policy's own
 *   allowlist entries are left off where Claude Code reads them only from a trusted tier.
 */
export type PolicyTier = 'trusted' | 'unsure'

export function policyTier(layers: Layers): PolicyTier {
  const p = layers.policy
  if (p === undefined || p === null) return 'trusted'
  const o = obj(p)
  if (o === undefined) return 'unsure'
  if (!POLICY_MARK_VERSIONS.includes(currentEngineVersion())) return 'unsure'
  return o.personWritablePolicy === undefined ? 'trusted' : 'unsure'
}

/**
 * Why the policy tier is `unsure`, as a line gives it after "and": the mark, a policy read that is
 * not an object, or a version whose mark was not read.
 */
function unsureWhy(layers: Layers): string {
  const o = obj(layers.policy)
  if (o === undefined) return 'the policy settings Subagent Roster read are not an object'
  if (!POLICY_MARK_VERSIONS.includes(currentEngineVersion())) return 'Subagent Roster has read how Claude Code marks the policy settings only on other versions than this one'
  return "the policy settings carry Claude Code's personWritablePolicy mark, which it adds where it does not count them as one, and also to a remote policy it has not verified, which it may still count"
}

/**
 * Claude Code's trusted-tier clause (owner decision 32; the Task 2b re-review's RR2 and O5): user
 * settings turn the sandbox on, no `--settings` source (or trusted policy) sets `sandbox.enabled`,
 * and a managed or `--settings` source closes unsandboxed commands. Claude Code then keeps its
 * sandbox on whatever the project and local settings say.
 *
 * Read from the binaries (`isSandboxEnabledInSettings`; the same code in 2.1.317, 2.1.318, 2.1.319,
 * 2.1.321 and 2.1.322, under other minified names; 2.1.322's names, M2c Task 2c's
 * `binary-sandbox-clause.txt`):
 *   function Lc(){try{if(vSe())return!0;return vr()?.sandbox?.enabled??!1}…}
 *   function vSe(){if(Rue())return!0;if(!th().disableNoSandbox)return!1;…}
 *   function Rue(){return!RV("enabled")&&qt("userSettings")&&be("userSettings")?.sandbox?.enabled===!0&&La()}
 *   function RV(e){return[Ic(),be("flagSettings")].some((n)=>n?.sandbox?.[e]!==void 0)}
 *   function La(){if(Cw()||rie())return!0;if(xNn(["allowUnsandboxedCommands"])===!1)return!0;
 *     return(Ic()?.sandbox?.allowUnsandboxedCommands??be("flagSettings")?.sandbox?.allowUnsandboxedCommands)===!1}
 *   function rie(){return Np().some((e)=>e.sandbox?.network?.allowManagedDomainsOnly===!0)}
 *   function Ic(){return tle()?be("policySettings"):null}
 * `Ic()` is the policy source when Claude Code counts it as a trusted tier, `Np()` the managed
 * tiers, `xNn` the first managed tier that sets the key.
 *
 * The policy tier is read from the mark (`policyTier`; the Task 2e review's O9). `trusted`: the
 * clause exactly as above, the policy read as `Ic()`. `unsure`: the strict side of both readings: a
 * policy or flag `allowUnsandboxedCommands: false`, or a policy `allowManagedDomainsOnly: true`,
 * closes (a policy `true` never hides a flag `false`), and only the flag's `enabled` keeps the
 * clause off (a policy `enabled` never does). Whether the user source is loaded
 * (`qt("userSettings")`, `--setting-sources`) is not read: the user settings `$.settings.read`
 * answers count.
 * Residuals, not read, with the reason (both are named in the registry's `sandbox-enabled-reading`
 * entry too, which `/roster doctor` prints; the Task 2c review's M1):
 * - `Cw()` (`forbidUnsandboxedCommands`) and `disableNoSandbox` come from Claude Code's remote
 *   sandbox configuration (`th()`, `tenguSandboxGbConfig`), not from any settings source
 *   `$.settings.read` names. On the strict side Claude's sandbox would read on in every session,
 *   which would undo owner decision 29's parity limit (with the sandbox off, nothing changes) and
 *   send every Codex agent sandboxed. In all six installed builds (2.1.317, 2.1.318, 2.1.319,
 *   2.1.321, 2.1.322, 2.1.323) that configuration is a memoized function that returns an empty
 *   object (`function wce(){return{}}`, `tenguSandboxGbConfig=lo(wce)` in 2.1.322), so neither key
 *   is ever set there and the residual changes nothing on those versions (the Task 2c review's M2).
 *   The registry entry's `recheck` is the command a maintainer reruns on a new binary.
 * - The managed tiers other than the one `$.settings.read({ source: 'policy' })` answers (`Np()`,
 *   `xNn`) are not read either: `$.settings.read` names no other.
 */
function isForcedByTrustedTier(layers: Layers): boolean {
  const sandbox = (s: Source) => obj(obj(layers[s])?.sandbox)
  if (sandbox('user')?.enabled !== true) return false
  if (sandbox('flag')?.enabled !== undefined) return false
  if (policyTier(layers) === 'trusted' && sandbox('policy')?.enabled !== undefined) return false
  return isAdminMandate(layers)
}

/**
 * Claude Code's "admin sandbox mandate" (`La()` in 2.1.321 and 2.1.322; `Pa`, `Da`, `La` in 2.1.317,
 * 2.1.318, 2.1.319): a managed or `--settings` source closes unsandboxed commands. It is the last
 * condition of the trusted-tier clause (owner decision 32), and it also decides where the network
 * allowlist is read from (owner decision 33; `sandboxOf`). With the policy tier `trusted` (the mark,
 * `policyTier`), exactly as the binaries read it: `(policy ?? flag).allowUnsandboxedCommands ===
 * false` (a policy `true` hides a flag `false`), or a policy `sandbox.network.allowManagedDomainsOnly:
 * true`. Otherwise on the strict side: the policy or the flag source's `false` (either one, whatever
 * the other says), or the policy's `allowManagedDomainsOnly` (the Task 2c review's M4 pins it).
 */
function isAdminMandate(layers: Layers): boolean {
  return policyTier(layers) === 'trusted' ? isMandateWithPolicyTrusted(layers) : isMandateStrict(layers)
}

/** The mandate as the binaries read it with the policy counted as a trusted tier. */
function isMandateWithPolicyTrusted(layers: Layers): boolean {
  const sandbox = (s: Source) => obj(obj(layers[s])?.sandbox)
  if (obj(sandbox('policy')?.network)?.allowManagedDomainsOnly === true) return true
  return (sandbox('policy')?.allowUnsandboxedCommands ?? sandbox('flag')?.allowUnsandboxedCommands) === false
}

/** The mandate as the binaries read it with the policy not counted (`Ic()` null): the flag's `false` alone. */
function isMandateWithPolicyUntrusted(layers: Layers): boolean {
  return obj(obj(layers.flag)?.sandbox)?.allowUnsandboxedCommands === false
}

/** The strict side of both readings: either `false`, or a policy `allowManagedDomainsOnly`. */
function isMandateStrict(layers: Layers): boolean {
  const sandbox = (s: Source) => obj(obj(layers[s])?.sandbox)
  if (sandbox('policy')?.allowUnsandboxedCommands === false || sandbox('flag')?.allowUnsandboxedCommands === false) return true
  return obj(sandbox('policy')?.network)?.allowManagedDomainsOnly === true
}

/** Whether every reading the policy tier leaves open reads the mandate: where it is exact, not the strict side's alone (the Task 2e review's M1). */
function isMandateExact(layers: Layers): boolean {
  if (policyTier(layers) === 'trusted') return isMandateWithPolicyTrusted(layers)
  return isMandateWithPolicyTrusted(layers) && isMandateWithPolicyUntrusted(layers)
}

/**
 * The trusted-tier clause as the binaries compute it under one reading of the policy tier: with the
 * policy counted (`Ic()` the policy settings: no policy or flag `sandbox.enabled`, user
 * `enabled: true`, and the trusted mandate), or not (`Ic()` null: no flag `enabled`, user
 * `enabled: true`, and the flag's `false`). Used to tell where the mod's reading is the strict
 * side's alone, so a line never states the mod's reading as Claude Code's (the Task 2c review's M3).
 */
function clauseAs(layers: Layers, trusted: boolean): boolean {
  const sandbox = (s: Source) => obj(obj(layers[s])?.sandbox)
  if (sandbox('user')?.enabled !== true) return false
  if (sandbox('flag')?.enabled !== undefined) return false
  if (trusted && sandbox('policy')?.enabled !== undefined) return false
  return trusted ? isMandateWithPolicyTrusted(layers) : isMandateWithPolicyUntrusted(layers)
}

/** The last source that sets `sandbox.enabled`, lowest precedence first; `unread` for a value of another type. */
function mergedEnabled(layers: Layers): boolean | 'unread' {
  let enabled = false
  for (const s of SOURCES) {
    const e = obj(obj(layers[s])?.sandbox)?.enabled
    if (e === undefined) continue
    if (typeof e !== 'boolean') return 'unread'
    enabled = e
  }
  return enabled
}

/** Claude's sandbox as the measured binaries compute it: the trusted-tier clause, else the merged `sandbox.enabled`. */
function measuredSandboxEnabled(layers: Layers): boolean | 'unread' {
  const enabled = mergedEnabled(layers)
  if (enabled === 'unread') return 'unread'
  return enabled || isForcedByTrustedTier(layers)
}

/** Whether this Claude Code version's sandbox-enabled reading was measured (`SANDBOX_CLAUSE_VERSIONS`). */
function isClauseMeasured(): boolean {
  return SANDBOX_CLAUSE_VERSIONS.includes(currentEngineVersion())
}

/** Whether this version's network allowlist sources were read (`ALLOWLIST_SOURCES_VERSIONS`). */
function isAllowlistSourcesMeasured(): boolean {
  return ALLOWLIST_SOURCES_VERSIONS.includes(currentEngineVersion())
}

/** Whether any source sets `sandbox.enabled: true`, whatever else its settings hold. */
function isAnyEnabled(layers: Layers): boolean {
  return SOURCES.some((s) => obj(obj(layers[s])?.sandbox)?.enabled === true)
}

/**
 * Whether this version's sandbox-enabled reading is mirrored from 2.1.323's held state (M2c Task 2j):
 * a version read and found holding (`SANDBOX_HOLD_VERSIONS`), or any version whose reading was not
 * read (`SANDBOX_CLAUSE_VERSIONS`), where the strict side takes 2.1.323's rule.
 */
function isHoldMirrored(): boolean {
  const v = currentEngineVersion()
  return SANDBOX_HOLD_VERSIONS.includes(v) || !SANDBOX_CLAUSE_VERSIONS.includes(v)
}

/**
 * Whether `$.settings.read` answered a source with content: anything but absent, `null` or an empty
 * object. A value of another type is content (the settings are there, in a shape the mod cannot read).
 */
function hasContent(x: unknown): boolean {
  if (x === undefined || x === null) return false
  const o = obj(x)
  return o === undefined || Object.keys(o).length > 0
}

/**
 * Whether Claude's sandbox counts as enabled for the hold (2.1.323's `E`, `(sandbox.enabled ||
 * trustedTierClause) && enabledPlatforms`), on the strict side where the mod cannot read it: a
 * `sandbox.enabled: true` in any source (the clause needs the user source's `true`, so it is
 * covered; `enabledPlatforms` is not read, so it never turns it off), and a source whose settings or
 * `sandbox` is not an object, or whose `sandbox.enabled` is of another type (the Task 2i re-review's
 * M1: 2.1.323 reads the raw value, so a truthy one of another type enables it).
 */
function isEnabledForHold(layers: Layers): boolean {
  return SOURCES.some((s) => {
    const raw = layers[s]
    if (raw === undefined || raw === null) return false
    const o = obj(raw)
    if (o === undefined) return true
    if (o.sandbox === undefined) return false
    const sandbox = obj(o.sandbox)
    if (sandbox === undefined) return true
    return sandbox.enabled !== undefined && sandbox.enabled !== false
  })
}

/**
 * Mirrors 2.1.323's `isSandboxEnabledInSettings` held state (M2c Task 2j; the Task 2i re-review's N1,
 * a Control decision of 2026-11-13), on a version where it is mirrored (`isHoldMirrored`). Read from
 * the 2.1.323 binary:
 *
 *   r = merged sandbox.enabled; s = the settings files whose read failed (errorClass "unreadable")
 *   h = unreadableFilesAtLastDecidingRead; y = h !== undefined && s.some(v => !h.includes(v))
 *   E = (r || trustedTierClause) && enabledPlatforms
 *   if (!y) { wasEnabled = E; h = s } else { wasEnabled ||= E; h = h.filter(v => s.includes(v)) }
 *   isHeldOnByFailedRead = y && wasEnabled
 *
 * `$.settings.read` answers a source that did not load as `{}`, so the mod cannot see `s`; it keeps
 * which sources an earlier read answered with content (`link.ts` `SandboxHold.seen`) and reads a
 * source that had content and now answers none, or whose read throws (`thrown`; the Task 2i
 * re-review's M5), as newly unreadable. A deleted file looks the same, which is stricter than Claude
 * Code (it follows the settings there), and the held line says so. With nothing newly unreadable,
 * `wasEnabled` is the current reading and the kept sources are reset to those with content now;
 * otherwise `wasEnabled ||= current`, and the sources with content now are added (as `h` drops the
 * files that read again), and so is a source whose read threw: whether it had content is unseen, so
 * on the strict side it counts as having had it, and a later read that answers it as absent still
 * reads it as newly unreadable. Held is newly unreadable and `wasEnabled`. The current reading is the
 * strict side's (`isEnabledForHold`). With nothing newly unreadable each read decides alone: a person
 * who turns the sandbox off in a file that can still be read is followed (the Task 2i re-review's
 * M3), as 2.1.323 follows it. While any source is newly unreadable it is not (`wasEnabled ||=`), and
 * a deleted file or a read that throws never answers with content again, so then the hold lasts
 * until the mod is next loaded (the Task 2j review's M3).
 *
 * Read from the raw layers, before any shape check returns (the Task 2i review's I2). Called by every
 * reader of the sandbox (`sandboxOf`, `escapeOf`, `modeOf` through it, `sandboxEnabled`), several
 * times for one read (the same layers decide the same way again), once at `session.start` on such a
 * version (`readHoldAtStart`; the Task 2i review's M1) and by a spawn whose read threw (`roster.ts`
 * `serveSpawn`). Returns whether the sandbox is held.
 *
 * Not seen, so not mirrored (the registry's `sandbox-enabled-reading` names them): a source that
 * fails to read where no earlier read in this load answered it with content (absent or empty then,
 * or before the mod's first read), a managed drop-in file that fails beside others that still read
 * (the policy source still answers content), and a change between two of the mod's reads that
 * Claude Code saw (a sandbox turned on and a file failing in between: `wasEnabled` was set where the
 * mod read it off).
 */
export function noteSandboxHold(layers: Layers, thrown: readonly Source[] = []): boolean {
  if (!isHoldMirrored()) return false
  const last = currentSandboxHold()
  const content = SOURCES.filter((s) => !thrown.includes(s) && hasContent(layers[s]))
  const newly = SOURCES.filter((s) => thrown.includes(s) || (last.seen?.includes(s) === true && !content.includes(s)))
  const enabled = isEnabledForHold(layers)
  if (newly.length === 0) {
    setSandboxHold({ seen: content, wasEnabled: enabled, held: false, newly: [] })
    return false
  }
  const wasEnabled = last.wasEnabled || enabled
  const seen = SOURCES.filter((s) => last.seen?.includes(s) === true || content.includes(s) || thrown.includes(s))
  setSandboxHold({ seen, wasEnabled, held: wasEnabled, newly })
  return wasEnabled
}

/**
 * The settings read once at `session.start` on a version whose sandbox reading is mirrored from
 * 2.1.323 (`isHoldMirrored`; the Task 2i review's M1), so the hold can begin before the first Roster
 * spawn reads them; on any other version nothing is read. `$.settings.read` is the engine's for
 * every hook, `session.start`'s included (its declaration names no exception). A source whose read
 * throws is listed in `unreadable` and counts as newly unreadable (the Task 2i re-review's M5).
 * Returns what the event log records, or undefined where nothing was read.
 */
export async function readHoldAtStart($: Pick<EngineInterface, 'settings'>): Promise<{ held: boolean; unreadable: Source[]; newly: string[] } | undefined> {
  if (!isHoldMirrored()) return undefined
  const read = await readLayers($)
  const held = noteSandboxHold(read.layers, read.unreadable)
  return { held, unreadable: read.unreadable, newly: [...currentSandboxHold().newly] }
}

/** Unit tests only: forget the hold (the kit loads the plugin afresh for each test; a unit file does not). */
export function resetSandboxHoldForTests(): void {
  releaseSandboxHoldForTests()
}

/**
 * Claude's sandbox as Claude Code computes it (`isSandboxEnabledInSettings`; owner decision 32), the
 * one reading behind the escape prohibition (`escapeOf`), the network translation and the
 * `bypassPermissions` profile (`sandboxOf`). `unread` when a source sets `sandbox.enabled` to a
 * value of another type (each caller counts it as on: the strict side).
 * - On a version whose reading was measured (`SANDBOX_CLAUSE_VERSIONS`): on when the trusted-tier
 *   clause holds (`isForcedByTrustedTier`); otherwise the last source that sets `sandbox.enabled`,
 *   lowest precedence first, as Claude Code's merged settings read it.
 * - On any other version (2.1.323 among them), the strict side (M2c Task 2i, Control's decision A; a
 *   new version loses exactness, never safety): a `sandbox.enabled: true` in any source counts and a
 *   later `false` never undoes it (the clause needs the user source's `true`, so it is covered). And
 *   on when 2.1.323's held state, mirrored, holds it on (`noteSandboxHold`; M2c Task 2j), a value of
 *   another type included (the Task 2i re-review's M1); while held the escape and the network close
 *   too (`isHeld`). `sandboxStrictLine` says when the strict side alone reads it enabled.
 */
export function sandboxEnabled(layers: Layers): boolean | 'unread' {
  const measured = measuredSandboxEnabled(layers)
  if (!isHoldMirrored()) return measured
  if (noteSandboxHold(layers)) return true
  if (measured === 'unread') return 'unread'
  return isClauseMeasured() ? measured : isAnyEnabled(layers)
}

/** Whether Claude's sandbox reads enabled only because this version's reading is unmeasured (`sandboxEnabled`). */
function isVersionStrictOnly(layers: Layers): boolean {
  return !isClauseMeasured() && measuredSandboxEnabled(layers) === false && sandboxEnabled(layers) === true
}

/**
 * Whether 2.1.323's held state, mirrored, holds Claude's sandbox on (`noteSandboxHold`; M2c Task 2j).
 * 2.1.323 in that state also closes the unsandboxed escape (`areUnsandboxedCommandsAllowed` starts
 * `!isHeldOnByFailedRead`) whatever any source says, and the unreadable file's allowlist is unknown,
 * so the mod answers as `unreadSettings` does (`heldEscape`, `heldLine`): the escape forbidden,
 * `auto` and `bypassPermissions` sent as `default`, the network off. A source that still enables the
 * sandbox changes none of it (the Task 2i re-review's N1).
 */
function isHeld(layers: Layers): boolean {
  return noteSandboxHold(layers)
}

/** This Claude Code version as a line names it. */
function thisVersion(): string {
  const v = currentEngineVersion()
  return v === '' ? 'this Claude Code version' : `Claude Code ${v}`
}

/**
 * What the mod read of this version's sandbox-enabled reading, as a line gives it (the Task 2i
 * review's M1): on a version read and found holding (`SANDBOX_HOLD_VERSIONS`), that it was read and
 * found changed; on any other, that it was not read.
 */
function sandboxReadWords(): string {
  const v = currentEngineVersion()
  if (SANDBOX_HOLD_VERSIONS.includes(v)) {
    return `Subagent Roster has read how Claude Code ${v} decides whether its sandbox is enabled and found it changed from ${versionsInWords(SANDBOX_CLAUSE_VERSIONS)}: Claude Code ${v} keeps its sandbox on, and lets no command leave it, when a settings file newly fails to read while its sandbox was or is enabled, while Subagent Roster is told that file is absent`
  }
  return `Subagent Roster has read how Claude Code decides whether its sandbox is enabled only on ${versionsInWords(SANDBOX_CLAUSE_VERSIONS)}, not on ${thisVersion()}`
}

/** Why only the strict side reads Claude's sandbox enabled, as a line gives it (M2c Task 2i). */
function sandboxStrictWhy(): string {
  return `${sandboxReadWords()}, so on the strict side a sandbox.enabled true in any settings source counts, and a false in another never undoes it`
}

/** The line where only the strict side reads Claude's sandbox enabled, naming the version (M2c Task 2i). */
function sandboxStrictLine(): string {
  return `This Codex agent runs under Claude Code's sandbox settings: ${sandboxStrictWhy()}.`
}

/** The sources the hold read as newly unreadable, in words: `project settings`, `user and local settings`. */
function newlyInWords(): string {
  const newly = currentSandboxHold().newly
  return `${versionsInWords(newly)} settings`
}

/** Why the held state closes the escape and the network (`isHeld`), as a line gives it (M2c Task 2j). */
function heldWhy(): string {
  const mirrored = SANDBOX_HOLD_VERSIONS.includes(currentEngineVersion()) ? '' : `, so on the strict side it takes Claude Code ${versionsInWords(SANDBOX_HOLD_VERSIONS)}'s rule`
  return `${sandboxReadWords()}${mirrored}. The ${newlyInWords()} answered with content at an earlier settings read, or failed to read, and now answer as absent or fail to read, which is how a settings file that can no longer be read looks to Subagent Roster; a deleted file looks the same, and there Claude Code would follow the settings, so reading it as unreadable is stricter than Claude Code. Subagent Roster read Claude Code's sandbox as enabled at a settings read since then, or reads it so now (on its strict side, which may read it enabled where Claude Code's own merged value is off), so it reads Claude Code's sandbox as held on, as Claude Code holds it then, with dangerouslyDisableSandbox ignored: no command of this Codex agent may leave its sandbox, and its network is off, since the network allowlist of a settings file that cannot be read is unknown. This lasts until those settings answer with content again; a deleted file, or one whose read throws, never does, so then it lasts until the mod is next loaded, and while any source is newly unreadable a sandbox turned off in another file is not followed`
}

/** The escape the held state forbids (`isHeld`). */
function heldEscape(): Escape {
  return { why: heldWhy(), tag: 'sandbox held' }
}

/** The line a turn in the held state gets, naming the version (`isHeld`). */
export function heldLine(): string {
  return `This Codex agent runs sandboxed with its network off: ${heldWhy()}.`
}

/**
 * Whether Claude's sandbox reads on only on the strict side: the merged `sandbox.enabled` is off,
 * the mod's clause holds, and the binaries' clause does not hold under every reading the policy tier
 * leaves open (`policyTier`: with the mark read `trusted`, the one reading, which is the mod's; else
 * both).
 */
function isStrictSideOnly(layers: Layers): boolean {
  if (mergedEnabled(layers) !== false || !isForcedByTrustedTier(layers)) return false
  if (policyTier(layers) === 'trusted') return !clauseAs(layers, true)
  return !(clauseAs(layers, true) && clauseAs(layers, false))
}

/**
 * Whether Claude Code forbids unsandboxed commands under one reading of the policy tier (the Task 2e
 * review's M2; its `binary/summary.txt` 4, 2.1.322:
 *   CV() = th().forbidUnsandboxedCommands || Rw() || vr()?.sandbox?.allowUnsandboxedCommands === false
 *   Rw() = gv(["allowUnsandboxedCommands"]) === false
 *   gv(e) = xNn(e) ?? snn().map(r => r?.sandbox value).find(set)
 * ): the first of the trusted policy, the flag and the user source that sets the key says `false`,
 * or the merged value (the last source that sets it) is `false`.
 */
function forbidsAs(layers: Layers, trusted: boolean): boolean {
  const v = (s: Source) => obj(obj(layers[s])?.sandbox)?.allowUnsandboxedCommands
  const chain = (trusted ? (['policy', 'flag', 'user'] as const) : (['flag', 'user'] as const)).map(v).find((x) => x !== undefined)
  if (chain === false) return true
  let merged: unknown
  for (const s of SOURCES) if (v(s) !== undefined) merged = v(s)
  return merged === false
}

/** Why a command escape is denied under `false` (owner decision 29), as the person reads it. */
export const ESCAPE_FALSE =
  "Claude Code's settings set sandbox.allowUnsandboxedCommands to false with Claude Code's sandbox enabled: Claude Code then ignores dangerouslyDisableSandbox, and every command must run sandboxed"

/**
 * The same, where only the strict side reads Claude's sandbox on (`isStrictSideOnly`; the Task 2c
 * review's M3): it states the mod's reading as the mod's, never as Claude Code's. `why` is
 * `unsureWhy`'s: the mark, or a version whose mark was not read (the Task 2e review's M5, O9).
 */
export function escapeFalseStrict(why: string): string {
  return `Claude Code's settings set sandbox.allowUnsandboxedCommands to false, and Subagent Roster reads Claude Code's sandbox as enabled on the strict side, since whether Claude Code counts the policy settings as a managed tier decides it here, and ${why}: where Claude Code's sandbox is enabled, it ignores dangerouslyDisableSandbox, and every command must run sandboxed`
}

/**
 * The same, where a source says `false` but Claude Code may not forbid unsandboxed commands: a higher
 * source says `true` above it, and no trusted tier, flag or user `false` comes first (`forbidsAs`;
 * the Task 2e review's M2). Owner decision 29 keeps any `false` closing (a `true` elsewhere never
 * undoes it), on the strict side, and the reason says so.
 */
export const ESCAPE_FALSE_HIGHER_TRUE =
  "Claude Code's settings set sandbox.allowUnsandboxedCommands to false in one source and true in a higher one, and Subagent Roster reads any false as closing, on the strict side, where Claude Code may let a command leave its sandbox; with Claude Code's sandbox enabled, every command must run sandboxed"

/**
 * The same, where only the strict side of an unmeasured version's sandbox reading reads Claude's
 * sandbox enabled (`isVersionStrictOnly`; M2c Task 2i): it names the version and states the reading
 * as the mod's.
 */
export function escapeFalseVersionStrict(): string {
  return `Claude Code's settings set sandbox.allowUnsandboxedCommands to false, and Subagent Roster reads Claude Code's sandbox as enabled: ${sandboxStrictWhy()}. Where Claude Code's sandbox is enabled, it ignores dangerouslyDisableSandbox, and every command must run sandboxed`
}

/** The same, where a source sets `sandbox.enabled` to a value of another type, which the mod counts as on. */
export const ESCAPE_FALSE_UNREAD_ENABLED =
  "Claude Code's settings set sandbox.allowUnsandboxedCommands to false, and a source sets sandbox.enabled to a value Subagent Roster cannot read, which it counts as enabled on the strict side: where Claude Code's sandbox is enabled, it ignores dangerouslyDisableSandbox, and every command must run sandboxed"

/** Versions in words: `2.1.321 and 2.1.322`; `no version` for none. */
function versionsInWords(v: readonly string[]): string {
  return v.length <= 1 ? (v[0] ?? 'no version') : `${v.slice(0, -1).join(', ')} and ${v[v.length - 1]}`
}

/** The reason a source the mod cannot read forbids the escape, on the strict side. */
function unreadEscape(what: string, tag: string): Escape {
  return { why: `Claude Code's ${what}, so Subagent Roster cannot read whether a command may leave Claude Code's sandbox, and on the strict side none may`, tag }
}

/**
 * Why a Codex command may not leave its sandbox (owner decision 29 as amended; the Task 2 re-review's
 * R1, the Task 2b review's I1, M1 and M2), or undefined:
 * - `false` in any source while Claude's sandbox is enabled. `false` is Claude Code's restrictive
 *   value (its own table of restrictive settings, in all four measured binaries), where "the
 *   dangerouslyDisableSandbox parameter is completely ignored and all commands must run
 *   sandboxed", and "a false in managed, --settings or user settings" holds whatever the project
 *   says, so a `true` elsewhere never undoes it. With Claude's sandbox off it restricts nothing: in
 *   each binary the function that decides whether a command runs sandboxed returns false first
 *   when sandboxing is not enabled (`if(!….isSandboxingEnabled())return!1`; the Task 2b review's
 *   `binary-shouldsandbox-<version>.txt`), so `false` changes nothing there (parity). Enabled is
 *   read as Claude Code computes it (`sandboxEnabled`, the trusted-tier clause included: owner
 *   decision 32). A source that sets `sandbox.enabled` to a value of another type counts as
 *   enabled (the strict side).
 * - On the strict side, whatever `sandbox.enabled` says: a source whose settings, or whose
 *   `sandbox`, are not an object (a string, a list, `sandbox: null`), which may hide the key; or a
 *   value of the key that is neither `true` nor `false`. Each also fails the settings shape check
 *   (the network off).
 * Unset, or `true` (the default), changes nothing.
 *
 * What a command escape is. The broker relays exactly two approvals as `approval/requested`
 * (`agents.rs` `default_answer`; the Task 2b review's `escape-enumeration.txt`): kind `command`,
 * `item/commandExecution/requestApproval`, an escalation that, accepted, runs with `":root" = write`
 * (rows 26-27), the escape this key forbids; and kind `fileChange`,
 * `item/fileChange/requestApproval`, a patch outside the writable roots (row 85), which is no
 * command and which the key does not govern in Claude Code (an Edit outside the working directories
 * still prompts there), so the relay decides it as without the key; in an auto session, where auto
 * mode gives it no verdict (row 167) and the turn may not continue in auto, it is denied with the
 * reason shown (owner decision 29 as amended again; `relay.ts` `serveApprove`). `input/requested` is no escape,
 * and `item/permissions/requestApproval` is answered by the broker with the empty grant (row 86).
 * Two modes leave the sandbox with no relayed request: `auto` (Codex's own auto review decides an
 * escalation, row 30) and `bypassPermissions` under Claude's sandbox (the agent already holds
 * `":root" = write`, the escalation's own grant, `profile.rs`); `modeOf` sends both as `default`.
 */
export function escapeOf(layers: Layers): Escape | undefined {
  // The hold first, from the raw layers, before any return below (the Task 2i review's I2).
  noteSandboxHold(layers)
  for (const s of SOURCES) {
    const raw = layers[s]
    if (raw === undefined || raw === null) continue
    const o = obj(raw)
    if (o === undefined) return unreadEscape(`${s} settings are not an object`, 'settings unreadable')
    if (o.sandbox !== undefined && obj(o.sandbox) === undefined) return unreadEscape(`${s} settings hold a sandbox that is not an object`, 'sandbox unreadable')
    const v = obj(o.sandbox)?.allowUnsandboxedCommands
    if (v !== undefined && typeof v !== 'boolean') return unreadEscape(`${s} settings set sandbox.allowUnsandboxedCommands to a value that is neither true nor false`, 'allowUnsandboxedCommands unreadable')
  }
  // 2.1.323's held state, mirrored: it closes the escape whatever any source says, and the source
  // that may have become unreadable may have held `false` (the Task 2i review's I1, P1b; the Task 2i
  // re-review's N1: also while another source still enables the sandbox).
  if (isHeld(layers)) return heldEscape()
  if (!SOURCES.some((s) => obj(obj(layers[s])?.sandbox)?.allowUnsandboxedCommands === false)) return undefined
  if (sandboxEnabled(layers) === false) return undefined
  // The reason states Claude Code's sandbox as enabled, and its commands as closed, only where the
  // mod's reading is not the strict side's alone (the Task 2c review's M3, the Task 2e review's M2).
  const isExact = policyTier(layers) === 'trusted' ? forbidsAs(layers, true) : forbidsAs(layers, true) && forbidsAs(layers, false)
  const why =
    mergedEnabled(layers) === 'unread'
      ? ESCAPE_FALSE_UNREAD_ENABLED
      : isVersionStrictOnly(layers)
        ? escapeFalseVersionStrict()
      : isStrictSideOnly(layers)
        ? escapeFalseStrict(unsureWhy(layers))
        : isExact
          ? ESCAPE_FALSE
          : ESCAPE_FALSE_HIGHER_TRUE
  return { why, tag: 'allowUnsandboxedCommands false' }
}

/** Whether a Codex command may not leave its sandbox (`escapeOf`). */
export function isEscapeForbidden(layers: Layers): boolean {
  return escapeOf(layers) !== undefined
}

/**
 * The line of a mode the forbidden escape changes (owner decision 29 as amended). Both modes are
 * sent as `default`: the broker's `:workspace` base, `on-request`, reviewer `user` (`profile.rs`
 * `map_mode`), so every escalation reaches the relay, which denies a command. `default` takes the
 * same allowlist (or the same network off) as both modes, and `auto`'s base and approval policy;
 * the reviewer, and for bypass the `":root" = write` base and the `never` policy, are what change,
 * and the line says what that means.
 */
function escapeModeLine(mode: 'auto' | 'bypassPermissions', escape: Escape): string {
  // Each sentence holds in every case the line is shown in (the Task 2b re-review's RR6, the Task 2c
  // review's M3): a file change is denied in an auto session (owner decision 29 as amended again),
  // and in another mode it is relayed as any request is. Neither line names the reason a given
  // request is denied for: Subagent Roster's own check may deny it first, by a deny rule that names
  // it or on a Claude Code version whose approvals it cannot read (2.1.318, 2.1.320, or a patch
  // newer than the tested range), and the request's own line then gives that reason.
  if (mode === 'auto') {
    // M2c Task 2g (owner decision 35's outcome): where the auto-session card acts, the file change
    // is put to the person on Claude Code's own card; otherwise Task 2c's deny stands.
    const fileChange = canAct('autoCard')
      ? "While this Claude Code session is in auto mode, a file change outside its writable roots is put to you on Claude Code's own card: the card shows the file's path and Codex's reason, not the patch's content. Where nobody can be asked, or auto mode's classifier blocks it, it is denied."
      : "While this Claude Code session is in auto mode, a file change outside its writable roots is denied too and never put to you: Claude Code's auto mode cannot judge a Codex file change, and Subagent Roster asks you there only on Claude Code's own card, which is not known to work on this Claude Code version."
    return `${escape.why}. So this Codex agent runs in default mode instead of auto: in auto, Codex's own review decides a request to leave its sandbox and can approve one. In default mode a command that asks to run outside its sandbox is denied. ${fileChange} In another mode such a file change is relayed like any other Codex request. Each denied request's line gives the reason that denied it, which may be one that came first, such as a deny rule that names it or a Claude Code version whose approvals Subagent Roster cannot read. Its workspace, its network and the commands it runs inside its sandbox are as in auto.`
  }
  return `${escape.why}. So this Codex agent runs in default mode instead of bypassPermissions: under Claude Code's sandbox, bypassPermissions would give it write access outside its workspace, the grant a command gets when it leaves its sandbox. In default mode a command that asks to run outside its sandbox is denied, and a file change outside its workspace, which bypassPermissions would write without asking, is relayed as an approval request instead. Subagent Roster's own check may deny that request first, for example by a deny rule that names it or on a Claude Code version whose approvals it cannot read, and the request's line then says so. Otherwise Claude Code ${versionsInWords(cardMeasuredVersions())} in the terminal puts it to you on its own card in a bypassPermissions session too; on another version or surface, whether Claude Code puts it to you or answers it on its own is not measured. The commands it runs inside its sandbox still run without asking, and its network is unchanged.`
}

/**
 * The mode sent for the parent's mode while a Codex command may not leave its sandbox (owner
 * decision 29 as amended): `auto` and `bypassPermissions` become `default`, each with its line;
 * every other mode is sent as asked. `unreadSettings` (`roster.ts`) uses it too (the Task 2b
 * re-review's RR5).
 */
export function escapeMode(parent: string, escape: Escape): { mode: string; line?: string } {
  if (parent === 'auto' || parent === 'bypassPermissions') return { mode: 'default', line: escapeModeLine(parent, escape) }
  return { mode: parent }
}

/**
 * The mode sent for the parent's mode (§11): `default` for `bypassPermissions` under
 * `disableBypassPermissionsMode`, and for `auto` and `bypassPermissions` while a Codex command may
 * not leave its sandbox (owner decision 29 as amended), each with its line. Read at each spawn and
 * resume, from the parent's mode then: a session switched by Shift+Tab is translated at its next
 * resume, and auto mode switched on during a turn is the relay's (`serveApprove`).
 */
export function modeOf(parent: string | undefined, layers: Layers): { mode: string; line?: string } {
  const mode = parent ?? 'default'
  if (mode === 'bypassPermissions' && isBypassDisabled(layers)) {
    return { mode: 'default', line: 'Claude Code settings set disableBypassPermissionsMode, so this Codex agent runs in default mode instead of bypassPermissions.' }
  }
  const escape = escapeOf(layers)
  return escape === undefined ? { mode } : escapeMode(mode, escape)
}

/** The once-per-agent governance lines (§11). */
export function governanceLines(layers: Layers): string[] {
  const out: string[] = []
  const nonPolicy = SOURCES.filter((s) => s !== 'policy')
  if (nonPolicy.some((s) => isPresent(obj(layers[s])?.hooks))) {
    out.push("Claude Code hooks (PreToolUse and the rest) do not run on this Codex agent's commands.")
  }
  if (nonPolicy.some((s) => rules(layers, s, 'deny').length > 0 || rules(layers, s, 'ask').length > 0)) {
    out.push("Claude Code's deny and ask rules apply only to the approvals this Codex agent asks for, not to the commands Codex runs inside its sandbox.")
  }
  return out
}

/**
 * The names Claude Code also tests a hook's matcher against for a tool, beyond the tool's own name
 * (M2c Task 7h, A1): its aliases (the 2.1.325 binary's `Jye`, over the alias table `P8r`, which names
 * none for Bash, Edit, Write or MultiEdit) and its family names (`kBe`/`wBe`: in a cloud session the
 * workspace's stand-in `mcp__workspace__bash`). Testing the stand-in too is the strict side: a
 * matcher that could fire on it is read as matching Bash.
 */
const HOOK_FAMILY_NAMES: Readonly<Record<string, readonly string[]>> = { Bash: ['mcp__workspace__bash'] }

/**
 * A PreToolUse matcher in Claude Code's plain-list class (`vbt`, the same on 2.1.322, 2.1.323 and
 * 2.1.325, read with `D8.has("PreToolUse")` true): letters, digits, `_`, `|`, `,`, space and `-`.
 * Such a matcher is split on `|` or `,`, each name trimmed, and matched exactly; any other matcher is
 * an unanchored regular expression (`CHr`: `new RegExp(m)` outside a cloud session, `H.test(name)`).
 */
const HOOK_LIST_MATCHER = /^[a-zA-Z0-9_|, -]+$/

/**
 * Whether one PreToolUse matcher may fire on one of `tools`, as Claude Code matches it (M2c Task 7h,
 * A1; the 2.1.325 binary's `I8`, its 2.1.323 twin `h9`): absent, empty or `*` matches every tool; a
 * plain list matches a listed name exactly once split and trimmed; any other string is tested
 * unanchored against the tool's name and its family names. The strict extras: a matcher that is no
 * string, or a pattern that does not compile (native logs it and matches nothing), may match.
 */
export function hookMatcherMayMatch(m: unknown, tools: readonly string[]): boolean {
  if (m === undefined || m === null || m === '' || m === '*') return true
  if (typeof m !== 'string') return true
  if (HOOK_LIST_MATCHER.test(m)) {
    const names = m.split(/[|,]/).map((n) => n.trim()).filter((n) => n !== '')
    return tools.some((t) => names.includes(t))
  }
  let re: RegExp
  try {
    re = new RegExp(m)
  } catch {
    return true
  }
  return tools.some((t) => re.test(t) || (HOOK_FAMILY_NAMES[t] ?? []).some((n) => re.test(n)))
}

/**
 * Whether a classic `PreToolUse` hook in any settings source may match one of `tools` (M2c Task 7g;
 * the combined review's parity gaps): Claude Code runs such a hook on a native call, never on the
 * mod's mirrored `$.tool.check` query, so a parity ask's allow with no card must not stand where one
 * may match. Each matcher is read as Claude Code reads it (`hookMatcherMayMatch`, M2c Task 7h); a
 * `hooks` or `PreToolUse` value of another shape may match (the strict side). Hooks a plugin
 * registers in its own `hooks.json` cannot be read here (decision 0002's classic-hook residual).
 */
export function preToolUseHookMayMatch(layers: Layers, tools: readonly string[]): boolean {
  for (const s of SOURCES) {
    if (hooksMayMatch(obj(layers[s])?.hooks, tools)) return true
  }
  return false
}

/**
 * Whether one `hooks` object (settings.json's shape, and a plugin's `hooks/hooks.json` `hooks`)
 * holds a PreToolUse entry whose matcher may match one of `tools`; a shape it cannot read may.
 */
export function hooksMayMatch(hooks: unknown, tools: readonly string[]): boolean {
  if (hooks === undefined || hooks === null) return false
  if (obj(hooks) === undefined) return true
  const pre = obj(hooks)!.PreToolUse
  if (pre === undefined || pre === null) return false
  if (!Array.isArray(pre)) return true
  for (const entry of pre) {
    if (obj(entry) === undefined) return true
    if (hookMatcherMayMatch(obj(entry)!.matcher, tools)) return true
  }
  return false
}

/**
 * Claude's sandbox and its allowlist (§3 network bullet); `probe` answers whether WebFetch is
 * allowed for a domain. With `webfetch` `absent` the WebFetch allow rules are taken as written and
 * `probe` is never called; `present` and `unknown` probe each one.
 */
export async function sandboxOf(layers: Layers, probe: (domain: string) => Promise<boolean>, webfetch: WebFetchState = 'present'): Promise<{ sandbox: ClaudeSandbox; lines: string[] }> {
  const lines: string[] = []
  // The hold first, from the raw layers, so a read that fails the shape check still sets it (the
  // Task 2i review's I2: `enabled: true` beside `denyRead`, `credentials` or a new key).
  const isHeldNow = noteSandboxHold(layers)
  const wrong = shapeError(layers)
  const shapeLine = wrong === undefined ? undefined : `Claude Code's settings have a shape Subagent Roster does not know (${wrong}), so this Codex agent's network is off.`
  // 2.1.323's held state, mirrored: sandboxed with the network off, as `unreadSettings` sends it (the
  // Task 2i review's I1, the re-review's N1): the allowlist of a settings file that cannot be read is
  // unknown. The held line comes first, so the hold is said also where the shape check fails too.
  if (isHeldNow) return { sandbox: { enabled: true, allowedDomains: [] }, lines: shapeLine === undefined ? [heldLine()] : [heldLine(), shapeLine] }
  if (shapeLine !== undefined) return { sandbox: { enabled: true, allowedDomains: [] }, lines: [shapeLine] }
  // Claude's sandbox as Claude Code computes it, the trusted-tier clause included (owner decision 32);
  // on a version whose reading was not measured, its strict side, with a line (M2c Task 2i).
  if (sandboxEnabled(layers) === false) return { sandbox: { enabled: false }, lines }
  if (isVersionStrictOnly(layers)) lines.push(sandboxStrictLine())

  const strict = STRICT_SOURCES.some((s) => network(layers, s).strictAllowlist === true)
  const managedOnly = network(layers, 'policy').allowManagedDomainsOnly === true
  // Owner decision 33 (the Task 2c review's O7): under the admin sandbox mandate, as under
  // `strictAllowlist`, Claude Code reads `allowedDomains` and the `WebFetch(domain:…)` allows from
  // the policy, flag and user sources only (`binary-admin-mandate-summary.txt`; 2.1.322:
  //   R=La(),I=ib(),D=R||I,…
  //   for(let J of D?Pp((ue)=>ue.network?.allowedDomains):e.sandbox?.network?.allowedDomains||[])te.push(J);
  //   for(let J of D?hM():r.allow||[])…
  //   function Pp(e){return L(v0().flatMap((n)=>(n?.sandbox&&e(n.sandbox))??[]))}
  //   function hM(){return L(v0().flatMap((e)=>e?.permissions?.allow??[]))}
  //   function v0(){return[Ic(),...snn()]}
  //   function snn(){return[be("flagSettings"),qt("userSettings")?be("userSettings"):null]}
  // the same in 2.1.317, 2.1.318, 2.1.319 and 2.1.321 under other names). The mandate is read as the
  // trusted-tier clause reads it (`isAdminMandate`). `Ic()` is the policy only where Claude Code
  // counts it as a trusted tier: where the policy tier is not `trusted` (`policyTier`, the mark;
  // the Task 2e review's O9), the policy's own entries are left off too, on the strict side.
  // On a version whose allowlist sources were not read (`ALLOWLIST_SOURCES_VERSIONS`), the strict
  // side, whatever the settings say: the sources as under the mandate (M2c Task 2i).
  const tier = policyTier(layers)
  const mandate = isAdminMandate(layers)
  const isSourcesUnread = !isAllowlistSourcesMeasured()
  const restricted = strict || mandate || isSourcesUnread
  // The Task 2h review's R1: an `unsure` policy that sets `allowManagedDomainsOnly` leaves two
  // readings open. Where Claude Code counts the policy, it reads the allowlist from the policy only
  // (`rie()`); where it does not (`Ic()` null, `Np()` empty), the key counts for nothing, and a
  // `--settings` `allowUnsandboxedCommands: false` or a `--settings` or user `strictAllowlist`
  // restricts the allowlist to `v0()`, the `--settings` and user sources. Where that second reading
  // restricts too, only what both allow is sent (`isDual`); where it does not, it reads every
  // source, the policy's included, and the policy-only reading is the strict side's, as its line says.
  const isUntrustedMandate = isMandateWithPolicyUntrusted(layers)
  const isDual = managedOnly && tier !== 'trusted' && (isUntrustedMandate || (['flag', 'user'] as const).some((s) => network(layers, s).strictAllowlist === true))
  const sources: readonly Source[] = isDual
    ? SOURCES.filter((s) => s === 'policy' || DUAL.includes(s))
    : managedOnly
      ? ['policy']
      : restricted
        ? SOURCES.filter((s) => !WORKSPACE.includes(s) && (s !== 'policy' || tier === 'trusted'))
        : SOURCES

  const say = (line: string | undefined) => {
    if (line !== undefined && !lines.includes(line)) lines.push(line)
  }

  // What the source restriction leaves out, with one line when it leaves something out, and one for
  // the policy's own. Each says where it is the strict side's reading (the Task 2e review's M1).
  const holds = (s: Source) => strings(network(layers, s).allowedDomains).length > 0 || rules(layers, s, 'allow').some((r) => webFetchDomain(r) !== undefined)
  const ignored = SOURCES.filter((s) => s !== 'policy' && !sources.includes(s) && holds(s))
  const unsure = tier === 'trusted' ? '' : unsureWhy(layers)
  const isStrictExact = (['flag', 'user'] as const).some((s) => network(layers, s).strictAllowlist === true) || (tier === 'trusted' && network(layers, 'policy').strictAllowlist === true)
  const untrustedWhy = isUntrustedMandate
    ? 'the --settings sandbox.allowUnsandboxedCommands false (the admin sandbox mandate)'
    : 'sandbox.network.strictAllowlist in the --settings or user settings'
  if (ignored.length > 0) {
    const why = isDual
      ? `Claude Code reads them neither where it counts the policy settings as a managed tier, since they set sandbox.network.allowManagedDomainsOnly (it reads the policy settings only), nor where it does not, under ${untrustedWhy} (it reads the --settings and user settings only)`
      : managedOnly
      ? tier === 'trusted'
        ? 'the policy settings set sandbox.network.allowManagedDomainsOnly, so Claude Code reads them from the policy settings only'
        : `the policy settings set sandbox.network.allowManagedDomainsOnly, so Subagent Roster reads them from the policy settings only, on the strict side: Claude Code reads that key only from a managed tier, and ${unsure}`
      : isSourcesUnread
        ? `Subagent Roster has read where Claude Code takes its network allowlist from only on ${versionsInWords(ALLOWLIST_SOURCES_VERSIONS)}, not on ${thisVersion()}, so on the strict side it reads it from the policy, --settings and user settings only, as those versions do under the admin sandbox mandate or sandbox.network.strictAllowlist`
      : strict
        ? isStrictExact
          ? 'Claude Code\'s settings set sandbox.network.strictAllowlist, so Claude Code reads them from the policy, --settings and user settings only'
          : `the policy settings set sandbox.network.strictAllowlist, so Subagent Roster reads them from the --settings and user settings only, on the strict side: Claude Code reads that key only from a managed tier, and ${unsure}`
        : isMandateExact(layers)
          ? 'a managed or --settings source sets sandbox.allowUnsandboxedCommands to false (Claude Code\'s admin sandbox mandate), so Claude Code reads them from the policy, --settings and user settings only'
          : `a managed or --settings source sets sandbox.allowUnsandboxedCommands to false, which Subagent Roster reads as Claude Code's admin sandbox mandate on the strict side, since ${unsure}; under it Claude Code reads them from the policy, --settings and user settings only`
    lines.push(`The ${ignored.join(' and ')} sandbox.network.allowedDomains entries and WebFetch(domain:…) allow rules are left off this agent's network allowlist: ${why}.`)
  }
  if (isDual) {
    lines.push(`This agent's network allowlist holds only the hosts that both the policy settings and the --settings and user settings allow, on the strict side: the policy settings set sandbox.network.allowManagedDomainsOnly, which Claude Code reads only from a managed tier, and ${unsure}. Where Claude Code counts them as one, it reads the allowlist from the policy settings only; where it does not, ${untrustedWhy} makes it read the allowlist from the --settings and user settings only.`)
  }
  if (!managedOnly && restricted && tier !== 'trusted' && holds('policy')) {
    const under = strict
      ? 'under sandbox.network.strictAllowlist'
      : mandate
        ? 'under the admin sandbox mandate (a managed or --settings source sets sandbox.allowUnsandboxedCommands to false)'
        : `under the admin sandbox mandate or sandbox.network.strictAllowlist, which the strict side reads on ${thisVersion()},`
    lines.push(`The policy sandbox.network.allowedDomains entries and WebFetch(domain:…) allow rules are left off this agent's network allowlist too, on the strict side: ${under} Claude Code reads them from the policy settings only where it counts those as a managed tier, and ${unsure}.`)
  }

  // 1. Allow: each source's allowlist and its WebFetch allows, the latter probed. Each entry is
  // normalised and checked first; what cannot be sent is dropped with a line, and never probed.
  const listed: { domain: string; source: Source }[] = []
  const fetches: { domain: string; source: Source }[] = []
  for (const s of sources) {
    for (const raw of strings(network(layers, s).allowedDomains)) {
      const { domain, line } = allowEntry(raw, `The ${s} sandbox.network.allowedDomains entry`)
      say(line)
      if (domain !== undefined) listed.push({ domain, source: s })
    }
    for (const r of rules(layers, s, 'allow')) {
      const raw = webFetchDomain(r)
      if (raw === undefined) continue
      const { domain, line } = allowEntry(raw, `The ${s} WebFetch allow rule's domain`)
      say(line)
      if (domain !== undefined) fetches.push({ domain, source: s })
    }
  }
  const verdicts = new Map<string, boolean>()
  let workspaceFailed = false
  const kept: { domain: string; source: Source }[] = []
  for (const f of fetches) {
    if (webfetch === 'absent') {
      // Not a session tool: nothing to probe, so the rule stands as written (deny still wins below).
      kept.push(f)
      continue
    }
    let ok = verdicts.get(f.domain)
    if (ok === undefined) {
      ok = await probe(f.domain)
      verdicts.set(f.domain, ok)
      if (!ok) lines.push(`WebFetch(domain:${f.domain}) is left off this agent's network allowlist: Claude Code's permission check did not allow it (an untrusted workspace, or a deny rule).`)
    }
    if (ok) kept.push(f)
    else if (WORKSPACE.includes(f.source)) workspaceFailed = true
  }
  if (workspaceFailed && listed.some((l) => WORKSPACE.includes(l.source))) {
    lines.push("The project's sandbox.network.allowedDomains are left off this agent's network allowlist too: a project WebFetch allow rule did not pass Claude Code's permission check.")
  }
  const allowed = [...listed.filter((l) => !(workspaceFailed && WORKSPACE.includes(l.source))), ...kept]
  const merged: string[] = []
  for (const { domain: d } of allowed) {
    if (d !== '' && !merged.includes(d)) merged.push(d)
  }
  if (isDual) {
    // Only what both readings allow (R1): an entry is kept when an entry of the policy settings and
    // an entry of the --settings or user settings each cover it.
    const policy = allowed.filter((a) => a.source === 'policy').map((a) => a.domain)
    const theirs = allowed.filter((a) => DUAL.includes(a.source)).map((a) => a.domain)
    const both = merged.filter((d) => policy.some((p) => covers(p, d)) && theirs.some((t) => covers(t, d)))
    const dropped = merged.filter((d) => !both.includes(d))
    if (dropped.length > 0) {
      lines.push(`${dropped.join(', ')} ${dropped.length === 1 ? 'is' : 'are'} left off this agent's network allowlist, on the strict side: only one of those two readings allows ${dropped.length === 1 ? 'it' : 'them'}.`)
    }
    merged.splice(0, merged.length, ...both)
  }

  // 2. Deny, from every source: deny wins. A deny entry the mod cannot read turns the network off.
  // The deny entries are every source's `sandbox.network.deniedDomains`, then every source's
  // `WebFetch(domain:D)` deny rules (Task 5e): Claude Code's own sandbox blocks a host a WebFetch
  // deny names (row 106), so the mod never sends it, whether or not WebFetch is a session tool. A
  // WebFetch ask rule is not a deny (row 107) and removes nothing. Each entry carries how its lines
  // name it: `plain` in a removal, `quoted` when it cannot be read.
  const denied: { raw: string; plain: string; quoted: string }[] = []
  for (const s of SOURCES) {
    for (const d of strings(network(layers, s).deniedDomains)) {
      const raw = d.trim()
      if (raw !== '') denied.push({ raw, plain: `sandbox.network.deniedDomains holds ${raw}`, quoted: `sandbox.network.deniedDomains holds ${JSON.stringify(raw)}` })
    }
  }
  for (const s of SOURCES) {
    for (const r of rules(layers, s, 'deny')) {
      const raw = webFetchDomain(r)?.trim()
      if (raw === undefined || raw === '') continue
      const named = `${s} settings deny WebFetch(domain:${raw})`
      denied.push({ raw, plain: named, quoted: named })
    }
  }
  const all = denied.find((d) => d.raw === '*')
  if (all !== undefined) {
    if (merged.length > 0) lines.push(`Claude Code's ${all.plain}, so this Codex agent's network is off.`)
    return { sandbox: { enabled: true, allowedDomains: [] }, lines }
  }
  for (const d of denied) {
    const x = denyEntry(d.raw)
    if (x?.kind === 'bad') {
      if (merged.length > 0) lines.push(`Claude Code's ${d.quoted}, which Subagent Roster cannot read as a host (${x.why}), so this Codex agent's network is off.`)
      return { sandbox: { enabled: true, allowedDomains: [] }, lines }
    }
  }
  const out: string[] = []
  for (const a of merged) {
    const by = denied.find((d) => denies(d.raw, a))
    if (by === undefined) out.push(a)
    else lines.push(`${a} is left off this agent's network allowlist: Claude Code's ${by.plain}.`)
  }
  return { sandbox: { enabled: true, allowedDomains: out }, lines }
}

/** Every source's deny rules, merged, in order (`denyRules`). */
export function denyRulesOf(layers: Layers): string[] {
  const out: string[] = []
  for (const s of SOURCES) for (const r of rules(layers, s, 'deny')) if (!out.includes(r)) out.push(r)
  return out
}

/** Everything one spawn or resume sends, from the settings it read. */
export async function turnSettings(layers: Layers, parentMode: string | undefined, probe: (domain: string) => Promise<boolean>, webfetch: WebFetchState = 'present', scrub?: string, home?: string, roots: DenyWriteRoots = {}, merged?: { settings: unknown } | 'unreadable'): Promise<TurnSettings> {
  const { mode, line } = modeOf(parentMode, layers)
  const read = await sandboxOf(layers, probe, webfetch)
  const lines = read.lines
  let sandbox = read.sandbox
  // C1: Claude's denyWrite, read-only in the Codex agent's sandbox, each entry resolved as Claude Code
  // resolves it. One that cannot be carried keeps the Codex agent from starting (M2c Task 7h, A4):
  // it would be writable to it, where Claude Code's sandbox keeps its own commands from writing it.
  let refusal: string | undefined
  if (sandbox.enabled) {
    const dw = denyWriteOf(layers, home, roots)
    if (dw.unprotected.length > 0) refusal = unprotectedLine(dw.unprotected)
    else if (dw.covering.length > 0) refusal = coveringLine(dw.covering)
    if (dw.paths.length > 0) sandbox = { ...sandbox, denyWrite: dw.paths }
  }
  const isAllowlist = sandbox.enabled && (sandbox.allowedDomains ?? []).length > 0
  const escape = escapeOf(layers)
  // One line says why the hold closes the turn: the escape's mode line already gives the hold's
  // reason, the network included, so the sandbox's own held line is left off beside that line only.
  // Beside another mode line (`disableBypassPermissionsMode`'s), which says nothing of the hold, it
  // is kept (the Task 2i re-review's M2).
  const isHeldModeLine = line !== undefined && escape?.tag === 'sandbox held' && line.startsWith(`${escape.why}.`)
  const own = isHeldModeLine ? lines.filter((l) => l !== heldLine()) : lines
  return {
    mode,
    sandbox,
    denyRules: denyRulesOf(layers),
    ...(isAllowlist ? { developerInstructions: DEV_INSTRUCTIONS } : {}),
    lines: line === undefined ? own : [line, ...own],
    governance: governanceLines(layers),
    ...(escape === undefined ? {} : { escape }),
    ask: askCommandsOf(layers, mode, scrub, merged),
    ...(refusal === undefined ? {} : { refusal }),
  }
}

/**
 * Whether Claude Code would ask before running a sandboxed Bash command this turn, so the Codex
 * agent's commands ask too (`askCommands`; M2c Task 7e, owner decision 41, D1 parity). Native asks
 * when its sandbox is enabled and `sandbox.autoAllowBashIfSandboxed` is effectively false (and no
 * allow rule matches the command: the relay's mirror reads that per request). Read from the
 * binaries (strings(1) only; `AUTO_ALLOW_READ_VERSIONS`, the registry's `auto-allow-reading`):
 *
 *   isAutoAllowBashIfSandboxedEnabled = supported && !heldOnByFailedRead && (merged.sandbox.autoAllowBashIfSandboxed ?? D)
 *   supported = !CLAUDE_CODE_SUBPROCESS_ENV_SCRUB && platform !== windows
 *   D: 2.1.322 and 2.1.323 `true`; both 2.1.325 binaries `!gate("bot_protected_tengu_compiled_pudding")`
 *   (no hold check on 2.1.322)
 *
 * The 2.1.325 default is an account-side gate the mod cannot read (on the owner's account it read
 * false: the integration remediation's D1), so there an unset key is read on the strict side: ask.
 * The mod asks (strict side) wherever it cannot read the value exactly: a version not read, the
 * mirrored held state, the scrub variable set to anything but a false spelling, a key of another
 * type in any source, or `false` in any source (merge order is not relied on; a `false` anywhere
 * asks). It does not ask where no source sets `false` and one sets `true`, or the key is unset on a
 * version whose default is `true`. Applies to the modes whose requests go to the person or are
 * denied (`default`, `acceptEdits`, `dontAsk`, and any other the broker treats as `dontAsk`); auto
 * mode, plan and bypassPermissions keep their path (owner decision 41). With Claude's sandbox off it
 * asks too (owner decision 42, M2c Task 7f, A1): native then asks before every Bash command it does
 * not read as read-only, whatever the key; the relay's mirror lets Claude Code's own read-only and
 * allow-rule answers through with no card, and a command allowed on the card still runs inside the
 * Codex agent's own sandbox (`sandboxOff` names it for the card, the line and the status line). Where
 * only this version's strict reading holds the sandbox on (`isVersionStrictOnly`), native may read it
 * off: the strict side asks.
 */
export type Ask = { readonly ask: boolean; readonly why: string; readonly sandboxOff?: boolean }

/**
 * The policy a running Codex turn holds, in the form two processes compare (M2c Task 7h, A3; the
 * Task 7g review's lifecycle/F3): the mode it runs in, whether it asks before its commands, its
 * sandbox (the allowlist and the read-only paths, sorted) and the deny rules. Every value the broker
 * fixes at `CreateAgent` or `StartTurn` and applies for the turn's whole run.
 */
export function turnPolicyOf(mode: string, s: Pick<TurnSettings, 'sandbox' | 'denyRules' | 'ask'>): Record<string, unknown> {
  return {
    mode,
    askCommands: s.ask?.ask ?? true,
    sandbox: { enabled: s.sandbox.enabled, allowedDomains: [...(s.sandbox.allowedDomains ?? [])].sort(), denyWrite: [...(s.sandbox.denyWrite ?? [])].sort() },
    denyRules: [...s.denyRules].sort(),
  }
}

/**
 * The modes whose Codex requests are left to their own path (owner decision 41 keeps them). Plan is
 * no longer one (M2c Task 7h, A5; the Task 7g review's measurements/M2): native plan mode asks before
 * a read outside the working directories (row 276), so the Codex agent in plan asks before every
 * command it does not know to be safe (`PLAN_ASK`), stays on its read-only base, and has only those
 * parity asks relayed (the broker declines anything else); Claude's own check in plan mode decides
 * each, and an allow runs the command read-only.
 */
const KEPT_MODES = ['auto', 'bypassPermissions']

/** Why a plan turn asks (M2c Task 7h, A5): the strict side wherever native plan's reading was not measured (auto mode's semantics on, the sandbox key). */
const PLAN_ASK: Ask = { ask: true, why: 'native plan mode asks before a read outside the working directories; the Codex agent stays read-only' }

/**
 * `autoAllowBashIfSandboxed`'s constant default by version, where the binary has one (`?? !0`). From
 * the version table (`claudeCode.lists.AUTO_ALLOW_DEFAULT_TRUE`), through `versions.gen.ts`.
 */
export { AUTO_ALLOW_DEFAULTS }

/**
 * The versions whose `isAutoAllowBashIfSandboxedEnabled` was read (both 2.1.325 binaries the same).
 * From the version table (`claudeCode.lists.AUTO_ALLOW_READ_VERSIONS`), through `versions.gen.ts`.
 */
export { AUTO_ALLOW_READ_VERSIONS }

/** Whether the scrub variable reads unset or a false spelling (Claude Code's truthy parse is not read; anything else counts as set). */
function isScrubOff(v: string | undefined): boolean {
  return v === undefined || ['', '0', 'false', 'no', 'off'].includes(v.trim().toLowerCase())
}

export function askCommandsOf(layers: Layers, mode: string, scrub: string | undefined, merged?: { settings: unknown } | 'unreadable'): Ask {
  if (KEPT_MODES.includes(mode)) return { ask: false, why: `${mode} keeps its own path` }
  if (mode === 'plan') return PLAN_ASK
  const all = askOf(layers, scrub)
  // `$.settings.read({ source })` answers a source whether or not the session loads it (the 2.1.325
  // binary's `T0r`/`_an`), and only the read with no source filters by the session's
  // `--setting-sources` (`Z0s`; the Task 7g review's parity-cwd/S1). So a value from a source the
  // session does not load never turns an ask off: the merged reading of the loaded sources (`merged`,
  // the read with no source) is taken too, and either asking asks; a merged read that failed asks.
  // Desktop's launcher passes `user,project`; the reading without the local settings is kept as
  // well (M2c Task 7g), for a caller that gives no merged reading.
  if (all.ask) return all
  if (merged === 'unreadable') return { ask: true, why: 'the settings this session loads could not be read' }
  if (merged !== undefined) {
    const loaded = askOf({ flag: merged.settings } as Layers, scrub, true)
    if (loaded.ask) return { ...loaded, why: `${loaded.why}, in the settings this session loads` }
  }
  const noLocal = askOf({ ...layers, local: undefined } as Layers, scrub)
  return noLocal.ask ? { ...noLocal, why: `${noLocal.why}, if the local settings are not loaded (Desktop leaves them out)` } : all
}

function askOf(layers: Layers, scrub: string | undefined, isMerged = false): Ask {
  // Owner decision 42 (M2c Task 7f, A1): with Claude's sandbox off, native asks before every Bash
  // command it does not read as read-only (no auto-allow applies), whatever the key and the version.
  // The merged reading (M2c Task 7h, parity-cwd/S1) is no source: it is read with the measured
  // reading only, never through the held state, whose memory of each source it would rewrite
  // (`sandboxEnabled` notes the hold); the per-source reading, taken first, judges the hold.
  if ((isMerged ? measuredSandboxEnabled(layers) : sandboxEnabled(layers)) === false) return { ask: true, why: "Claude Code's sandbox is off", sandboxOff: true }
  // Where only this version's strict reading holds the sandbox on (the clause unmeasured), native may
  // read it off and ask: the strict side asks too.
  if (!isMerged && isVersionStrictOnly(layers)) return { ask: true, why: `Claude Code's sandbox may be off on Claude Code ${currentEngineVersion() || '(an unreadable version)'}, whose reading of it is not measured` }
  const v = currentEngineVersion()
  if (!AUTO_ALLOW_READ_VERSIONS.includes(v)) return { ask: true, why: `autoAllowBashIfSandboxed was not read on ${v === '' ? 'an unreadable version' : `Claude Code ${v}`}` }
  if (!isMerged && isHoldMirrored() && isHeld(layers)) return { ask: true, why: 'a settings file can no longer be read, which turns auto-allow off' }
  if (!isScrubOff(scrub)) return { ask: true, why: 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB is set, which turns auto-allow off' }
  const values = SOURCES.map((s) => obj(obj(layers[s])?.sandbox)?.autoAllowBashIfSandboxed).filter((x) => x !== undefined)
  if (values.some((x) => typeof x !== 'boolean')) return { ask: true, why: 'sandbox.autoAllowBashIfSandboxed holds a value of another type' }
  if (values.includes(false)) return { ask: true, why: 'sandbox.autoAllowBashIfSandboxed is false' }
  if (values.includes(true)) return { ask: false, why: 'sandbox.autoAllowBashIfSandboxed is true' }
  if (AUTO_ALLOW_DEFAULTS[v] === true) return { ask: false, why: `sandbox.autoAllowBashIfSandboxed is unset, and its default on Claude Code ${v} is true` }
  return { ask: true, why: `sandbox.autoAllowBashIfSandboxed is unset, and on Claude Code ${v} its default depends on an account setting Subagent Roster cannot read` }
}

/** The line a turn that asks before each command gets (once per change; `roster.ts`). */
export function askLine(a: Ask): string {
  if (a.ask && a.sandboxOff === true) {
    return `Claude Code would ask before running a Bash command here (${a.why}, so no sandboxed command is allowed unasked), so this Codex agent asks before each command it does not know to be safe; a command you allow still runs inside the Codex agent's own sandbox, which is stricter than Claude Code's unsandboxed run. Your allow rules and deny rules decide as they would for Bash, and anything else is put to you.`
  }
  return a.ask
    ? `Claude Code would ask before running a sandboxed command here (${a.why}), so this Codex agent asks before each command it does not know to be safe; your allow rules and deny rules decide as they would for Bash, and anything else is put to you.`
    : `This Codex agent runs commands inside its sandbox without asking (${a.why}).`
}

/**
 * Claude's `sandbox.filesystem.denyWrite` from every source (Claude Code merges the lists), as
 * absolute paths (`~/` expanded with `home`), for `claudeSandbox.denyWrite` (C1): each is read-only
 * in every profile of the Codex agent's start. An entry that cannot be carried (one of another class:
 * relative, a glob, a `.` or `..` part, a bare `~` or `~user`; or a `~/` entry with no home) is in
 * `unprotected`, and every other entry is still carried (M2c Task 7g; the combined review's
 * denywrite-desktop/dw-untranslatable-entry-unprotected: before, one such entry dropped every entry
 * beside it, and the line named only the home directory).
 */
export function denyWriteOf(layers: Layers, home: string | undefined, roots: DenyWriteRoots = {}): { paths: string[]; unprotected: string[]; covering: { entry: string; root: string }[] } {
  const out: string[] = []
  const unprotected: string[] = []
  const covering: { entry: string; root: string }[] = []
  const refuse = (p: string) => {
    if (!unprotected.includes(p)) unprotected.push(p)
  }
  for (const s of SOURCES) {
    const list = obj(obj(obj(layers[s])?.sandbox)?.filesystem)?.denyWrite
    if (list === undefined || list === null) continue
    // A value that is no list, or an entry that is no string, is named; the source's other entries
    // are still read (M2c Task 7h, A4: before, one non-string dropped the whole source).
    if (!Array.isArray(list)) {
      refuse(`${s} settings' denyWrite (not a list)`)
      continue
    }
    for (const p of list) {
      if (typeof p !== 'string') {
        refuse(`${s} settings' denyWrite entry ${JSON.stringify(p) ?? String(p)}`)
        continue
      }
      const resolved = resolveDenyWrite(p, s, home, roots)
      if (resolved === undefined) refuse(p)
      else {
        // An entry equal to, or above, a root the Codex agent's sandbox writes (M2c Task 7i, A3; the
        // Task 7h review's dw7h-covering-entry-not-enforced): Codex 0.167.0 lets the more specific
        // write root win, so its `read` entry is not enforced inside that root, where Claude Code's
        // seatbelt deny is (task7i/evidence/a3-workspace-roots-codex-0.167.0.txt). It is refused,
        // named with the root it covers; the broker refuses it too (`profile.rs` `unenforceable`).
        const root = resolved.map((x) => coveredRoot(x, roots.writable ?? [])).find((x) => x !== undefined)
        if (root !== undefined) covering.push({ entry: p, root })
        out.push(...resolved)
      }
    }
  }
  return { paths: [...new Set(out)].sort(), unprotected, covering }
}

/**
 * The first of `roots` that `path` is equal to or an ancestor of (both absolute), or undefined. Compared
 * as a case-insensitive, normalisation-insensitive volume compares them (M2c Task 7j, the Task 7i
 * review's dw7i-case-variant-entry-not-enforced): Claude Code's seatbelt deny matches `~/projects`
 * against `~/Projects` on the default APFS volume, while Codex 0.167.0 drops a `read` entry whose
 * spelling is not lexically at or under its write root, so the case-variant covering entry must be
 * refused too. Folded on every volume, a case-sensitive one included: the strict side (an entry that
 * differs only in case from a root it does not name there is refused as well), named.
 */
function coveredRoot(path: string, roots: readonly string[]): string | undefined {
  const p = foldPath(normalisePath(path))
  for (const r of roots) {
    if (!r.startsWith('/')) continue
    const n = normalisePath(r)
    const f = foldPath(n)
    if (f === p || p === '/' || f.startsWith(`${p}/`)) return n
  }
  return undefined
}

/** A path as a case-insensitive, normalisation-insensitive volume compares it (NFC, then lower case). */
export function foldPath(p: string): string {
  return p.normalize('NFC').toLowerCase()
}

/**
 * Where a relative `sandbox.filesystem` entry is resolved (M2c Task 7h, A4), as Claude Code's own
 * schema text says ("absolute, ~ expanded, or relative to the settings file root (project root for
 * project settings, ~/.claude for user settings)", 2.1.325 and 2.1.323): `project` the project roots
 * (the session's start directory and its directory at the spawn, both carried when they differ: the
 * strict side), `config` the user settings' root (`~/.claude`, and `CLAUDE_CONFIG_DIR` when set).
 */
export type DenyWriteRoots = {
  project?: readonly string[]
  config?: readonly string[]
  /**
   * The roots a Codex agent's `:workspace` sandbox writes (M2c Task 7i, A3): its working directory,
   * `/tmp` and `TMPDIR` (Codex 0.167.0, measured; `CODEX_HOME` and the home are not). An entry equal
   * to or above one of them cannot be held read-only there, so the agent is refused.
   */
  writable?: readonly string[]
}

/**
 * One denyWrite entry as Claude Code resolves it, lexically normalised (`.` parts dropped, `..`
 * resolved, doubled slashes collapsed), or undefined when it cannot be carried as a path: a glob
 * (Codex's profile takes literal paths), `~user`, a `~` entry with no home read, a relative entry of
 * the flag or policy settings (their root was not read from the binaries), a relative entry with no
 * root read, and an entry that resolves to `/` (a read-only root the broker's profile cannot hold).
 * Each refusal keeps the Codex agent from starting (`turnSettings`' `refusal`).
 */
function resolveDenyWrite(raw: string, source: Source, home: string | undefined, roots: DenyWriteRoots): string[] | undefined {
  // Native's resolver (M2c Task 7i, A5; the Task 7h review's dw7h-whitespace-not-trimmed): an entry
  // that starts with `//` is its path from `/`, as written (`e.slice(1)`, never trimmed); any other
  // is trimmed first (`let n=e.trim()`, the JS trim, so every whitespace JS trims), and one that is
  // empty once trimmed is the source's root itself (`if(!n)return ... base`). The same on 2.1.322,
  // 2.1.323, 2.1.325 and 2.1.326 (task7i/evidence/readings/denywrite-resolver.txt).
  const p = raw.startsWith('//') ? raw.slice(1) : raw.trim()
  if (/[*?[\]{}]/.test(p)) return undefined
  const h = home !== undefined && home.startsWith('/') ? home : undefined
  let bases: readonly string[]
  let rest: string
  if (p === '') {
    const r = source === 'project' || source === 'local' ? roots.project : source === 'user' ? roots.config : undefined
    const abs = (r ?? []).filter((x) => x.startsWith('/'))
    if (abs.length === 0) return undefined
    bases = abs
    rest = ''
  } else if (p === '~' || p.startsWith('~/')) {
    if (h === undefined) return undefined
    bases = [h]
    rest = p.slice(1)
  } else if (p.startsWith('~')) return undefined
  else if (p.startsWith('/')) {
    bases = ['/']
    rest = p
  } else {
    const r = source === 'project' || source === 'local' ? roots.project : source === 'user' ? roots.config : undefined
    const abs = (r ?? []).filter((x) => x.startsWith('/'))
    if (abs.length === 0) return undefined
    bases = abs
    rest = `/${p}`
  }
  const out: string[] = []
  for (const b of bases) {
    const n = normalisePath(`${b}${rest}`)
    if (n === '/') return undefined
    out.push(n)
  }
  return out
}

/** A POSIX path normalised lexically: `.` dropped, `..` resolved (never above `/`), slashes collapsed. */
export function normalisePath(p: string): string {
  const parts: string[] = []
  for (const x of p.split('/')) {
    if (x === '' || x === '.') continue
    if (x === '..') parts.pop()
    else parts.push(x)
  }
  return `/${parts.join('/')}`
}

/**
 * Why a Codex agent does not start: denyWrite entries it cannot carry (M2c Task 7h, A4; the Task 7g
 * review's denywrite findings). Claude Code's sandbox keeps its own commands from writing each, so a
 * Codex agent that could write one would be looser than native; none is started instead.
 */
export function unprotectedLine(entries: readonly string[]): string {
  const shown = entries.slice(0, 3).map((e) => `\`${noBackticks(stripUnsafe(e)).slice(0, 80)}\``).join(', ') + (entries.length > 3 ? ` and ${entries.length - 3} more` : '')
  return `Subagent Roster: Claude Code's sandbox.filesystem.denyWrite holds ${shown}, which Subagent Roster cannot carry to a Codex agent's sandbox as a path (a glob, ~user, a relative entry of the flag or policy settings, an entry that resolves to /, an entry that is not a string, or ~ with the home directory unread), so no Codex agent starts: it could write ${entries.length === 1 ? 'that path' : 'those paths'}, which Claude Code's own sandbox keeps its commands from writing.`
}

/**
 * Why a Codex agent does not start: denyWrite entries equal to or above a root its sandbox writes
 * (M2c Task 7i, A3). Claude Code's sandbox denies writing beneath them; Codex's would not.
 */
export function coveringLine(entries: readonly { entry: string; root: string }[]): string {
  const name = (s: string) => `\`${noBackticks(stripUnsafe(s)).slice(0, 80)}\``
  const shown = entries.slice(0, 3).map((c) => `${name(c.entry)} (it covers ${name(c.root)})`).join(', ') + (entries.length > 3 ? ` and ${entries.length - 3} more` : '')
  return `Subagent Roster: Claude Code's sandbox.filesystem.denyWrite holds ${shown}, which covers a directory a Codex agent's sandbox writes (its working directory, /tmp or TMPDIR). Codex cannot keep ${entries.length === 1 ? 'that entry' : 'those entries'} read-only inside such a directory, so no Codex agent starts: it could write there, where Claude Code's own sandbox keeps its commands from writing.`
}

/** What core answered the WebFetch probe: its decision, `other` for any other answer, `error` for a throw. */
export type ProbeDecision = 'allow' | 'ask' | 'deny' | 'other' | 'error'

/** The text of a thrown value, clipped: what the settings line keeps of a probe or tool-list error. */
function thrownText(x: unknown): string {
  const s = x instanceof Error ? x.message : String(x)
  return s.length > 300 ? `${s.slice(0, 300)}...` : s
}

/**
 * `$.tool.check(WebFetch)` for the domain, as a `ProbeDecision`; a throw keeps its text in `error`.
 * The answer goes through the same shape check as the deny-rule mirror's (`toolcheck.ts`; M2c Task 2
 * remediation, I2): an answer of a shape the mod does not know is `other`, never an allow, and its
 * fault is kept in `shape`, so the caller fails the sandbox and network translation.
 */
export async function probeDecision($: Pick<EngineInterface, 'tool'>, domain: string): Promise<{ decision: ProbeDecision; error?: string; shape?: string }> {
  let r: unknown
  try {
    r = await $.tool.check({ tool: 'WebFetch', input: { url: probeUrl(domain), prompt: '' } } as never)
  } catch (x) {
    return { decision: 'error', error: thrownText(x) }
  }
  const shape = checkShapeError(r)
  if (shape !== undefined) return { decision: 'other', shape }
  const d = (r as { decision: 'allow' | 'ask' | 'deny' }).decision
  return { decision: d }
}

/** The probe: `$.tool.check(WebFetch)` for the domain answers `allow`; anything else, a throw included, is no. */
export async function probeWebFetch($: Pick<EngineInterface, 'tool'>, domain: string): Promise<boolean> {
  return (await probeDecision($, domain)).decision === 'allow'
}

/**
 * Whether WebFetch is a tool of this session: `present`, `absent`, or `unknown` when the list
 * cannot be read (the caller then probes, failing closed).
 */
export type WebFetchState = 'present' | 'absent' | 'unknown'
/** `shape`: the list's answer had a shape the mod does not know (the caller fails the translation). */
export type WebFetchPresence = { state: WebFetchState; error?: string; shape?: string }

/**
 * Asks `$.tool.list()` ("the tools the model can call now, built-in and MCP alike", d.ts
 * `tool.list: () => Promise<ToolInfo[]>`, each with the `name` the model calls it by) whether
 * WebFetch is among them. In Claude Code 2.1.319 it is not (row 101), and the probe throws there.
 * Detection by the probe's error text was rejected: that text is not part of the API and would
 * read any other throw as "absent", which opens the allowlist. A list that cannot be read, or is
 * not a list, is `unknown`.
 */
export async function webFetchPresence($: Pick<EngineInterface, 'tool'>): Promise<WebFetchPresence> {
  try {
    const tools: unknown = await $.tool.list()
    if (!Array.isArray(tools)) return { state: 'unknown', error: 'the tool list is not a list' }
    // Each entry is classified (M2c Task 2 remediation, M4): one with no string `name` is a shape the
    // mod does not know, and an unread name could be WebFetch's, so the list is `unknown` (probe,
    // fail closed) and the caller fails the sandbox and network translation for the process.
    const odd = tools.findIndex((t) => typeof obj(t)?.name !== 'string')
    if (odd >= 0) {
      const shape = `entry ${odd} of the tool list has no name`
      return { state: 'unknown', error: shape, shape }
    }
    return { state: tools.some((t) => obj(t)?.name === 'WebFetch') ? 'present' : 'absent' }
  } catch (x) {
    return { state: 'unknown', error: thrownText(x) }
  }
}

// ---------------------------------------------------------------------------------------------
// The settings record (plan M2b Task 5b): what the event log says the mod read, for the live rows
// and the card pass. It is built from an allow-list: each listed key is copied only when its value
// has the documented type (a boolean, a list of strings), the rules and hooks only as counts, and
// the WebFetch rules only as the `WebFetch(domain:...)` strings themselves. Nothing else a source
// holds (`env`, `apiKeyHelper`, other permission rules, hook commands, any other key) is copied,
// whatever it is called.

/** How the mod saw a source: of the documented shape, its read threw, or another shape. */
export type Shape = 'ok' | 'unreadable' | 'unknown'

/** One WebFetch probe: the domain probed (as normalised), core's answer, and a throw's text. */
export type ProbeRecord = { domain: string; decision: ProbeDecision; error?: string; shape?: string }

/** The hook events counted by name; any other key counts under `other`. */
const HOOK_EVENTS: readonly string[] = [
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'Notification',
  'UserPromptSubmit',
  'SessionStart',
  'SessionEnd',
  'Stop',
  'SubagentStart',
  'SubagentStop',
  'PreCompact',
]

/** Hooks as counts per event: an event's list length (1 for any other present value). */
function hookCounts(hooks: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isPresent(hooks)) return out
  const h = obj(hooks)
  if (h === undefined) return { other: 1 }
  let other = 0
  for (const [event, v] of Object.entries(h)) {
    const n = Array.isArray(v) ? v.length : isPresent(v) ? 1 : 0
    if (HOOK_EVENTS.includes(event)) out[event] = n
    else other += Math.max(n, 1)
  }
  if (other > 0) out.other = other
  return out
}

/** One source's record: only the keys that decide the sandbox, the governance and the mode. */
function sourceRecord(source: Source, raw: unknown, isUnreadable: boolean): Record<string, unknown> {
  if (isUnreadable) return { shape: 'unreadable' satisfies Shape }
  const shape: Shape = sourceShapeError(source, raw) === undefined ? 'ok' : 'unknown'
  const s = obj(raw)
  if (s === undefined && raw !== undefined && raw !== null) return { shape }
  const out: Record<string, unknown> = { shape }
  const sb = obj(s?.sandbox)
  const n = obj(sb?.network)
  const sandbox: Record<string, unknown> = {}
  if (typeof sb?.enabled === 'boolean') sandbox.enabled = sb.enabled
  const network: Record<string, unknown> = {}
  for (const k of ['allowedDomains', 'deniedDomains'] as const) {
    const v = n?.[k]
    if (isStrings(v)) network[k] = [...v]
  }
  for (const k of ['strictAllowlist', 'allowManagedDomainsOnly'] as const) {
    const v = n?.[k]
    if (typeof v === 'boolean') network[k] = v
  }
  if (Object.keys(network).length > 0) sandbox.network = network
  if (Object.keys(sandbox).length > 0) out.sandbox = sandbox
  const perms = obj(s?.permissions)
  const isWebFetch = (r: string) => webFetchDomain(r) !== undefined
  out.webFetch = { allow: strings(perms?.allow).filter(isWebFetch), deny: strings(perms?.deny).filter(isWebFetch) }
  out.rules = { deny: strings(perms?.deny).length, ask: strings(perms?.ask).length }
  out.hooks = hookCounts(s?.hooks)
  out.disableBypassPermissionsMode = isPresent(perms?.disableBypassPermissionsMode) || isPresent(s?.disableBypassPermissionsMode)
  return out
}

/**
 * The `{t: 'settings'}` event-log line of one spawn or resume (Task 5b), with whether WebFetch is a
 * session tool (`webfetch`, and `webfetchError` when the list could not be read) and each probe's
 * error text (Task 5d).
 */
export function settingsRecord(read: Read, probes: readonly ProbeRecord[], at: { toolUseId: string; resume: string | null }, webfetch: WebFetchPresence): Record<string, unknown> {
  const layers: Record<string, unknown> = {}
  for (const source of SOURCES) layers[source] = sourceRecord(source, read.layers[source], read.unreadable.includes(source))
  return {
    t: 'settings',
    toolUseId: at.toolUseId,
    resume: at.resume,
    webfetch: webfetch.state,
    ...(webfetch.error === undefined ? {} : { webfetchError: webfetch.error }),
    layers,
    probes: probes.map((p) => ({ domain: p.domain, decision: p.decision, ...(p.error === undefined ? {} : { error: p.error }), ...(p.shape === undefined ? {} : { shape: p.shape }) })),
  }
}

/**
 * The allowlist a turn runs under, as the broker keys its profiles (§3): the domains when the
 * sandbox is on, the mode is not `plan` and the list is non-empty; otherwise `''` (no allowlist).
 */
export function allowlistKey(sandbox: ClaudeSandbox, mode: string): string {
  if (!sandbox.enabled || mode === 'plan') return ''
  return [...new Set((sandbox.allowedDomains ?? []).map(norm))].sort().join(' ')
}

/**
 * Whether a resume's network is an allowlist other than the one the agent started with (§3: the
 * broker has no profile for it and runs the turn with the network off). Compared on what the mod
 * sent, never on the profile id the broker names.
 */
export function isAllowlistChanged(first: string | undefined, now: ClaudeSandbox, mode: string): boolean {
  const key = allowlistKey(now, mode)
  return first !== undefined && key !== '' && key !== first
}
