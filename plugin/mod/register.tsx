// Subagent Roster mod: the version gate, the broker's `ensure`, a status pane, and (M2b) the
// Roster agent type, registered only while the gate's `coreSwap` is on (`roster.ts`).
//
// Capability state (decision 0003 §3; M2c Task 2; `capability.ts`, `registry.ts`): the toast
// names every capability that is not `measured` or `checked` after the gate's own words; the status
// line is drawn only when something needs the person (`needsLine`; design round 2, P1), and not at
// all while all is well; each state change raises one toast and redraws the status line; `/roster` opens the pane (`pane.tsx`, pane plan
// Task P3) and answers one line, the mode, the accounts ready when the pane has read them, and how
// many capabilities are off (the gate, the matrix and the broker are under the pane's Details), and
// that the pane is not shown when `$.ui.open` answers that it is not placed (Y1);
// `/roster doctor` answers the registry checked against this process's Claude Code version and the
// count of unfinished sign-in folders. Both answers are for the person alone (`isTextDisplayOnly`)
// and hold no key, name, folder or identity. Desktop does not list `/roster` (0001 Deferred), so there the status line and the
// toasts carry it.
//
// Drawing waits for a surface (decision 0001 §6). On the Desktop app `session.start` arrives
// with no surface and `session.attach` follows, so the status line and toast are raised only
// once `$.session.surfaces()` names one or a client attaches. Render hooks draw only when a
// surface asks.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, HookFor, Register } from 'claude-code'

import type { RosterGate } from '../types/index.d.ts'
import { evaluate, isEnabled, readVersionReply, toastLine } from './gate'
import { capabilityMatrix, doctorLines, fullStatusLine, needsLine, noteCodexReport, noteVersionCheck, refreshCodex, toastSurfaces, toastText } from './capability'
import { lastHealthCodex } from './ensure'
import { rowLinesOf, waitLineOf } from './accountline'
import { agents, eventLog, voidNobodyReadings } from './agent'
import { firstLine, railBody, rowBody } from './agentrow'
import { shownEffort, shownModel, tokenCount } from './facts'
import { registerAgentLine } from './agentline'
import { noBackticks, stripUnsafe } from './safe'
import { noteDrawn, withoutMark } from './succession'
import { toolLines, toolRowsOf, viewNow, type ToolLine } from './toolrows'
import { writeLine } from './eventlog'
import { beginStart, runEnsure, setCoreSwap } from './link'
import { isPaneShown, markPaneOpened, PANE, registerPane, rosterLine } from './pane'
import { readAccounts } from './paneclient'
import { checkOrphaned } from './pair'
import { PASS_SIGNAL_VERSIONS } from './relay'
import { noteLoaded } from './loaded'
import { CLAUDE_CARRIER_NAME, registerRoster, registerRosterTypes, startRoster } from './roster'
import { readHoldAtStart } from './settings'
import { noteSessionStart } from './session'
import { clearRelease2 } from './release2'
import { isM2cProbeOn, probeFirst, probeSessionStart } from './m2cprobe'
import { isProbeOn, logRender, REMOTE_SURFACES, REMOTE_TOOL } from './render'
import { isRelease, releaseOptions } from './options'
import { isRosterWorker, resetWorkerMark, workerMark } from './worker'


// The carrier's rows (Task 5f.4, report F5a; row 119). Each carrier call is an ordinary MCP tool
// row in the agent view, and a Codex turn makes many, so its ToolUse and ToolResult rows are drawn
// compact: one dim line while a call runs, nothing once it is done. A row the view draws in full
// (ctrl+o, `--verbose`), an errored row and an interrupted call are passed on to core's own row.
// `approve` and every other tool are never hooked (the matchers name the carrier alone).
//
// `isExpanded` absent (the surface does not say) is read as not expanded: the row is drawn
// compact. The live gate measures whether Desktop 2.1.317 sets it.
//
// That is the terminal's drawing (Task 5h.D, report 5h.5; row 129). On a remote surface
// (`desktop`, `vscode`, `mobile`) the carrier's ToolUse row is passed on as `tool: 'Codex'` with
// every other prop as asked, and its ToolResult row is not hooked (the matcher names the
// terminal). The `renderProbe` option logs what each surface asks (`render.ts`).
//
// A `subagent-roster:claude` carrier row also draws what that call read of a move or a skip
// (claude-pool step 2, Task 5; `accountline.ts`): each line dim, before `Working…` while the call
// runs, in place of the empty Box once it is done. The row is found by its `tool_use_id`, else by
// its `requestId`; with no line it draws as before. An expanded, errored or interrupted row still
// goes to core's row, and off the terminal no row is hooked: there only the toast shows. The Codex
// carrier's rows draw no such line.
//
// Step 4, T6, F2-c: on the terminal the Codex carrier's row draws the tools its call read as native
// rows (`toolrows.ts`), also expanded (ctrl+o, in full) and interrupted (the last open one marked),
// and its result block stays empty when expanded; a row with none is drawn as before.
//
// While a pooled agent waits for a reset (claude-pool step 2, Task 7), the row of its latest wait
// step also draws the wait line (`waitLineOf`), dim, after the notices: `Paused · continues after the
// usage limit resets at 5pm`. Each new wait step moves the line to its own call, so only one row in
// the view says it waits; the last wait row keeps it once finished. No text a model reads holds it.
// A Codex agent's wait (the Codex pool, part C) draws it on its Codex carrier's row the same way
// (step 4, T6, W-c).

/** What a running carrier row draws. */
const WORKING_LINE = 'Codex is working…'
/**
 * What a finished carrier ToolUse row draws: nothing (an empty Box), or one dim line. The live
 * gate's fallback, should an empty Box leave a residue, is this one line set to a text; the
 * ToolResult block stays empty either way.
 */
const FINISHED_LINE: string | undefined = undefined
/**
 * What a running `subagent-roster:claude` carrier row draws (decision 0008 §5 (a)). That carrier's
 * rows are the terminal's alone: off the terminal neither is hooked, and no row is rewritten.
 */
const CLAUDE_WORKING_LINE = 'Working…'

/** The components a compact carrier row draws with. */
type RowUi = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Text'>

/**
 * The terminal's compact carrier row: one dim `working` line while the call runs, else the finished
 * drawing. With `notices` (a Claude carrier call that read a move or a skip: claude-pool step 2, Task
 * 5), each is one dim line first; a finished row then draws them in place of its empty Box. With
 * none, the row draws as it always did.
 */
function compactRow(ui: RowUi, isRunning: boolean, working: string, notices: readonly string[] = [], tools: readonly ToolLine[] = []) {
  const { Box, Text } = ui
  if (notices.length > 0 || tools.length > 0) {
    return (
      <Box flexDirection="column">
        {notices.map((line, i) => (
          <Text key={`notice-${i}`} dimColor>
            {line}
          </Text>
        ))}
        {tools.map((l, i) => (
          <Text key={`tool-${i}`} dimColor={l.dim}>
            {l.text}
          </Text>
        ))}
        {isRunning ? <Text dimColor>{working}</Text> : null}
      </Box>
    )
  }
  if (isRunning) return <Text dimColor>{working}</Text>
  return FINISHED_LINE === undefined ? <Box /> : <Text dimColor>{FINISHED_LINE}</Text>
}

// State references are literals: the engine's scan reads them from the source, in the file that
// reads them.
const gate = atom({ plugin: 'subagent-roster', key: 'gate' } as const, null)
// Whether this session has raised a newer build's toast (decision 0007 §1). Cleared at `session.start`.
const warned = atom({ plugin: 'subagent-roster', key: 'warned' } as const, false)
/** How long the gate's toast (a capability off, or on but not yet tested) stays, in milliseconds. */
const TOAST_MS = 10_000

/**
 * Reads the engine version and stores the gate's verdicts. Unreadable means every capability off.
 * The same reply is `session-version`'s run-time check (`readVersionReply`, one read of `version` for both; V2 Task 6, fix rounds 1 and 2),
 * kept for `/roster doctor`.
 */
async function readGate($: EngineInterface) {
  const { check, version } = await readVersionReply(() => $.session.version())
  noteVersionCheck(check)
  const g = evaluate(version)
  await update($, gate, () => g)
  return g
}

/**
 * The toast to raise now, if any. A capability off raises its toast on every announce. A newer
 * build's line (decision 0007 §1) is raised once per session, so a second attach does not repeat
 * it.
 * The toast keeps the words the status line said before design round 2 (`fullStatusLine`).
 */
async function toastNow($: EngineInterface, g: RosterGate): Promise<string | undefined> {
  if (toastLine(g) === undefined) return undefined
  const toast = fullStatusLine(g)
  if (g.verdicts.some((v) => !v.isEnabled)) return toast
  if (await read($, warned)) return undefined
  await update($, warned, () => true)
  return toast
}

/**
 * Shows the gate on the attached surfaces: the status line only when something needs the person
 * (`needsLine`; design round 2, P1: no line while all is well), and a toast when anything is off or
 * the build is newer.
 */
async function announce($: EngineInterface) {
  const g = (await read($, gate)) ?? (await readGate($))
  $.ui.status(needsLine(g))
  const toast = await toastNow($, g)
  // Track D, Task K6, site S5: the toast alone drops the prefix on Desktop alone.
  if (toast !== undefined) $.ui.toast(toastText(toast, await toastSurfaces($)), { timeoutMs: TOAST_MS })
}

/**
 * The "Try a version" field the pane's `Details` draws (`pane.tsx`): a version typed here is checked
 * against the gate, never run. Kept here, beside the gate it feeds; `onSubmit` writes the pane's
 * `trial` value.
 */
export function tryVersionField(Input: ReturnType<EngineInterface['ui']['resolve']>['Input'], onSubmit: (value: string) => unknown) {
  return (
    <Input
      key="try"
      label="Try a version"
      placeholder="2.1.317"
      submitLabel="check"
      onSubmit={onSubmit}
    />
  )
}

/** `/roster doctor`'s count of unfinished sign-in folders: a number, never a folder (Control's call 13). */
async function unfinishedLine($: EngineInterface, options: Parameters<Register>[1]): Promise<string> {
  const r = await readAccounts($, options.brokerPath).catch(() => undefined)
  if (r === undefined || !r.ok) return 'The count of sign-in folders that did not finish is not known.'
  const n = r.body.unfinished
  return `${n} sign-in ${n === 1 ? 'folder' : 'folders'} that did not finish ${n === 1 ? 'is' : 'are'} kept in Roster's store.`
}

/** `session.start` inside a Roster worker (A3b; `worker.ts`): the two Roster agent types alone, which the spawn hook refuses. */
const startInWorker: HookFor<'session.start'> = async ($, e, next) => {
  const started = await next(e)
  await registerRosterTypes($)
  return started
}

export const register: Register = (on, given) => {
  // A7 (`options.ts`): first, before any hook is registered or any option read. In a release every
  // reader below, and every registration a probe switch decides, sees `codexModel` and `codexEffort`
  // alone.
  const options = releaseOptions(given, isRelease())
  resetWorkerMark()
  on('session.start', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return startInWorker($, e, next)
    // This start's promise that it finished: set once its own `ensure` is done and `startRoster` has
    // registered the agent types and carrier tools (V2-T2-19), and in its `finally` when it throws
    // (6R-22).
    let finish!: () => void
    const done = new Promise<void>((resolve) => (finish = resolve))
    // This start is in flight from here (issue #126): while no start has set the gate, a call that
    // reaches the spawn hook meanwhile waits at the hook's entry, at most `START_WAIT_MS`, until this
    // start has finished: until `done` settles. Not at `setCoreSwap`. The order of the start's own
    // steps is unchanged.
    const start = beginStart(done)
    try {
      // Where this instance runs: whether the session is interactive (`session.ts`).
      noteSessionStart(e)
      // E2: the sign that this instance is the loaded one (#131; `loaded.ts`).
      noteLoaded($)
      await clearRelease2($)
      // The M2c probe's Task 5 readings (`m2cprobe.ts`): off by default.
      if (isM2cProbeOn(options)) {
        await probeSessionStart($, e)
        await probeFirst($, 'session.start', true)
      }
      await $.command.register({ name: 'roster', description: 'Show the Subagent Roster status pane (`/roster doctor`: the dependency registry on this machine)' })
      const started = await next(e)
      const g = await readGate($)
      setCoreSwap(isEnabled(g, 'coreSwap'), g.version, start)
      // The capability matrix this process starts with, for the maintainer (decision 0003 §3).
      await writeLine($, eventLog, { t: 'capabilities', version: g.version, states: Object.fromEntries(capabilityMatrix(g.version).map((r) => [r.id, r.state])) })
      // On a version whose sandbox-enabled reading was not measured, the settings are read once here,
      // so the hold can begin before the first Roster spawn (the Task 2i review's M1).
      if (isEnabled(g, 'coreSwap')) {
        try {
          const hold = await readHoldAtStart($)
          if (hold !== undefined) await writeLine($, eventLog, { t: 'sandboxHold', site: 'session.start', version: g.version, ...hold })
        } catch {
          // Nothing read: the first Roster spawn's read starts the hold, as before.
        }
      }
      await update($, warned, () => false)
      if ((await $.session.surfaces()).length > 0) {
        noteDrawn()
        await announce($)
      }
      // The broker only serves capabilities the gate allows: with every one off, start nothing.
      if (g.verdicts.some((v) => v.isEnabled)) {
        await runEnsure($, options.brokerPath)
        // Install, C3 (`pair.ts`): an update installed under this instance's own folder, told once.
        await checkOrphaned($)
        // The Codex the broker runs, as its `/health` reports it (M2c Task 3; decision 0003 §3).
        await noteCodexReport($, lastHealthCodex())
      } else {
        // D1 fix rounds 1 and 2 (D2-1, the lane's ruling; D2-14): on a gate that enables nothing (an
        // unreadable version) no Roster agent runs and no agent type is registered, but a saved native
        // choice still runs built-in agents natively. The spawn hook reads that choice from the
        // broker's store (`GET /settings`), so the broker is linked for that read alone. Saved Pool, or
        // a choice not read, is refused. A session whose pair an update broke starts nothing
        // (`runEnsure`).
        await runEnsure($, options.brokerPath)
      }
      try {
        await startRoster($, options)
      } catch {
        // The Codex agent type is then not registered, so nothing can spawn one.
      }
      // The start has finished, its agent types and carrier tools registered: a call that waits for
      // it goes on now (6R-22, V2-T2-19).
      finish()
      return started
    } finally {
      finish()
    }
  })

  // The M2c probe (plan M2c Task 1, `m2cprobe.ts`) is off by default; the Roster hooks call it.
  registerRoster(on, options)

  // The render probe (Task 5h.D): off by default, since it makes a surface ask the mod about every
  // tool row. Registered first, so it is outermost and logs each request as the surface asked it.
  const isProbe = isProbeOn(options)
  if (isProbe) {
    on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
      if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
      await logRender($, true, 'probe', e, { action: 'next', props: e.props })
      return next(e)
    })
    on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
      if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
      await logRender($, true, 'probe', e, { action: 'next', props: e.props })
      return next(e)
    })
  }

  // The carrier's rows (Task 5f.4): registered whatever the gate says, so a row drawn after the
  // gate turned core swap off is still compact.
  on('ui.render', { component: 'ToolUse', props: { tool: 'mcp__subagent-roster__Codex' } }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.component !== 'ToolUse') return next(e)
    const p = e.props
    if (e.surface !== 'terminal') {
      if (!REMOTE_SURFACES.includes(e.surface)) {
        await logRender($, isProbe, 'carrier', e, { action: 'next', props: p })
        return next(e)
      }
      // A remote surface (Task 5h.D): the row reads "Codex", every other prop as asked.
      const props = { ...p, tool: REMOTE_TOOL }
      await logRender($, isProbe, 'carrier', e, { action: 'rewrite', props })
      return next({ ...e, props })
    }
    // Step 4, T6, F2-c: the tools this call read, as the Claude carrier's row draws them, expanded and interrupted too.
    const rows = toolRowsOf(String(p.tool_use_id))
    if (p.isErrored || ((p.isExpanded === true || p.isInterrupted) && rows.length === 0)) {
      await logRender($, isProbe, 'carrier', e, { action: 'next', props: p })
      return next(e)
    }
    await logRender($, isProbe, 'carrier', e, { action: 'draw', drawn: p.isRunning ? 'working' : 'finished' })
    // The Codex pool, part D: a Codex agent's move line, as a Claude carrier's row draws it.
    const byId = rowLinesOf(String(p.tool_use_id))
    const notices = byId.length > 0 ? byId : rowLinesOf(String(e.requestId))
    // Step 4, T6, W-c: the wait line, found as the Claude carrier's row finds it.
    const waiting = byId.length > 0 ? waitLineOf(String(p.tool_use_id)) : notices.length > 0 ? waitLineOf(String(e.requestId)) : (waitLineOf(String(p.tool_use_id)) ?? waitLineOf(String(e.requestId)))
    const isRunning = p.isRunning === true && !p.isInterrupted
    const tools = rows.length === 0 ? [] : toolLines(rows, isRunning, isRunning ? await viewNow($, 'render') : undefined, { isExpanded: p.isExpanded === true, isInterrupted: p.isInterrupted })
    return compactRow($.ui.resolve(e), isRunning, WORKING_LINE, waiting === undefined ? notices : [...notices, waiting], tools)
  })

  // The `subagent-roster:claude` carrier's rows (decision 0008 §5 (a)): the terminal's alone, drawn
  // as the Codex carrier's are there; off the terminal core draws its own row.
  // Claude-pool step 4, T2, F2c: a row whose call read tools draws them also expanded (ctrl+o, in
  // full) and interrupted (the last open one marked); one with none passes both on, as before.
  on('ui.render', { component: 'ToolUse', surface: 'terminal', props: { tool: 'mcp__subagent-roster__Claude' } }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.component !== 'ToolUse') return next(e)
    const p = e.props
    const rows = toolRowsOf(String(p.tool_use_id))
    if (p.isErrored || ((p.isExpanded === true || p.isInterrupted) && rows.length === 0)) {
      await logRender($, isProbe, 'carrier', e, { action: 'next', props: p })
      return next(e)
    }
    await logRender($, isProbe, 'carrier', e, { action: 'draw', drawn: p.isRunning ? 'working' : 'finished' })
    // A move or a skip this call read (claude-pool step 2, Task 5): found by the row's `tool_use_id`,
    // else by its `requestId`; with neither, the row draws as before.
    const byId = rowLinesOf(String(p.tool_use_id))
    const notices = byId.length > 0 ? byId : rowLinesOf(String(e.requestId))
    // The wait line (claude-pool step 2, Task 7): by the id that found the notices, else by
    // `tool_use_id`, then `requestId`.
    const waiting = byId.length > 0 ? waitLineOf(String(p.tool_use_id)) : notices.length > 0 ? waitLineOf(String(e.requestId)) : (waitLineOf(String(p.tool_use_id)) ?? waitLineOf(String(e.requestId)))
    // Claude-pool step 4, T2, F2a: the tools this call read, as native rows (`toolrows.ts`).
    const isRunning = p.isRunning === true && !p.isInterrupted
    const tools = rows.length === 0 ? [] : toolLines(rows, isRunning, isRunning ? await viewNow($, 'render') : undefined, { isExpanded: p.isExpanded === true, isInterrupted: p.isInterrupted })
    return compactRow($.ui.resolve(e), isRunning, CLAUDE_WORKING_LINE, waiting === undefined ? notices : [...notices, waiting], tools)
  })

  on('ui.render', { component: 'ToolResult', surface: 'terminal', props: { tool: 'mcp__subagent-roster__Claude' } }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.component !== 'ToolResult') return next(e)
    const p = e.props
    if (p.isErrored || (p.isExpanded === true && toolRowsOf(String(p.tool_use_id)).length === 0)) {
      await logRender($, isProbe, 'carrier', e, { action: 'next', props: p })
      return next(e)
    }
    const { Box } = $.ui.resolve(e)
    await logRender($, isProbe, 'carrier', e, { action: 'draw', drawn: 'finished' })
    return <Box />
  })

  // The terminal's alone: off the terminal the result block is not hooked (Task 5h.D).
  on('ui.render', { component: 'ToolResult', surface: 'terminal', props: { tool: 'mcp__subagent-roster__Codex' } }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.component !== 'ToolResult') return next(e)
    const p = e.props
    if (p.isErrored || (p.isExpanded === true && toolRowsOf(String(p.tool_use_id)).length === 0)) {
      await logRender($, isProbe, 'carrier', e, { action: 'next', props: p })
      return next(e)
    }
    // The result block under a finished row: nothing, also with the one-line fallback, which the
    // ToolUse row draws.
    const { Box } = $.ui.resolve(e)
    await logRender($, isProbe, 'carrier', e, { action: 'draw', drawn: 'finished' })
    return <Box />
  })

  on('session.attach', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    // A person may be here now: a carrier check's "nobody to ask" reading from before it is void
    // (the Task 2h review's R3; `voidNobodyReadings`).
    const voided = voidNobodyReadings()
    if (voided > 0) await writeLine($, eventLog, { t: 'attachVoids', readings: voided })
    const attached = await next(e)
    await announce($)
    return attached
  })

  // `/roster` opens the pane; it and `/roster doctor` answer for the person alone (`isTextDisplayOnly`),
  // with no key, name, folder or identity (pane plan, Task P3; decision 0009, "The pane"). No command
  // argument reaches a broker call: `doctor` is matched and dropped, and the one read takes none.
  on('command.run', { command: 'roster' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    const g = await read($, gate)
    // `/roster doctor`: the registry checked against this process's version (decision 0003 §3), and the
    // count of sign-in folders that did not finish, a count only (Control's call 13).
    if (e.args.trim() === 'doctor') {
      const unfinished = await unfinishedLine($, options)
      // After that read: it starts a broker that ended idle again.
      await refreshCodex($)
      const lines = doctorLines(g?.version, PASS_SIGNAL_VERSIONS)
      return { text: [...lines.slice(0, 1), unfinished, ...lines.slice(1)].join('\n'), isTextDisplayOnly: true }
    }
    markPaneOpened()
    const opened: unknown = await $.ui.open({ id: PANE, title: 'Subagent Roster' })
    // One line (the UI round, design section 4): the mode and the accounts ready, each when this mod
    // instance already read it, how many capabilities are off, and that the pane is not shown where the
    // answer above says so (Y1). The gate's lines, the capability list
    // and the broker's state are in the pane's Overview, under Details. No broker call here.
    return { text: rosterLine(g, options, isPaneShown(opened)), isTextDisplayOnly: true }
  })


  // The agent row (`agentrow.ts`): a rewritten agent's row draws its kind and progress summary, time
  // and tokens in mode 2 (step 4, T1, part B). A Codex agent's row (step 4, T6, B-c) draws `Codex` in
  // the kind's place and its waiting steers, in either mode. Any other Claude agent's row draws
  // `Claude` there, in either mode (owner item 259). An agent the model named is decided by the row's
  // own `name`, not the mod's record, so the order of a spawn's reply and its first step cannot change
  // it (fix round 2). A name equal to the agentId is the engine's own for a background agent spawned
  // with none (measurement row 99).
  // Pane P5: the row draws the agent's creation mode, never the current one: an agent the pool mode
  // rewrote keeps its kind on its record (`kind`), and only such an agent has one.
  // Track D, Task K3: on `desktop` the body is `railBody`'s, `<kind>  <label>`, and a named agent's
  // rail row is passed on (decision 0010, section 3.2, limit 17; A4 keeps it); elsewhere `rowBody`'s.
  // Plan A4, Task 5: on the terminal a named Roster agent's row is the mod's, its name (first line,
  // made safe, trimmed; the kind word when that is empty) in the kind's place. The right part reads
  // the record (`facts.ts`): the model the engine named, the effort, the count. Not `e.props.tokenCount`.
  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.component !== 'AgentRow') return next(e)
    const a = agents.get(e.props.id)
    if (a === undefined) return next(e)
    const isNamed = e.props.name !== undefined && e.props.name !== e.props.id
    const isCodex = a.engine !== 'claude'
    const word = isCodex ? 'Codex' : a.kind !== undefined ? a.kind : CLAUDE_CARRIER_NAME
    // E2: the mark on a Codex task's description is the mod's own, never drawn.
    const label = withoutMark(e.props.label)
    // Track D, Task K3: on `desktop` the rail's row is `<kind>  <label>` only, with no clock read.
    if (e.surface === 'desktop') return isNamed ? next(e) : next({ ...e, props: { ...e.props, body: railBody(word, label, isCodex) } })
    // A clock that refuses (claude-pool step 4, T2): logged once, and the row passed on.
    const now = await viewNow($, 'render')
    if (now === undefined) return next(e)
    const name = isNamed ? noBackticks(stripUnsafe(firstLine(e.props.name) ?? '')).trim() : ''
    // The Codex label is text Codex controls: both helpers (clause 9; `rowBody` applies `stripUnsafe`).
    const info = isCodex ? { ...e.props, label: noBackticks(label) } : e.props
    const body = rowBody(name === '' ? word : name, info, now, { model: shownModel(a), effort: shownEffort(a), tokens: tokenCount(a), queued: a.queued?.length ?? 0 })
    return next({ ...e, props: { ...e.props, body } })
  }).catch(($, e, next) => next(e))

  // The pane (pane plan, Task P3): its four sections, read only (`pane.tsx`).
  registerPane(on, options)
  registerAgentLine(on, agents, options) // the line under the Agent row on Desktop (desktop plan, Task K1)
}
