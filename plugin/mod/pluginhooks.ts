// Hooks other plugins register that native Claude Code runs before a subagent's Bash call (M2c Task
// 7i, A1; the Task 7h review's parity-hooks/ph-1; M2c Task 7j, the Task 7i review's ph7i-1 to ph7i-4).
// A parity ask's allow from Claude Code's own check stands only where the mod positively reads every
// PreToolUse hook a native subagent's Bash would meet (Control's 7j ruling): every plugin or module
// source 2.1.325 loads is read exactly as native reads it, or, where the mod cannot enumerate or read
// it fully, the allow goes to the card. Asking where native would not is the named cost.
//
// The sources 2.1.325 loads (strings(1) of the CLI binary: the main plugin loader's four parallel loads,
// marketplace, inline, synced and skills-dir; `ouo`/`ruo` for `plugin.register`; `CPo`/`xxo` for a
// marketplace entry's hooks; `mli` for the install record; `coe` for dev-mods; `che` for an added
// folder's plugins), and what the mod does with each (`SOURCES`, printed in the handoff's table):
// 1. Settings hooks (every source): read (`settings.ts` `preToolUseHookMayMatch`, in `allowWontStand`).
// 2. A hooks module whose `plugin.register` this instance heard: its scanned `uses.events` read; a tool
//    hook (`tool.call`, `tool.run`, `tool.judge`, `classic.PreToolUse`, a wildcard over them): carded.
// 3. A hooks module this instance did not hear (one ordered before the Roster, a managed prepend or
//    append module, one seated before a Roster reload): its plugin's hooks.json names `modules`, which
//    the mod cannot read: carded (ph7i-1).
// 4. A plugin's `hooks/hooks.json`, and a hooks path or inline object its manifest names: read, its
//    PreToolUse entries matched as native matches them; a file that is there and cannot be read: carded.
// 5. An enabled marketplace plugin (`enabledPlugins`, merged): every install record of it read, not only
//    the first (native's `mli` picks the first applicable record that exists; reading them all is the
//    strict side: ph7i-4); no readable record: carded.
// 6. A marketplace entry's inline `hooks` (marketplace.json `plugins[].hooks`, merged into the plugin's
//    hooks by `xxo`): read from the catalog `known_marketplaces.json` names (or the default
//    `plugins/marketplaces/<name>`); a catalog that cannot be read, or an entry's hooks that are not an
//    event map: carded (ph7i-3).
// 7. Skills-dir plugins (`<config>/skills/<dir>` and `<project>/.claude/skills/<dir>` with a
//    `.claude-plugin` folder, on by default, raising no register when they have no module): read as 4,
//    a `modules` entry carded as 3; a skills folder that cannot be listed: carded (ph7i-2).
// 8. claude.ai-synced plugins (`<config>/plugins/synced/<org>_<account>/<plugin>`, every bucket): each
//    plugin directory read as 4, a `modules` entry carded as 3; a directory with no `.claude-plugin`, a
//    bucket catalog (`.marketplaces.json`) that names `hooks` or cannot be read, carded (ph7i-2).
// 9. The session's dev-mods folder (`<config>/dev-mods/<plugin>`): read as 8 (ph7i-2).
// 10. Launch flags that add plugins or folders (`--plugin-dir` other than this mod's own root,
//    `--plugin-dir-no-mcp`, `--plugin-url`, `--add-dir`, and any other `--plugin-…` flag): read from the
//    Claude Code process's argument vector; present, or the vector unreadable: carded (ph7i-2: an added
//    folder's settings enable plugins, `che`; an inline plugin with no module raises no register).
// 11. Folders added another way (`permissions.additionalDirectories` in the merged settings, a
//    `/add-dir` this instance saw through `classic.DirectoryAdded`): carded.
// 12. Session-scoped skill and agent hooks: keyed to the native agent that registered them: left.
// 13. SDK hooks: Desktop's are carded by surface (`DESKTOP_HOST_HOOKS`); another SDK host draws on no
//    `terminal` surface alone, so `allowWontStand` cards it.
// 14. Claude Code's built-in plugins (`@builtin`) and this mod: not carded (the parity allows measured
//    live ran with them loaded).
// Left as residuals: a `/add-dir` made before this instance loaded (a reload) when the settings do not
// name it; and the manifest inline-object reading of the 7i review's ph7i-5.

import type { EngineInterface } from 'claude-code'

import { hooksMayMatch } from './settings'

type Seen = { name: string; root: string; provenance: string; events: readonly string[] }

/** Every `plugin.register` this instance heard, by provenance (`<name>@<marketplace>`, `@inline`, `@builtin`). */
const seen = new Map<string, Seen>()

/** Whether this instance saw a folder added to the session (`classic.DirectoryAdded`). */
let isDirectoryAdded = false

/** Records one `plugin.register` (observed, never refused). */
export function notePluginRegister(e: { name?: unknown; root?: unknown; provenance?: unknown; uses?: { events?: unknown } }): void {
  if (typeof e.name !== 'string' || typeof e.root !== 'string' || typeof e.provenance !== 'string') return
  const events = Array.isArray(e.uses?.events) ? e.uses!.events.filter((x): x is string => typeof x === 'string') : ['*']
  seen.set(e.provenance, { name: e.name, root: e.root, provenance: e.provenance, events })
}

/** Records a folder added to the session (`/add-dir`, an SDK host's repo root): its settings may enable plugins. */
export function noteDirectoryAdded(): void {
  isDirectoryAdded = true
}

/** For tests: forget every register and added folder heard. */
export function resetPluginRegistersForTests(): void {
  seen.clear()
  isDirectoryAdded = false
}

/**
 * The events a hook on which runs on a native call and not on the mirrored check. A `tool.check` hook
 * runs on `$.tool.check` too (the mirrored query goes through the same chain), so it is no gap.
 */
const TOOL_EVENTS = ['tool.call', 'tool.run', 'tool.judge', 'classic.PreToolUse'] as const

/**
 * Whether a module's registrations may run before a Bash call: one of `TOOL_EVENTS`, or a pattern
 * (`*`, `tool.*`, `classic.*`) that names one; a negated pattern (`!tool.describe`) adds none.
 */
export function eventsMayCoverTool(events: readonly string[]): boolean {
  return events.some((ev) => {
    if (ev.startsWith('!')) return false
    if (!ev.includes('*')) return (TOOL_EVENTS as readonly string[]).includes(ev)
    const re = new RegExp(`^${ev.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`)
    return TOOL_EVENTS.some((t) => re.test(t))
  })
}

/**
 * This mod's own plugin (its hooks run this check), and Claude Code's built-in plugins (`@builtin`:
 * the binary's own, which native runs on every call as the mirrored check's own engine does; the
 * parity allows measured live, 7f B3 and 7h `hookmatch`'s control, ran with them loaded).
 */
function isOwn(provenance: string): boolean {
  return provenance.startsWith('subagent-roster@') || provenance.endsWith('@builtin')
}

/** The marketplace names that are no catalog (`inline`, `skills-dir`, `synced`, `builtin`: 2.1.325's `Rp`, `Pm`, `ji`, `ls`). */
const NOT_A_MARKETPLACE = new Set(['inline', 'skills-dir', 'synced', 'builtin'])

async function readJson($: EngineInterface, path: string): Promise<{ value?: unknown; missing?: true; error?: string }> {
  let exists: boolean
  try {
    exists = await $.fs.exists(path)
  } catch (x) {
    return { error: x instanceof Error ? x.message : String(x) }
  }
  if (!exists) return { missing: true }
  try {
    return { value: JSON.parse(await $.fs.read(path)) }
  } catch (x) {
    return { error: x instanceof Error ? x.message : String(x) }
  }
}

/** A directory's entry names, `missing` when it is not there, `error` when it is and cannot be listed. */
async function listDir($: EngineInterface, path: string): Promise<{ names?: string[]; missing?: true; error?: true }> {
  try {
    if (!(await $.fs.exists(path))) return { missing: true }
    return { names: (await $.fs.list(path)).map((x) => x.name) }
  } catch {
    return { error: true }
  }
}

/**
 * Why a folder of plugin directories (a synced bucket, the dev-mods folder) may hold a hook a native
 * Bash call meets, or undefined: each directory read as source 4 (`suffix` names it), a `modules`
 * entry carded unless its register was heard; a directory with no `.claude-plugin`, which the mod
 * cannot tell from a plugin native loads, and a folder that cannot be listed, card. Files beside them
 * (a bucket's `manifest.json`, `<plugin>.meta.json`) and dot entries are skipped.
 */
async function pluginDirsMayMatch($: EngineInterface, at: string, suffix: string, tools: readonly string[], heardRoots: ReadonlySet<string>): Promise<string | undefined> {
  let entries: { name: string; kind: string; isLink?: boolean }[]
  try {
    if (!(await $.fs.exists(at))) return undefined
    entries = await $.fs.list(at)
  } catch {
    return `the plugin folder ${at} could not be listed, and a plugin there may register a PreToolUse hook`
  }
  for (const x of entries) {
    if (x.name.startsWith('.') || (x.kind === 'file' && x.isLink !== true)) continue
    const root = `${at}/${x.name}`
    let isPlugin: boolean
    try {
      isPlugin = await $.fs.exists(`${root}/.claude-plugin`)
    } catch {
      isPlugin = false
    }
    if (!isPlugin) return `${root} is no plugin the mod can read, and native may load it`
    const why = await filesMayMatch($, `${x.name}${suffix}`, root, tools, heardRoots.has(root))
    if (why !== undefined) return why
  }
  return undefined
}

/** Whether a hooks file's `modules` names a hooks module (native: `hooks` or `modules`, or both). */
function namesModules(v: Record<string, unknown>): boolean {
  const m = v.modules
  if (m === undefined || m === null) return false
  return !(Array.isArray(m) && m.length === 0)
}

/**
 * Why one plugin's hooks files may hold a hook a native Bash call meets, or undefined. `heard`: the
 * plugin's module was heard registering (its events were read), so a `modules` entry is no gap.
 */
async function filesMayMatch($: EngineInterface, name: string, root: string, tools: readonly string[], heard: boolean): Promise<string | undefined> {
  const r = root.replace(/\/+$/, '')
  const manifest = await readJson($, `${r}/.claude-plugin/plugin.json`)
  if (manifest.error !== undefined) return `the plugin ${name}'s manifest could not be read`
  const declared = (manifest.value as { hooks?: unknown } | undefined)?.hooks
  const files: string[] = [`${r}/hooks/hooks.json`]
  if (typeof declared === 'string') files.push(declared.startsWith('/') ? declared : `${r}/${declared.replace(/^\.\//, '')}`)
  else if (declared !== undefined && declared !== null) {
    if (hooksMayMatch(obj(declared)?.hooks ?? declared, tools)) return `the plugin ${name} registers a PreToolUse hook that may match the call`
  }
  for (const f of files) {
    const j = await readJson($, f)
    if (j.missing === true) continue
    if (j.error !== undefined) return `the plugin ${name}'s hooks file could not be read`
    const v = obj(j.value)
    if (v === undefined) return `the plugin ${name}'s hooks file is not an object`
    if (hooksMayMatch(v.hooks ?? null, tools)) return `the plugin ${name} registers a PreToolUse hook that may match the call`
    if (!heard && namesModules(v)) return `the plugin ${name} loads a hooks module this instance did not hear registering, so what it hooks cannot be read`
  }
  return undefined
}

/** Why a marketplace plugin's catalog entry may inline a hook a native Bash call meets, or undefined (ph7i-3). */
async function entryMayMatch($: EngineInterface, key: string, configDir: string, tools: readonly string[]): Promise<string | undefined> {
  const at = key.lastIndexOf('@')
  if (at <= 0) return undefined
  const name = key.slice(0, at)
  const market = key.slice(at + 1)
  if (NOT_A_MARKETPLACE.has(market)) return undefined
  const known = await readJson($, `${configDir}/plugins/known_marketplaces.json`)
  if (known.error !== undefined) return `the marketplace records could not be read, and ${key}'s catalog entry may inline hooks`
  const declared = obj(obj(known.value)?.[market])?.installLocation
  const loc = typeof declared === 'string' && declared.startsWith('/') ? declared.replace(/\/+$/, '') : `${configDir}/plugins/marketplaces/${market}`
  const catalog = await readJson($, `${loc}/.claude-plugin/marketplace.json`)
  if (catalog.value === undefined) return `the marketplace ${market}'s catalog could not be read, and ${key}'s entry may inline hooks`
  const plugins = obj(catalog.value)?.plugins
  if (!Array.isArray(plugins)) return `the marketplace ${market}'s catalog lists no plugins the mod can read, and ${key}'s entry may inline hooks`
  for (const p of plugins) {
    const entry = obj(p)
    if (entry === undefined) return `the marketplace ${market}'s catalog holds an entry the mod cannot read`
    if (entry.name !== name || entry.hooks === undefined || entry.hooks === null) continue
    if (obj(entry.hooks) === undefined) return `the plugin ${key}'s catalog entry holds hooks the mod cannot read`
    if (hooksMayMatch(entry.hooks, tools)) return `the plugin ${key}'s catalog entry inlines a PreToolUse hook that may match the call`
  }
  return undefined
}

function obj(x: unknown): Record<string, unknown> | undefined {
  return typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined
}

/**
 * The shell line that prints the argument vector of each ancestor of the process `$.process.run`
 * starts, nearest first, at most six (the engine runs the command from the Claude Code process; six
 * leaves room for a wrapper or a worker between them). `ps -ww`: never cut.
 */
const ANCESTORS = 'p=$PPID; i=0; while [ "$i" -lt 6 ] && [ "$p" -gt 1 ]; do ps -ww -o args= -p "$p" || exit 3; p=$(ps -o ppid= -p "$p" | tr -d " "); i=$((i+1)); done'

/** Whether an argument vector's first words name Claude Code (`claude`, a version binary, or `node …/claude`). */
function isClaudeArgv(words: readonly string[]): boolean {
  const base = (w: string | undefined) => (w ?? '').replace(/^.*\//, '')
  if (base(words[0]) === 'claude' || /\/claude\/versions\/[^/]+$/.test(words[0] ?? '')) return true
  return base(words[0]) === 'node' && base(words[1]) === 'claude'
}

/** Why Claude Code's launch flags may add a plugin or a folder the mod cannot read, or undefined (source 10). */
export async function launchFlagsMayAddPlugins($: EngineInterface, ownRoot: string | undefined): Promise<string | undefined> {
  const unread = "Claude Code's launch flags could not be read, and one may add a plugin"
  let out: string
  try {
    const r = await $.process.run(['/bin/sh', '-c', ANCESTORS])
    if (r.exitCode !== 0) return unread
    out = r.stdout
  } catch {
    return unread
  }
  const line = out.split('\n').map((l) => l.trim().split(/\s+/)).find(isClaudeArgv)
  if (line === undefined) return unread
  const own = ownRoot?.replace(/\/+$/, '')
  for (let i = 1; i < line.length; i++) {
    const w = line[i]!
    if (w === '--plugin-dir' || w.startsWith('--plugin-dir=')) {
      const v = (w === '--plugin-dir' ? line[++i] : w.slice('--plugin-dir='.length))?.replace(/\/+$/, '')
      if (own !== undefined && v === own) continue
      return 'Claude Code was launched with a --plugin-dir the mod does not read'
    }
    if (w.startsWith('--plugin-')) return `Claude Code was launched with ${w.replace(/=.*$/, '')}, which may add a plugin`
    if (w === '--add-dir' || w.startsWith('--add-dir=')) return "Claude Code was launched with --add-dir, and an added folder's settings may enable a plugin"
  }
  return undefined
}

/**
 * Why another plugin's hook may run before a native Bash call where the mirrored check sees none,
 * or undefined (the sources in this file's header). `merged` is `$.settings.read()` with no source;
 * `configDir` the Claude Code config directory (`CLAUDE_CONFIG_DIR`, else `~/.claude`); `projectDirs`
 * the session's project folders (its start directory and its directory now), whose `.claude/skills`
 * may hold skills-dir plugins.
 */
export async function pluginHookMayMatch($: EngineInterface, tools: readonly string[], merged: unknown, configDir: string | undefined, projectDirs: readonly string[] = []): Promise<string | undefined> {
  for (const p of seen.values()) {
    if (isOwn(p.provenance)) continue
    if (eventsMayCoverTool(p.events)) return `the plugin ${p.name} hooks tool calls, which run on a native call and never on the mirrored check`
    const why = await filesMayMatch($, p.name, p.root, tools, true)
    if (why !== undefined) return why
  }
  if (configDir === undefined) return 'the Claude Code config directory could not be read, so the plugins it loads cannot be listed'
  const config = configDir.replace(/\/+$/, '')
  for (const p of seen.values()) {
    if (isOwn(p.provenance)) continue
    const why = await entryMayMatch($, p.provenance, config, tools)
    if (why !== undefined) return why
  }
  // Source 5: the enabled plugins this instance heard no register of, every install record read.
  const enabled = obj(obj(merged)?.enabledPlugins)
  const keys = enabled === undefined ? [] : Object.keys(enabled).filter((k) => enabled[k] !== false && !isOwn(k) && !seen.has(k))
  if (keys.length > 0) {
    const records = await readJson($, `${config}/plugins/installed_plugins.json`)
    const plugins = obj(obj(records.value)?.plugins)
    for (const k of keys) {
      const entry = plugins?.[k]
      const all = Array.isArray(entry) ? entry : [entry]
      const installs = all.map((x) => obj(x)?.installPath)
      if (installs.length === 0 || installs.some((x) => typeof x !== 'string' || !x.startsWith('/'))) return `the enabled plugin ${k}'s install could not be read, and it may register a PreToolUse hook`
      for (const install of installs as string[]) {
        const why = await filesMayMatch($, k, install, tools, false)
        if (why !== undefined) return why
      }
      const why = await entryMayMatch($, k, config, tools)
      if (why !== undefined) return why
    }
  }
  // Source 7: skills-dir plugins.
  const heardRoots = new Set([...seen.values()].map((p) => p.root.replace(/\/+$/, '')))
  const skillDirs = [...new Set([`${config}/skills`, ...projectDirs.filter((d) => d.startsWith('/')).map((d) => `${d.replace(/\/+$/, '')}/.claude/skills`)])]
  for (const dir of skillDirs) {
    const listed = await listDir($, dir)
    if (listed.error === true) return `the skills folder ${dir} could not be listed, and a plugin there may register a PreToolUse hook`
    for (const n of listed.names ?? []) {
      const root = `${dir}/${n}`
      let isPlugin: boolean
      try {
        isPlugin = await $.fs.exists(`${root}/.claude-plugin`)
      } catch {
        return `the skills folder ${root} could not be read, and a plugin there may register a PreToolUse hook`
      }
      if (!isPlugin) continue
      const why = await filesMayMatch($, `${n}@skills-dir`, root, tools, heardRoots.has(root))
      if (why !== undefined) return why
    }
  }
  // Source 8: claude.ai-synced plugins, `<config>/plugins/synced/<org>_<account>/<plugin>`, each read as
  // source 4; a bucket's `.marketplaces.json` row that names `hooks` cards (it may inline them, as a
  // marketplace entry does).
  const synced = await listDir($, `${config}/plugins/synced`)
  if (synced.error === true) return 'the folder of claude.ai-synced plugins could not be listed, and one may register a PreToolUse hook'
  for (const bucket of (synced.names ?? []).filter((n) => !n.startsWith('.'))) {
    const at = `${config}/plugins/synced/${bucket}`
    const cat = await readJson($, `${at}/.marketplaces.json`)
    if (cat.error !== undefined) return `the claude.ai-synced catalog in ${bucket} could not be read, and it may inline hooks`
    if (cat.value !== undefined && JSON.stringify(cat.value).includes('"hooks"')) return `the claude.ai-synced catalog in ${bucket} names hooks the mod does not read`
    const why = await pluginDirsMayMatch($, at, '@synced', tools, heardRoots)
    if (why !== undefined) return why
  }
  // Source 9: the session's dev-mods folder, `<config>/dev-mods/<plugin>`, each read as source 4.
  const devWhy = await pluginDirsMayMatch($, `${config}/dev-mods`, '@inline', tools, heardRoots)
  if (devWhy !== undefined) return devWhy
  // Sources 10 and 11: folders and plugins added at launch or since.
  const added = obj(obj(merged)?.permissions)?.additionalDirectories
  if (Array.isArray(added) ? added.length > 0 : added !== undefined && added !== null) return "the settings add working folders, and an added folder's settings may enable a plugin"
  if (isDirectoryAdded) return "a folder was added to this session, and its settings may enable a plugin"
  let ownRoot: string | undefined
  try {
    ownRoot = $.plugin.root
  } catch {
    ownRoot = undefined
  }
  return launchFlagsMayAddPlugins($, ownRoot)
}
