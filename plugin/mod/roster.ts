// The Roster agent type: a Claude Code subagent answered by a Codex agent through the broker
// (decision 0002 §5, §13; plan M2b Task 1).
//
// - Registration. `subagent-roster:codex` is registered with `$.agent.register` only while the
//   gate's `coreSwap` is on, read at `session.start`. Its AgentSpec allows only the mod's own
//   tools, on a cheap model, so a step the mod does not answer cannot act. `agent.offer` answers
//   not offered while the gate is off, and its `.catch` too.
// - Steps. Every step of a Roster agent is answered by the `turn.step` hook (core swap). Step 0
//   creates the Codex agent (`POST /agents`) or starts its next turn (`POST /agents/{id}/turns`);
//   each later step emits the transcript lines gathered so far and calls the carrier tool, whose
//   `tool.call` long-polls the agent's events (at most 20 s a call, across pages that bring nothing
//   for a step: Task 5f.4), until the Codex turn ends. The last step gives Codex's final answer and
//   the turn's usage on its stop chunk. A Claude agent's carrier steps carry its latest request's
//   usage, clamped, and its final the last request's input with the turn's outputs (step 4, T3); a
//   Codex agent's carrier steps carry its latest request, clamped, and a stop's final its last
//   request (step 4, T6, U-c; `usage.ts`).
// - Commands still running (Task 5h.C, row 130; decision 0002 §13). Claude Code tells the main loop
//   a finished agent has no live background children; it does not track the broker's processes.
//   So while the agent is not known to have ended, the final answer (a turn's answer, a failed or
//   interrupted turn, the carrier-refused final, and the hand-back report) is followed by a
//   paragraph naming the commands its Codex agent still runs, from every turn, read when the final
//   is emitted. A final that is the agent's end (a stop, a kill, a state read) carries none, and
//   neither does any final once the mod has read the end (Task 5h.C2); one that could not learn the
//   end (the broker unavailable, leftovers unknown, a kill whose stop did not complete) or that
//   follows a gap says they may still be running (`FinalEnd`).
// - Hand-back in auto mode (Task 5h.A, `handback.ts`; rows 124, 125; owner decision 15). Step 0
//   reads from the agent's messages whether Claude Code holds the turn to the SubagentHandback
//   contract (`armed`, `off`, or `unknown` when unreadable) and logs it. When armed, the final is
//   the answer, a `SubagentHandback` call carrying it as the report, and a tool_use stop with the
//   usage; a delivered report ends the run, so no request follows the usage. Otherwise the final
//   is the answer and an end_turn stop, as before. A step after the final never polls Codex again
//   and never repeats the usage: it hands the report back once more, with no usage, when the
//   engine bounced an end_turn or the hand-back was not delivered, at most `MAX_HANDBACK_TRIES`
//   finals and hand-backs a turn, and otherwise ends on end_turn with nothing.
// - Failure. A failed turn, a failed create, a carrier error and a thrown or overrun step all end
//   with a final answer starting `Codex turn failed:`, or a Claude agent's `Turn failed:` (handed
//   back when armed). The step's registration `.catch` is constant and makes no `$` call; for a
//   Roster agent it never calls `next(e)`, so a failure never falls through to the stand-in model.
//   A Claude agent's turn its account refused at a usage limit is not emitted at once (claude-pool
//   step 2, Task 4): its carrier call asks the broker to continue it (`continueAfterLimit`), at most
//   `MAX_CONTINUES` continues that start a worker turn per Claude turn (an unconditional guard; the
//   broker's record of the turn's refusals bounds the moves between resets, dogfood E4), and follows the new turn,
//   whose answer is the final; every other ending emits the refused text. When every folder is out
//   (`wait`), the agent waits in the same Claude turn, with its worker parked, as a native Workflow
//   agent waits at its limit (Task 7): only under native's conditions (`waitRefusal`), at most
//   `MAX_WAITS` times per Claude turn, in carrier calls of up to `WAIT_CALL_S` each, and then asks the
//   broker again. No text of the route or of the wait reaches a model.
// - Broker restart. A dropped connection or a 401 runs `ensure` again; then each carrier step
//   waits at most about 8 s and reads `GET /agents/{id}`, for at least 150 s in all, until the
//   reconciler records the agent's end.
//
// - Approvals (Task 2, `relay.ts`). A Codex approval request the carrier read becomes a step that
//   calls the mod tool `approve`, bound to that request; its hooks put it to the person.
// - Steer, held messages and interrupt (Task 3, `steer.ts`). The main loop's SendMessage to a
//   Roster agent steers its active Codex turn, or is held for its next turn, or goes on to Claude
//   Code's native resume. A person's abort interrupts the Codex turn from `turn.complete`, after
//   the deny answers an aborted `approve` call could not send (Task 5h.B, row 128); an abort Claude
//   Code reports `killed` also stops the Codex agent, detached, and a resume then answers that it
//   ended (owner decision 15). Before its create is sent, the kill keeps the create from being sent
//   (`isKilled`). A kill stop that did not complete is tried again by the next resume or a TaskStop.
//   The carrier stops polling on `next.signal` but never interrupts by itself.
// - Mode, sandbox and governance (Task 4, `settings.ts`). The spawn guard reads every settings
//   source at each spawn and resume: the policy source's deny or ask rules, or hooks, refuse the
//   spawn; otherwise the turn sends the parent's mode (`default` for `bypassPermissions` under
//   `disableBypassPermissionsMode`), Claude's sandbox with its network allowlist, the merged deny
//   rules and, on a create with an allowlist, the developer instructions. A refused
//   turn never stops the agent and never makes a new one. An agent that ran at full access and gets a
//   sandbox keeps its thread: the broker reloads it, and the turn's answer says so (`reloaded`), and
//   what became of its sub-agents (`subAgents`). A resume whose allowlist changed says the turn ran
//   with the network off, quoting the profile `turn/ended` names. A continue at a usage limit has no
//   spawn, so the mod asks the session's mode and reads the settings itself right before it
//   (`continueReading`), and the turn goes on with those.
// - Stop, heartbeat and session end (Task 4, `stop.ts`, `session.ts`). TaskStop of a Roster agent
//   lets Claude Code stop its own task first, then stops it through the broker, waits a bounded
//   time for its end and appends the outcome (Task 5f.3); a heartbeat keeps the session's lease
//   while agents live; `session.end` ends the session's agents, at `/clear`, a plugin reload and a
//   continuation too (V2, Task 1).
// - An agent this process has no record of (Task 5f.3; decision 0002 §13, §12). A resume of an
//   agentId the mod never saw (a continuation's new process, row 111; `/exit`, row 113; a reload,
//   row 118) is recorded `isForeign` and its turn ends `Codex turn failed:` saying another process
//   started it, with no broker call: the session nonce lives in memory only, so there is no
//   adoption. A later step of an unrecorded agent is looked up with `$.agent.list()`: a Roster
//   agent's step ends `Codex turn failed:`, or `Turn failed:` for one listed with the Claude type
//   (the mod was reloaded mid-turn; handed back when armed) and is never handed to the stand-in
//   model, a lookup that throws fails closed, and any other agent goes on.
//
// The per-agent record (`agents`, in `agent.ts`) keeps what Tasks 2-4 need: the spawn `name`, the
// cwd, the mode sent with the latest turn, the first turn's model, effort and allowlist,
// whether the final stop was emitted, the events cursor and the approvals waiting for a step; and
// the current turn's hand-back state, report and last stop (Task 5h.A).

import type { AgentSpawnInput, EngineInterface, On, TurnStepChunk, TurnStepInput, TurnStepResult, TurnUsage } from 'claude-code'

import { noteDirectoryAdded, notePluginRegister, pluginHookMayMatch } from './pluginhooks'
import { dropPending, isM2cProbeOn, probeApproveCall, probeApproveCheck, probeFirst, probeSessionEnd, probeSpawn, probeSpawnStart, probeStep0, probeTurnComplete, probeTurnStart, probePluginRegister, registerClassicObservers, resetM2cProbe, writeProbeMark } from './m2cprobe'
import { absorb, agents, approverOf, beginCreation, eventLog, isPooledClaude, logAgentRecords, logCall, logCheck, markStopInFlight, oneLine, resetStaleStop, resolveAgent, settle, taskStopStops, wordsOf, type FinalEnd, type PendingTurn, type RosterAgent, type WorkflowRef } from './agent'
import { call, callAgent, currentGeneration, describe, isUnsent, originOf, sessionOf, type BrokerLink, type Origin, type Reply } from './broker'
import { MAX_WAIT_SECS, SHAPES, type AgentContinued, type ClaudeAgentKnown, type AgentCreated, type AgentEvent, type CodexModelsView, type AgentEventsPage, type AgentParked, type AgentState, type AutoRules, type ContinueAgent, type CreateAgent, type ModeSet, type ModelEntry, type ModelList, type StartTurn, type TurnEnded, type TurnStarted, type Usage } from './contract.gen'
import { beginSessionEnd, endSession, hasSessionEnded, isInteractiveSession, moveHeartbeatOffCut, noteSessionEndBegun, sawSessionStart, sessionEndCount, sessionStartCwd, startHeartbeat } from './session'
import { askLine, escapeMode, noteSandboxHold, policyRefusal, preToolUseHookMayMatch, probeDecision, readLayers, settingsCanary, settingsRecord, turnSettings, webFetchPresence, type DenyWriteRoots, type Layers, type ProbeRecord, type TurnSettings } from './settings'
import { localOffset, noteAccountsOf, noteBlocksOf, noteFoldedOf, noteRow, noteSystemAccount, noteSystemMarks, noteWaitOf, resetWords, takePendingRows, waitLine } from './accountline'
import { noteTools, redrawTools, toolsEnd, viewNow, viewTurn } from './toolrows'
import { announceCoreSwapFailed, canAct, CHANGE_TOAST_MS, markChecked, markFailed, noteCodexOf, noteCoreSwapCheck, noteParity, tellDegraded, toastSurfaces, toastText, type CoreSwapCheck } from './capability'
import { awaitEnd, parkAgent, recordNoRecord, recordStateEnd, serveTaskStop, STOP_POLLS, stopAgent, stopCaught, type StopOutcome } from './stop'
import { mismatch } from './ensure'
import { bufferLine, configureLog, openInstance, readInstanceHeader, writeLine } from './eventlog'
import {
  CLAUDE_HANDBACK_FALLBACK,
  HANDBACK_FALLBACK,
  HANDBACK_TOOL,
  hasEnforce,
  isDelivered,
  MAX_HANDBACK_TRIES,
  readMessages,
  stateOf,
  type HandbackSource,
  type HandbackState,
} from './handback'
import { awaitStartInFlight, coreSwapFailed, currentEngineVersion, currentLink, failCoreSwap, isCoreSwapOn, isGateKnown, isUnreached, mustWaitAtEntry, openFirstWindow, reEnsure, reEnsureTold, retryUnreached, retryUnreachedTold, START_WAIT_MS, type Retried } from './link'

export { isUnreached, retryUnreached } from './link'
import { isPin } from './gate'
import { checkOrphaned, checkPairFiles, sessionBlock } from './pair'
import { claimClaude, hasRefusedPooled, knownClaude, markPooled, markPooledOnce, NO_BROKER_RESUME, parkPooledOnce, readPooledMark, RERUN_DENY, RERUN_REFUSED, type PooledMark } from './pooled'
import { chooseModel, configuredModel, floorEntries, needsRefresh, type ModelListRead } from './models'
import { BOTH_LINES_ORDER, CLAUDE_EFFORTS, CODEX_UNSURE, describeLine, DESCRIBE_LINE, EFFORT_DENY, EFFORT_FIELD_DENY, EFFORT_FIXED, effortLine, hasCodexField, MODEL_FIELD_DENY, moveCodexName, NAME_DENY, OUTCOME_UNKNOWN, readFirstLines, TWO_EFFORTS_DENY, UNCHECKED_DENY, unlistedFixed, unlistedLine } from './codexname'
import { askMode, type ModeReading } from './modequery'
import { isForkSpawn, isMainFork, isPoolMode, kindName, poolCaught, poolCodexResumeRefusal, poolTake, type SpawnClass } from './poolmode'
import {
  answerCaught,
  awaitForkReply,
  claimNext,
  clearCarrier,
  decideFork,
  dropForkSpawn,
  dropStep,
  endForkCall,
  endForkTurn,
  endNext,
  forkEnds,
  isForkAgent,
  isForkCall,
  isForkServed,
  isLastStep,
  isNativeFork,
  isRepliedFork,
  isStepOpen,
  joinStep,
  keepNative,
  lastForkTurn,
  noteForkSpawn,
  noteNativeFork,
  outstandingForks,
  publishStep,
  readParentTranscript,
  refusedForkIds,
  reserveStep,
  takeCheck,
  wakePlaceWaits,
  FORK_CREATE_WAIT_MS,
  FORK_DENY,
  FORK_NOT_PROVED,
  FORK_STEP_ENDED,
  FORK_STEPS_END,
  FORK_TIMED_OUT,
  forkEffort,
  forkPrompt,
  isForkOpen,
  type ForkCreate,
  type ForkAnswer,
  type ForkSpawn,
  type ForkStart,
  type StepSlot,
} from './fork'
import { tellNative, type NativeReason } from './nativenotice'
import { AUTO_RULES_DENY, AUTO_RULES_LONG_DENY, AUTO_RULES_LONG_STOPPED, AUTO_RULES_SOURCES, AUTO_RULES_STOPPED, joinAutoRules } from './autorules'
import { currentSettings, noteKind, noteWorkerConditions, readForSpawn, refreshSettings, startWorkerCheck, type SpawnRead } from './rostersettings'
import { ranOnLine, rowEnds, rowRuns } from './agentrow'
import { registerReport, replyReason } from './report'
import { stripUnsafe } from './safe'
import { endAs, lineStarts, lineWakes, spawnClock } from './agentline'
import {
  answerApproval,
  denyUnattended,
  movedAsk,
  answerRequests,
  APPROVE,
  APPROVE_NAME,
  APPROVE_SCHEMA,
  approveInput,
  bindApproval,
  bindings,
  canonical,
  checkApprove,
  checkCaught,
  CHECK_FAILED,
  describeBinding,
  denyFromStep,
  describeReq,
  dropBindingOf,
  flushAnswers,
  hasUnsentAnswers,
  NOBODY_TO_ASK,
  ownDenial,
  serveApprove,
  serveCaught,
  SWITCH_MESSAGE,
  switchLine,
  unbindAgent,
} from './relay'
import { AGENT_PROMPT, APPROVE_DESCRIPTION, carrierText, logApproveStep, logCarrier, readResponse, runModelStep, shown, stepShapeError, usesModelStep } from './approvestep'
import { ABORTED, awaitCreateHold, onTurnComplete, sendCaught, serveSendMessage, takeHeld, takesHeld, untilAborted } from './steer'
import { beginTurn, changeLines, CLAUDE_WORDS, CODEX_WORDS, describeLeftovers, FAILED_LEAD, finalOfState, foldedCount, ingest, isModeEnded, isStepText, MODE_STOPPED_LINE, newTranscript, notDoneNote, ownThread, releaseHeld, runningNote, takeLines, type Words } from './transcript'
import { findCreated, recordCreated } from './created'
import { moveMarked, RESTORE_ENDED, RESTORE_KNOWN, RESTORE_LATE, restoreHeld, restoreMoved, type MoveOutcome } from './move'
import { isFoundReplaced, noteLoaded, proveLoaded } from './loaded'
import { goneAs, markOf, newMark, noteTranscript, withMark, withoutMark } from './succession'
import { emptyFacts, followQueue, noteFacts, workerSent, workerStarted } from './facts'
import { addUsage, clampUsage, mapUsage, requestOf, type RequestUsage } from './usage'
import { clearRelease2AtEnd } from './release2'
import { isRosterWorker, workerMark, WORKER_REFUSAL } from './worker'

export { agents, eventLog, markBrokerRestarted, markStopInFlight, resolveAgent, type PendingTurn, type RosterAgent } from './agent'
export { APPROVE } from './relay'

export const PLUGIN = 'subagent-roster'
/** The agent type's short name; the type is `subagent-roster:codex`. */
export const AGENT_NAME = 'codex'
export const ROSTER_TYPE = 'subagent-roster:codex'
/**
 * The carrier tool: a long-poll of the agent's events, answered by this mod only. Its registered name
 * is "Codex" (Task 5j.A, owner decision 16), so the surfaces that draw a tool row by its name read
 * "subagent-roster: Codex" (Desktop's pane, row 129) and the model and the person see `Codex`.
 */
export const CARRIER_NAME = 'Codex'
export const CARRIER = 'mcp__subagent-roster__Codex'
/**
 * The carrier's `tool.call` results. A tool registered with `$.tool.register` answers a string or
 * content blocks: core refuses any other result on every call, as a `tool_use_error` in the
 * agent's transcript (row 95). Nothing reads them: the next step reads the agent's own state.
 */
export const CARRIER_RESULT = { followed: 'followed the Codex turn', aborted: 'aborted before polling', failed: 'the Codex tool failed' } as const

/** The stand-in model: a fallthrough step that the mod does not answer costs the least. */
export const STAND_IN_MODEL = 'haiku'
/**
 * The most steps of one Claude turn. It caps a step the mod does not answer, and it must also
 * cover the mod's own steps: one per carrier call (at most 20 s each) and at least 19 while a
 * restarted broker cleans up. 500 steps follow a Codex turn for at least 2.8 hours of polls.
 */
export const MAX_TURNS = 500

/** The Claude type's short name; the type is `subagent-roster:claude` (decision 0008 §5 (a)). */
export const CLAUDE_AGENT_NAME = 'claude'
export const CLAUDE_TYPE = 'subagent-roster:claude'
/** The Claude type's carrier tool: the Codex carrier's long-poll, for an agent whose worker is Claude Code. */
export const CLAUDE_CARRIER_NAME = 'Claude'
export const CLAUDE_CARRIER = 'mcp__subagent-roster__Claude'
/** The Claude carrier's `tool.call` results (as `CARRIER_RESULT`). */
export const CLAUDE_CARRIER_RESULT = { followed: 'followed the turn', aborted: 'aborted before polling', failed: 'the Claude tool failed' } as const
/**
 * The most steps of one Claude-type turn. The spec's busiest rate is 500 steps in 40 min, which is
 * 4.8 s a step. 8 h is 28,800 s, and 28,800 / 4.8 = 6,000.
 */
export const CLAUDE_MAX_TURNS = 6_000
// A served fork runs under Claude Code's own bound of 200 steps, which no field of the mod raises (F1, design
// 8.7). Its steps go on across a move: these three read the step's index, never the worker's.
/** From this step on a served fork's carrier call returns at the turn's end, a stop or `WAIT_CALL_S`. */
export const FORK_LONG_STEP = 100
/** At this step a served fork whose worker still works is ended. */
export const FORK_LAST_STEP = 195
/** The steps that a wait for a reset leaves for the work after it. */
export const FORK_STEP_RESERVE = 20
export const CLAUDE_DESCRIPTION =
  "Runs the task as a Claude Code agent on one of your extra Claude accounts (the Subagent Roster pool) instead of this session's account, with Claude Code's own tools. Starts only from a session in bypassPermissions or auto mode. Use when the person or the plan asks for a pooled agent."
export const CLAUDE_AGENT_PROMPT =
  'You stand in for an agent that the Subagent Roster mod runs on another Claude account through its broker. Every step of yours is answered by the mod. If you are ever asked to answer yourself, do nothing: reply exactly "Turn failed: the Subagent Roster mod did not answer this step." and stop.'

/** Whether a subagent type is one of the mod's own: Codex's or Claude's. */
export function isRosterType(t: unknown): t is typeof ROSTER_TYPE | typeof CLAUDE_TYPE {
  return t === ROSTER_TYPE || t === CLAUDE_TYPE
}

/** A Claude worker's model: the Agent call's, else the definition's, else the parent's. */
export function workerModel(callModel: string | undefined, definitionModel: string | undefined, parentModel: string): string {
  return callModel ?? definitionModel ?? parentModel
}

/**
 * A Claude worker's effort (A4, owner item 592): the Agent call's, else the definition's, sent only
 * when it is a level the worker's `--effort` takes (`CLAUDE_EFFORTS`). A call that names an effort
 * the worker cannot take (a number, `auto`, `unset`) sends none: it does not fall through to the
 * definition's. With neither, none: the worker runs at its own model's default. The session's
 * effort is never a source.
 */
export function workerEffort(callEffort: string | number | undefined, definitionEffort: string | undefined): string | undefined {
  const chosen = callEffort ?? definitionEffort
  return typeof chosen === 'string' && CLAUDE_EFFORTS.includes(chosen) ? chosen : undefined
}

/**
 * The definition's effort the mod can read at the Agent call (A4 Task 4, Step 1, on 2.1.332): none,
 * for every kind. The mod's own `subagent-roster:claude` definition (`$.agent.register` below)
 * holds a number that names no effort (`NO_EFFORT_MARK`), or nothing where Claude Code refused that
 * number. For any other kind, no hook at the Agent call carries its definition: `tool.call`
 * holds the call's own keys, `agent.spawn` has no effort key, and `agent.offer` names the kind only.
 * `AgentInfo.effort` describes an agent already spawned, and may hold the session's level, which is
 * not a source. A rewritten kind's create therefore sends the call's effort only.
 */
const DEFINITION_EFFORT: string | undefined = undefined

// The effort that a Workflow's script names (C1), for both types. The script makes no Agent call, and its
// spawn holds no effort. The agent's first step holds one, also when the script named none: then it is the
// effort of the type's definition. So both types are registered with a number that is no level. A step that
// holds a level holds what the script named, and a step at the number says that it named nothing.
// That is true only of an agent whose own definition had the number. A later start can register the type
// again, so what was known at the agent's spawn decides too (`effortMarkOf`), not what holds at the step alone.

/** The effort of both types' definitions: a number that names no level. It is never sent to the broker. */
const NO_EFFORT_MARK = 31999
/**
 * What the mod knows of a type's registered number. Claude Code can refuse the number, and the type is then
 * registered with none: a fallback. Two starts can overlap, and the mod sees a registration's call and its
 * reply, never the moment between them at which Claude Code takes the definition. So a definition that may
 * have no number is never taken for one that has it. A level that a script named can be lost for that.
 * - `rev`: goes up at each call of a fallback, and again at the reply that says it was taken. Never down.
 * - `open`: the fallbacks under way.
 * - `noMark`: the definition that stands may have no number.
 * There is no wait and no timer: a start that hangs holds up no later one.
 */
type NumberState = { rev: number; open: number; noMark: boolean }
const numberStates = new Map<string, NumberState>()
function numberStateOf(type: string): NumberState {
  let n = numberStates.get(type)
  if (n === undefined) numberStates.set(type, (n = { rev: 0, open: 0, noMark: false }))
  return n
}

/**
 * The mark that a Workflow's spawn takes from its type: the type's `rev`. None while the definition may have
 * no number, or while a fallback is under way, since that one can be taken before the agent's first step.
 */
function effortMarkOf(type: string): number | undefined {
  const n = numberStateOf(type)
  return n.noMark || n.open > 0 ? undefined : n.rev
}

/** For the tests: forgets what is known of each type's number, as a new copy of the mod starts. */
export function resetNoMarkForTests(): void {
  numberStates.clear()
}

type Level = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/**
 * The effort that a Workflow's script named for the agent `a`, read from its first step `e`; undefined
 * when it named none, or when the step cannot say. A plain Agent call's effort is on the call, so its
 * agent's step is never read. Neither is the step of an agent with no mark (`effortMarkOf`), nor of one whose
 * mark is no longer its type's `rev`: a fallback was called or taken since its spawn, so its definition may
 * have no number. While `CLAUDE_CODE_EFFORT_LEVEL` holds a value, Claude Code puts its own level in each
 * step, so what the script named is lost. A variable that cannot be read counts as set. Its value is never
 * logged.
 */
export async function scriptEffort($: { env: Pick<EngineInterface['env'], 'get'> }, e: Pick<TurnStepInput, 'effort'>, a: Pick<RosterAgent, 'workflow' | 'engine' | 'effortMark'>): Promise<Level | undefined> {
  if (a.workflow === undefined || a.effortMark === undefined || a.effortMark !== numberStateOf(a.engine === 'claude' ? CLAUDE_TYPE : ROSTER_TYPE).rev) return undefined
  if (typeof e.effort !== 'string' || !CLAUDE_EFFORTS.includes(e.effort)) return undefined
  try {
    if (await $.env.get('CLAUDE_CODE_EFFORT_LEVEL')) return undefined
  } catch {
    return undefined
  }
  return e.effort
}

/** What T2 adds on Desktop: how to switch to one of the two modes (decision 0010 §3.4; A5a, T2). */
const DESKTOP_SWITCH = ' To use it on Desktop, open the mode list under the prompt box and choose "Auto" or "Bypass permissions". Codex agents run in every mode.'

/** The two parent modes a pooled Claude worker runs in (A5a, D1): the worker's mode is the parent's. */
export const WORKER_MODES: readonly string[] = ['bypassPermissions', 'auto']

/** T6 (A5a, D4): a create in Auto that the account at place `n` of the Claude pool could not start. */
export function NO_AUTO_CREATE(n: number): string {
  return `Subagent Roster: account ${n} of your Claude pool could not start this agent in Auto mode, so it was not started. Switch that account off in /roster, or switch to Bypass permissions.`
}
/** T6 with no readable place of the account (the owner's words of 2026-12-09): no advice to switch an account off. */
export const NO_AUTO_CREATE_UNPLACED = 'Subagent Roster: an account of your Claude pool could not start this agent in Auto mode, so it was not started. Switch to Bypass permissions.'
/** T15 (A5a, D4): a turn start in Auto whose worker, on the account at place `n`, did not show `auto`. */
export function NO_AUTO_TURN(n: number): string {
  return `Subagent Roster: this agent's account (account ${n} of your Claude pool) could not run Auto mode, so the agent was stopped. Start a new agent in Bypass permissions, or switch that account off in /roster.`
}
/** T15 with no readable place of the account (the owner's words of 2026-12-09): no advice to switch an account off. */
export const NO_AUTO_TURN_UNPLACED = "Subagent Roster: this agent's account could not run Auto mode, so the agent was stopped. Start a new agent in Bypass permissions."

/** T12's first sentence (A5a, D9): a Codex create refused `codex-system-limit`, with the reset drawn by `resetWords`. */
export function SYSTEM_LIMIT(time: string): string {
  return `Subagent Roster: your ChatGPT account (System default) is at its usage limit until ${time}, and this agent could run only on that account, so no agent was started.`
}
/** T12's first sentence with no reset time (the owner's words of 2026-12-09). */
export const SYSTEM_LIMIT_UNTIMED = 'Subagent Roster: your ChatGPT account (System default) is at its usage limit, and this agent could run only on that account, so no agent was started.'

/** The latest time a `Date` holds, in milliseconds. */
const MAX_DATE_MS = 8_640_000_000_000_000

/**
 * T12 (A5a, D9) from a `codex-system-limit` refusal's own fields, never from its `safe` or its
 * message: the reset when `untilMs` is a decimal count of milliseconds a `Date` can hold, else the
 * owner's form with no time. A5b (B3, B7): T12 is one sentence. It shows only when there is no
 * Codex pool, so there is no other ChatGPT account to name.
 */
export function systemLimitText(untilMs: string | undefined, nowMs: number, offsetOf: (ms: number) => number = localOffset): string {
  const until = untilMs !== undefined && /^[0-9]{1,16}$/.test(untilMs) ? Number(untilMs) : undefined
  // Fix pass B (T11-1): the time is read shifted by the local offset (`resetWords`), so a reset near
  // the `Date` ceiling that the shift takes past it is no usable time: the form with no time shows.
  const offset = until === undefined || until > MAX_DATE_MS ? undefined : offsetOf(until)
  return until === undefined || offset === undefined || !Number.isFinite(offset) || Math.abs(until + offset * 60_000) > MAX_DATE_MS ? SYSTEM_LIMIT_UNTIMED : SYSTEM_LIMIT(resetWords(until, nowMs, offset))
}

/**
 * A5a, D4: what ends a turn whose StartTurn the broker answered `claude-no-auto`, or undefined for
 * any other answer. The broker ended the worker, whose boot did not show `auto`, before it answered,
 * so the mod records the agent's end here, as a create's refusal does (`isEnded`): no park is asked
 * for after it. The text is T15, by the account's place. Every reader of a turn start's answer that
 * a Claude worker reaches goes through it: `resumeStep`, and `selfTurnWait`'s repost (fix round 1, T5-1).
 */
function noAutoTurn(a: RosterAgent, r: Reply<unknown>): string | undefined {
  if (r.kind !== 'http' || r.code !== 'claude-no-auto') return undefined
  a.isEnded = true
  return r.accountPosition === undefined ? NO_AUTO_TURN_UNPLACED : NO_AUTO_TURN(r.accountPosition)
}

/**
 * Fix round 2 (SF-7): whether a turn start's answer is the broker's 502 `claude-park-unclean`: the
 * worker did not take Auto, and its park for the mode was not clean, so no worker was started and
 * the agent stays parked. Not `claude-no-auto`, which ends the agent (`noAutoTurn`).
 */
function isParkUnclean(r: Reply<unknown>): boolean {
  return r.kind === 'http' && r.code === 'claude-park-unclean'
}

/** Whether `desktop` is among the session's surfaces; false when the read throws or is not a list. */
async function isOnDesktop($: EngineInterface): Promise<boolean> {
  try {
    const surfaces: unknown = await $.session.surfaces()
    return Array.isArray(surfaces) && surfaces.includes('desktop')
  } catch {
    return false
  }
}

/**
 * Why a `subagent-roster:claude` spawn is refused, or undefined (decision 0008 §5 (a); A5a, D1): a
 * Claude worker asks nothing, so it runs only under a parent in one of `WORKER_MODES`, in a mode the
 * settings leave as the parent's, with Claude Code's sandbox off. `isUnchecked`: `failClosedSettings`
 * changed the settings, forcing the sandbox on, so the unchecked text is tested before the sandbox's.
 * `isDesktop`: `desktop` is among the session's surfaces; only T2 then says how to switch (decision
 * 0010 §3.4).
 */
export function claudeRefusal(parentMode: string, s: Pick<TurnSettings, 'mode' | 'sandbox'>, isUnchecked: boolean, kind?: string, isDesktop?: boolean): string | undefined {
  // Mode 2 (step 4): a rewritten kind's text names that kind.
  const an = kind === undefined ? 'a subagent-roster:claude agent' : `a pooled ${kind} agent`
  if (!WORKER_MODES.includes(parentMode)) return `Subagent Roster: ${an} starts only under a parent in bypassPermissions or auto mode, and this one is in ${parentMode} mode.${isDesktop === true ? DESKTOP_SWITCH : ''}`
  if (s.mode !== parentMode) return `Subagent Roster: ${an} runs only in its parent's mode, and Claude Code's settings turn this spawn's ${parentMode} mode into ${s.mode}.`
  if (isUnchecked) return `Subagent Roster: ${an} runs only with Claude Code's sandbox off, and Subagent Roster could not check this spawn's settings on this Claude Code version.`
  if (s.sandbox.enabled) return `Subagent Roster: ${an} runs only with Claude Code's sandbox off, and the sandbox is on for this spawn.`
  return undefined
}

/** The line of a native run for each refusal of `claudeRefusal` (A6, design D2, R11 to R13): its four tests, in its order. */
export function claudeRefusalLine(parentMode: string, s: Pick<TurnSettings, 'mode' | 'sandbox'>, isUnchecked: boolean): 'R11' | 'R12' | 'R13' | undefined {
  if (!WORKER_MODES.includes(parentMode)) return 'R11'
  if (s.mode !== parentMode) return 'R11'
  if (isUnchecked) return 'R12'
  if (s.sandbox.enabled) return 'R13'
  return undefined
}

/** The longest wait of one carrier poll, in seconds (the contract's `MAX_WAIT_SECS`). */
export const POLL_WAIT_S = MAX_WAIT_SECS
/** The longest sleep of one carrier step while a restarted broker cleans up (budget is 10 s). */
export const RESTART_STEP_MS = 8_000
/** How long the mod waits for a restarted broker to record an agent's end, in all. */
export const RESTART_BOUND_MS = 150_000
/** The line written once while a restarted broker cleans up. */
const RESTARTED = 'The broker restarted; waiting for its cleanup.'
/** Block 1, part B: a Claude agent's turn when the broker restarted under it. */
function restartDetached(w: Words): string {
  return `${w.failed} the broker restarted, so this turn ended; the agent was kept, and the next message to it resumes it.`
}
/** How many polls the mod waits for an orphaned turn's end after interrupting it. */
const INTERRUPT_POLLS = 2

/**
 * What a turn sends when no settings were read for it (it cannot happen through `agent.spawn`,
 * which reads them): the narrow side, Claude's sandbox on with no domains (network off), and no
 * Codex command may leave its sandbox. Step 0 hands these to the relay too (`a.turnSettings`), so
 * the prohibition reaches it (the Task 2b review's M2). The two modes that would leave the sandbox
 * with no relayed request, `auto` and `bypassPermissions` (the sandbox is on here), are sent as
 * `default` with their line, as `modeOf` sends them (the Task 2b re-review's RR5).
 */
export function unreadSettings(mode: string): TurnSettings {
  const escape = { why: 'Subagent Roster read no Claude Code settings for this turn, so on the strict side no command may leave its sandbox', tag: 'settings unread' }
  const sent = escapeMode(mode, escape)
  return {
    mode: sent.mode,
    sandbox: { enabled: true, allowedDomains: [] },
    denyRules: [],
    lines: sent.line === undefined ? [] : [sent.line],
    governance: [],
    escape,
    // No settings read: the strict side, Codex asks before each command (owner decision 41).
    ask: { ask: true, why: 'no Claude Code settings were read for this turn' },
  }
}

/**
 * The ask line (owner decision 41; `settings.ts` `askLine`): a new agent's first turn gets it when its
 * commands ask, and a later turn whenever that changes. Recorded on the agent (`askState`).
 */
function noteAsk(a: RosterAgent, s: TurnSettings, lines: string[]): void {
  const ask = s.ask ?? { ask: true, why: 'no reading was made for this turn' }
  const off = ask.ask && ask.sandboxOff === true
  const same = a.askState === ask.ask && (a.askSandboxOff ?? false) === off
  a.askSandboxOff = off
  if (same || (a.askState === undefined && !ask.ask)) {
    a.askState = ask.ask
    return
  }
  a.askState = ask.ask
  lines.push(askLine(ask))
}

/** A new create key (M2c Task 7e, A1): 32 lowercase hex characters, from the runtime's random source. */
export function newCreateKey(): string {
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

/** `HOME`, for a `~/` entry of Claude's denyWrite (M2c Task 7e, C1); undefined when unset or unreadable. */
async function readHome($: EngineInterface): Promise<string | undefined> {
  try {
    return await $.env.get('HOME')
  } catch {
    return undefined
  }
}

/**
 * The roots a relative denyWrite entry resolves against (M2c Task 7h, A4; `settings.ts`
 * `DenyWriteRoots`): the project roots (the session's start directory and its directory now, both
 * when they differ) and the user settings' root (`~/.claude`, and `CLAUDE_CONFIG_DIR` when set).
 */
async function denyWriteRoots($: EngineInterface, home: string | undefined, agentCwd?: string): Promise<DenyWriteRoots> {
  let now: string | undefined
  try {
    now = await $.session.cwd()
  } catch {
    now = undefined
  }
  let configDir: string | undefined
  try {
    configDir = await $.env.get('CLAUDE_CONFIG_DIR')
  } catch {
    configDir = undefined
  }
  // Native resolves a relative project or local entry against `originalCwd` (`Te()`), which is what
  // `$.session.root()` answers on 2.1.322, 2.1.323, 2.1.325 and 2.1.326 (M2c Task 7i, A4; the Task 7h
  // review's dw7h-reload-root: `session.start`'s cwd is the current one, which a reload re-raises
  // after the main loop's `cd`). Only when the root cannot be read are the start and current
  // directories carried instead, both: the strict side.
  let root: string | undefined
  try {
    const r = await $.session.root()
    root = typeof r === 'string' && r.startsWith('/') ? r : undefined
  } catch {
    root = undefined
  }
  let tmpdir: string | undefined
  try {
    tmpdir = await $.env.get('TMPDIR')
  } catch {
    tmpdir = undefined
  }
  const project = root !== undefined ? [root] : [sessionStartCwd(), now].filter((x): x is string => typeof x === 'string' && x.startsWith('/'))
  const config = [home !== undefined && home.startsWith('/') ? `${home.replace(/\/+$/, '')}/.claude` : undefined, configDir].filter((x): x is string => typeof x === 'string' && x.startsWith('/'))
  // The roots a Codex agent's `:workspace` sandbox writes (A3): its working directory (this spawn's,
  // and a resumed agent's own), `/tmp` and `TMPDIR`, each also in its `/private` spelling.
  const tmp = tmpdir?.replace(/\/+$/, '')
  const writable = [now, agentCwd, '/tmp', tmp].filter((x): x is string => typeof x === 'string' && x.startsWith('/')).flatMap((x) => (/^\/(tmp|var|etc)(\/|$)/.test(x) ? [x, `/private${x}`] : [x]))
  return { project: [...new Set(project)], config: [...new Set(config)], writable: [...new Set(writable)] }
}

/** The line a turn whose allowlist changed on a live agent ends with (§3), quoting the broker's profile. */
function allowlistChangedLine(profile: string): string {
  return `This turn ran under the profile ${profile} with the network off: Claude Code's sandbox allowlist changed after this agent started, and a live Codex agent cannot take a new allowlist. The new allowlist applies to the next new agent.`
}

/** The plugin's userConfig values. */
type Options = Readonly<Record<string, unknown>>

type PendingSpawn = PendingTurn & { endsAtSpawn?: number; name?: string; description?: string; mark?: string; background: boolean; agentEffort?: string; callEffort?: string | number; codexAsk?: { model?: string; effort?: string }; codexTask?: string; gotName?: true; mayNote?: true; rivals?: SpawnSlot[]; engine?: 'claude'; cwd?: string; model?: string; workflow?: WorkflowRef; effortMark?: number; kind?: string; isolated?: true; spawnedInPool: boolean }

/** The harness's structured-result tool (2.1.328 d.ts), which a Workflow agent's relay calls (claude-pool step 5). */
const STRUCTURED_OUTPUT_TOOL = 'StructuredOutput'
/** The prompt a Workflow run that keeps its script from plugins gives its agents (the 2.1.328 binary). */
const WITHHELD_PROMPT = '(withheld: this workflow run does not share its script)'
const WORKFLOW_WITHHELD = 'Subagent Roster: this workflow run keeps its script from plugins, so a subagent-roster:claude agent would get a placeholder for its task; none was started.'
const WORKFLOW_NO_JSON =
  "Subagent Roster: this agent's worker did not end with one JSON object, so no structured result was returned. A subagent-roster:claude agent returns a structured result only when its prompt names the fields and its worker ends with one JSON object."
/** The same end for the Codex type, in its own words. */
const WORKFLOW_NO_JSON_CODEX =
  "Subagent Roster: this Codex agent's answer gave no JSON object to hand over, so no structured result was returned. Name the fields in the prompt of a subagent-roster:codex agent, and ask for an answer that is one JSON object, that ends with one, or that holds one in its only JSON block."
const WORKFLOW_NO_RESULT = "Subagent Roster: this agent's turn did not complete, so no structured result was returned."
/** The engine's own limit of structured-result calls in one Claude turn, as read in its binary (step 5, Task 6). */
const MAX_RELAYS = 5
/** How the engine's refusal of a structured result starts (measured 2026-11-23, plan "After step 2"). */
const SCHEMA_REFUSAL = 'Output does not match required schema'
/** The sentence after the engine's error text in a retry turn's prompt (step 5, Task 6). */
const RETRY_SENTENCE = 'Answer again with one JSON object.'
/** How many `{` the end-object rule of `jsonOfAnswer` tries, from the left (the review of Task 1, M2). */
const MAX_OBJECT_STARTS = 200

/**
 * The engine's refusal of a structured result (step 5, Task 6): the text of an error result that
 * starts `SCHEMA_REFUSAL`, read from a string or from text blocks; anything else is undefined.
 */
export function schemaRefusalOf(r: unknown): string | undefined {
  if (typeof r !== 'object' || r === null) return undefined
  const x = r as { isError?: unknown; result?: unknown }
  if (x.isError !== true) return undefined
  const text =
    typeof x.result === 'string'
      ? x.result
      : Array.isArray(x.result)
        ? x.result.map((b) => (typeof b === 'object' && b !== null && typeof (b as { text?: unknown }).text === 'string' ? (b as { text: string }).text : '')).join('')
        : undefined
  return text !== undefined && text.startsWith(SCHEMA_REFUSAL) ? text : undefined
}

/**
 * Resumed ids the broker named as pooled Claude agents at a spawn (block 1, part B): the spawn
 * hook's `.catch` refuses such a resume, never hands it to native, when the hook threw first.
 */
const claimables = new Set<string>()

/** Whether the broker's answer names a pooled Claude agent (block 1, part B). */
function isKnownClaude(k: ClaudeAgentKnown | null | 'down'): boolean {
  return k !== null && k !== 'down'
}

/** A spawn's Workflow record: a string `runId` and a number `agentIndex`, else undefined. */
export function workflowOf(e: { workflow?: unknown }): WorkflowRef | undefined {
  const w = e.workflow
  if (typeof w !== 'object' || w === null) return undefined
  const { runId, agentIndex } = w as { runId?: unknown; agentIndex?: unknown }
  return typeof runId === 'string' && typeof agentIndex === 'number' ? { runId, agentIndex } : undefined
}

/** The text as a JSON object; an array, another JSON value or no JSON is undefined. */
function objectOf(text: string): Record<string, unknown> | undefined {
  try {
    const v: unknown = JSON.parse(text)
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/**
 * The JSON object a Workflow agent's worker answered with (claude-pool step 5): the whole trimmed
 * text when it parses as one; else, when the trimmed text ends with `}`, the object that ends the
 * text, from the first `{` (left to right, at most `MAX_OBJECT_STARTS` of them) from which the rest
 * parses as one, and nothing else: such a text is never read by the fenced rule (the review of
 * Task 1, I1 and M2); else the one fenced block whose body parses as one, when exactly one does;
 * else undefined. A tool's input is an object, so an array or another JSON value is undefined.
 */
export function jsonOfAnswer(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim()
  const whole = objectOf(trimmed)
  if (whole !== undefined) return whole
  if (trimmed.endsWith('}')) {
    let tries = 0
    for (let i = trimmed.indexOf('{'); i >= 0 && tries < MAX_OBJECT_STARTS; i = trimmed.indexOf('{', i + 1), tries++) {
      const o = objectOf(trimmed.slice(i))
      if (o !== undefined) return o
    }
    return undefined
  }
  const fenced: Record<string, unknown>[] = []
  for (const m of trimmed.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    const o = objectOf((m[1] ?? '').trim())
    if (o !== undefined) fenced.push(o)
  }
  return fenced.length === 1 ? fenced[0] : undefined
}

// Spawns whose agentId is not known yet: a new agent's first step can come before its
// `agent.spawn` resolves. Each call consumes one record (P6 fix 3, owner item 373): its first step
// takes one, equal by THE LIST to its own; or, when its step took none, its reply removes its own
// spawn, or one equal to it that stands for it. No record is ever put back. A reply that names no
// agent removes one only when its call's step cannot have taken one (P6 fix 4, `consumeUnnamed`).
const pendingSpawns: PendingSpawn[] = []
// The spawns a new spawn is contested against (`rivals`; owner item 373): each spawn whose reply has
// not come, and each still pending. A first step's own call has not replied, so a record it could
// take differs from its own only as a rival. Once out, a spawn never comes back.
const waitingSpawns: PendingSpawn[] = []
// The spawns whose reply came.
const repliedSpawns = new WeakSet<PendingSpawn>()
// Merge task, part 4b: the child each spawn's reply named, set on the named reply path only. A
// contested step's rival so named for another child is that child's, never this step's. A reply
// that named none (a deny, a throw) names no child: its spawn still counts as a rival.
const namedChildOf = new WeakMap<PendingSpawn, string>()
// The agents whose first step took a pending spawn: their call consumed its record there.
const tookSpawn = new WeakSet<RosterAgent>()
// P6 fix 4: each first step that took a pending spawn and whose agent no reply has named yet, with
// the spawn it took, and whether its turn text was unknown (`blind`: the lone-spawn fallback). The
// engine gives no call id at a first step, so a reply that names no agent cannot tell whether one of
// these was its own call's step: while one could be, that reply removes nothing.
// Join, way A, part 6: a taker holds the slot of the spawn it took (`slotOf`), never the record.
const unnamedTakers: { a: RosterAgent; took: SpawnSlot; blind: boolean }[] = []
// Merge task, part 2 (P6 R4 §3, owner item 393): each spawn whose reply named no agent (a deny beneath,
// a throw). Its call's first step may still come (a late step), and the engine gives it no call id:
// it may take a record of its prompt. So it is a rival of every later spawn of its engine and prompt
// that differs from it by THE LIST, as a waiting spawn is (`rivals`). It is never a record a step can
// take. Merge task, fix round 1, A (finding 1): it stays a rival for as long as its first step can
// still come; another call's reply proves nothing about it. Merge task, fix round 2, A (finding 1 of
// the re-review): no step retires it either. A first step carries no call id, and a reply that names
// no agent names none, so this instance cannot tie a stepping child to a late call: the child may be
// an earlier instance's spawn (after a reload), whose reply this instance never sees. So a late step
// stays a rival for the instance's life (`keepLateSmall` shrinks it once its entry ended). No cap,
// and nothing rests on an order. Join, way A, part 6: each is held by its slot (`slotOf`).
const lateSteps: SpawnSlot[] = []
/**
 * Merge task, fix round 1, A (finding 7): a late step whose entry ended (`keepLateSmall`, at a
 * session end). It keeps only what refusing its late step needs: its engine, a key of its prompt
 * (`keyOf`: the length and a digest), keys of the description and the name the rival test compares,
 * and the Codex name and effort the refusal's text is chosen by. No prompt body, no permission
 * snapshot, no folder. Its entry ended, so every later spawn differs from it by THE LIST: it is a
 * rival of each later spawn of its engine whose prompt has its key. A key two prompts share only adds
 * a rival, so a refusal; so it is never retired by a key.
 */
type KeptLate = { readonly kept: true; readonly engine?: 'claude'; readonly promptKey: string; readonly descriptionKey?: string; readonly nameKey?: string; readonly listKey?: string; readonly codexAsk?: { readonly model?: string; readonly effort?: string }; readonly namedChild?: string }
/** A late step: its whole spawn record while its entry may still be live, else what `KeptLate` keeps. */
type LateStep = PendingSpawn | KeptLate
const isKeptLate = (s: LateStep): s is KeptLate => 'kept' in s
/**
 * Join, way A, part 6 (owner item 416; finding 3 of the re-review): a spawn's one owning slot. Every
 * edge to a spawn from another one (a rival, a taker, the late list) holds its slot, never its record.
 * `keepLateSmall` compacts the record IN this slot, so no edge can keep an ended record whole.
 */
type SpawnSlot = { s: LateStep }
const slots = new WeakMap<PendingSpawn, SpawnSlot>()
/** A spawn's one slot, made at the first edge to it. */
function slotOf(s: PendingSpawn): SpawnSlot {
  let slot = slots.get(s)
  if (slot === undefined) {
    slot = { s }
    slots.set(s, slot)
  }
  return slot
}
/** `isSameByList` for a late step that may be kept: a kept one by its `listKey`, a digest of the same fields (`listKeyOf`). */
function isSameByListLate(x: LateStep, y: PendingSpawn): boolean {
  if (!isKeptLate(x)) return isSameByList(x, y)
  const k = listKeyOf(y)
  return x.listKey !== undefined && k !== undefined && x.listKey === k
}
/** Whether `s` is of `engine` and `prompt`: by the prompt itself, or for a kept one by its key. */
const isLateOf = (s: LateStep, engine: PendingSpawn['engine'], prompt: string): boolean => s.engine === engine && (isKeptLate(s) ? s.promptKey === keyOf(prompt) : s.prompt === prompt)
// The refusal of an agent whose first step could not tell its call from another (owner item 373):
// its create is refused with it before any broker call.
const unsureOf = new WeakMap<RosterAgent, string>()
/** A refused same-prompt call that differs from another in something besides its Codex name and effort, or a Claude call (owner item 373, approved word for word). */
const CALL_UNSURE = 'Subagent Roster could not tell this Agent call from another one with the same prompt, so no agent was created. Give each call its own description.'

/**
 * The rows whose time the mod draws hold the redraw timer while their agent runs: every agent of the
 * mod, a rewritten kind (part B), a Codex agent (T6, B-c) and a direct Claude agent (owner item 259)
 * alike. Plan A4, Task 5: a named agent's terminal row is the mod's too, so a name no longer lets go
 * of the timer. One test for the hold and the release; the hold follows the record each time a
 * running agent's record is made or renamed (fix round 3).
 */
const holdsRow = (a: RosterAgent | undefined): a is RosterAgent => a !== undefined
// The Agent call's own fields (effort, isolation) by `tool_use_id`, which `agent.spawn` shares.
// A4: `callEffort` is the call's effort as given, a level or a number, so a number stays apart from
// none (`workerEffort`); `effort` keeps its string-only form for the same-prompt keys.
// A5a (design S11): no Codex model or effort is kept here. A Codex call's model and effort are read
// only from its spawn's own prompt (`readFirstLines`), so nothing kept from one call reaches another.
// The whole-branch fix: `isIsolated`, the call asked for its own worktree: `isolation` is
// "worktree", or present in a form the mod does not read (WB-6: a requirement is never dropped);
// `isShared`, a second Agent call came with the same `tool_use_id` before a spawn took the first,
// so neither call's fields are this spawn's (WB-4).
type AgentCallFields = { effort?: string; callEffort?: string | number; isIsolated?: true; isShared?: true }
const agentCalls = new Map<string, AgentCallFields>()

// A changed call: a Codex Agent call that the `tool.call` hook passed on as another object, because it
// named its model in `model` or a Codex-only effort in `effort`. An older Claude Code can return such a
// call in Auto at each sending. So a mark is set when a changed call ended, was not cut off, and the mod
// saw no spawn for it. A spawn that was seen sets none, also when it was then denied. With the mark the
// next such call is refused outside Bypass, with the words that teach the first-line form.
//
// Each changed call under way, by `tool_use_id`, and whether its spawn was seen. An entry goes when its
// `next` settles, so the map has no bound of `MAX_REMEMBERED`.
const changedCalls = new Map<string, boolean>()
/** A call that would be changed, while its hook still reads. `isLeft`: the hook's `.catch` has refused it. */
type ReadingCall = { isLeft: boolean }
/**
 * Each such call, by `tool_use_id`. A `next` with no signal, an older Claude Code's, does not tell a hook that
 * the engine left it, so the `.catch` does (`agentCallCaught`), and takes the record out: a read of a hook that
 * was left may never settle. The hook makes the record before its first read, the worker's mark, keeps its own
 * reference, and takes its own out on every way out of its reads. Two calls with one id share one record, the
 * later one's.
 */
const readingCalls = new Map<string, ReadingCall>()

/**
 * Makes the record of a call with a Codex field. There is none for any other call, and none for a call whose
 * fields cannot be read: the hook meets that failure itself.
 */
function startReading(given: { readonly tool_use_id: string }): ReadingCall | undefined {
  try {
    if (!hasCodexField(given)) return undefined
    const own: ReadingCall = { isLeft: false }
    readingCalls.set(given.tool_use_id, own)
    return own
  } catch {
    return undefined
  }
}

/** Takes the record `own` out, when the map still holds it. */
function endReading(given: { readonly tool_use_id: string }, own: ReadingCall | undefined): void {
  if (own !== undefined && readingCalls.get(given.tool_use_id) === own) readingCalls.delete(given.tool_use_id)
}

/** For the tests: how many calls have a record. */
export function readingCallsLeft(): number {
  return readingCalls.size
}

/** Whether the engine left the hook: the `.catch` says so on the call's record, and the signal where `next` has one. */
function wasLeft(own: ReadingCall | undefined, next: { readonly signal?: AbortSignal }): boolean {
  return own?.isLeft === true || next.signal?.aborted === true
}
/** The mark. It is set once and never cleared: it ends with this copy of the mod. */
let isCallMarked = false
/** The mark's copy in the session's state, for a copy of the mod that is loaded later. */
const CALL_MARK = { plugin: 'subagent-roster', key: 'changedCallReturned' } as const
/** How long the returned call's answer waits for the write of `CALL_MARK`. */
const CALL_MARK_WAIT_MS = 2_000

/** Whether the mark stands. A "true" that was read is kept; a failed read and an absent key are no mark. */
async function readCallMark($: EngineInterface): Promise<boolean> {
  if (isCallMarked) return true
  try {
    if ((await $.state.get(CALL_MARK)).value === true) isCallMarked = true
  } catch {
    // No mark is known.
  }
  return isCallMarked
}

/**
 * Sets the mark at once, then writes it. It waits until the write settles, so a copy loaded after the caller
 * read the answer finds the key. It waits `CALL_MARK_WAIT_MS` at most: the answer then goes back also when the
 * write has not landed, and a copy that is loaded later may not find the key. It never throws: a failure of
 * the write, also a late one, and one of the clock change nothing.
 */
async function setCallMark($: EngineInterface): Promise<void> {
  isCallMarked = true
  const quiet = (work: () => Promise<unknown>) => (async () => void (await work()))().catch(() => undefined)
  await Promise.race([quiet(() => $.state.set(CALL_MARK, true)), quiet(() => $.clock.sleep(CALL_MARK_WAIT_MS))])
}

/** For the tests: forgets the mark and the calls under way, as a new copy of the mod starts. */
export function resetCallMarkForTests(): void {
  isCallMarked = false
  changedCalls.clear()
  readingCalls.clear()
}

// The name in the header of a Codex agent's own view (A4b). A spawn whose own prompt names a Codex model
// goes to Claude Code with that name as its `model` (`gotName` on its record, then on its agent's). A
// Claude Code that does not take such a name can deny the spawn, or end the agent's turn in an error. Both
// set one note, and each later spawn goes on with no name. The note holds nothing of a call. It is in
// memory alone, so a copy of the mod that is loaded later gives the name once more.
// A Workflow's spawn whose script names a model in `model` has that name already (C1). It goes on as it
// came, also while the note is set, and its record says `gotName` too. The mod did not give that name, so
// no end of such a spawn or of its agent sets the note. Only a name that the mod gave to a spawn that
// came in with no `model` can set it: `mayNote`, beside `gotName` on the same records.

/** The note "names are not taken". It is set once and never cleared: it ends with this copy of the mod. */
let isNameRefused = false
/** The spawns whose name can set the note (`mayNote`), passed on and with no answer yet. */
const namedWaits = new Set<PendingSpawn>()
/**
 * The agents whose turn ended in an error before their spawn's reply said whether the mod gave them a name.
 * The reply can come after that end, and it alone names the agent of a spawn that no step has bound. They are
 * kept only while a spawn that the mod gave a name waits for its answer (`namedWaits`), and then all are forgotten.
 * No count drops one: a dropped one would let the next spawn end in the same error.
 */
const errorEnds = new Set<string>()

/** A turn of the agent `id` ended in an error: the note is set when the mod gave that agent its name, or once its spawn's reply says so. */
function noteErrorEnd(id: string): void {
  const a = agents.get(id)
  if (a?.mayNote === true) isNameRefused = true
  if (a?.gotName === undefined && namedWaits.size > 0 && !notRoster.has(id)) errorEnds.add(id)
}

/** For the tests: forgets the note, the spawns it waits on and the ends it keeps, as a new copy of the mod starts. */
export function resetNameNoteForTests(): void {
  isNameRefused = false
  namedWaits.clear()
  errorEnds.clear()
}

/**
 * The step that the mod works on and may hand on, of the agent with the record `a`. An agent that got a
 * name has steps that name the Codex model, and no request to Claude and no usage may name that one: its
 * step goes on as a copy with the type's own model. Any other step is the same object, so a model that a
 * setting forces on subagents stays.
 */
export function stepOfAgent(e: TurnStepInput, a: { readonly gotName?: boolean }): TurnStepInput {
  return a.gotName === true ? { ...e, model: STAND_IN_MODEL } : e
}

/**
 * V2-T2-1, V2-T2-8, V2-T2-18: the refusal of a call whose wait for the mod's start reached its
 * bound. A resume takes the existing line for a resume while the broker cannot be used
 * (`NO_BROKER_RESUME`). A new spawn takes the words of the spawn hook's startup refusal, with the
 * call's type: a Codex agent, a `subagent-roster:claude` agent, or the built-in kind.
 */
function timedOutDeny(e: { subagentType: string; resume?: unknown }): string {
  if (e.resume !== undefined) return NO_BROKER_RESUME
  const what = e.subagentType === ROSTER_TYPE ? 'a Codex agent' : e.subagentType === CLAUDE_TYPE ? 'a subagent-roster:claude agent' : `the ${kindName(e.subagentType)} agent`
  return `Subagent Roster has not finished starting in this process, so ${what} cannot start.`
}
// The text each subagent turn started with, by turnId, to match a spawn at its first step.
// Merge task, part 3 (D27 R3 Blocking 1): no cap, so a pending turn never loses its text to other
// turns. Step zero takes its turn's entry once (`takeTurnText`) and carries it through both its
// readers (`rosterAgentOf` and the wake delivery); its refusal and its throw keep nothing. An entry
// no step took goes at its turn's `turn.complete`, step or none. A spawn reply that named no agent,
// a deny and a throw name no turn, so none of them removes an entry.
// Release 1, part X (the contract review's finding 1): each entry holds the session-end count read
// at its turn's start (`endsAtStart`). A terminal end removes the text of every entry started before
// it (`dropEndedTurnTexts`). A mark of the turn stays, with no text, until its step: a
// first step of such a turn then takes no record (`null`), as a known text with no record of its
// prompt; it never becomes an unknown text, which the lone-record fallback could take.
// Release 1, part Z (the re-review's "completion can remove the last evidence"): a terminal end
// moves each such entry out of `turnTexts` into `endedTurns`, a mark that holds the turn id only. No
// completion removes a mark: only its own first step does, which reads `null` and takes no record.
// A later terminal end scans `turnTexts` only, never the marks.
const turnTexts = new Map<string, { text?: string; endsAtStart: number }>()
const endedTurns = new Set<string>()
// Subagents known not to be Roster agents: listed with another type, or handed to native by the
// spawn hook on a routing choice it read (D1: the reply's agent id). A fork is one until its turn's end
// alone (F1; `endForkTurn`).
const notRoster = new Set<string>()
// A6 (T6-1): of those, the ones that a new native spawn of this process answered with. Only they need
// no pooled mark that can be read: a step's list, or a resume's reply, may name a pooled agent that
// Claude Code restored.
const spawnedNative = new Set<string>()
// The whole-branch fix (WB-1, D2-20): agents a native resume's reply named in place of the agent the
// resume was authorized for. Such evidence conflicts, so `nativeVerdict` refuses each of their steps.
// Not bounded: a mark is written only on that broken reply, and a dropped mark would hand a step on.
const replyConflicts = new Set<string>()
// D1 (design 5.3): the steps refused before any binding, by agent id and turn id, with the refusal's
// text. A later step of the same turn (a re-entry) gets the same refusal: it is never handed on.
// Not bounded: a dropped refusal would let that turn's first step, when it comes again, start work.
const refusedSteps = new Map<string, string>()
/** The type of a fork in the agent list. */
const FORK_TYPE = 'fork'
// D1 fix round 1: the agent types this process knows to be native: a kind `agent.offer` raised, or
// the type of a spawn the spawn hook handed to native on a routing choice it read as native. No
// `subagent-roster:` type is ever one (`isKnownNative`). `fork` is one from the start (F1), and is never
// dropped: Claude Code offers it to no hook.
const nativeTypes = new Set<string>([FORK_TYPE])
// D1 fix round 1 (D2-9): the turns, by id, whose step the step hook saw; removed at the turn's
// end. Fix round 2: marked for every turn whose owner is recorded (`turnOwners`). Fix round 3
// (D2-17): not bounded; it holds only turns that have not completed, as `turnOwners` does. The
// whole-branch fix (WB-5): marked by the turn's step 0 only.
const steppedTurns = new Set<string>()
/** The main loop's mark in `turnOwners`: no agent id can equal it. */
const MAIN_TURN = Symbol('the main loop')
// D1 fix round 2 (the root cause, S2): each turn's owner, by turn id: the agent its `turn.start`
// named, or the main loop. Written at `turn.start` for every turn, before any await, and removed at
// its `turn.complete`. No step uses it up. Fix round 3 (D2-17): not bounded. An owner is removed only
// when its turn completes, so a live turn's owner is never dropped, however many turns start; only
// a turn that never completes stays.
const turnOwners = new Map<string, string | typeof MAIN_TURN>()
// Safety fix round 3 (S-6): the turns whose start named the main loop and whose owner a step's id
// set later (`noteStepOwner`). Their owner was not recorded at the start, so their aborted end frees
// no exposure (exit c). Removed with the owner at the turn's end.
const stepOwnedTurns = new Set<string>()
// The safety fix (S-3): off the pin, the one first exposure that may be outstanding (named limit 4,
// item 803: one agent's first step on the main account). A routed spawn or resume claims it right
// before its hand-off to the engine. Safety fix round 2 (the root cause): it closes on evidence
// only. Its agent's step 0 seen, or a turn recorded as that agent's that ended aborted with no step
// 0 (`exposureSeenAt`), closes it; the alarm ends every later claim (`claimExposure` answers `off`).
// A reply that names no agent, a throw after the hand-off, a turn end and a timer never close it. F1: a
// fork's claim goes at such a reply or throw (`dropExposure`).
// Another off-pin spawn waits for it, at most `EXPOSURE_WAIT_MS`, or is refused.
type Exposure = { readonly since: number; agentId?: string; spawn?: PendingSpawn }
let exposure: Exposure | undefined
let exposureSeq = 0
// Each agent's latest step 0 seen, or aborted turn with no step 0, as a number of `exposureSeq`. One entry per agent.
const exposureSeenAt = new Map<string, number>()
let wakeExposure: () => void = () => undefined
let exposureChanged = new Promise<void>((resolve) => (wakeExposure = resolve))
// Hand-backs of a reloaded agent's failure (Task 5h.A), by agentId and turnId: its record is transient.
const reloadedTries = new Map<string, number>()
// Subagents at a later step whose type is being read (Task 5f.3): the step's `.catch` fails them
// closed, so a throw or an overrun of the lookup never hands a Roster agent to the stand-in model.
const unresolved = new Set<string>()
// The one refresh of the account's models for an unlisted override. The broker keeps the list, for the
// app-server that gave it; a second copy here would outlive it (D2, review WB5).
let modelsRefreshed = false
// Way H (pane P6): the line the Agent tool's description gets.
let codexLine = DESCRIBE_LINE
// The latest read's number: an earlier read that lands later sets nothing.
let codexReadSeq = 0
/** How long a compaction waits for the read of the names (`rostersettings.ts` `SETTINGS_READ_MS`'s 2 s). */
const CODEX_LINE_WAIT_MS = 2_000

/**
 * Reads `GET /codex-models` once and sets the description's line from the names it lists; an
 * unreadable list gives the fixed sentence. A changed line drops the engine's cached answer, so a
 * thread under way gets it at its next compaction (no `breakPromptCache`). Never throws.
 */
async function readCodexLine($: EngineInterface, options: Options): Promise<void> {
  const seq = ++codexReadSeq
  let names: unknown[] | undefined
  try {
    const link = currentLink()
    if (link !== undefined) {
      const r = await retryUnreached($, options.brokerPath, link, (at) => call<CodexModelsView>($, at, 'GET', '/codex-models'))
      if (r.kind === 'ok' && mismatch(SHAPES.CodexModelsView, r.body) === undefined && r.body.readable > 0) {
        names = r.body.models.map((m) => (typeof m === 'object' && m !== null ? (m as { slug?: unknown }).slug : undefined))
      }
    }
  } catch {
    names = undefined
  }
  if (seq !== codexReadSeq) return
  const line = describeLine(names)
  if (line === codexLine) return
  codexLine = line
  try {
    $.ui.invalidate('tool.describe')
  } catch {
    // The engine's cached answer stays until its own next ask.
  }
}

/** Whether two values are equal, deep: plain objects by their own keys, arrays item by item. */
function isDeepEqual(x: unknown, y: unknown): boolean {
  if (x === y) return true
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null || Array.isArray(x) !== Array.isArray(y)) return false
  const xs = x as Record<string, unknown>
  const ys = y as Record<string, unknown>
  const keys = Object.keys(xs).filter((k) => xs[k] !== undefined)
  if (keys.length !== Object.keys(ys).filter((k) => ys[k] !== undefined).length) return false
  return keys.every((k) => isDeepEqual(xs[k], ys[k]))
}

/**
 * THE LIST (P6 fix 3, owner item 373): whether two pending spawns of one engine and one prompt are
 * equal in everything a create sends or decides with, so either record serves either call. In: the
 * Codex name and effort (`codexAsk`), whether the spawn gave Claude Code the name (`gotName`: how its
 * agent's steps go on), the Agent call's effort (`agentEffort`), the permission
 * snapshot (`mode`, `parentMode`, `settings`, deep), the entry epoch (`endsAtSpawn`, the session-end
 * count read at the spawn hook's entry; merge task, part 1), and a Claude worker's `model`, its
 * directory evidence (`cwd`, `isolated`, `spawnedInPool`; `directoryIsFixed`), `kind` (`claudeKind`)
 * and `background` (`backgroundJobs`). Out: `name`, `description` and `toolUseId`, which identify a
 * call; `isResume` (false for every spawn); `rivals` (bookkeeping); `mayNote` (whether an error sets
 * the note on names: it changes no create and no step); `effortMark` (only a Workflow's spawn has one);
 * `engine`, `workflow` and
 * `prompt`, equal by the grouping (a Workflow spawn is never compared); and a Codex spawn's
 * `background` and `spawnedInPool`, which its create never reads (`kind`, `cwd`, `model` and
 * `isolated` are a Claude spawn's only). A Codex create takes no folder from its call: it reads the
 * session's own at the create, whichever record it has. Two Claude spawns are equal only when their
 * evidence fixes one folder (`directoryIsFixed`): equal missing overrides do not prove it.
 */
export function isSameByList(x: PendingSpawn, y: PendingSpawn): boolean {
  return (
    x.codexAsk?.model === y.codexAsk?.model &&
    x.codexAsk?.effort === y.codexAsk?.effort &&
    x.gotName === y.gotName &&
    x.agentEffort === y.agentEffort &&
    x.mode === y.mode &&
    x.parentMode === y.parentMode &&
    isDeepEqual(x.settings, y.settings) &&
    x.endsAtSpawn === y.endsAtSpawn &&
    (x.engine !== 'claude' || (x.model === y.model && x.cwd === y.cwd && x.isolated === y.isolated && x.spawnedInPool === y.spawnedInPool && directoryIsFixed(x) && x.kind === y.kind && x.background === y.background))
  )
}

/**
 * Whether a Claude spawn's own evidence names the folder its create uses (merge task, part 1): an
 * absolute `cwd` override, with no worktree ask (`isolated`). Otherwise `claudeCreateStep` chooses
 * it later, from the session's folder at the create, or for a worktree ask from the list or by
 * refusing: two such spawns may get different folders, so neither stands for the other. A
 * pool-mode list read (`spawnedInPool`, compared as it is) answers by the child's own id, so it is
 * the same whichever record the child holds. The parent's folder is never read into a record.
 */
function directoryIsFixed(s: PendingSpawn): boolean {
  return s.isolated !== true && typeof s.cwd === 'string' && s.cwd.startsWith('/')
}

/** What `spawnRecordOf` reads of a new spawn's call (the engine's `agent.spawn` input, after Mode 2's rewrite). */
type SpawnCall = { prompt: string; tool_use_id: string; name?: string; description?: string; background: boolean; subagentType?: string; cwd?: string; model?: string; parentModel: string }

/**
 * A new spawn's record, whole (P6 fix 3; merge task, part 1): what THE LIST compares. `at` holds what
 * the hook read: the entry epoch (`endsAtSpawn`, sampled at its entry), the permission snapshot, the
 * pool-mode snapshot and the pool's kind. The folder kept is the call's own evidence (its raw `cwd`
 * override, and `isolated` for a worktree ask in pool mode), never the parent's folder.
 * A5a (design D8, S11, S14): a Codex spawn's model and effort (`codexAsk`) are read from the first
 * lines of its own prompt, and `codexTask` is that prompt without them: the task the create sends.
 * `prompt` stays whole, since a spawn is bound to its step by the whole prompt's text. A spawn
 * whose first line is refused never gets here (the spawn hook refuses it first). The model that a
 * Workflow's script names in `model` is put in `codexAsk` by the spawn hook, which checks it.
 * F1: `isFork`, a fork that the pool takes. Its record is a Claude agent's of the kind `fork`, whatever
 * type its call names. It inherits its parent's model, so its call's model and effort are not its own.
 */
export function spawnRecordOf(
  e: SpawnCall,
  joined: AgentCallFields | undefined,
  at: { endsAtSpawn: number; mode: string; parentMode: string; settings: TurnSettings; spawnPool: boolean; kind?: string; isFork?: true },
): PendingSpawn {
  const isFork = at.isFork === true
  const isClaude = isFork || e.subagentType === CLAUDE_TYPE
  const kind = isFork ? 'fork' : at.kind
  return {
    endsAtSpawn: at.endsAtSpawn,
    prompt: e.prompt,
    mode: at.mode,
    parentMode: at.parentMode,
    toolUseId: e.tool_use_id,
    isResume: false,
    settings: at.settings,
    name: e.name,
    description: e.description,
    background: e.background,
    agentEffort: joined?.effort,
    ...(e.subagentType === ROSTER_TYPE ? codexFieldsOf(e.prompt) : {}),
    ...(isClaude ? { engine: 'claude' as const, cwd: e.cwd, model: workerModel(isFork ? undefined : e.model, undefined, e.parentModel) } : {}),
    ...(isClaude && !isFork && joined?.callEffort !== undefined ? { callEffort: joined.callEffort } : {}),
    ...(kind === undefined ? {} : { kind }),
    // Mode 2 (step 4, part C): the spawn's `cwd` is empty for an isolated call; its create reads the list.
    ...(at.spawnPool && isClaude && joined?.isIsolated === true ? { isolated: true as const } : {}),
    spawnedInPool: at.spawnPool,
  }
}

/**
 * A Codex spawn's model and effort, read from the first lines of its own prompt (A5a, design D8), and
 * the task without those lines; nothing when the prompt has no form, or a bad one (the spawn hook
 * refuses that spawn before its record is made).
 */
function codexFieldsOf(prompt: unknown): { codexAsk?: { model?: string; effort?: string }; codexTask?: string } {
  if (typeof prompt !== 'string') return {}
  const read = readFirstLines(prompt)
  if (read.deny !== undefined || (read.model === undefined && read.effort === undefined)) return {}
  return { codexAsk: { ...(read.model === undefined ? {} : { model: read.model }), ...(read.effort === undefined ? {} : { effort: read.effort }) }, codexTask: read.rest }
}

/** Drops from `waitingSpawns` each spawn whose reply came and that no step can take any more. */
function pruneWaiting(): void {
  for (let i = waitingSpawns.length - 1; i >= 0; i--) {
    const s = waitingSpawns[i]!
    if (repliedSpawns.has(s) && !pendingSpawns.includes(s)) waitingSpawns.splice(i, 1)
  }
}

/** Removes the call's record: its own spawn when still pending, else one pending spawn equal to it by THE LIST (so of its entry epoch, and for a Claude call of one fixed folder), which stands for it since a step took its own for an equal call. Never more than one. */
function removeRecordOf(spawn: PendingSpawn): void {
  const at = recordIndexOf(pendingSpawns, spawn)
  if (at >= 0) pendingSpawns.splice(at, 1)
}

/** Where `removeRecordOf` finds a call's record in `pending`: its own spawn, else the first of its engine and prompt equal to it by THE LIST; -1 for none. A marked one's is its own alone (E2, T3-01): no step takes it for another call. */
export function recordIndexOf(pending: readonly PendingSpawn[], spawn: PendingSpawn): number {
  const own = pending.indexOf(spawn)
  return own >= 0 || spawn.mark !== undefined ? own : pending.findIndex((s) => s.engine === spawn.engine && s.workflow === undefined && s.prompt === spawn.prompt && isSameByList(s, spawn))
}

/**
 * A call's reply that names its agent `a` (bound by its first step, or undefined) consumes its record
 * when that step took none (P6 fix 3). Nothing is put back.
 */
function consumeAtReply(spawn: PendingSpawn, a: RosterAgent | undefined): void {
  repliedSpawns.add(spawn)
  if (a !== undefined) {
    const at = unnamedTakers.findIndex((t) => t.a === a)
    if (at >= 0) unnamedTakers.splice(at, 1)
  }
  if (a === undefined || !tookSpawn.has(a)) removeRecordOf(spawn)
  pruneLeft()
}

/**
 * A call whose reply names no agent (a deny beneath, or a spawn that throws; P6 fix 4). Its call's
 * first step may have run, and taken a record, or not: the engine gives no call id at a first step.
 * It could have been the step of an unnamed taker that took a record equal to this spawn by THE LIST
 * (one prompt, one engine), or of a blind taker of its engine. While such a taker is left, the call
 * removes nothing: the record it would remove may be a waiting sibling's. Otherwise its step has not
 * taken one, and its record goes as at a reply. A Workflow spawn is never taken by a step: its own
 * goes. What the doubt leaves, a record no call will take, goes once no call of its prompt waits
 * for its reply (`pruneLeft`).
 */
function consumeUnnamed(spawn: PendingSpawn): void {
  repliedSpawns.add(spawn)
  const mayHaveStepped =
    spawn.workflow === undefined && unnamedTakers.some((t) => t.took.s.engine === spawn.engine && (t.blind || (isLateOf(t.took.s, spawn.engine, spawn.prompt) && isSameByListLate(t.took.s, spawn))))
  // E2 (T3-01): a marked record is its own call's alone, so it goes: a late step of that call creates nothing.
  if (spawn.mark !== undefined || !mayHaveStepped) removeRecordOf(spawn)
  // Merge task, part 2: its call's step may still come, late; it stays a rival (`lateSteps`).
  // Merge task, fix round 2, A (finding 4 of the re-review): a reply that comes after its entry ended
  // is compacted here, when it becomes late (`keepLateSmall`), not at a later end that may never come.
  if (spawn.workflow === undefined) {
    lateSteps.push(slotOf(spawn))
    keepLateSmall()
  }
  pruneLeft()
}

/** Whether a call of `engine` (and of `prompt`, when given) still waits for its spawn's reply. */
function isAwaited(engine: PendingSpawn['engine'], prompt?: string): boolean {
  return waitingSpawns.some((s) => !repliedSpawns.has(s) && s.engine === engine && (prompt === undefined || s.prompt === prompt))
}

/** `isAwaited` for a taker's slot: a call of its engine, and unless `blind` of its prompt (a kept one's by its key). */
function isAwaitedFor(took: LateStep, blind: boolean): boolean {
  return waitingSpawns.some((s) => !repliedSpawns.has(s) && s.engine === took.engine && (blind || isLateOf(took, s.engine, s.prompt)))
}

/**
 * Drops what no call can need any more (P6 fix 4): a pending spawn (not a Workflow's) when no call of
 * its engine and prompt waits for its reply, since every such call consumed its record and a replied
 * call's step binds by its agent; and an unnamed taker when no reply can name it now. Then the
 * waiting list (`pruneWaiting`).
 */
function pruneLeft(): void {
  for (let i = pendingSpawns.length - 1; i >= 0; i--) {
    const s = pendingSpawns[i]!
    if (s.workflow === undefined && !isAwaited(s.engine, s.prompt)) pendingSpawns.splice(i, 1)
  }
  for (let i = unnamedTakers.length - 1; i >= 0; i--) {
    const t = unnamedTakers[i]!
    if (isAwaitedFor(t.took.s, t.blind)) continue
    // Merge task, fix round 2, A (finding 1): the taker goes, and retires no late step: it may be an
    // earlier instance's child, which this instance cannot tell from a late call's own.
    unnamedTakers.splice(i, 1)
  }
  pruneWaiting()
}

/**
 * Merge task, fix round 1, A (finding 7): at a session end's close (the `session.end` hook), each
 * late step whose entry is no longer live, carried or pending keeps only `KeptLate`, and each rival
 * list that held its whole record holds the kept one. Merge task,
 * fix round 2, A (finding 4): also when a reply makes a step late (`consumeUnnamed`), so a reply
 * that comes after its entry's end keeps no whole record.
 * Release 1, part F: "its entry ended" is read by the local mark only: a terminal end began after the
 * spawn hook's entry (`endsAtSpawn` < `terminalEndMark`). `hasSessionEnded()` is not that test: the
 * next create or turn clears it (`startHeartbeat`).
 */
function keepLateSmall(): void {
  for (const slot of lateSteps) {
    const s = slot.s
    if (isKeptLate(s)) continue
    if (s.endsAtSpawn === undefined || s.endsAtSpawn >= terminalEndMark) continue
    // Join, way A, part 6: compacted in its one owning slot; every edge to it reads the kept one.
    compactSlot(slot, s)
  }
}

/**
 * Release 1, part Y: compacts `s` in its one slot (`keptOf`), and drops `s` itself from the raw
 * pending and waiting queues (the contract review's second finding: they held the original whole).
 * By identity only, so an equal call's own record stays; an equal call's entry ended with `s`'s
 * (THE LIST compares the local spawn epoch).
 */
function compactSlot(slot: SpawnSlot, s: PendingSpawn): void {
  slot.s = keptOf(s)
  for (const q of [pendingSpawns, waitingSpawns]) {
    const at = q.indexOf(s)
    if (at >= 0) q.splice(at, 1)
  }
}

/** What `KeptLate` keeps of `s`, and the child its reply named, if any (release 1, part Y). */
function keptOf(s: PendingSpawn): KeptLate {
  const child = namedChildOf.get(s)
  return {
    kept: true,
    ...(s.engine === undefined ? {} : { engine: s.engine }),
    promptKey: keyOf(s.prompt),
    ...(s.description === undefined ? {} : { descriptionKey: keyOf(s.description) }),
    ...(s.name === undefined ? {} : { nameKey: keyOf(s.name) }),
    ...(s.codexAsk === undefined ? {} : { codexAsk: { ...s.codexAsk } }),
    ...(listKeyOf(s) === undefined ? {} : { listKey: listKeyOf(s) }),
    ...(child === undefined ? {} : { namedChild: child }),
  }
}

/**
 * Join, way A, part 6: a key of what `isSameByList` compares (`keyOf` of a canonical text: object
 * keys sorted, undefined values left out, as `isDeepEqual` leaves them out), so a kept record still
 * answers a taker's comparison without its permission snapshot. Undefined for a Claude spawn whose
 * evidence fixes no folder (`directoryIsFixed`), which is equal to no other.
 */
function listKeyOf(s: PendingSpawn): string | undefined {
  if (s.engine === 'claude' && !directoryIsFixed(s)) return undefined
  const canon = (x: unknown): unknown => {
    if (typeof x !== 'object' || x === null) return x === undefined ? null : x
    if (Array.isArray(x)) return x.map(canon)
    const o = x as Record<string, unknown>
    return Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => [k, canon(o[k])])
  }
  const fields: unknown[] = [s.codexAsk?.model, s.codexAsk?.effort, s.gotName, s.agentEffort, s.mode, s.parentMode, ['settings', canon(s.settings)], s.endsAtSpawn]
  if (s.engine === 'claude') fields.push(s.model, s.cwd, s.isolated, s.spawnedInPool, s.kind, s.background)
  return keyOf(JSON.stringify(fields.map(canon)))
}

/**
 * A text's key (merge task, fix round 1, A; finding 7): its length and two 53-bit digests (seeds 1
 * and 2). Equal texts give equal keys. Kept in memory only, never logged.
 */
function keyOf(text: string): string {
  const digest = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed
    let h2 = 0x41c6ce57 ^ seed
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
  }
  return `${text.length}:${digest(1)}:${digest(2)}`
}

/** How many spawns wait for a first step to take them, and how many a new spawn is contested against (P6 fix 3): the kit's rows read that none is left. */
export function spawnsLeft(): { pending: number; waiting: number } {
  return { pending: pendingSpawns.length, waiting: waitingSpawns.length }
}

/**
 * Release 1, part F: the session-end count (`sessionEndCount()`) of this instance's last terminal end,
 * the `endSession` path of the `session.end` hook; -1 before any. It
 * only rises, and is never reset.
 */
let terminalEndMark = -1

/** Merge task, fix round 1, A (finding 7): how many late steps are kept, and how many of them still hold a whole spawn record (a prompt body and a permission snapshot). Counts only. */
export function lateStepsLeft(): { late: number; whole: number } {
  return { late: lateSteps.length, whole: lateSteps.filter((slot) => !isKeptLate(slot.s)).length }
}

/** Release 1, part Y: how many records of the raw pending and waiting queues have a compacted slot (the contract review's second finding). Counts only. */
export function compactedInQueues(): { pending: number; waiting: number } {
  const isCompacted = (s: PendingSpawn) => {
    const slot = slots.get(s)
    return slot !== undefined && isKeptLate(slot.s)
  }
  return { pending: pendingSpawns.filter(isCompacted).length, waiting: waitingSpawns.filter(isCompacted).length }
}

/**
 * Join, way A, part 6 (finding 3 of the re-review): how many whole spawn records whose entry ended
 * can be reached from a live sibling: from each whole record of the pending, waiting and late lists
 * whose entry is live, carried or pending, through rival and taker edges, transitively. A count only.
 */
export function endedPayloadsReachable(): number {
  // Release 1, part G: "ended" is the local mark, as in `keepLateSmall`.
  const isEnded = (s: PendingSpawn) => s.endsAtSpawn !== undefined && s.endsAtSpawn < terminalEndMark
  const starts = [...pendingSpawns, ...waitingSpawns, ...lateSteps.map((slot) => slot.s)].filter((s): s is PendingSpawn => !isKeptLate(s) && !isEnded(s))
  const seen = new Set<PendingSpawn>(starts)
  const ended = new Set<PendingSpawn>()
  const todo = [...starts]
  const visit = (x: LateStep) => {
    if (isKeptLate(x) || seen.has(x)) return
    seen.add(x)
    if (isEnded(x)) ended.add(x)
    todo.push(x)
  }
  for (const t of unnamedTakers) if (!isKeptLate(t.took.s) && !isEnded(t.took.s) && !seen.has(t.took.s)) {
    seen.add(t.took.s)
    todo.push(t.took.s)
  }
  while (todo.length > 0) for (const r of todo.pop()!.rivals ?? []) visit(r.s)
  return ended.size
}

/** Whether every spawn of `spawns` kept the same Codex name and effort (or none). */
function isOneCodexAsk(spawns: readonly LateStep[]): boolean {
  const key = (s: LateStep) => `${s.codexAsk?.model ?? ''}\u0000${s.codexAsk?.effort ?? ''}`
  return spawns.every((s) => key(s) === key(spawns[0]!))
}

const MAX_REMEMBERED = 500

/**
 * Takes a subagent turn's text, once: step zero's (merge task, part 3). `null`: its text went at a
 * terminal end (release 1, part X).
 */
function takeTurnText(turnId: string): string | null | undefined {
  const entry = turnTexts.get(turnId)
  turnTexts.delete(turnId)
  // Release 1, part Z: a turn a terminal end marked reads `null`, whatever came since.
  if (endedTurns.delete(turnId)) return null
  return entry === undefined ? undefined : (entry.text ?? null)
}

/**
 * Release 1, part X: removes the text of every turn started before the terminal end counted
 * `endsHere`. Release 1, part Z: each such entry leaves `turnTexts` and becomes a mark in
 * `endedTurns` (its turn id only), which only its own first step removes.
 */
function dropEndedTurnTexts(endsHere: number): void {
  for (const [turnId, entry] of turnTexts) {
    if (entry.endsAtStart >= endsHere) continue
    turnTexts.delete(turnId)
    endedTurns.add(turnId)
  }
}

/** Release 1, part Z: whether a turn's entry holds a text, is a mark a terminal end left, or is gone. A state only, never the text. */
export function turnTextState(turnId: string): 'text' | 'mark' | 'none' {
  return endedTurns.has(turnId) ? 'mark' : turnTexts.get(turnId)?.text !== undefined ? 'text' : 'none'
}

function remember<K, V>(m: Map<K, V>, k: K, v: V): void {
  m.set(k, v)
  if (m.size > MAX_REMEMBERED) m.delete(m.keys().next().value as K)
}

function str(x: unknown): string | undefined {
  return typeof x === 'string' ? x : undefined
}

function errorText(x: unknown): string {
  return (x instanceof Error ? x.message : String(x)).slice(0, 300)
}

/** Whether `x` is an `Error`, of any realm where the engine can tell (`Error.isError`; A6, T8-4). */
function isError(x: unknown): x is Error {
  const native = (Error as { readonly isError?: (x: unknown) => boolean }).isError
  return typeof native === 'function' ? native(x) : x instanceof Error
}

/** The `message` of `x`, read once: a text only, and none when the read throws (A6, T8-3). */
function messageOf(x: { readonly message?: unknown } | undefined): string | undefined {
  try {
    return str(x?.message)
  } catch {
    return undefined
  }
}

/**
 * The error's words in the failure text of issue #95 (`followFailure`): the message of an `Error`, or
 * a string as it is, with its control characters removed and cut to 300 characters. Undefined for any
 * other value, for an empty text and for a message that cannot be read.
 */
export function followErrorText(x: unknown): string | undefined {
  const text = isError(x) ? messageOf(x) : str(x)
  return text === undefined ? undefined : [...stripUnsafe(text)].slice(0, 300).join('') || undefined
}

/** Whether the mod holds the broker's id of the agent and no end of it. */
function isConversationKept(a: RosterAgent): boolean {
  return a.brokerId !== undefined && !a.isEnded && a.isEndRead !== true && a.recordedEnd === undefined && a.transcript.agentEnded === undefined
}

/** How to go on after a failed step (issue #95): said only while `isConversationKept`. */
const GO_ON = " The agent's conversation is kept. Send the agent a message to continue."

/**
 * `text`, about to be sent, whose `GO_ON` ends at `end` (undefined: it holds none), without it once the
 * conversation is no longer kept (A6, T8-2): an end may come between the failure and its final.
 */
function withGoOn(a: RosterAgent, text: string, end: number | undefined): { text: string; end?: number } {
  if (end === undefined) return { text }
  return isConversationKept(a) ? { text, end } : { text: text.slice(0, end - GO_ON.length) + text.slice(end) }
}

/**
 * The texts of an agent whose step of the mod itself failed (issue #95): its final, and the carrier
 * tool's result, which is the final without its prefix. `timeout`: Claude Code ended the hook for its
 * time. `throw`: the hook threw `error`.
 */
export function followFailure(a: RosterAgent, cause: 'timeout' | 'throw', error?: unknown): { final: string; result: string } {
  let why = "Claude Code ended Subagent Roster's step after its time limit"
  if (cause === 'throw') {
    const text = followErrorText(error)
    why = `of an error in Subagent Roster${text === undefined ? '' : ` (${text})`}`
  }
  const result = `Subagent Roster stopped following this agent, because ${why}.${isConversationKept(a) ? GO_ON : ''}`
  return { final: `${wordsOf(a).failed} ${result}`, result }
}

/** What a `.catch` handler is given of the failure; a Claude Code version may give none. */
type HookFailure = { readonly kind: string; readonly message?: string }

/** `followFailure` for a `.catch` handler, which reads its cause from `next.error`; a timeout's message is not read. */
function caughtFailure(a: RosterAgent, error: HookFailure | undefined): { final: string; result: string } {
  return error?.kind === 'timeout' ? followFailure(a, 'timeout') : followFailure(a, 'throw', messageOf(error))
}

function newAgent(agentId: string, spawn: PendingSpawn | undefined): RosterAgent {
  const a: RosterAgent = {
    agentId,
    name: spawn?.name,
    toolUseId: spawn?.toolUseId ?? '',
    background: spawn?.background ?? true,
    agentEffort: spawn?.agentEffort,
    ...(spawn?.callEffort === undefined ? {} : { callEffort: spawn.callEffort }),
    ...(spawn?.codexAsk === undefined ? {} : { codexAsk: spawn.codexAsk }),
    ...(spawn?.gotName === true ? { gotName: true as const } : {}),
    ...(spawn?.mayNote === true ? { mayNote: true as const } : {}),
    mode: spawn?.mode ?? 'default',
    ...(spawn?.engine === undefined ? {} : { engine: spawn.engine }),
    ...(spawn?.cwd === undefined ? {} : { cwd: spawn.cwd }),
    ...(spawn?.model === undefined ? {} : { model: spawn.model }),
    ...(spawn?.workflow === undefined ? {} : { workflow: spawn.workflow }),
    ...(spawn?.effortMark === undefined ? {} : { effortMark: spawn.effortMark }),
    ...(spawn?.kind === undefined ? {} : { kind: spawn.kind }),
    ...(spawn?.isolated === true ? { isolated: true as const } : {}),
    ...(spawn === undefined ? {} : { spawnedInPool: spawn.spawnedInPool }),
    // A4: a spawn's record counts from its start; a record with no spawn here (claimed, foreign) has no facts.
    ...(spawn === undefined ? {} : { tokenFacts: emptyFacts() }),
    // "The wake as native": only a recorded background spawn of an Agent-tool Claude agent.
    ...(spawn?.engine === 'claude' && spawn.workflow === undefined && spawn.background === true ? { backgroundJobs: true as const } : {}),
    // A5a Task 8 (D5): a Claude spawn names its worker's mode, the record's first value.
    ...(spawn?.engine === 'claude' && isWorkerMode(spawn.mode) ? { workerMode: spawn.mode, spawnMode: spawn.mode } : {}),
    // A5a (design S14): a Codex agent's first turn sends the task without the form's lines
    // (`codexTask`), so they never reach Codex as task text; the spawn's record keeps the whole prompt.
    pending: spawn === undefined ? undefined : { prompt: spawn.codexTask ?? spawn.prompt, mode: spawn.mode, parentMode: spawn.parentMode, toolUseId: spawn.toolUseId, isResume: false, settings: spawn.settings },
    transcript: newTranscript(''),
    approvals: [],
    finalEmitted: false,
    brokerRestarted: false,
    isEnded: false,
    needsEvictingPoll: false,
  }
  // Fix round 3 (T8-2): a creating Claude spawn names its parent's mode, the agent's first reading.
  if (spawn?.engine === 'claude' && isWorkerMode(spawn.mode)) spawnReading(a, spawn.mode)
  return a
}

/**
 * Starts what a kill does to an agent Claude Code reports `killed` (Task 5h.B; owner decision 15,
 * rows 126, 127): since M2c Task 4 (decision 0003 §4) every kill parks its running Codex agent
 * (`how: 'park'`), and a killed abort while a create is in flight still stops the new one once it
 * lands (`how: 'stop'`). Marks the stop in flight at once, so a later abort sends no Interrupt and
 * a TaskStop posts no second call, and keeps the outcome on the agent (`endingStop`, which never
 * rejects, and `endingKind`). Nothing waits for it here: the caller's dispatch goes on. Its end is
 * logged `killedStop` (with `how`).
 */
function startKilledStop($: EngineInterface, options: Options, a: RosterAgent, turnId: string | null, how: 'park' | 'stop' = 'stop', post = true): Promise<StopOutcome> {
  markStopInFlight(a)
  // `post === false`: the broker parked this agent at a usage-limit refusal (claude-pool step 2,
  // Task 4); the park only awaits that one (`parkAgent`).
  const ending = (how === 'park' ? parkAgent($, options, a, post) : stopAgent($, options, a)).catch((x: unknown): StopOutcome => ({ text: `the ${how} failed (${errorText(x)}); leftovers unknown`, isEnding: false }))
  a.endingStop = ending
  a.endingKind = how
  const isPosted = how !== 'park' || post
  void ending.then((o) => writeLine($, eventLog, { t: 'killedStop', agentId: a.agentId, brokerId: a.brokerId ?? null, turnId, how, outcome: o.text, isEnding: o.isEnding, parked: o.isParked === true, ...(isPosted ? {} : { posted: false }) }))
  return ending
}

/**
 * A resume of a parked agent (M2c Task 4; decision 0003 §4, owner decision 18 as amended): any
 * resume that reaches the mod is one Claude Code admitted, so the mod starts a normal turn on the
 * same Codex thread whoever resumed, as a native subagent does. The kill's and the park's marks are
 * cleared; the turn's StartTurn follows. Logs `resumeParked`; returns the transcript line.
 */
async function resumeParked($: EngineInterface, a: RosterAgent, by: 'killed' | 'TaskStop', parked: boolean): Promise<string> {
  await writeLine($, eventLog, { t: 'resumeParked', agentId: a.agentId, brokerId: a.brokerId ?? null, by, parked })
  const when = parkedWhen(by, a.parkCause)
  a.endingStop = undefined
  a.endingKind = undefined
  a.isKilled = undefined
  a.isParked = undefined
  a.stopInFlight = undefined
  a.parkCause = undefined
  // A TaskStop's park still waiting for its `agent/parked` marks nothing once it lands (R4).
  a.parkGeneration = (a.parkGeneration ?? 0) + 1
  const w = wordsOf(a)
  return parked
    ? `This agent's ${w.agent} was parked when ${when}; this turn resumes it on the same thread.`
    : `This agent's ${w.agent} was being parked when ${when}, and the park did not complete; this turn resumes it on the same thread.`
}

/** The marks that say that an agent is parked and how, as they stood before `resumeParked` cleared them. */
type ParkMarks = Pick<RosterAgent, 'endingStop' | 'endingKind' | 'isParked' | 'parkCause'> & { routinePark: RosterAgent['transcript']['routinePark']; generation: number }

/** Keeps the park's marks for a turn start that the broker may refuse; read directly before `resumeParked`. */
function parkMarksOf(a: RosterAgent): ParkMarks {
  // `resumeParked` counts itself: a park or a resume after it makes the count another one.
  return { endingStop: a.endingStop, endingKind: a.endingKind, isParked: a.isParked, parkCause: a.parkCause, routinePark: a.transcript.routinePark, generation: (a.parkGeneration ?? 0) + 1 }
}

/**
 * S4: the broker refused the turn that would have resumed this agent (409 `signin-busy`), and the agent
 * is parked there as it was. Its marks are put back, so the turn's end posts no park and waits for none,
 * and the next message resumes it as this one did. Not when the agent ended, or when a newer stop, park
 * or resume came while the post was out: the marks are theirs then. `isKilled` and `stopInFlight` stay
 * cleared: each reader of them that a parked agent can meet reads `endingStop` or `isParked` beside them.
 */
function putParkBack(a: RosterAgent, m: ParkMarks): void {
  if (a.isEnded || a.endingStop !== undefined || a.parkGeneration !== m.generation) return
  a.endingStop = m.endingStop
  a.endingKind = m.endingKind
  a.isParked = m.isParked
  a.parkCause = m.parkCause
  a.transcript.routinePark = m.routinePark
}

/**
 * S4: the broker refused a turn with 409 `signin-busy`, which it says of a parked agent alone, and the mod
 * did not know this agent as parked: the broker parked it by itself, after the worker's own turn or for its
 * mode. So the turn's end posts no park and awaits the broker's (`brokerParked`). That `agent/parked` was
 * read since the last turn began, or is still to be read; one read before that turn is an earlier park's and
 * is dropped, as a posted park drops it. `count`: the park count when the flow began; the guards are
 * `putParkBack`'s.
 */
function foundParked(a: RosterAgent, count: number | undefined): void {
  if (a.isEnded || a.endingStop !== undefined || a.parkGeneration !== count) return
  const t = a.transcript
  if (t.agentParked === t.parkedBeforeTurn) t.agentParked = undefined
  a.brokerParked = true
}

/**
 * When a park happened, in a resume's words: when the agent's last turn ended, for the park the mod
 * starts at a Claude turn's end (`parkCause`; claude-pool step 5, Task 5); otherwise by who stopped it.
 */
function parkedWhen(by: 'killed' | 'TaskStop', cause: RosterAgent['parkCause']): string {
  if (cause === 'turnEnd') return 'its last turn ended'
  if (cause === 'moved') return 'the conversation moved to this session'
  return by === 'killed' ? 'Claude Code stopped this agent' : 'TaskStop stopped this agent'
}

/**
 * The final of a resume of a parked agent whose end has begun (the M2c Task 4 remediation, R5;
 * decision 0003 §4, "The final end"): the session's end (a `/clear` the mod did not carry included: Task 4b), the
 * lease, or a park answered `agent-ended`. No turn starts, and an agent still `ending` is never read
 * as a broker restart: the resume waits for its end, bounded as a stop is, and names it.
 */
async function* parkedEndedStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, by: 'killed' | 'TaskStop', lines: string[] = [], cause: RosterAgent['parkCause'] = a.parkCause): Step {
  const isSessionEnd = hasSessionEnded(a)
  const link = currentLink()
  const o: StopOutcome = link === undefined ? { text: 'the broker is unavailable; leftovers unknown', isEnding: false } : await awaitEnd($, a, link)
  if (a.isEnded) a.isParked = undefined
  await writeLine($, eventLog, { t: 'resumeParkedEnded', agentId: a.agentId, brokerId: a.brokerId ?? null, by, sessionEnded: isSessionEnd, isEnding: o.isEnding, ended: a.isEnded })
  const why = isSessionEnd ? 'this Claude Code session ended' : 'the broker ended it'
  const w = wordsOf(a)
  const text = `${w.stopped} this agent's ${w.agent} was parked when ${parkedWhen(by, cause)}, and its end has begun since (${why}), so no ${w.turn} starts: ${o.text}.${goneOf(w)}`
  return yield* finalStep($, e, a, lines, text, null, endOfStop(a, o))
}

/** How long a resume waits before it asks for its turn again while the park still runs (409 `agent-parking`). */
export const PARKING_RETRY_MS = 1_000

/**
 * How long a continue's cut waits for core's decision on a TaskStop in flight before it parks the
 * agent instead (M2c Task 7i, LC7h-5; moved from `handover.ts` by V2, Task 1): core answers a TaskStop
 * in well under a second when no card or hook holds it; 30 s leaves a person time to answer a card.
 */
export const TASKSTOP_DECISION_MS = 30_000

/** The broker link, running `ensure` once when there is none yet. */
async function linkOrEnsure($: EngineInterface, options: Options): Promise<BrokerLink | undefined> {
  return currentLink() ?? (await reEnsure($, options.brokerPath))
}

/** The account's models: the broker's list now, and one refresh a session for an unlisted override. */
async function readModels($: EngineInterface, options: Options, link: BrokerLink): Promise<ModelListRead> {
  const fetchList = async (path: string): Promise<ModelListRead> => {
    // A broker that ended idle is started again and the list read once more (Install, C2).
    const r = await retryUnreached($, options.brokerPath, currentLink() ?? link, (at) => call<ModelList>($, at, 'GET', path))
    if (r.kind !== 'ok') return { ok: false, why: describe(r), ...(r.kind === 'http' && r.code === 'codex-feature-off' ? { isFeatureOff: true as const } : {}) }
    const wrong = mismatch(SHAPES.ModelList, r.body)
    if (wrong !== undefined) return { ok: false, why: `a reply outside the contract: ${wrong}` }
    // The floor (fix 1, point 1): an entry whose `model` fails it is left out here, before any use.
    return { ok: true, models: floorEntries(r.body.models.filter((m): m is ModelEntry => mismatch(MODEL_ENTRY, m) === undefined)) }
  }
  // The Codex pool, part B: the broker answers the list of the first account that lists codexModel.
  // The option is checked on its raw value before the query is built (fix 1, point 1).
  const c = configuredModel(options.codexModel)
  const q = c.kind === 'ok' ? `codexModel=${encodeURIComponent(c.name)}` : ''
  let read = await fetchList(q ? `/models?${q}` : '/models')
  if (!modelsRefreshed && needsRefresh(read, options.codexModel)) {
    modelsRefreshed = true
    const again = await fetchList(q ? `/models?refresh=1&${q}` : '/models?refresh=1')
    // A list that went off meanwhile decides too: the name is then sent unchecked.
    if (again.ok || again.isFeatureOff === true) read = again
  }
  return read
}

const MODEL_ENTRY = {
  id: 'string',
  model: 'string',
  displayName: 'string',
  isDefault: 'boolean',
  hidden: 'boolean',
  supportedReasoningEfforts: 'array',
  defaultReasoningEffort: 'string',
} as const

// ---------------------------------------------------------------------------------------------
// Emitting a step.

type Step = AsyncGenerator<TurnStepChunk, TurnStepResult>

/** The id of the carrier call a step emits. */
function carrierIdOf(e: TurnStepInput): string {
  return `roster_${e.turnId}_${e.index}`.replace(/[^A-Za-z0-9_-]/g, '_')
}

/**
 * Emits the lines and the carrier call: the agent's next poll. The lines go as one text chunk,
 * but each worker's text before a step (claude-pool step 4, T2, F1) goes as a chunk of its own.
 */
async function* carrierStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, lines: readonly string[]): Step {
  const id = carrierIdOf(e)
  const tool = a.engine === 'claude' ? CLAUDE_CARRIER : CARRIER
  // A Codex agent's step states its latest request too (step 4, T6, U-c).
  const usage = await stepUsage($, e, a)
  const chunks: TurnStepChunk[] = []
  let index = 0
  let run: string[] = []
  const flush = () => {
    if (run.length > 0) chunks.push({ kind: 'text', index: index++, text: run.join('\n') })
    run = []
  }
  for (const line of lines) {
    if (!isStepText(line)) {
      run.push(line)
      continue
    }
    flush()
    chunks.push({ kind: 'text', index: index++, text: String(line) })
  }
  flush()
  chunks.push({ kind: 'tool', index, id, name: tool })
  chunks.push({ kind: 'input', index, json: '{}' })
  chunks.push({ kind: 'stop', stopReason: 'tool_use', usage })
  // A fork's step gives the leaves when it gives this answer (`giveCarrier`).
  if (!isForkAgent(a)) a.carrierCallId = id
  // Step 4, T6, G-c (b): the degraded line is drawn on this carrier's row, not emitted as text.
  if (a.capsLine !== undefined) (a.accountRows ??= []).push([id, a.capsLine])
  a.capsLine = undefined
  for (const c of chunks) {
    await writeLine($, eventLog, { t: 'chunk', agentId: a.agentId, turnId: e.turnId, step: e.index, chunk: c })
    yield c
  }
  return {
    turnId: e.turnId,
    index: e.index,
    answer: lines.join('\n'),
    toolUses: [{ name: tool, input: {} }],
    stopReason: 'tool_use',
    usage,
  }
}

/**
 * A fork's step answers with a carrier call: the leave for one check and the leave for one run of it, both in the
 * act that gives the answer (F1, design 8.4). A step that comes again gives neither.
 */
function giveCarrier(a: RosterAgent, answer: ForkAnswer): void {
  for (const c of answer.chunks) if (c.kind === 'tool' && c.name === CLAUDE_CARRIER) a.carrierCallId = a.carrierCheckId = c.id
}

/** A Claude agent's requests this Claude turn, by `requestUsage` item id (one value each), and the outputs already stated (step 4, T3). */
const requests = new WeakMap<RosterAgent, { byId: Map<string, RequestUsage & { turnId: string }>; stated: number }>()

/**
 * Keeps the `requestUsage` items of the agent's open worker turn from a page of its events (step 4,
 * T3), and a Codex agent's `codex/usage` events of its followed turn, one request each, by seq (T6, U-c).
 */
function noteRequests(a: RosterAgent, events: readonly AgentEvent[]): void {
  for (const x of events) {
    const d = x.data as { type?: unknown; turnId?: unknown; usage?: unknown; params?: { turnId?: unknown; item?: Record<string, unknown> } }
    const codex = d.type === 'codex/usage' ? mapUsage(d.usage as Partial<Usage>, '') : undefined
    const r = codex != null ? { input: codex.input_tokens, cacheRead: codex.cache_read_input_tokens, cacheCreation: 0, output: codex.output_tokens } : d.type === 'item/completed' ? requestOf(d.params?.item) : undefined
    const key = codex != null ? `codex:${x.seq}` : d.params?.item?.id
    const turnId = codex != null ? d.turnId : d.params?.turnId
    if (r === undefined || typeof key !== 'string' || turnId !== a.transcript.turnId) continue
    const kept = requests.get(a) ?? { byId: new Map(), stated: 0 }
    kept.byId.set(key, { ...r, turnId: turnId as string })
    requests.set(a, kept)
  }
}

/** Step 4, T6, U-c: a Codex agent's last request this turn (of Codex turn `turnId` when named), as a stop chunk's usage on `model`; null with none. */
function lastRequest(a: RosterAgent, model: string, turnId?: string): TurnUsage | null {
  const last = [...(requests.get(a)?.byId.values() ?? [])].filter((x) => turnId === undefined || x.turnId === turnId).at(-1)
  return last === undefined ? null : { input_tokens: last.input, cache_read_input_tokens: last.cacheRead, cache_creation_input_tokens: last.cacheCreation, output_tokens: last.output, model }
}

/**
 * A Claude agent's carrier step's usage (step 4, T3): the latest request's input and the outputs
 * since the last step, clamped under 70% of the agent's `contextWindowSize`. None with no request
 * yet, or no window read.
 */
async function stepUsage($: EngineInterface, e: TurnStepInput, a: RosterAgent): Promise<TurnUsage | null> {
  const r = requests.get(a)
  const last = r === undefined ? undefined : [...r.byId.values()].at(-1)
  if (r === undefined || last === undefined) return null
  const window = await windowOf($, a)
  if (window === undefined) return null
  const outputs = [...r.byId.values()].reduce((n, x) => n + x.output, 0)
  const since = Math.max(0, outputs - r.stated)
  r.stated = outputs
  return clampUsage({ input_tokens: last.input, cache_read_input_tokens: last.cacheRead, cache_creation_input_tokens: last.cacheCreation, output_tokens: since, model: e.model }, window)
}

/** The agent's `contextWindowSize` from `$.agent.list()`; undefined when the list throws or it is not a positive safe integer. */
async function windowOf($: EngineInterface, a: RosterAgent): Promise<number | undefined> {
  let window: unknown
  try {
    window = ((await $.agent.list()).find((x) => x.id === a.agentId) as { contextWindowSize?: unknown } | undefined)?.contextWindowSize
  } catch {
    return undefined
  }
  return typeof window === 'number' && Number.isSafeInteger(window) && window > 0 ? window : undefined
}

/**
 * A Claude agent's final usage (step 4, T3): the last request's input of the last worker turn, or
 * that turn's own input when it reported no request, and the turn's outputs, every worker turn's.
 */
function finalUsage(a: RosterAgent, usage: TurnUsage): TurnUsage {
  const ended = a.transcript.turnEnded
  const last = [...(requests.get(a)?.byId.values() ?? [])].filter((x) => x.turnId === ended?.turnId).at(-1)
  const own = mapUsage(ended?.usage, usage.model)
  if (last !== undefined) return { ...usage, input_tokens: last.input, cache_read_input_tokens: last.cacheRead, cache_creation_input_tokens: last.cacheCreation }
  if (own !== null) return { ...usage, input_tokens: own.input_tokens, cache_read_input_tokens: own.cache_read_input_tokens, cache_creation_input_tokens: own.cache_creation_input_tokens }
  return usage
}

/**
 * Emits the lines and an `approve` call for the oldest queued approval, bound to it (Task 2);
 * undefined when every queued approval is already past the broker's own deadline.
 */
async function nextApproveStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, lines: string[]): Promise<Step | undefined> {
  const now = await $.clock.now()
  for (let q = a.approvals.shift(); q !== undefined; q = a.approvals.shift()) {
    const input = approveInput(q.req, a.isNetworkLimited, a.askSandboxOff)
    if (now >= q.deadline) {
      lines.push(`Codex's request for ${describeReq(q.req)} was not put to you: the broker declined it after ${Math.round(q.req.timeoutMs / 1000)} s.`)
      continue
    }
    const id = `roster_${e.turnId}_${e.index}`.replace(/[^A-Za-z0-9_-]/g, '_')
    bindApproval(id, a, q.req, input, q.deadline)
    a.approveCallId = id
    return approveStep($, e, a, lines, id, input)
  }
  return undefined
}

/**
 * A parity ask (owner decision 41, D1; `approval/requested.parityAsk`): Codex asks before a command
 * it would run in its sandbox, or before a patch, because Claude Code would ask before it. Claude
 * Code's own rules decide it as they would decide Bash or Edit: the mod's own check (`relay.ts`
 * `ownDenial`) denies it from this step where it would deny any relayed request (a deny rule, an
 * unpinned version, the mirror failed, core's phrase in Codex's text); where Claude Code's check
 * allows it as native would run it (an allow rule, acceptEdits for an edit in the working directory,
 * a read-only command; only on a version the mirror is measured on), it is allowed from this step,
 * with a line naming why; anything else goes to the card as every relayed request does. Undefined
 * when the oldest queued request is no parity ask (or none is queued): the caller goes on.
 */
async function parityStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, lines: string[]): Promise<Step | undefined> {
  const q = a.approvals[0]
  if (q === undefined || q.req.parityAsk !== true) return undefined
  if ((await $.clock.now()) >= q.deadline) return undefined
  const input = approveInput(q.req, a.isNetworkLimited, a.askSandboxOff)
  const id = `roster_${e.turnId}_${e.index}_parity`.replace(/[^A-Za-z0-9_-]/g, '_')
  bindApproval(id, a, q.req, input, q.deadline)
  const b = bindings.get(id)!
  let allow: { rule?: string } | undefined
  let own: string | undefined
  try {
    // The directory Claude Code's check reads the command in, read in this dispatch (A1, M2c Task 7g).
    const sessionCwd = await $.session.cwd()
    own = await ownDenial($, b, (isAllow, rule) => {
      if (isAllow) allow = { ...(rule === undefined ? {} : { rule }) }
    }, sessionCwd)
    // The check ran awaits after that read; a directory that moved meanwhile (the main loop's own
    // `cd`) is not the one compared (M2c Task 7h, parity-cwd/R1): the allow does not stand.
    if (own === undefined && allow !== undefined && (await $.session.cwd()) !== sessionCwd) {
      void writeLine($, eventLog, { t: 'parityAllowCarded', agentId: a.agentId, approvalId: q.req.approvalId, why: 'the session directory moved while the check ran' })
      allow = undefined
    }
  } catch {
    own = CHECK_FAILED
  }
  // Where Claude Code's allow may not be what a native call meets, it does not stand (M2c Task 7g):
  // the request goes to the card.
  if (own === undefined && allow !== undefined) {
    const why = await allowWontStand($, q.req.kind === 'fileChange' ? ['Edit', 'Write', 'MultiEdit'] : ['Bash'])
    if (why !== undefined) {
      void writeLine($, eventLog, { t: 'parityAllowCarded', agentId: a.agentId, approvalId: q.req.approvalId, why })
      allow = undefined
    }
  }
  if (own === undefined && allow === undefined) {
    // To the card, as any relayed request: the step that follows emits its `approve` call.
    dropBindingOf(b)
    return undefined
  }
  a.approvals.shift()
  const what = describeReq(q.req)
  if (own !== undefined) {
    await denyFromStep($, a, b, own, `Codex's request for ${what}: denied (${own}); the Codex turn continues.`, true)
  } else {
    const by = allow?.rule === undefined ? "Claude Code's permission check allows it" : `Claude Code's rule ${shown(allow.rule, 120)} allows it`
    dropBindingOf(b)
    b.verdict = 'ask'
    await answerApproval($, a, b, 'allow', 'parity allow', 'step', undefined, `Codex asked before running ${what} in its sandbox; ${by}, as it would for Bash or Edit, so Subagent Roster allowed it without a card.`)
  }
  lines.push(...takeLines(a.transcript))
  return carrierStep($, e, a, lines)
}

/**
 * Why Claude Code's allow of a parity ask does not stand here, or undefined (M2c Task 7g; the combined
 * review's mirror-325/F1 and the parity gaps), read where the allow came from:
 * - the session's surfaces are not exactly one local surface (`terminal`, or `desktop`): a session a
 *   server judges (2.1.325's `serverJudgesToolCalls`, which a plugin's query never meets: the
 *   server's PreToolUse hooks run on a native call and can ask a person first) cannot be told apart
 *   from here, so only the surfaces the parity rows ran on stand; a surfaces read that throws does not;
 * - a classic PreToolUse hook in the settings may match the tool (`preToolUseHookMayMatch`): it runs
 *   on a native call, never on the mirrored query.
 */
async function allowWontStand($: EngineInterface, tools: readonly string[]): Promise<string | undefined> {
  let surfaces: readonly string[]
  try {
    surfaces = await $.session.surfaces()
  } catch {
    return 'the session surfaces could not be read'
  }
  if (surfaces.length === 1 && surfaces[0] === 'desktop') return DESKTOP_HOST_HOOKS
  if (surfaces.length !== 1 || surfaces[0] !== 'terminal') return `the session draws on ${surfaces.length === 0 ? 'no surface' : surfaces.join(', ')}, where a server may judge the call`
  const read = await readLayers($)
  // A source whose read threw may hold a PreToolUse hook (M2c Task 7h, parity-cwd/D2: readLayers never
  // throws, so this was a dead branch that let the allow stand).
  if (read.unreadable.length > 0) return `the ${read.unreadable.join(' and ')} settings could not be read, and a PreToolUse hook there may match the call`
  if (preToolUseHookMayMatch(read.layers, tools)) return 'a PreToolUse hook in the settings may match the call, and it never runs on the mirrored check'
  // Another plugin's hooks (M2c Task 7i, A1; the Task 7h review's parity-hooks/ph-1): read where the
  // mod can, carded where it cannot (`pluginhooks.ts`).
  let merged: unknown
  try {
    merged = await $.settings.read()
  } catch {
    return 'the merged settings could not be read, and an enabled plugin may register a PreToolUse hook'
  }
  let configDir: string | undefined
  try {
    configDir = (await $.env.get('CLAUDE_CONFIG_DIR')) || undefined
  } catch {
    configDir = undefined
  }
  if (configDir === undefined) {
    const home = await readHome($)
    configDir = home === undefined ? undefined : `${home.replace(/\/+$/, '')}/.claude`
  }
  // The project folders whose `.claude/skills` may hold skills-dir plugins (M2c Task 7j, ph7i-2): the
  // session's root and its directory now, both when they differ (the strict side).
  const projectDirs: string[] = []
  for (const read of [() => $.session.root(), () => $.session.cwd()]) {
    try {
      const d = await read()
      if (typeof d === 'string' && d.startsWith('/')) projectDirs.push(d)
    } catch {
      // An unread folder adds none; the config dir's own skills folder is still read.
    }
  }
  const why = await pluginHookMayMatch($, tools, merged, configDir, projectDirs)
  if (why !== undefined) return `${why}, and it never runs on the mirrored check`
  return undefined
}

/**
 * Why a parity ask's allow does not stand on Desktop (M2c Task 7h, parity-cwd/D1): Claude Desktop's
 * own bundle registers PreToolUse hook callbacks through the SDK (`app.asar`: a `^Tool$` matcher it
 * builds from a tool list, and the managed MCP policy's hook), which are in no settings source and
 * never run on the mirrored check. Which tools they match was not read conclusively, so the allow
 * goes to the card there.
 */
export const DESKTOP_HOST_HOOKS = "Claude Desktop registers PreToolUse hooks of its own, which the mod cannot read and which never run on the mirrored check"

async function* approveStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, lines: readonly string[], id: string, input: unknown): Step {
  const chunks: TurnStepChunk[] = []
  let index = 0
  if (lines.length > 0) chunks.push({ kind: 'text', index: index++, text: lines.join('\n') })
  chunks.push({ kind: 'tool', index, id, name: APPROVE })
  chunks.push({ kind: 'input', index, json: JSON.stringify(input) })
  chunks.push({ kind: 'stop', stopReason: 'tool_use', usage: null })
  for (const c of chunks) {
    await writeLine($, eventLog, { t: 'chunk', agentId: a.agentId, turnId: e.turnId, step: e.index, chunk: c })
    yield c
  }
  return { turnId: e.turnId, index: e.index, answer: lines.join('\n'), toolUses: [{ name: APPROVE, input }], stopReason: 'tool_use', usage: null }
}

/**
 * The auto-session card's step (Task 2g, `approvestep.ts`): the oldest queued approval, still within
 * the broker's deadline, is relayed by the engine's own model request. The response is read whole:
 * exactly one `approve` call with exactly the input the mod built is passed on unchanged and bound to
 * its id; a decline, an altered input or a step whose shape fails `approveStepShape` is never passed
 * on: the step is replaced by a carrier step and the request is denied from it, with one line
 * (M2c Task 2g). Undefined when every queued approval is past its deadline.
 *
 * The model relays only the request whose input the last carrier result gave it (`a.relayInput`): a
 * request queued behind another (two pending at once, a sub-agent's beside the root's) first gets a
 * carrier step of its own, whose result gives that request's input without polling, so each request
 * gets a model step with its own input and is put to the person, never denied unasked (the Task 2g
 * re-review's O1).
 *
 * Before the model request, the mod's own check is asked what it would deny the call for
 * (`relay.ts` `ownDenial`: a mirrored deny rule, a version whose pass signal is not measured, the
 * mirror failed, core's phrase in Codex's text), and whether anyone can be asked (the approver the
 * check of the very carrier call that gave this request's input named, if it raised one; the
 * approver is per evaluation, so no earlier check decides it: the re-review's N2): when the check
 * would deny, no model request is made and the request is denied with the check's own reason and
 * line (the Task 2g review's M6). A pre-check that throws denies it the same way, with the check's
 * failure reason (`checkCaught`, as the check's own `.catch` answers; the re-review's N1). A model
 * request that fails is never left to the broker's timeout: the request is denied from this step
 * with its line, and the Codex turn goes on (the review's M2).
 */
async function modelApproveStep(
  $: EngineInterface,
  e: TurnStepInput,
  a: RosterAgent,
  next: (e: TurnStepInput) => AsyncGenerator<TurnStepChunk, TurnStepResult>,
): Promise<Step | undefined> {
  const now = await $.clock.now()
  const lines = takeLines(a.transcript)
  let q = a.approvals.shift()
  for (; q !== undefined && now >= q.deadline; q = a.approvals.shift()) {
    lines.push(`Codex's request for ${describeReq(q.req)} was not put to you: the broker declined it after ${Math.round(q.req.timeoutMs / 1000)} s.`)
  }
  if (q === undefined) {
    a.transcript.lines.unshift(...lines)
    return undefined
  }
  // O1: the model has not been given this request's input (it is queued behind one just served, or
  // the carrier that brought it gave another's): a carrier step of its own gives it first.
  const given = a.relayInput?.approvalId === q.req.approvalId ? a.relayInput : undefined
  if (given === undefined) {
    // Its result's `carrier` line names the request (`logCarrier`).
    a.approvals.unshift(q)
    return carrierStep($, e, a, lines)
  }
  a.relayInput = undefined
  const input = approveInput(q.req, a.isNetworkLimited, a.askSandboxOff)
  const req = q.req
  const deadline = q.deadline
  // A binding of its own for each denial sent from this step: no call is ever made for it.
  const stepBinding = (suffix: string) => {
    const id = `roster_${e.turnId}_${e.index}_${suffix}`.replace(/[^A-Za-z0-9_-]/g, '_')
    bindApproval(id, a, req, input, deadline)
    return bindings.get(id)!
  }
  // M6: what the mod's own check would deny, asked before any model request. A throw is the check's
  // own failure, answered as its `.catch` answers it (N1).
  const pre = stepBinding('precheck')
  let failure: string | undefined
  let own: string | undefined
  try {
    own = await ownDenial($, pre)
  } catch (x) {
    failure = errorText(x)
    own = CHECK_FAILED
  }
  const denial = own ?? (given.approver === 'none' ? NOBODY_TO_ASK : undefined)
  if (denial !== undefined) {
    await logApproveStep($, 'skipped', { agentId: a.agentId, approvalId: req.approvalId, kind: req.kind, approver: given.approver ?? null, why: shown(denial, 300), ...(failure === undefined ? {} : { error: shown(failure, 300) }) })
    // The check's own line, as the mod's own step's call gets it when the check denies.
    await denyFromStep($, a, pre, denial, `Codex's request for ${describeReq(req)}: denied (${denial}); the Codex turn continues.`, true)
    lines.push(...takeLines(a.transcript))
    return carrierStep($, e, a, lines)
  }
  dropBindingOf(pre)
  let step: Awaited<ReturnType<typeof runModelStep>>
  try {
    step = await runModelStep($, e, next)
  } catch (x) {
    // M2: the request is answered now, with a line, never left to the broker's own timeout.
    const why = `the step that relays it to you failed (${shown(errorText(x), 200)}), so it was put to nobody`
    await logApproveStep($, 'failed', { agentId: a.agentId, approvalId: req.approvalId, kind: req.kind, turnId: e.turnId, step: e.index, error: shown(errorText(x), 300) })
    await denyFromStep($, a, stepBinding('failed'), why, `Codex's request for ${describeReq(req)} was denied: ${why}. Subagent Roster denied it from this step, and the Codex turn continues.`, false)
    lines.push(...takeLines(a.transcript))
    return carrierStep($, e, a, lines)
  }
  const r = readResponse(step.chunks)
  const calls = r.calls.map((c) => ({ name: c.name, id: c.id, isExact: c.isParsed && canonical(c.input) === canonical(input), ...(c.isParsed ? {} : { unparsed: shown(c.json, 300) }) }))
  const one = r.calls.length === 1 && (r.calls[0]!.name === APPROVE || r.calls[0]!.name === APPROVE_NAME) ? r.calls[0]! : undefined
  await logApproveStep($, 'step', {
    agentId: a.agentId,
    approvalId: req.approvalId,
    kind: req.kind,
    turnId: e.turnId,
    step: e.index,
    model: e.model,
    ms: step.ms,
    calls,
    textLength: r.text.length,
    text: shown(r.text, 300),
    stopReason: r.stopReason,
    usage: r.usage,
    resultUsage: step.result.usage ?? null,
  })
  // The auto-session card's run-time check (`approveStepShape`): a chunk of a kind the d.ts does not
  // document fails the card for the process, and this request is denied.
  const odd = stepShapeError(step.chunks)
  if (odd !== undefined) await markFailed($, 'autoCard', 'approveStepShape', odd, true, a)
  const isExact = one !== undefined && calls[0]!.isExact
  if (odd === undefined && one !== undefined && isExact) {
    // Bound under the model's own id, with the input the mod built: the relay's check and serving
    // hook answer only that call, and only with that input.
    bindApproval(one.id, a, req, input, deadline)
    const b = bindings.get(one.id)
    if (b !== undefined) b.viaModel = true
    a.approveCallId = one.id
    if (lines.length > 0) a.transcript.lines.unshift(...lines)
    return passOn($, e, a, step.chunks, step.result)
  }
  // Nothing of this step is passed on: a call whose input differs is never put to anyone. The deny
  // is sent from this step, and its one line says why and that it was sent now (the Task 2f
  // review's M8).
  const why =
    odd !== undefined
      ? `${odd}, so the auto-session card failed its check`
      : one !== undefined
        ? 'the step that relays it to you changed the request, so it was put to nobody'
        : 'the step that relays it to you made no single approve call, so it was put to nobody'
  await logApproveStep($, 'declined', { agentId: a.agentId, approvalId: req.approvalId, calls: calls.length, isAltered: one !== undefined && !isExact, isShapeFailed: odd !== undefined, stopReason: r.stopReason })
  await denyFromStep($, a, stepBinding('declined'), why, `Codex's request for ${describeReq(req)} was denied: ${why}. Subagent Roster denied it from this step, and the Codex turn continues.`, false)
  // The answer's one line goes out in this very step.
  lines.push(...takeLines(a.transcript))
  return carrierStep($, e, a, lines)
}

/** Passes a model step's chunks on as the engine streamed them, logging each. */
async function* passOn($: EngineInterface, e: TurnStepInput, a: RosterAgent, chunks: readonly TurnStepChunk[], result: TurnStepResult): Step {
  for (const c of chunks) {
    await writeLine($, eventLog, { t: 'chunk', agentId: a.agentId, turnId: e.turnId, step: e.index, chunk: c, model: true })
    yield c
  }
  return result
}

/**
 * The paragraph a final names the commands still running with (Task 5h.C), or undefined. None when
 * the final is the agent's end, or once the mod has read the agent's end, from `agent/ended` or from
 * `GET /agents/{id}` (`isEndRead`, Task 5h.C2): a later final that cannot read it again says nothing
 * the mod knows to be false. Otherwise hedged when the final could not learn the end; none when the
 * mod's own record says the agent ended (a failed create, a 404 or 403 read before); otherwise the
 * commands, hedged after a gap.
 *
 * The read end comes before the `unknown` hedge, which a 404 and a 403 also set `isEnded` for, so
 * `isEnded` cannot stand in for it (re-review R2: neither can it for `agent/ended`).
 *
 * A Workflow's words (`WORKFLOW_ENDS`) are the Claude type's alone: they say that the turn's end
 * parks the worker. A Codex agent's turn end parks nothing, so its commands run on.
 */
function stillRunning(a: RosterAgent, end: FinalEnd | undefined): string | undefined {
  if (end === 'ended' || a.transcript.agentEnded !== undefined || a.isEndRead === true) return undefined
  const w = wordsOf(a)
  const isWorkflow = a.engine === 'claude' && a.workflow !== undefined
  if (end === 'unknown') return runningNote(a.transcript, true, w, isWorkflow)
  if (a.isEnded) return undefined
  return runningNote(a.transcript, false, w, isWorkflow)
}

/**
 * Dogfood D12: each agent's worker-turn end as its engine turn's step 0 found it. A final whose
 * transcript still holds that end read no end of its own (a lost wake, a turn with no spawn), so it
 * has no current count of jobs (fix round 1).
 */
const endAtTurnStart = new WeakMap<RosterAgent, TurnEnded | undefined>()

/** Each agent's current step's abort signal (dogfood D12, fix round 1): a final after an abort is not kept. */
const stepSignals = new WeakMap<RosterAgent, AbortSignal>()

/** The engine turn whose step 0 each agent took last. */
const stepZeroTurns = new WeakMap<RosterAgent, string>()

/** The spawns and messages that a step 0 took. A step 0 clears `pending` only after its first waits. */
const takenTurns = new WeakSet<PendingTurn>()

/**
 * True for a step 0 that comes again, for a turn whose step 0 this Workflow's agent already took, with no
 * new spawn or message. That turn's final, its relay and a retry it owes are still in use, and its create
 * may still run. An agent of an Agent call is no such case: its repeated step 0 can take a wake.
 */
function isRepeatedStepZero(e: TurnStepInput, a: RosterAgent): boolean {
  return a.workflow !== undefined && stepZeroTurns.get(a) === e.turnId && (a.pending === undefined || takenTurns.has(a.pending))
}

/** The text of a turn with no recorded spawn or message. */
function noSpawnText(a: RosterAgent): string {
  const w = wordsOf(a)
  return `${w.failed} no spawn or message was recorded for this turn, so no ${w.turn} was started.`
}

/**
 * The end of a repeated step 0 (`isRepeatedStepZero`): the text and the stop. It records nothing on the
 * agent, so the next step finds the turn as it was.
 */
async function* repeatedStepZero(e: TurnStepInput, a: RosterAgent): Step {
  const text = noSpawnText(a)
  yield { kind: 'text', index: 0, text }
  yield { kind: 'stop', stopReason: 'end_turn', usage: null }
  return { turnId: e.turnId, index: e.index, answer: text, toolUses: [], stopReason: 'end_turn', usage: null }
}

/**
 * Dogfood D12: the jobs a final's turn leaves its agent kept with, else 0. As `isKept` at the turn's
 * end reads it (fix round 1): a background Agent-tool Claude agent, no Workflow, live and not
 * parked, with no continue cut, no stop or kill under way, no abort and no session end, whose own
 * worker turn ended counting jobs, in any status. A count this engine turn did not read is none.
 * What the final cannot see (an abort or a session end after it) still leaves it unkept.
 */
function keptJobs(a: RosterAgent): number {
  if (a.engine !== 'claude' || a.workflow !== undefined || a.backgroundJobs !== true || a.brokerId === undefined) return 0
  if (a.isEnded || a.isEndRead === true || a.isParked === true || a.endingStop !== undefined || a.transcript.agentEnded !== undefined) return 0
  if (a.continuing !== undefined || a.isKilled === true || a.stopInFlight === true) return 0
  if (hasSessionEnded(a) || stepSignals.get(a)?.aborted === true) return 0
  const ended = a.transcript.turnEnded
  if (ended === undefined || ended === endAtTurnStart.get(a)) return 0
  return ended.backgroundTasks ?? 0
}

/**
 * What a stop's or a kill's outcome knows of the agent's end: `ended` when it ended or is ending;
 * absent when the stop did not complete because the broker reports the agent live (its commands
 * still run: re-review R5); otherwise `unknown`.
 */
function endOfStop(a: RosterAgent, o: StopOutcome): FinalEnd | undefined {
  if (a.isEnded || o.isEnding) return 'ended'
  return o.isLive === true ? undefined : 'unknown'
}

/**
 * Whether a final's text is the worker's own answer of a turn that ended `completed`, with no
 * events dropped (the review of Task 1, B1): the transcript's answer, as `finalOfTurn` returns it
 * for such a turn. A failed or interrupted turn, a "possibly incomplete" answer, an agent that
 * ended, and every text the mod makes itself are not.
 */
function isWorkerAnswer(a: RosterAgent, text: string): boolean {
  const t = a.transcript
  return t.agentEnded === undefined && t.turnEnded?.status === 'completed' && !t.gapped && t.answer !== undefined && text === t.answer
}

/** In the place of a final's lines: its text stands alone (`finalStep`). */
const ALONE = 'alone'

/**
 * Emits the final answer and the stop chunk, the only one that carries usage.
 *
 * Under the auto-mode hand-back contract (`a.handback === 'armed'`, Task 5h.A) the final is the
 * answer, a `SubagentHandback` call carrying it as the report, and a tool_use stop with the usage:
 * a delivered report ends the run (`endsTurn`) (row 49). Otherwise it is the answer and an end_turn
 * stop with the usage, as before. A final that a step of the same agent can follow
 * (a Workflow agent, or the hand-back not `off`) is clamped as a step is (owner item 214).
 *
 * While the agent is not known to have ended, the answer is followed by a paragraph naming the
 * commands it still runs (Task 5h.C, row 130; decision 0002 §13), read from the transcript when
 * the final is emitted; under the contract the report carries it too. `end` says what the final
 * knows of the agent's end (`FinalEnd`, `stillRunning`).
 *
 * With `ALONE` in the place of the lines, `text` is the whole final: no line, earlier answer, note or
 * model line stands before or after it.
 */
async function* finalStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, lines: readonly string[] | typeof ALONE, text: string, usage: TurnUsage | null, end?: FinalEnd, reason?: string, isOwn?: () => boolean): Step {
  const isAlone = lines === ALONE
  a.failedReason = reason // the report's reason (Task K4): only what this final's caller recorded, else none
  const hasGoOn = a.final?.isFollowFailure === true && text === a.final.text && text.endsWith(GO_ON)
  // A Workflow agent's answer alone, before the note and the lines: what its relay reads (step 5).
  // Only the worker's own answer of a completed turn (the review of Task 1, B1).
  if (a.workflow !== undefined) a.lastAnswer = isWorkerAnswer(a, text) ? text : undefined
  // A retry turn's end is relayed again, never a final: an end_turn after a refusal throws (step 5, Task 6).
  if (a.workflow !== undefined && a.isRetrying === true) return yield* retryEndStep($, e, a)
  // Dogfood D10 (fix round 1): a failed worker turn's lead stays the result's first characters,
  // before the earlier answers and the lines.
  const isFailed = text.startsWith(FAILED_LEAD)
  if (isFailed) text = text.slice(FAILED_LEAD.length)
  // The answers of this task's earlier worker turns go first (step 4, T4: `heldTurnStep`).
  const earlier = isAlone ? undefined : earlierAnswers.get(a)
  if (!isAlone) earlierAnswers.delete(a)
  if (earlier !== undefined) text = text.trim() === '' ? earlier : `${earlier}\n\n${text}`
  /** The length of `text` where its `GO_ON` ends: only notes come after it, and only lines before it. */
  const goOnAt = text.length
  // Dogfood D12: a turn that leaves its agent kept with jobs does not read as its end. Its worker is
  // not parked, so the still-running note, which says it is, is left out (fix round 1, safety M6).
  const kept = isAlone ? 0 : keptJobs(a)
  const note = isAlone || kept > 0 ? undefined : stillRunning(a, end)
  // A blank answer gets no blank lead-in (Task 5h.C review, M6).
  if (note !== undefined) text = text.trim() === '' ? note : `${text}\n\n${note}`
  if (kept > 0) {
    const notDone = notDoneNote(kept, a.transcript.jobs)
    text = text.trim() === '' ? notDone : `${text}\n\n${notDone}`
  }
  // Dogfood D4: the final of a Codex turn that ended (answered, failed or interrupted) ends with the
  // model that ran: its `turn/ended` names it, else the create's reply did. Text only, never a usage's model.
  // Fix 1: a turn that was started and whose events poll then failed carries it too (`isTurnRun`);
  // a turn's end gives the line once, so a later final that ran no turn (a resume of an ended agent,
  // a stop) carries none; the effort is the one sent, else the one the broker named.
  const turnEnd = a.transcript.turnEnded
  const isFreshEnd = turnEnd !== undefined && a.ranOnTurn !== turnEnd.turnId
  if (!isAlone && a.engine !== 'claude' && a.brokerId !== undefined && (isFreshEnd || a.final?.isTurnRun === true)) {
    if (isFreshEnd) a.ranOnTurn = turnEnd.turnId
    a.runModel = turnEnd?.model ?? a.runModel
    a.runEffort = turnEnd?.effort ?? a.runEffort
    const ran = ranOnLine(a.runModel, a.effort ?? a.runEffort)
    // A blank answer handed back keeps its fixed report before the line (`handbackOf`'s fallback).
    const lead = text.trim() !== '' ? text : a.handback === 'armed' ? HANDBACK_FALLBACK : ''
    text = lead === '' ? ran : `${lead}\n\n${ran}`
  }
  const body = isAlone || lines.length === 0 ? text : `${lines.join('\n')}\n\n${text}`
  const whole = isFailed ? `${FAILED_LEAD}${body}` : body
  // The stand-in id the step ran on, as the parent's `subagent_tokens` reads it (row 49).
  // A step of the same agent can follow this final (a Workflow agent's relay; the hand-back's
  // re-entry, `unknown` too): it is clamped as a step is, and states none with no window read (owner item 214).
  const isFollowed = a.workflow !== undefined || a.handback !== 'off'
  // Step 4, T6, U-c: a Codex final states the last request of the Codex turn that answered (review
  // U3: not the sum over a move's accounts), else its usage as before (a broker with no `codex/usage`);
  // one with no usage of its own (a stop's) the turn's last request, unless a step follows it. After a
  // move in this Claude turn only the answering turn counts: its last request, else its own
  // `turn/ended` (re-review X1), else none, never the source account's (re-review 2, Z1).
  const ended = a.transcript.turnEnded
  const own = a.transcript.movedTurn === undefined ? undefined : (ended?.turnId ?? a.transcript.turnId ?? a.transcript.movedTurn)
  if (usage !== null) usage = a.engine === 'claude' ? { ...finalUsage(a, usage), model: e.model } : (lastRequest(a, e.model, own ?? ended?.turnId) ?? (own === undefined ? { ...usage, model: e.model } : mapUsage(ended?.usage, e.model)))
  else if (a.engine !== 'claude' && !isFollowed) usage = lastRequest(a, e.model, own)
  if (usage !== null && isFollowed) {
    const window = await windowOf($, a)
    usage = window === undefined ? null : clampUsage(usage, window)
  }
  // Fix round 6 (T8-21): an automatic start's cut asks whose step it is again after the final's
  // preparation, its last await, in the step that clears the final and records the stop. A step no
  // longer its own yields a stop only and writes neither. Other callers pass no `isOwn`. Task 9 fix
  // round 2 (T9-5): the emitted mark says the chunks went out, so it is set after them, not here;
  // for the cut it asks again there (T8-21), and a generator closed early sets none.
  if (isOwn !== undefined && !isOwn()) return yield* notOwnEnd(e)
  a.final = undefined
  clearCarrier(a)
  a.restart = undefined
  // The turn is over: its pending `approve` calls are no longer answered.
  a.approveCallId = undefined
  a.approvals = []
  unbindAgent(a.agentId)
  // A6 (T8-2): decided here, and nothing is awaited from here until the first chunk is given out. Every
  // chunk, the hand-back's and the result are built from this one text.
  const { text: answer, end: goOnEnd } = withGoOn(a, whole, hasGoOn ? whole.length - (text.length - goOnAt) : undefined)
  a.lastReport = answer
  a.goOnEnd = goOnEnd
  a.handbackTries = (a.handbackTries ?? 0) + 1
  const out = a.handback === 'armed' ? handbackOf(e, a, answer, answer, usage) : endOf(e, a, answer, usage)
  for (const c of out.chunks) {
    const line = { t: 'chunk', agentId: a.agentId, turnId: e.turnId, step: e.index, chunk: c }
    // The stop, always the last chunk, writes the lines of those before it.
    if (c.kind === 'stop') await writeLine($, eventLog, line)
    else bufferLine(eventLog, line)
    yield c
  }
  // Once its chunks are out. The cut's mark is set only while the step is still its own, read in
  // this same synchronous step: a newer step's mark is never written (T8-21).
  if (isOwn === undefined || isOwn()) a.finalEmitted = true
  return out.result
}

/** A step's chunks and result, built before anything is yielded. */
type Built = { chunks: TurnStepChunk[]; result: TurnStepResult }

/**
 * The end of a step no longer its own (fix round 5, T8-29; fix round 6, T8-21, T8-30): a stop only,
 * with an empty answer. It records no stop on the agent, whose stop is the newer step's.
 */
async function* notOwnEnd(e: TurnStepInput): Step {
  yield { kind: 'stop', stopReason: 'end_turn', usage: null }
  return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
}

/** An end_turn final: the text (when there is one) and the stop. Records the stop on the agent. */
function endOf(e: TurnStepInput, a: RosterAgent, text: string | undefined, usage: TurnUsage | null): Built {
  a.lastStop = 'end_turn'
  const chunks: TurnStepChunk[] = text === undefined ? [] : [{ kind: 'text', index: 0, text }]
  chunks.push({ kind: 'stop', stopReason: 'end_turn', usage })
  return { chunks, result: { turnId: e.turnId, index: e.index, answer: text ?? '', toolUses: [], stopReason: 'end_turn', usage } }
}

/**
 * A hand-back (Task 5h.A): the text shown (when there is one), a `SubagentHandback` call whose
 * `message` is the report (the fixed fallback when it is blank: the engine refuses an empty one),
 * and a tool_use stop. Records the call and the stop on the agent.
 */
function handbackOf(e: TurnStepInput, a: RosterAgent, text: string | undefined, report: string, usage: TurnUsage | null): Built {
  const id = `roster_${e.turnId}_${e.index}`.replace(/[^A-Za-z0-9_-]/g, '_')
  const input = { message: report.trim() === '' ? (a.engine === 'claude' ? CLAUDE_HANDBACK_FALLBACK : HANDBACK_FALLBACK) : report }
  const chunks: TurnStepChunk[] = []
  let index = 0
  if (text !== undefined && text.trim() !== '') chunks.push({ kind: 'text', index: index++, text })
  chunks.push({ kind: 'tool', index, id, name: HANDBACK_TOOL })
  chunks.push({ kind: 'input', index, json: JSON.stringify(input) })
  chunks.push({ kind: 'stop', stopReason: 'tool_use', usage })
  a.handbackCallId = id
  a.lastStop = 'tool_use'
  return { chunks, result: { turnId: e.turnId, index: e.index, answer: text ?? '', toolUses: [{ name: HANDBACK_TOOL, input }], stopReason: 'tool_use', usage } }
}

/**
 * Reads whether Claude Code holds this turn to the hand-back contract (Task 5h.A), from the agent's
 * own messages, records it on the agent and logs it. Never throws: a read that fails is `unknown`.
 */
async function detectHandback($: EngineInterface, e: TurnStepInput, a: RosterAgent): Promise<{ state: HandbackState; source: HandbackSource }> {
  const read = await readMessages($, a.agentId)
  const d: { state: HandbackState; source: HandbackSource } = 'why' in read ? { state: 'unknown', source: read.why } : stateOf(read)
  a.handback = d.state
  await writeLine($, eventLog, { t: 'handback', agentId: a.agentId, turnId: e.turnId, state: d.state, source: d.source })
  return d
}

/**
 * The hand-back's in-use canary (decision 0003 §3): a new Roster agent spawned in auto mode is
 * never a fork (its type is the mod's), so Claude Code's messages carry the hand-back reminder or
 * its countermand (row 124). Neither moves the hand-back to `failed` for the process. A failed
 * hand-back does not run (cost class): the state is read as `unknown`, so the final ends the turn
 * and the report is handed back only once Claude Code bounces it. Logged; never throws.
 */
async function handbackCanary($: EngineInterface, e: TurnStepInput, a: RosterAgent, p: PendingTurn | undefined, read: { source: HandbackSource }): Promise<void> {
  // The parent's mode, not the mode sent: Claude Code arms the hand-back by the parent's auto mode,
  // whatever the Codex agent is sent as (the Task 2b re-review's RR3).
  if (p !== undefined && !p.isResume && (p.parentMode ?? p.mode) === 'auto' && read.source === 'none') {
    await markFailed($, 'handback', 'handbackCanary', "a new auto-mode Roster agent's messages carried neither the hand-back reminder nor its countermand", true, a)
  }
  if (!canAct('handback') && a.handback !== 'unknown') {
    await writeLine($, eventLog, { t: 'handback', agentId: a.agentId, turnId: e.turnId, state: 'unknown', source: 'capability-failed', read: a.handback ?? null })
    a.handback = 'unknown'
  }
}

/**
 * The settings shape canary of one spawn or resume (decision 0003 §3): the sandbox translation and
 * the governance refusal read `checked` when every key is known, `failed` for this read otherwise.
 */
async function settingsShapeCheck($: EngineInterface, layers: Layers): Promise<void> {
  const c = settingsCanary(layers)
  if (c.sandbox === undefined) await markChecked($, 'sandbox', 'settingsShape', 'every settings key it reads is known, of its documented type')
  else await markFailed($, 'sandbox', 'settingsShape', c.sandbox, false)
  if (c.governance === undefined) await markChecked($, 'governance', 'settingsShape', 'every policy key is known, of its documented type')
  else await markFailed($, 'governance', 'settingsShape', c.governance, false)
}

/**
 * The WebFetch probe one spawn's translation asks, recording each probe in `probes`. Its answer is a
 * `$.tool.check` answer: one of a shape the mod does not know is no allow, and fails the sandbox and
 * network translation for the process (M2c Task 2 remediation, I2), so `failClosedSettings` turns
 * the network off for this spawn, the domains no probe decides included. Exported for its unit row:
 * the engine hands a hook's verdict on with its documented fields only.
 */
export function webFetchProbe($: EngineInterface, probes: ProbeRecord[]): (domain: string) => Promise<boolean> {
  return async (domain) => {
    const p = await probeDecision($, domain)
    probes.push({ domain, ...p })
    if (p.shape !== undefined) await markFailed($, 'sandbox', 'toolCheckShape', `Claude Code's permission check of WebFetch answered in a shape it does not know: ${p.shape}`, true)
    return p.decision === 'allow'
  }
}

/**
 * The safety class on what a spawn sends (decision 0003 §3): the sandbox translation and the
 * governance refusal act when `measured` or `checked`, and also when `assumed` (after the settings
 * shape check); otherwise the agent runs sandboxed with the network off (a refusal already stood
 * before this), and a line says why.
 */
function failClosedSettings(s: TurnSettings): TurnSettings {
  const closed = (['sandbox', 'governance'] as const).filter((id) => !canAct(id))
  if (closed.length === 0) return s
  const what = closed.map((id) => (id === 'sandbox' ? 'sandbox and network translation' : 'governance refusal')).join(' and the ')
  const line = `Subagent Roster could not check its ${what} against these settings, so this Codex agent runs sandboxed with the network off.`
  const { developerInstructions: _d, ...rest } = s
  // The settings could not be checked: on the strict side the agent's commands ask too, in a mode
  // whose requests go to the person (owner decision 41; auto and bypassPermissions keep theirs; plan asks
  // anyway since M2c Task 7h, A5: PLAN_ASK, so keeping its reading keeps the ask).
  const isKept = ['auto', 'plan', 'bypassPermissions'].includes(s.mode)
  const ask = isKept || s.ask?.ask === true ? s.ask : { ask: true, why: `Subagent Roster could not check its ${what}` }
  // The denyWrite paths turnSettings carried stay read-only (M2c Task 7g; the combined review's
  // denywrite-desktop/dw-failclosed-drops-denywrite): the strict side never writes more than the
  // measured path.
  const denyWrite = s.sandbox.enabled ? s.sandbox.denyWrite : undefined
  return { ...rest, sandbox: { enabled: true, allowedDomains: [], ...(denyWrite == null || denyWrite.length === 0 ? {} : { denyWrite }) }, lines: s.lines.includes(line) ? s.lines : [...s.lines, line], ...(ask === undefined ? {} : { ask }) }
}

/**
 * A step after the turn's final (Task 5h.A; row 125): the engine re-entered the agent, because it
 * bounced an end_turn under the hand-back contract or a hand-back was not delivered. No Codex poll
 * follows a final. The report is handed back again, with no usage, while the contract may hold
 * (not `off`), the last final was an end_turn (re-entry after it is the bounce) or the hand-back's
 * result says it was not delivered, and the turn has a try left; otherwise the step ends on
 * end_turn with no text and no usage. The enforce text, when readable, also says the contract holds
 * where step 0 read it `off`: it was armed later in the turn (integration review M3, 5j.B NH1).
 */
async function* postFinalStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, options: Options): Step {
  if (a.workflow !== undefined) return yield* workflowReentryStep($, e, a, options)
  const read = await readMessages($, a.agentId)
  const messages = 'why' in read ? undefined : read
  const isHandback = a.lastStop === 'tool_use' && a.handbackCallId !== undefined
  const delivered = !isHandback ? false : messages === undefined ? null : isDelivered(messages, a.handbackCallId!)
  const tries = a.handbackTries ?? 0
  // The contract may also be armed after step 0 read it (the session went to auto during the turn):
  // the engine's enforce text in the messages says it holds (integration review M3, 5j.B NH1).
  const mayHold = a.handback === 'armed' || a.handback === 'unknown' || (messages !== undefined && hasEnforce(messages))
  const isRetry = mayHold && (a.lastStop === 'end_turn' || delivered !== true) && tries < MAX_HANDBACK_TRIES
  await writeLine($, eventLog, {
    t: 'handbackReentry',
    agentId: a.agentId,
    turnId: e.turnId,
    step: e.index,
    state: a.handback ?? null,
    lastStop: a.lastStop ?? null,
    enforce: messages === undefined ? null : hasEnforce(messages),
    delivered,
    tries,
    action: isRetry ? 'handback' : 'end_turn',
  })
  let out: Built
  if (isRetry) {
    a.handbackTries = tries + 1
    // A6 (T8-2): as `finalStep` does, nothing is awaited from here until the first chunk is given out.
    const { text, end } = withGoOn(a, a.lastReport ?? '', a.goOnEnd)
    a.lastReport = text
    a.goOnEnd = end
    out = handbackOf(e, a, undefined, text, null)
  } else {
    out = endOf(e, a, undefined, null)
  }
  for (const c of out.chunks) {
    const line = { t: 'chunk', agentId: a.agentId, turnId: e.turnId, step: e.index, chunk: c }
    if (c.kind === 'stop') await writeLine($, eventLog, line)
    else bufferLine(eventLog, line)
    yield c
  }
  return out.result
}

/**
 * A step after a Workflow agent's final (claude-pool step 5): the engine re-entered it, at the
 * structured-output enforce. The first re-entry after an end_turn final relays the worker's JSON
 * object as a `StructuredOutput` call, with no usage (no request was made), or ends with
 * `WORKFLOW_NO_JSON` (`WORKFLOW_NO_JSON_CODEX` for a Codex agent) when the answer is not one, or
 * with `WORKFLOW_NO_RESULT` when the final was not the worker's own answer of a completed turn
 * (`a.lastAnswer` unset: the review of Task 1, B1); it is sent once per turn. A re-entry after a relay the engine refused (`a.refusal`, recorded by
 * the `StructuredOutput` hook; step 5, Task 6) starts one more turn of the same worker, whose end
 * is relayed again (`retryEndStep`), while this Claude turn has sent fewer than `MAX_RELAYS` relays
 * and the worker is neither parked nor ending. Every other later re-entry ends with an empty
 * end_turn and no usage, so the engine's own cap ends the agent on a refused shape. It reads only
 * `a.lastAnswer`, never the worker. It has no hand-back. It serves both types. They differ in the
 * settings of the retry's turn: a Claude agent's are read new (`startTurnSettings`), a Codex
 * agent's are its own turn's (`ownTurnSettings`).
 */
async function* workflowReentryStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, options: Options): Step {
  // A5a Task 7 (D11, S19; fix round 1, T7-3): the Auto rules a retry's turn carries are read first,
  // before the refusal is taken and the worker judged live, so no read stands between that
  // judgement and the retry. A layer that cannot be read, or rules that cannot be given, post no
  // turn and end it with the owner's text, only where a retry would run.
  // A5a Task 8 (D5, S6): the mode the retry starts in, from one reading asked first, beside the rules' read.
  // Fix round 2 (rule 4; T8-16): the retry's settings are built whole, as at a spawn and at a held
  // message's turn (`startTurnSettings`): one read of the five layers, the chosen mode as the
  // parent's, and every field the layers decide (the sandbox included) read now, none copied.
  // That is the Claude type's. A Codex agent's retry goes on with its turn's own settings.
  const isRetryDue = a.isRelayDone === true && a.refusal !== undefined
  // Fix round 2 (rule 3): the step in which the retry's flow begins.
  const flowSignal = stepSignals.get(a)
  const read = !isRetryDue ? undefined : a.engine === 'claude' ? await startTurnSettings($, a) : ownTurnSettings(a)
  const refusal = a.refusal
  a.refusal = undefined
  if (a.isRelayDone === true && refusal !== undefined) {
    // Fix round 1 (T8-6): the live check stands directly before the act, with no await between
    // them; the decision's line is written after the act.
    const isLive = a.brokerId !== undefined && !a.isEnded && a.isParked !== true && a.endingStop === undefined && a.brokerParked !== true && a.isKilled !== true && a.stopInFlight !== true && !hasSessionEnded(a)
    const relays = a.relays ?? 0
    const action = !isLive ? 'parked' : relays >= MAX_RELAYS ? 'cap' : 'retry'
    const logRetry = () => writeLine($, eventLog, { t: 'workflowRetry', agentId: a.agentId, turnId: e.turnId, step: e.index, relays, action })
    if (action !== 'retry') await logRetry()
    // The owner's text for the rules, or `claudeRefusal`'s (text 3, the sandbox's), ends the retry
    // with no turn. Any other refusal (a layer outside the rules' three that cannot be read, the
    // policy, a denyWrite entry) posts no turn either, as at a held message's turn; the retry ends
    // as a later re-entry does.
    const stop = read !== undefined && !('settings' in read) ? (read.stop ?? read.refusal) : undefined
    if (action === 'retry' && read !== undefined && !('settings' in read)) {
      await logRetry()
      return yield* emitRelay($, e, a, { out: endOf(e, a, stop, null), outcome: 'ended', bytes: null })
    }
    if (action === 'retry') {
      const settingsBefore = a.turnSettings
      const parentBefore = a.turnParentMode
      a.isRetrying = true
      a.isRelayDone = undefined
      a.finalEmitted = false
      a.final = undefined
      a.lastAnswer = undefined
      a.lastStop = undefined
      // A5a Task 8 (S6): the settings that send the chosen mode are the turn's from now on, so a
      // later read of `a.turnSettings` sends it too. The rules travel with this start only, as
      // before (Task 7 carries none on the record).
      const s = read !== undefined && 'settings' in read ? read.settings : undefined
      if (read !== undefined && 'settings' in read) {
        a.turnSettings = withAutoRules(read.settings, undefined)
        a.turnParentMode = read.parentMode
      }
      const p: PendingTurn = { prompt: `${refusal}\n\n${RETRY_SENTENCE}`, mode: s?.mode ?? a.mode ?? 'default', parentMode: a.turnParentMode, toolUseId: a.toolUseId ?? '', isResume: true, settings: s, period: read !== undefined && 'settings' in read ? read.period : undefined }
      // Fix round 2 (rule 3): an automatic start. Cut before its post, it is no retry: the relay is
      // done, and the turn's fields are as they were. Fix round 4 (G3): only while the step is still
      // its own (`isOwn`); it took no message.
      autoStarts.set(p, {
        signal: flowSignal,
        undo: (isOwn) => {
          if (!isOwn) return
          a.isRetrying = undefined
          a.isRelayDone = true
          a.turnSettings = settingsBefore
          a.turnParentMode = parentBefore
        },
      })
      await logRetry()
      return yield* resumeStep($, e, a, p, options)
    }
  }
  let built: { out: Built; outcome: RelayOutcome; bytes: number | null }
  if (a.isRelayDone !== true && a.lastStop === 'end_turn') {
    built = relayOf(e, a)
  } else {
    built = { out: endOf(e, a, undefined, null), outcome: 'ended', bytes: null }
  }
  return yield* emitRelay($, e, a, built)
}

type RelayOutcome = 'relayed' | 'notJson' | 'notCompleted' | 'ended'

/**
 * Whether a parsed value can be written as JSON with each of its numbers. `1e400` is valid JSON, but it
 * reads as an infinite number, which would be written as `null`: a value that the answer does not hold.
 */
function isWritable(value: unknown): boolean {
  const left: unknown[] = [value]
  while (left.length > 0) {
    const x = left.pop()
    if (typeof x === 'number' && !Number.isFinite(x)) return false
    if (typeof x === 'object' && x !== null) for (const inner of Object.values(x)) left.push(inner)
  }
  return true
}

/**
 * The relay of `a.lastAnswer` (step 5): a `StructuredOutput` call with the worker's JSON object, or an
 * end_turn with `WORKFLOW_NO_RESULT` (no answer of a completed turn), or with the text of the
 * agent's type for an answer with no object (`WORKFLOW_NO_JSON`, `WORKFLOW_NO_JSON_CODEX`). An object
 * with a number that cannot be written again (`isWritable`) counts as none. Marks
 * the relay done; a relayed call is recorded with its id and counted (step 5, Task 6).
 */
function relayOf(e: TurnStepInput, a: RosterAgent): { out: Built; outcome: RelayOutcome; bytes: number | null } {
  let out: Built
  let outcome: RelayOutcome
  let bytes: number | null = null
  const found = a.lastAnswer === undefined ? undefined : jsonOfAnswer(a.lastAnswer)
  const o = isWritable(found) ? found : undefined
  if (a.lastAnswer === undefined) {
    out = endOf(e, a, WORKFLOW_NO_RESULT, null)
    outcome = 'notCompleted'
  } else if (o !== undefined) {
    const id = `roster_${e.turnId}_${e.index}`.replace(/[^A-Za-z0-9_-]/g, '_')
    const json = JSON.stringify(o)
    bytes = json.length
    out = {
      chunks: [
        { kind: 'tool', index: 0, id, name: STRUCTURED_OUTPUT_TOOL },
        { kind: 'input', index: 0, json },
        { kind: 'stop', stopReason: 'tool_use', usage: null },
      ],
      result: { turnId: e.turnId, index: e.index, answer: '', toolUses: [{ name: STRUCTURED_OUTPUT_TOOL, input: o }], stopReason: 'tool_use', usage: null },
    }
    a.lastStop = 'tool_use'
    a.relayCallId = id
    a.relays = (a.relays ?? 0) + 1
    outcome = 'relayed'
  } else {
    out = endOf(e, a, a.engine === 'claude' ? WORKFLOW_NO_JSON : WORKFLOW_NO_JSON_CODEX, null)
    outcome = 'notJson'
  }
  a.isRelayDone = true
  return { out, outcome, bytes }
}

/** Logs a Workflow agent's relay step (`workflowResult`) and yields its chunks. */
async function* emitRelay($: EngineInterface, e: TurnStepInput, a: RosterAgent, built: { out: Built; outcome: RelayOutcome; bytes: number | null }): Step {
  await writeLine($, eventLog, { t: 'workflowResult', agentId: a.agentId, turnId: e.turnId, step: e.index, outcome: built.outcome, bytes: built.bytes })
  for (const c of built.out.chunks) {
    await writeLine($, eventLog, { t: 'chunk', agentId: a.agentId, turnId: e.turnId, step: e.index, chunk: c })
    yield c
  }
  return built.out.result
}

/** The answers of a task's earlier worker turns, oldest first, while a held message's turn runs (step 4, T4). */
const earlierAnswers = new WeakMap<RosterAgent, string>()

/**
 * Whether the worker turn whose final is due takes the messages held during it first (claude-pool
 * step 4, T4; gap 5): a Claude agent's own answer of a completed turn (`isWorkerAnswer`), its task
 * still able to take them (`takesHeld`: no Workflow, continue, wait or restart), and the worker live
 * as the Workflow retry's test reads it. Never after an interrupted or failed turn, nor at a limit.
 */
function isHeldTurnDue(a: RosterAgent): boolean {
  const isLive = a.brokerId !== undefined && !a.isEnded && a.isParked !== true && a.endingStop === undefined && a.brokerParked !== true && a.isKilled !== true && a.stopInFlight !== true && !hasSessionEnded(a)
  return (a.held?.length ?? 0) > 0 && takesHeld(a) && isLive && a.final !== undefined && a.final.end === undefined && isWorkerAnswer(a, a.final.text)
}

/**
 * A Claude start's settings with the Auto rules read for it (A5a Task 7, D11): they travel with the
 * pending turn to the body that starts the worker. A Codex agent's settings never hold them.
 */
type StartSettings = TurnSettings & { autoRules?: AutoRules }

/** The `autoRules` field of a start's body: the rules its settings hold, or nothing. */
function autoRulesOf(s: TurnSettings | undefined): { autoRules?: AutoRules } {
  const r = (s as StartSettings | undefined)?.autoRules
  return r === undefined ? {} : { autoRules: r }
}

/** `s` with `rules` as its Auto rules, in place of any it held. */
function withAutoRules(s: TurnSettings, rules: AutoRules | undefined): TurnSettings {
  const base: StartSettings = { ...s }
  delete base.autoRules
  if (rules === undefined) return base
  const out: StartSettings = { ...base, autoRules: rules }
  return out
}

/** A spawn's join, in the form for an agent that exists: T17's sentences become the `…_STOPPED` ones. */
function stoppedOf(j: ReturnType<typeof joinAutoRules>): { rules?: AutoRules } | { stop: string } {
  if ('deny' in j) return { stop: j.deny === AUTO_RULES_LONG_DENY ? AUTO_RULES_LONG_STOPPED : AUTO_RULES_STOPPED }
  return j
}

/** What `startTurnSettings` read: the settings with the parent's mode, or why not. */
type StartTurnRead = { settings: TurnSettings; parentMode?: string; period?: object } | { why: string; stop?: string; refusal?: string }

/**
 * The settings of a start with no spawn of its own, read when it is due, as the spawn hook reads
 * them (T4's fix round, F2): the five layers, `policyRefusal`, and `claudeRefusal` on the sandbox
 * and the translated mode, with the Auto rules of that read (A5a Task 7, D11). A held message's
 * turn, a Workflow retry and a limit continue all build theirs here (fix round 2, rule 4; T8-16):
 * nothing the layers decide is copied from an earlier turn's settings. The parent's mode is the one
 * `startModeOf` chooses from a reading asked first (A5a Task 8, D5; S6), or for an agent the mod
 * does not follow, the one recorded at the spawn (`a.turnParentMode`), returned with the settings
 * on success. `why` on a refusal or a read that failed; `stop`, the
 * owner's text a held turn shows after the worker's answer; `refusal`, `claudeRefusal`'s text. It
 * assigns no turn field: its caller checks again after it (fix round 1, T8-6). A Claude agent's
 * alone: a Codex agent's retry takes `ownTurnSettings`.
 */
async function startTurnSettings($: EngineInterface, a: RosterAgent): Promise<StartTurnRead> {
  // A5a Task 8: the reading first, with the other reads, before anything is decided. Fix round 4:
  // the choice's spawn period goes with the settings, for the body that posts them (`postedMode`).
  const choice = await startModeOf($, a)
  const parentMode = choice?.mode ?? a.turnParentMode
  const read = await readLayers($)
  const webfetch = await webFetchPresence($)
  const recordAt = { toolUseId: a.toolUseId ?? '', resume: a.agentId }
  if (read.error !== undefined) {
    noteSandboxHold(read.layers, read.unreadable)
    await writeLine($, eventLog, settingsRecord(read, [], recordAt, webfetch))
    // A5a Task 7 (S19): a layer whose Auto rules a worker takes stops the agent with the owner's text.
    if (AUTO_RULES_SOURCES.some((source) => read.unreadable.includes(source))) return { why: 'autoRules', stop: AUTO_RULES_STOPPED }
    return { why: 'unreadable' }
  }
  const layers = read.layers
  await settingsShapeCheck($, layers)
  if (webfetch.shape !== undefined) await markFailed($, 'sandbox', 'toolListShape', `Claude Code's tool list answered in a shape it does not know: ${webfetch.shape}`, true)
  const refusal = policyRefusal(layers.policy, true)
  if (refusal !== undefined) {
    await writeLine($, eventLog, settingsRecord(read, [], recordAt, webfetch))
    return { why: 'policy' }
  }
  const probes: ProbeRecord[] = []
  const home = await readHome($)
  const translated = await turnSettings(layers, parentMode, webFetchProbe($, probes), webfetch.state, home, await denyWriteRoots($, home, a.cwd))
  const settings = failClosedSettings(translated)
  noteParity($, settings.ask)
  await writeLine($, eventLog, settingsRecord(read, probes, recordAt, webfetch))
  const modeWhy = claudeRefusal(parentMode ?? 'default', settings, settings !== translated, a.kind)
  // Fix round 1 (T8-11): when the settings turn the chosen mode into another one, text 3 reaches the
  // person after the worker's answer, as the rules' stop does. Its other refusals (the sandbox) keep
  // their path: the final is the worker's answer, and a resume gives the reason.
  if (modeWhy !== undefined) return parentMode !== undefined && WORKER_MODES.includes(parentMode) && settings.mode !== parentMode ? { why: 'claudeMode', stop: modeWhy, refusal: modeWhy } : { why: 'claudeMode', refusal: modeWhy }
  if (settings.refusal !== undefined) return { why: 'denyWrite' }
  // A5a Task 7 (D11): the turn carries the Auto rules of this read.
  const rules = stoppedOf(joinAutoRules(layers))
  if ('stop' in rules) return { why: 'autoRules', stop: rules.stop }
  // Fix round 1 (T8-6): the turn's fields are assigned by `heldTurnStep`, after the check that follows this read.
  return { settings: withAutoRules(settings, rules.rules), parentMode, period: choice?.period }
}

/**
 * The settings of a Codex agent's Workflow retry: those its Claude turn began with
 * (`a.turnSettings`), in the mode of its last Codex turn (`a.mode`), as `continueInAuto` sends
 * them. No layer is read, and `claudeRefusal` is not asked: its rules are a Claude worker's. With
 * no settings recorded there is no turn to post.
 */
function ownTurnSettings(a: RosterAgent): StartTurnRead {
  if (a.turnSettings === undefined) return { why: 'unrecorded' }
  return { settings: { ...a.turnSettings, mode: a.mode }, parentMode: a.turnParentMode }
}

/**
 * One more worker turn of the same task with the held messages (claude-pool step 4, T4; gap 5),
 * started as the Workflow retry starts its own: a follow-up (`POST /agents/{id}/turns`) inside this
 * Claude turn, with the settings `startTurnSettings` read for it. The completed turn's answer goes
 * ahead of the next one's in the final (`finalStep`), and its usage is added to the next turn's
 * (`switchedUsage`, as a continue's).
 */
async function* heldTurnStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, options: Options, s: TurnSettings, parentMode: string | undefined, period: object | undefined): Step {
  const final = a.final!
  const first = final.text
  const before = earlierAnswers.get(a)
  const usageBefore = a.switchedUsage
  const settingsBefore = a.turnSettings
  const parentBefore = a.turnParentMode
  const taken = [...(a.held ?? [])]
  earlierAnswers.set(a, before === undefined ? first : `${before}\n\n${first}`)
  a.switchedUsage = addUsage(a.switchedUsage, a.transcript.turnEnded?.usage) ?? undefined
  a.final = undefined
  const held = takeHeld(a, '')
  const line = `${held.count === 1 ? 'A message from the main conversation, sent during this task, starts' : `${held.count} messages from the main conversation, sent during this task, start`} one more turn of it.`
  a.transcript.lines.push(line)
  a.turnSettings = s
  a.turnParentMode = parentMode
  const p: PendingTurn = { prompt: held.prompt, mode: s.mode, parentMode: a.turnParentMode, toolUseId: a.toolUseId ?? '', isResume: true, settings: s, period }
  // Fix round 2 (rule 3): an automatic start. Its flow began in this step (the caller checked that
  // the step is still its own). Cut before its post, it puts the messages back as held, in their
  // order ahead of any held since. Fix round 4 (G3): the final and the turn's fields go back only
  // while the step is still its own (`isOwn`).
  autoStarts.set(p, {
    signal: stepSignals.get(a),
    undo: (isOwn) => {
      a.held = [...taken, ...(a.held ?? [])]
      if (!isOwn) return
      a.final ??= final
      if (before === undefined) earlierAnswers.delete(a)
      else earlierAnswers.set(a, before)
      a.switchedUsage = usageBefore
      a.turnSettings = settingsBefore
      a.turnParentMode = parentBefore
      const i = a.transcript.lines.lastIndexOf(line)
      if (i >= 0) a.transcript.lines.splice(i, 1)
    },
  })
  await writeLine($, eventLog, { t: 'heldTurn', agentId: a.agentId, turnId: e.turnId, step: e.index, held: held.count })
  return yield* resumeStep($, e, a, p, options)
}

/**
 * The end of a retry turn (step 5, Task 6): never a final. The worker's own answer of a completed
 * turn is relayed as a `StructuredOutput` call; a turn that failed, was interrupted or ended at a
 * limit the continue did not serve ends with `WORKFLOW_NO_RESULT`, and an answer with no JSON object
 * with the text of the agent's type (`relayOf`). No earlier answer is relayed: `finalStep` set
 * `a.lastAnswer` from this turn alone. The turn's lines and still-running note stay out of the relay, as at the first one.
 */
async function* retryEndStep($: EngineInterface, e: TurnStepInput, a: RosterAgent): Step {
  a.isRetrying = undefined
  a.final = undefined
  clearCarrier(a)
  a.restart = undefined
  a.approveCallId = undefined
  a.approvals = []
  unbindAgent(a.agentId)
  const out = yield* emitRelay($, e, a, relayOf(e, a))
  a.finalEmitted = true
  return out
}

/**
 * The text a resume of a gone agent ends with, in the agent's words (claude-pool step 5, Task 3):
 * a Workflow agent is never resumed, so only an Agent-tool agent is told of a new Agent spawn.
 */
function goneOf(w: Words): string {
  return ` The ${w.engine}thread is gone; a new Agent spawn starts a fresh agent.`
}

/** How a step ends whose carrier call something refused before it ran, in the agent's words (claude-pool step 5, Task 3). */
function refusedCarrier(a: RosterAgent): string {
  const w = wordsOf(a)
  return `${w.failed} the ${a.engine === 'claude' ? CLAUDE_CARRIER_NAME : CARRIER_NAME} tool call was refused before it ran, so this agent could not follow its ${w.turn}; the ${w.turn} may still be running.`
}

/**
 * How a resume of an agent this process has no record of ends (Task 5f.3; decision 0002 §13 "An
 * agent from another process"): another process of the conversation started it, and the session
 * nonce lives in memory only (§12), so this process cannot reach it. Its own end comes with that
 * session's end or its lease (90 s, §8).
 */
export const FOREIGN =
  "Codex turn failed: this Claude Code process has no record of this agent's Codex agent; it was started by another process of this conversation (resumed, forked, moved to the background, or the mod reloaded). This process cannot reach it. If it is still running, it ends when that earlier session ends or within a few minutes of its last heartbeat. A new Agent spawn starts a fresh agent."
/**
 * The whole final of a turn that the broker refused with 409 `change-open`: an earlier change of the
 * agent's Codex thread has no answer yet, and nothing of this turn was sent.
 */
export const CHANGE_OPEN =
  "Codex turn failed: Codex has not yet answered an earlier request about this agent, so this turn did not run. Send a message in a moment. If this stays so, start a new agent."
/**
 * The whole final of a turn that the broker refused with 409 `reload-failed`: the agent ran at full
 * access, and the broker has no proof that its thread was reloaded with the turn's sandbox.
 */
export const RELOAD_FAILED =
  'Codex turn failed: this agent started in Bypass permissions, and Roster could not verify that its change to the sandbox is complete, so this turn did not run. A later message can try again.'
/** What a turn's start says, after the agent's own words, when the broker refused it with 409 `signin-busy` (S4, 6.9). */
const SIGNIN_TURN = "this agent's account is being signed in again, so this turn did not run. Send the message again when the account is signed in again."
/** The same for a continue, after a usage limit or a mode refusal: a part of the turn ran before it. */
const SIGNIN_CONTINUE = "this agent's account is being signed in again, so the turn could not go on. What it did so far stays. Send a message to go on when the account is signed in again."
/**
 * The codes of a refused turn start, or of a refused continue, whose final is one text alone (`ALONE`): the
 * turn did not run, so no line about how it runs stands beside the text. The text is looked up by the code
 * and by the route that was refused.
 */
const FINAL_ALONE: ReadonlyMap<string, (w: Words, route: 'turn' | 'continue') => string> = new Map([
  ['change-open', () => CHANGE_OPEN],
  ['reload-failed', () => RELOAD_FAILED],
  ['signin-busy', (w: Words, route: 'turn' | 'continue') => `${w.failed} ${route === 'turn' ? SIGNIN_TURN : SIGNIN_CONTINUE}`],
])
/**
 * How a later step of a Roster agent the mod has no record of ends: the mod was reloaded mid-turn
 * (row 118). In the words of the type the agent is listed with (claude-pool step 5, Task 3, B1).
 */
export const RELOADED = (w: Words): string =>
  `${w.failed} the Subagent Roster mod was reloaded during this turn, so this Claude Code process has no record of this agent's ${w.agent} and cannot follow or reach it. If it is still running, it ends when the session that started it ends or within about 90 s of its last heartbeat. A new Agent spawn starts a fresh agent.`
// The resume texts below take the agent's words (claude-pool step 5, Task 3).
/** How a resume ends while an earlier turn's create is in flight under a TaskStop (remediation, finding 1). */
function resumeStoppedCreate(w: Words): string {
  return `${w.stopped} TaskStop stopped this agent while its ${w.agent} was being created; once the create lands its ${w.agent} is stopped, so there is no ${w.turn} to resume. A new Agent spawn starts a fresh agent.`
}
/** How a resume ends while an earlier turn's create is in flight after Claude Code killed the agent (Task 5h.B). */
export function resumeKilledCreate(w: Words): string {
  return `${w.stopped} Claude Code killed this agent while its ${w.agent} was being created; once the create lands its ${w.agent} is stopped, so there is no ${w.turn} to resume. A new Agent spawn starts a fresh agent.`
}
/**
 * How a resume ends once an abort Claude Code reported `killed` stopped the Codex agent (Task 5h.B;
 * owner decision 15): the agent ended, whatever the person types into its view (a known limit, M2c).
 */
function resumeKilled(w: Words): string {
  return `${w.stopped} Claude Code killed this agent, so its ${w.agent} was stopped: `
}
/**
 * How a resume ends when the stop of a killed agent's Codex agent did not complete, its retry from
 * this resume included (review finding 3); the failure follows. No Codex turn is started.
 */
export function resumeKillFailed(w: Words): string {
  return `${w.stopped} Claude Code killed this agent, and stopping its ${w.agent} did not complete: `
}
export function killFailedAfter(w: Words): string {
  return ` No ${w.turn} was started. The next message to this agent, or a TaskStop, tries the stop again; otherwise the ${w.agent} is stopped when this session ends.`
}
/** How a resume ends when Claude Code killed the agent before its Codex agent was created (review finding 2). */
function resumeKilledNone(w: Words): string {
  return `${w.stopped} Claude Code killed this agent before its ${w.agent} was created, so none was created and there is no ${w.turn} to resume. A new Agent spawn starts a fresh agent.`
}
/** How a resume of an agent whose create failed (a record of this process, with no Codex agent) ends. */
function neverCreated(w: Words): string {
  return `${w.failed} this agent's ${w.agent} was never created (its create failed, or never ran), so there is no ${w.engine}thread to resume. A new Agent spawn starts a fresh agent.`
}

/**
 * The final of a turn whose post got no answer, though the broker may have read it, and whose agent is
 * alive: the turn may be running, so nothing is said of the thread or of a message to send again.
 */
function unansweredTurn(w: Words, status: string): string {
  return `${w.failed} the last request for this ${w.turn} got no answer from the broker, which reports this agent ${status}; the ${w.turn} may still be running.`
}

/**
 * The final answer for an agent the broker no longer serves: from `GET /agents/{id}`. `refused` is the
 * answer to a resume's turn post, which sent the caller here; a poll and a wait name none.
 *
 * After a resume's post, a final of a Codex agent says that its thread is gone (`goneOf`) only when the
 * agent ended or the broker has no record of it. A Claude agent's finals all say it.
 */
async function endFromState(
  $: EngineInterface,
  options: Options,
  a: RosterAgent,
  link: BrokerLink,
  refused?: Reply<unknown>,
): Promise<{ text: string; isEnding: boolean; state?: AgentState; end?: FinalEnd }> {
  const w = wordsOf(a)
  const context = refused === undefined ? '' : goneOf(w)
  const contextAlive = a.engine === 'claude' ? context : ''
  // A broker that ended idle is started again and the agent read there (Install, C2).
  const r = await retryUnreached($, options.brokerPath, link, (at) => callAgent<AgentState>($, at, 'GET', `/agents/${a.brokerId}`, undefined, a.from))
  await logCall($, a, 'GetAgent', r, r.kind === 'ok' ? { state: r.body.status, endStatus: r.body.endStatus ?? null, endReason: r.body.endReason ?? null } : {})
  if (r.kind === 'ok') {
    const s = r.body
    const wrong = mismatch(SHAPES.AgentState, s)
    if (wrong !== undefined) return { text: `${w.failed} the broker's agent reply is outside the contract (${wrong}); leftovers unknown.${contextAlive}`, isEnding: false, end: 'unknown' }
    if (s.status === 'ended') {
      // Recorded, so a later TaskStop names this end (review P3).
      recordStateEnd(a, s)
      return { text: finalOfState(s, context, w), isEnding: false, state: s, end: 'ended' }
    }
    if (s.status === 'ending') return { text: '', isEnding: true, state: s }
    if (a.engine !== 'claude' && refused?.kind === 'down' && !isUnreached(refused)) return { text: unansweredTurn(w, s.status), isEnding: false, state: s, end: 'unsaid' }
    return { text: `${w.failed} the broker reports this agent ${s.status}, but it refused the turn.${contextAlive}`, isEnding: false, state: s }
  }
  if (r.kind === 'http' && r.status === 404) {
    recordNoRecord(a, r)
    return { text: `${w.failed} the broker has no record of this agent (${describe(r)}); leftovers unknown.${context}`, isEnding: false, end: 'unknown' }
  }
  if (r.kind === 'http' && r.status === 403) {
    a.isEnded = true
    return { text: `${w.failed} ${describe(r)}; this session does not own the ${w.agent}; leftovers unknown.${contextAlive}`, isEnding: false, end: 'unknown' }
  }
  if (r.kind === 'down' || r.kind === 'unauthorized') {
    const again = await reEnsure($, options.brokerPath)
    if (again === undefined) return { text: `${w.failed} the broker is unavailable (leftovers unknown).`, isEnding: false, end: 'unknown' }
    return { text: '', isEnding: true }
  }
  return { text: `${w.failed} reading the agent's end failed (${describe(r)}); leftovers unknown.${contextAlive}`, isEnding: false, end: 'unknown' }
}

// ---------------------------------------------------------------------------------------------
// Step 0.

/** The lines a turn starts with from its settings: the governance lines once per agent, then this turn's. */
function settingsLines(a: RosterAgent, s: TurnSettings): string[] {
  // A Claude agent gets none: they are the Codex sandbox's and governance's lines (decision 0008 §5 (a)).
  if (a.engine === 'claude') return []
  const lines = a.isGoverned === true ? [] : [...s.governance]
  a.isGoverned = true
  return [...lines, ...s.lines]
}

/** Logs the deny rules a create or turn sent (`denyRules`). */
async function logDenyRules($: EngineInterface, a: RosterAgent, route: string, rules: readonly string[]): Promise<void> {
  await writeLine($, eventLog, { t: 'denyRules', sentWith: route, agentId: a.agentId, brokerId: a.brokerId ?? null, rules })
}

async function* createStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, p: PendingTurn, options: Options): Step {
  // P6 fix 3 (owner item 373): a create whose call the first step could not tell from another with
  // the same prompt never runs on the other call's values: refused before any broker call.
  const unsure = unsureOf.get(a)
  if (unsure !== undefined) return yield* finalStep($, e, a, [], `${wordsOf(a).failed} ${unsure}`, null)
  if (a.engine === 'claude') return yield* claudeCreateStep($, e, a, p, options)
  // C1: the effort that a Workflow's script named, by the rules of an Agent call. Beside a first line with
  // another level `max` is refused, and any other level gives way to the line. `max` stands where a first
  // line's effort does, so it is sent whatever the model list says. The others stand where a call's level does.
  const named = await scriptEffort($, e, a)
  const line = a.codexAsk?.effort
  if (named === 'max' && line !== undefined && line !== 'max') return yield* finalStep($, e, a, [], TWO_EFFORTS_DENY, null)
  const ask = named === 'max' ? { ...a.codexAsk, effort: named } : a.codexAsk
  // The agent's own cwd: under `isolation: "worktree"` the worktree (unmeasured; plan M2b).
  const cwd = await $.session.cwd()
  // Install, C3 (`pair.ts`): an update read at a create, and a session an update broke starts none
  // (its pair's broker file removed, even while that broker still runs).
  await checkOrphaned($)
  await checkPairFiles($)
  const blocked = sessionBlock()
  if (blocked !== undefined) return yield* finalStep($, e, a, [], `${wordsOf(a).failed} ${blocked} No ${wordsOf(a).agent} was created.`, null)
  const link = await linkOrEnsure($, options)
  if (link === undefined) return yield* finalStep($, e, a, [], 'Codex turn failed: the broker is unavailable, so no Codex agent was created.', null)
  const read = await readModels($, options, link)
  const choice = chooseModel(read, options.codexModel, options.codexEffort, named ?? a.agentEffort, ask)
  const s = p.settings ?? unreadSettings(p.mode)
  const lines = [...settingsLines(a, s), ...choice.lines]
  return yield* postCreate($, e, a, { cwd, prompt: p.prompt, settings: s, model: choice.model, effort: choice.effort }, currentLink() ?? link, options, lines)
}

/**
 * A `subagent-roster:claude` agent's create (decision 0008 §5 (a)): the worker runs in the Agent
 * call's cwd (else the session's), with the call's model (else the parent's) and effort. For a
 * Workflow's agent both are the script's: the model from its spawn, the effort from this step. It
 * reads no Codex model list.
 */
async function* claudeCreateStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, p: PendingTurn, options: Options): Step {
  try {
    // The session the worker belongs to is the one every call states (`broker.ts`, E2).
    const id: unknown = await $.session.id()
    if (typeof id !== 'string') throw new Error(`the session id is ${id === null ? 'null' : typeof id}`)
    // The native-rerun guard's mark (decision 0008), before the create: a process that later meets
    // this agent with no record of it refuses to rerun it natively.
    await markPooled($, a.agentId)
  } catch (x) {
    return yield* finalStep($, e, a, [], NOT_RECORDED(errorText(x)), null)
  }
  const folder = await claudeFolder($, a, options)
  if ('failed' in folder) return yield* finalStep($, e, a, [], folder.failed, null)
  const { cwd } = folder
  const named = await scriptEffort($, e, a)
  const link = await claudeLink($, options)
  if ('failed' in link) return yield* finalStep($, e, a, [], link.failed, null)
  const args = { cwd, prompt: p.prompt, settings: p.settings ?? unreadSettings(p.mode), model: a.model, effort: workerEffort(named ?? a.callEffort ?? a.agentEffort, DEFINITION_EFFORT), isClaude: true as const }
  return yield* postCreate($, e, a, args, link, options, [])
}

/** How a Claude agent's step 0 ends when the mod could not write its record. */
const NOT_RECORDED = (why: string): string => `Turn failed: Subagent Roster could not record this agent (${why}), so no worker was created.`

/** The folder of a Claude create, or why there is none. */
async function claudeFolder($: EngineInterface, a: RosterAgent, options: Options): Promise<{ readonly cwd: string } | { readonly failed: string }> {
  // Mode 2 (step 4, part C): an isolated call's worker runs in its own worktree, never the session's
  // folder. The list is read for every Claude create, so a missed `tool.call` join still finds the
  // worktree; a joined isolated call with none listed fails (T1's fix round, F1). The mode is the one
  // recorded at the agent's spawn (pane D3, fix A); only an agent with no record reads the current one.
  const listed = (a.spawnedInPool ?? isPoolMode(currentSettings(options))) ? await worktreeOf($, a.agentId) : undefined
  const cwd = listed ?? (a.isolated === true ? undefined : (a.cwd ?? (await $.session.cwd())))
  return cwd === undefined ? { failed: `${CLAUDE_WORDS.failed} the ${a.kind ?? CLAUDE_TYPE} agent was asked to work in its own worktree, and no worktree folder was found for it, so no worker was started.` } : { cwd }
}

/** The broker that a Claude create goes to, or why it goes to none. `isOn` is read right before a broker may be started: false, and none is. */
async function claudeLink($: EngineInterface, options: Options, isOn: () => boolean = () => true): Promise<BrokerLink | { readonly failed: string }> {
  // Install, C3 (`pair.ts`): an update read at a create, and a session an update broke starts none
  // (its pair's broker file removed, even while that broker still runs).
  await checkOrphaned($)
  await checkPairFiles($)
  const blocked = sessionBlock()
  if (blocked !== undefined) return { failed: `${CLAUDE_WORDS.failed} ${blocked} No ${CLAUDE_WORDS.agent} was created.` }
  return (isOn() ? await linkOrEnsure($, options) : undefined) ?? { failed: `${CLAUDE_WORDS.failed} the broker is unavailable, so no ${CLAUDE_WORDS.agent} was created.` }
}

/**
 * The start of a fork that the pool takes (F1; design 8.1 and 8.2, steps 9 to 14), in the hook that holds
 * its step 0. After each wait it reads whether the start is still open (`mayForkGoOn`), and what ended it
 * comes before what the wait brought. It calls no model: a start that failed `clean` is left to the step hook
 * (`cleanText`), which hands the fork on or ends it.
 */
async function* forkStart($: EngineInterface, e: TurnStepInput, a: RosterAgent, start: ForkStart, p: PendingTurn, options: Options, signal: ForkStart['signal']): Step {
  start.signal = signal
  const ready = await forkReady($, e, a, start, p, options)
  if (!('kind' in ready)) return yield* postCreate($, e, a, ready.args, ready.link, options, [])
  return yield* (ready.kind === 'clean' ? leaveClean(e, start, ready.text) : endFork($, e, a, start, ready.text))
}

/** What a fork's create needs, once its mark is set, this instance is proved to be loaded and 300 ms have passed since the spawn; else how the start ended. */
async function forkReady($: EngineInterface, e: TurnStepInput, a: RosterAgent, start: ForkStart, p: PendingTurn, options: Options): Promise<{ readonly args: CreateArgs; readonly link: BrokerLink } | Exclude<ForkCreate, { kind: 'served' }>> {
  const isOn = () => mayForkGoOn(a, start)
  const left = async () => ({ kind: 'ended' as const, text: await forkEndText($, a, start) })
  // 1. The mark. The spawn hook began its write at the reply. Not known to be set: nothing is posted.
  const isMarked = await start.marked
  if (!isOn()) return left()
  if (isMarked !== true) {
    start.isUnprompted = true
    return { kind: isForkClean(a, start) ? 'clean' : 'ended', text: NOT_RECORDED('its mark was not set') }
  }
  // 2. The reads of every Claude create, with their texts.
  let id: unknown
  try {
    id = await $.session.id()
  } catch (x) {
    return isOn() ? { kind: 'ended', text: NOT_RECORDED(errorText(x)) } : left()
  }
  if (!isOn()) return left()
  if (typeof id !== 'string') return { kind: 'ended', text: NOT_RECORDED(`the session id is ${id === null ? 'null' : typeof id}`) }
  const folder = await claudeFolder($, a, options)
  if (!isOn()) return left()
  if ('failed' in folder) return { kind: 'ended', text: folder.failed }
  // A variable that cannot be read counts as set. Its value is never logged.
  const isSetByEnv = await $.env.get('CLAUDE_CODE_EFFORT_LEVEL').then(Boolean, () => true)
  if (!isOn()) return left()
  const link = await claudeLink($, options, isOn)
  if (!isOn()) return left()
  if ('failed' in link) return { kind: 'ended', text: link.failed }
  // 3. The proof that this instance is loaded, begun only now that the mark is set, beside the rest of the 300 ms.
  const waited = $.clock.now().then((now) => {
    // At most the whole of it, also when the clock was set back.
    const ms = Math.min(FORK_CREATE_WAIT_MS, start.spawnedAtMs + FORK_CREATE_WAIT_MS - now)
    return ms > 0 ? $.clock.sleep(ms) : undefined
  })
  let proof: Awaited<ReturnType<typeof proveLoaded>>
  try {
    ;[proof] = await Promise.all([proveLoaded($), waited])
  } catch (x) {
    // The clock's wait was cut. Without it nothing is posted.
    if (isOn()) throw x
    return left()
  }
  if (!isOn()) return left()
  if (proof !== 'yes') return { kind: 'ended', text: FORK_NOT_PROVED[proof] }
  const args: CreateArgs = { cwd: folder.cwd, prompt: forkPrompt(p.prompt), settings: p.settings ?? unreadSettings(p.mode), model: start.parentModel, effort: forkEffort(e.effort, isSetByEnv), isClaude: true, fork: start }
  return { args, link: currentLink() ?? link }
}

/** Whether a fork's start may go on (`isForkOpen`). A session that is over ends it too, also one whose end no event told. */
function mayForkGoOn(a: RosterAgent, start: ForkStart): boolean {
  if (a.from?.session.left !== undefined) decideFork(start, 'ended')
  return isForkOpen(start)
}

/**
 * Whether a failed start is `clean` (8.1): it is open, no create of it is in flight, no worker got the task, and
 * this instance was not found to be replaced, by the start's own looks or by any other call of the mod. An answer
 * from before an `await` decides nothing: the step that hands the fork on asks again (`forkToNative`).
 */
function isForkClean(a: RosterAgent, start: ForkStart): boolean {
  return mayForkGoOn(a, start) && a.creating === undefined && start.isUnprompted === true && start.isUnproved !== true && !isFoundReplaced() && goneAs(a.from?.session.id) === undefined
}

/**
 * The result of a fork whose start was ended from outside (design 9.3), by what ended it. `failed`: the text
 * of its create, once one was posted: the four texts of today say that no worker was created. An abort that
 * nothing explains yet, and any that is no stop, no kill, no session's end and no continuation, is
 * `FORK_STEP_ENDED`.
 */
async function forkEndText($: EngineInterface, a: RosterAgent, start: ForkStart, failed?: string): Promise<string> {
  // An abort under way reads what Claude Code says of the agent.
  await awaitCreateHold($, a)
  const w = CLAUDE_WORDS
  if (start.isStopped === true) return failed ?? CREATE_ABANDONED(w)
  if (a.isContinuedBeforeCreate !== undefined) return failed ?? CONTINUED_BEFORE_CREATE(w)
  if (a.isKilled === true) return failed ?? KILLED_BEFORE_CREATE(w)
  if (start.isSessionOver === true || a.from?.session.left !== undefined) return failed ?? SESSION_ENDED_BEFORE_CREATE(w)
  return FORK_STEP_ENDED
}

/** Ends a fork's start that left no worker to follow. */
async function* endFork($: EngineInterface, e: TurnStepInput, a: RosterAgent, start: ForkStart, text: string): Step {
  decideFork(start, 'ended')
  a.isEnded = true
  await writeLine($, eventLog, { t: 'forkEnded', agentId: a.agentId, posted: start.isPosted === true })
  return yield* finalStep($, e, a, [], text, null, undefined, a.failedReason)
}

/** Ends a fork's start that failed with `failed` and is not handed on. What ended it from outside meanwhile gives its text. */
async function* endFailedFork($: EngineInterface, e: TurnStepInput, a: RosterAgent, start: ForkStart, failed: string): Step {
  const text = mayForkGoOn(a, start) ? failed : await forkEndText($, a, start, start.isPosted === true ? failed : undefined)
  return yield* endFork($, e, a, start, text)
}

/** Leaves a start that failed `clean` to the step hook. What this step gives is thrown away there. */
function leaveClean(e: TurnStepInput, start: ForkStart, text: string): Step {
  start.cleanText = text
  return notOwnEnd(e)
}

/**
 * Makes a fork whose start failed a native one (F1; design 8.1, "When the fork goes native", and 8.2, step 15), in
 * one synchronous step that the caller ends with `next`. True: the decision is `native`, the record is gone, the id
 * is native for this turn, a repeat finds the step in flight, and the person is told. False: a condition does
 * not hold any more, or the turn is over. Then nothing was changed, and the caller ends the fork.
 */
function forkToNative($: EngineInterface, e: TurnStepInput, a: RosterAgent, start: ForkStart, slot: StepSlot, generation: number, surfaces: readonly string[] | undefined): boolean {
  if (!isForkClean(a, start) || !keepNative(a.agentId, e.turnId, notRoster)) return false
  decideFork(start, 'native')
  // A message to it later runs in this instance too, unless its mark is visible.
  noteNativeFork(a.agentId, lastForkTurn(a.agentId), notRoster)
  spawnedNative.add(a.agentId)
  endForkCall(a)
  agents.delete(a.agentId)
  claimNext(slot)
  // The two timers that its spawn's reply took. The turn's end looks for the record, which is gone.
  rowEnds($, a.agentId, viewNow($, a))
  void endAs($, a, 'done')
  tellNative($, 'forkCannotStart', generation, surfaces)
  void writeLine($, eventLog, { t: 'forkNative', agentId: a.agentId, posted: start.isPosted === true })
  return true
}

/** The worktree `$.agent.list()` names for an agent: its `cwd` when that is not the session's own; else none. */
async function worktreeOf($: EngineInterface, agentId: string): Promise<string | undefined> {
  try {
    const own = (await $.agent.list()).find((x) => x.id === agentId)?.cwd
    return typeof own === 'string' && own !== '' && own !== (await $.session.cwd()) ? own : undefined
  } catch {
    return undefined
  }
}

/** `fork`: the start of the fork whose create it is (F1). */
type CreateArgs = { cwd: string; prompt: string; settings: TurnSettings; model?: string; effort?: string; isClaude?: true; fork?: ForkStart }

/**
 * Posts `CreateAgent` and starts following the new agent's first turn.
 * A TaskStop decided before the create is sent abandons it; one decided while it was in flight
 * stops the new agent: the TaskStop itself when it saw the create land, or this step when the
 * TaskStop's wait ran out first (Task 5f.3b, re-review R2).
 */
async function* postCreate($: EngineInterface, e: TurnStepInput, a: RosterAgent, c: CreateArgs, link: BrokerLink, options: Options, lines: string[]): Step {
  const s = c.settings
  const w = wordsOf(a)
  const fork = c.fork
  // E2 (T3-02): what tells this session's transcript, which the session that continues it reads its proof
  // from. A Claude create sends none: this instance alone then knows its transcript by it.
  const ofTranscript = await noteTranscript($)
  const transcriptId = c.isClaude !== true && a.mark !== undefined ? ofTranscript : undefined
  const body: CreateAgent = {
    cwd: c.cwd,
    prompt: c.prompt,
    permissionMode: s.mode,
    claudeSandbox: s.sandbox,
    denyRules: s.denyRules,
    askCommands: s.ask?.ask ?? true,
    createKey: a.createKey = fork?.createKey ?? newCreateKey(),
    ...(s.developerInstructions === undefined ? {} : { developerInstructions: s.developerInstructions }),
    ...(c.model === undefined ? {} : { model: c.model }),
    ...(c.effort === undefined ? {} : { effort: c.effort }),
    ...(c.isClaude === true ? { engine: 'claude', claudeAgentId: a.agentId } : {}),
    // E2 (#135): the mark its task carries names this agent from here on, so a continuation's session can ask for it.
    ...(c.isClaude !== true && a.mark !== undefined ? { mark: a.mark, claudeAgentId: a.agentId } : {}),
    ...(transcriptId === undefined ? {} : { transcriptId }),
    ...(c.isClaude === true && a.backgroundJobs === true ? { backgroundJobs: true } : {}),
    // Step 4, part D: a rewritten agent's kind; the broker keeps an Explore or Plan worker read-only.
    ...(c.isClaude === true && a.kind !== undefined ? { claudeKind: a.kind } : {}),
    // F1: where the broker finds the conversation that the fork takes over. The path goes nowhere else.
    ...(fork === undefined ? {} : { parentTranscript: fork.transcriptPath }),
    // A5a Task 7 (D11): the Auto rules the spawn read; a Codex create carries none.
    ...(c.isClaude === true ? autoRulesOf(s) : {}),
  }
  // A2 (M2c Task 7g): an abort reading Claude Code's status holds the create. The hold comes first
  // (M2c Task 7h, lifecycle/REV1: after the TaskStop check it let a TaskStop core answered during
  // the hold read no create and say none would be created, while the create went out): every check
  // below reads the agent after the hold, and no await comes between the last of them and
  // `beginCreation`, so the abort's mark and the TaskStop's decision are each seen here or see the
  // create in flight.
  await awaitCreateHold($, a)
  // F1: whatever ended a fork's start ended it at once (design 8.1), so it waits for no answer of Claude Code.
  if (fork !== undefined && !mayForkGoOn(a, fork)) return yield* endFork($, e, a, fork, await forkEndText($, a, fork))
  // A TaskStop before the create is sent (review P1): once core has answered it (a deny keeps the
  // agent), the create is never sent. The decision is awaited only once it is set; past it no await
  // comes before `a.creating`, so the TaskStop, which reads `a.creating` as it resolves its
  // decision, sees the abandon or the create.
  if (a.stopDecision !== undefined && (await a.stopDecision)) {
    a.isEnded = true
    await writeLine($, eventLog, { t: 'createAbandoned', agentId: a.agentId, why: 'stop in flight' })
    return yield* finalStep($, e, a, lines, CREATE_ABANDONED(w), null, 'ended')
  }
  // Claude Code killed the agent before the create was sent (review finding 2): it is never sent.
  // No await comes between this check and `a.creating`, so the abort, which sets the mark and then
  // reads `a.creating`, either is seen here or sees the create in flight and hands it the stop.
  // A2 (a) (M2c Task 7e): an abort before this create was sent found Claude Code no longer listing
  // the agent (a continuation): the create is never sent.
  if (a.isContinuedBeforeCreate !== undefined) {
    a.isEnded = true
    await writeLine($, eventLog, { t: 'createAbandoned', agentId: a.agentId, why: 'continued' })
    return yield* finalStep($, e, a, lines, CONTINUED_BEFORE_CREATE(w, a.workflow !== undefined), null, 'ended')
  }
  if (a.isKilled === true) {
    a.isEnded = true
    await writeLine($, eventLog, { t: 'createAbandoned', agentId: a.agentId, why: 'killed' })
    return yield* finalStep($, e, a, lines, KILLED_BEFORE_CREATE(w), null, 'ended')
  }
  // The session ended (a `/clear` included, whatever the next session did since: E2, T3-03) after this step began and before the
  // create is sent (M2c Task 7h, lifecycle/REV2): it is never sent, since the broker's EndSession
  // flags only the creates it already holds.
  // T3-04: the agent's own session, as its step 0 read it: the late end of another one ends nothing here.
  const endsAtStart = a.endsAtStep ?? sessionEndCount()
  const isOver = () => (a.from === undefined ? sessionEndCount() !== endsAtStart : a.from.session.left !== undefined)
  if (isOver()) {
    a.isEnded = true
    void writeLine($, eventLog, { t: 'createAbandoned', agentId: a.agentId, why: 'session ended' })
    return yield* finalStep($, e, a, lines, SESSION_ENDED_BEFORE_CREATE(w), null, 'ended')
  }
  const { creation, settle } = beginCreation(a)
  let failed: string | undefined
  let isLanded = false
  try {
    failed = await landCreate($, a, c, body, link, options)
    isLanded = failed === undefined
  } finally {
    // Before any chunk is yielded: a waiting TaskStop never waits on the step's consumer.
    settle(isLanded ? 'landed' : a.lostCreate !== undefined ? 'lost' : 'failed')
  }
  if (failed !== undefined && fork !== undefined) return yield* (isForkClean(a, fork) ? leaveClean(e, fork, failed) : endFailedFork($, e, a, fork, failed))
  if (failed !== undefined) return yield* finalStep($, e, a, lines, failed, null, undefined, a.failedReason)
  // A stop handed over to this create is read from the creation, never from the decision alone: a
  // resume's reset or a later TaskStop's deny may have cleared the decision since (remediation, finding 1).
  if (creation.isStopHandedOver === true || (a.stopDecision !== undefined && (await a.stopDecision))) {
    // A TaskStop came while the create was in flight: no turn is followed. It stops the new agent
    // itself, unless its wait ran out before the create landed; then this step stops it.
    if (creation.isStopHandedOver !== true) return yield* finalStep($, e, a, lines, STOPPED_IN_CREATE(w), null, 'ended')
    // A kill's hand-over (Task 5h.B) keeps its stop on the agent, so a TaskStop meanwhile waits on
    // it rather than post a second stop. Started before any await: a TaskStop waiting on the
    // create's `settled` resumes only after this tick.
    const isKilled = creation.isKilled === true
    const end = await (isKilled ? startKilledStop($, options, a, e.turnId) : stopAgent($, options, a))
    await writeLine($, eventLog, { t: 'stopAfterCreate', agentId: a.agentId, brokerId: a.brokerId ?? null, isEnding: end.isEnding, by: isKilled ? 'killed' : 'TaskStop' })
    return yield* finalStep($, e, a, lines, `${isKilled ? KILLED_AFTER_CREATE(w) : STOPPED_AFTER_WAIT(w)}${end.text}.`, null, endOfStop(a, end))
  }
  // The session ended while the create was in flight (the re-review's a2-a4-lifecycle F6, item 2):
  // the broker's EndSession ended the agent, or the broker abandoned the create (A1); the
  // heartbeat is not started again (it would read the session as live and stop a take-back).
  if (isOver()) {
    // The broker's EndSession flags only the creates it already held (the combined review's
    // create-cut-broker/R2): one it registered after ran on. It is stopped here, never assumed ended
    // (M2c Task 7g); a stop the broker answers for an agent already ended changes nothing.
    const end = await stopAgent($, options, a)
    await writeLine($, eventLog, { t: 'createAfterSessionEnd', agentId: a.agentId, brokerId: a.brokerId ?? null, stopped: end.isEnding !== true })
    return yield* finalStep($, e, a, lines, `${CREATED_AFTER_SESSION_END(w)} ${end.text}.`, null, endOfStop(a, end))
  }
  // F1: the create landed after the start had ended, and nothing above stops its worker: another abort, or
  // a TaskStop that Claude Code denied. The turn's end interrupts it or parks it, as any other worker's.
  if (fork !== undefined && fork.decision !== 'served') {
    startHeartbeat($, options, a.from)
    return yield* finalStep($, e, a, [], FORK_STEP_ENDED, null)
  }
  // The ask line only once a turn is followed (M2c Task 7f): a create that failed or was stopped
  // names no ask state.
  noteAsk(a, s, lines)
  startHeartbeat($, options, a.from)
  return yield* carrierStep($, e, a, lines)
}

// The create races, in the agent's words (claude-pool step 5, Task 3).

/**
 * How step 0 ends when a continuation came before its create was sent (M2c Task 7e, A2 (a)). A
 * Workflow agent is never listed (`steer.ts`'s list status is always `unknown` for it), so for it
 * this is an abort before its create, never a continuation.
 */
const CONTINUED_BEFORE_CREATE = (w: Words, isWorkflow = false): string =>
  isWorkflow
    ? `${w.stopped} this agent was aborted before its ${w.agent} was created; none was created.`
    : `${w.stopped} this agent was continued in another process before its ${w.agent} was created; none was created.`

/** How step 0 ends when the session ended while its create was in flight (M2c Task 7e). */
const CREATED_AFTER_SESSION_END = (w: Words): string =>
  `${w.stopped} this Claude Code session ended while its ${w.agent} was being created, so no ${w.turn} is followed and the ${w.agent} is stopped:`

/** How step 0 ends when the session ended before its create was sent (M2c Task 7h, lifecycle/REV2). */
export const SESSION_ENDED_BEFORE_CREATE = (w: Words): string => `${w.stopped} this Claude Code session ended before its ${w.agent} was created; none was created.`
/** How step 0 ends when a TaskStop came before its create was sent. */
const CREATE_ABANDONED = (w: Words): string => `${w.stopped} TaskStop stopped this agent before its ${w.agent} was created; none was created.`
/** How step 0 ends when a TaskStop came while its create was in flight. */
const STOPPED_IN_CREATE = (w: Words): string =>
  `${w.stopped} TaskStop stopped this agent while its ${w.agent} was being created; the ${w.agent} was stopped once the create landed, and TaskStop's result names its end.`
/** How step 0 ends when the TaskStop stopped waiting for the create before it landed (re-review R2); the end follows. */
const STOPPED_AFTER_WAIT = (w: Words): string =>
  `${w.stopped} TaskStop stopped this agent while its ${w.agent} was being created, and stopped waiting for the create; the ${w.agent} was stopped once the create landed: `
/** How step 0 ends when Claude Code killed the agent before its create was sent (review finding 2). */
const KILLED_BEFORE_CREATE = (w: Words): string => `${w.stopped} Claude Code killed this agent before its ${w.agent} was created; none was created.`
/** How step 0 ends when Claude Code killed the agent while its create was in flight (Task 5h.B); the end follows. */
const KILLED_AFTER_CREATE = (w: Words): string =>
  `${w.stopped} Claude Code killed this agent while its ${w.agent} was being created; the ${w.agent} was stopped once the create landed: `

/**
 * Sends `CreateAgent` and records its reply on the agent: the created ids and a fresh transcript, or
 * the failure's text (the agent then ended). Everything a TaskStop waiting on `a.creating` reads is
 * recorded before it returns.
 */
/**
 * The Agent `tool.call` hook's `.catch` (S13). For a call with a Codex `model` or a Codex-only `effort`
 * (`hasCodexField`):
 * - The hook failed before it passed the call on: the call could not be checked, so it is refused. A hook that
 *   the engine left still runs: the record of its call (`readingCalls`) tells it not to pass the call on.
 * - The hook had passed it on: `next` gives what the call settled to, the same object, and nothing runs
 *   again. When `next` was rejected there is no result, and an agent may run: `OUTCOME_UNKNOWN`.
 * Every other call goes on as given, the same object.
 */
export function agentCallCaught<T extends object, R>(e: T, next: ((x: T) => R | Promise<R>) & { readonly called?: boolean }): R | { deny: string } | Promise<R | { deny: string }> {
  let isCodexCall: boolean
  try {
    isCodexCall = hasCodexField(e)
  } catch {
    isCodexCall = true
  }
  if (!isCodexCall) return next(e)
  if (next.called !== true) {
    const id = (e as { tool_use_id?: string }).tool_use_id ?? ''
    const reading = readingCalls.get(id)
    if (reading !== undefined) reading.isLeft = true
    readingCalls.delete(id)
    return { deny: UNCHECKED_DENY }
  }
  return (async () => {
    try {
      return await next(e)
    } catch {
      return { deny: OUTCOME_UNKNOWN }
    }
  })()
}

/**
 * Way H (pane P6): the broker's two refusals that carry Codex model names, `codex-model-unlisted`
 * and `codex-effort-refused`, rebuilt from their names, each passed through the check the
 * description's names pass. A refused name is not in them: the broker never repeats it.
 */
function withCheckedNames<T>(r: Reply<T>): Reply<T> {
  if (r.kind !== 'http' || (r.code !== 'codex-model-unlisted' && r.code !== 'codex-effort-refused')) return r
  const isUnlisted = r.code === 'codex-model-unlisted'
  // No `safe` (Control's note 01:43): the mod's fixed sentence, never the raw `error`. With `safe`,
  // the wire's own `safe`, whole (`safeWhole` where `broker.ts` cut it at 300 characters), and
  // never `error`: only `safe` is text a model may read (the contract's `ErrorBody.safe`), and a
  // `safe` that is the head of `error` says nothing of the rest of `error` (fix 2). The parsers cap
  // what they rebuild, after the check.
  const said = r.safe === undefined ? undefined : (r.safeWhole ?? r.safe)
  // With no `safe`, the unlisted refusal's cause (the pool, or a sandboxed create's system home) is
  // read from the head of `error`; no name of it is.
  const text = said === undefined ? (isUnlisted ? unlistedFixed(r.message) : EFFORT_FIXED) : isUnlisted ? unlistedLine(said) : effortLine(said)
  return { kind: r.kind, status: r.status, ...(r.code === undefined ? {} : { code: r.code }), message: text, safe: text }
}

async function landCreate($: EngineInterface, a: RosterAgent, c: CreateArgs, body: CreateAgent, link: BrokerLink, options: Options): Promise<string | undefined> {
  const s = c.settings
  const w = wordsOf(a)
  // F1 (design 8.1): a fork's create leaves only in the synchronous step in which its start is read as open,
  // and its worker is followed only when the start is open as the reply is recorded.
  const fork = c.fork
  const mayGo = fork === undefined ? undefined : () => mayForkGoOn(a, fork) && (fork.isPosted = true)
  const record = (body: AgentCreated) => {
    recordCreated(a, body)
    if (fork !== undefined && mayForkGoOn(a, fork)) decideFork(fork, 'served')
  }
  a.lostCreate = undefined
  a.failedReason = undefined // set below only where the create fails with `replyReason` alone
  let r = await call<AgentCreated>($, link, 'POST', '/agents', body, a.from, mayGo)
  // The dead link (claude-pool step 2, Task 8; item 145): a pooled create whose call never reached
  // a broker, or that a broker which forgot the session refused, ran no create. Once per create
  // step: `ensure`, then the same body again with a new key on the new link, unless a stop (one handed
  // over to this create too), a kill or the session's end came before that send. A cut call (a person's
  // stop) and a lost reply never retry.
  // A3c: a create that its account's last check stopped, for either engine, is sent again the same way.
  // B1: so is a Claude create whose account was not signed in at the worker's start check.
  // Install, C2 (I3): a Codex create that no broker ran (a broker that ended idle) retries the same
  // way; a Codex create answered 401 stays as before.
  // F1: a fork's create is sent again only when its connection failed, with its one key. Any answer, a 503 of
  // an ending broker too, says that a broker had it.
  let ensuredHere = false
  {
    const why = fork !== undefined && r.kind !== 'down' ? undefined : createRetryWhy(r)
    if (why !== undefined && (a.engine === 'claude' || why !== 'unauthorized')) {
      ensuredHere = true
      const { link: fresh, isUnproved } = await reEnsureTold($, options.brokerPath)
      if (fork !== undefined && isUnproved === true) fork.isUnproved = true
      let posted = false
      // Read when the send goes: no wait comes between these guards and `call`. A stop that `call`'s own
      // checks or the send meet is read at the landing. A stop that an earlier TaskStop or a kill handed
      // over to this create is read from the creation: the decision may have been cleared since.
      if (fresh !== undefined && a.stopDecision === undefined && a.creating?.isStopHandedOver !== true && a.isKilled !== true && !hasSessionEnded(a)) {
        link = fresh
        if (fork === undefined) body = { ...body, createKey: (a.createKey = newCreateKey()) }
        const second = await call<AgentCreated>($, link, 'POST', '/agents', body, a.from, mayGo)
        // `call` itself sent nothing (the session ended, or the instance was replaced): the first refusal stays.
        posted = !isUnsent(second)
        if (posted) r = second
        else if (fork !== undefined) fork.isUnproved = true
      }
      // After the send, so that it says what happened. Not waited for: the created ids below come first,
      // and the create's own line waits for this one's write.
      void writeLine($, eventLog, { t: 'createRetried', agentId: a.agentId, why, ensured: fresh !== undefined, posted })
    }
  }
  // Way H (pane P6): a refusal that names Codex models is rebuilt from its names, each checked as
  // the description's are (`codexname.ts`), before it is logged or read by anyone.
  r = withCheckedNames(r)
  // The created ids go on the same line (review T1-7), so a live row can find the agent.
  const created = r.kind === 'ok' && mismatch(SHAPES.AgentCreated, r.body) === undefined ? r.body : undefined
  // The id, the end's marks and the transcript in one step, before any await (A6, T8-1).
  if (created !== undefined) record(created)
  // F1: the proof that no worker got the task. The last attempt says it of all: only one that reached no broker was followed by another.
  if (fork !== undefined && ((r.kind === 'down' && isUnreached(r)) || ((r.kind === 'http' || r.kind === 'unauthorized') && r.notPrompted === true))) fork.isUnprompted = true
  // Dogfood D4: the model Codex's own reply named (absent: none named).
  a.runModel = created?.model ?? undefined
  a.runEffort = created?.effort ?? undefined
  await logCall($, a, 'CreateAgent', r, {
    cwd: c.cwd,
    model: c.model ?? null,
    effort: c.effort ?? null,
    permissionMode: s.mode,
    claudeSandbox: s.sandbox,
    askCommands: body.askCommands ?? null,
    developerInstructions: s.developerInstructions !== undefined,
    background: a.background,
    threadId: created?.threadId ?? null,
    turnId: created?.turnId ?? null,
  })
  await logDenyRules($, a, 'CreateAgent', s.denyRules)
  a.cwd = c.cwd
  a.mode = s.mode
  a.model = c.model
  a.effort = c.effort
  a.isNetworkLimited = s.sandbox.enabled || s.mode === 'plan'
  a.isAllowlistChanged = false
  const key = typeof body.createKey === 'string' ? body.createKey : undefined
  // A create that provably reached no broker (a refused connection, a missing socket; `isUnreached`)
  // ran nothing: it is no lost reply, and takes the refusal below.
  if (r.kind === 'down' && key !== undefined && !isUnreached(r)) {
    // A1 (M2c Task 7e): the reply was lost, not the create. The broker abandons a create whose
    // requester is gone, or it landed and only its 200 was lost: asked by its key. From an aborted
    // dispatch this find is cut too; the create is then left `lost` for the abort's own
    // `turn.complete` to find (`steer.ts` `onTurnComplete`).
    const found = await findCreated($, link, a, key)
    if (found.kind === 'created') {
      a.lostCreate = undefined
      await writeLine($, eventLog, { t: 'createFound', agentId: a.agentId, brokerId: found.body.agentId })
      record(found.body)
      // A3a (design 5.5): a result found by its key counts as the reply would.
      if (found.body.systemAccount === true) await noteSystemAccount($, a)
      return undefined
    }
    a.isEnded = true
    if (fork !== undefined && found.kind === 'abandoned' && found.notPrompted === true) fork.isUnprompted = true
    if (found.kind === 'abandoned') return `${w.failed} ${describe(r)}; the broker ran no ${w.agent} for this create (${found.why}).`
    a.lostCreate = key
    return `${w.failed} ${describe(r)}; whether the broker created its ${w.agent} could not be read (${found.why}), so it is looked for again once this turn ends.`
  }
  if (r.kind !== 'ok') {
    if ((r.kind === 'down' || r.kind === 'unauthorized') && !ensuredHere) {
      const { isUnproved } = await reEnsureTold($, options.brokerPath)
      if (fork !== undefined && isUnproved === true) fork.isUnproved = true
    }
    a.isEnded = true
    if (r.kind === 'down' && isUnreached(r)) return `${w.failed} ${describe(r)}; no broker was reached, so no ${w.agent} was created.`
    a.failedReason = replyReason(r)
    // A5a, D4: the account could not start the worker in Auto; the broker ended it. T6, by its place.
    if (r.kind === 'http' && r.code === 'claude-no-auto') return r.accountPosition === undefined ? NO_AUTO_CREATE_UNPLACED : NO_AUTO_CREATE(r.accountPosition)
    // A5a, D9: the system ChatGPT account is at its limit, and the create could run only there. T12.
    if (a.engine !== 'claude' && r.kind === 'http' && r.code === 'codex-system-limit') return systemLimitText(r.untilMs, await $.clock.now())
    return `${w.failed} ${describe(r)}`
  }
  const wrong = mismatch(SHAPES.AgentCreated, r.body)
  if (wrong !== undefined) {
    a.isEnded = true
    return `${w.failed} the broker's create reply is outside the contract (${wrong}).`
  }
  // A3a (design 5.5), A3b (design 6.8): a start on its vendor's system account, marked by the broker.
  if (r.body.systemAccount === true) await noteSystemAccount($, a)
  return undefined
}

/** A step of a followed turn: the oldest queued approval's, else the carrier's. */
async function* followStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, next: (e: TurnStepInput) => AsyncGenerator<TurnStepChunk, TurnStepResult>): Step {
  if (a.approvals.length > 0) {
    // A parity ask Claude Code's own rules decide (owner decision 41): allowed or denied here.
    const held = takeLines(a.transcript)
    const s = await parityStep($, e, a, held)
    if (s !== undefined) return yield* s
    a.transcript.lines.unshift(...held)
  }
  if (a.approvals.length > 0 && usesModelStep(a)) {
    // The auto-session card (Task 2g): the engine's own model request emits the `approve` call.
    const s = await modelApproveStep($, e, a, next)
    if (s !== undefined) return yield* s
  }
  if (a.approvals.length > 0) {
    const lines = takeLines(a.transcript)
    const s = await nextApproveStep($, e, a, lines)
    if (s !== undefined) return yield* s
    return yield* carrierStep($, e, a, lines)
  }
  return yield* carrierStep($, e, a, takeLines(a.transcript))
}

/** What wakes a moved agent whose Codex turn was open at the move. It is the mod's own: never sent to Codex. */
export const MOVED_WAKE = "This agent's last turn went on while the conversation moved here. Follow it."
/** The final of such a wake when another turn followed the open one already, or the agent was parked. */
const MOVED_WAKE_LOST = 'The turn this agent had open when the conversation moved here is over or was followed already.'
/** The wake's first send: after the denied restore's own answer. Then each retry, while Claude Code refuses it. */
const MOVED_WAKE_MS = 1_000
const MOVED_RESEND_MS = 10_000
const MOVED_WAKE_TRIES = 3
/** How long a send, and then the turn it starts, are waited for. */
const MOVED_STEP_MS = 20_000
/** How often the mod looks at a moved agent's open turn that no engine turn follows (T3-08). */
const MOVED_WATCH_MS = 5_000
const MOVED_UNWOKEN = 'Subagent Roster: a Codex agent that moved to this session is still running its last turn, and Claude Code did not start its task here. What it asks for is denied meanwhile, since nobody can be asked outside its task. Send it a message to follow it.'
const MOVED_WAITS = 'Subagent Roster: a Codex agent that moved to this session has ended its last turn, and its answer is waiting. Send it a message to read the answer.'
const MOVED_ENDED = 'Subagent Roster: a Codex agent that moved to this session has ended, so the answer of its last turn does not come. Start a new Codex agent to go on.'

/** Whether the moved agent's open turn still waits for an engine turn of this session. */
function isMovedWaiting(a: RosterAgent): boolean {
  return a.movedTurn !== undefined && !a.isEnded && a.isParked !== true && a.endingStop === undefined && !hasSessionEnded(a)
}

/** The mod knows of these requests of a moved agent's open turn (T3-08): from now on each gets its own line. */
function noteMoved(a: RosterAgent, pending: readonly unknown[]): void {
  for (const x of movedRequests(a, pending)) if (typeof x.approvalId === 'string') (a.movedKnown ??= new Map()).set(x.approvalId, x)
}

/** A known request is accounted for: an event that brings it again asks nothing. */
function settleMoved(a: RosterAgent, approvalId: string): void {
  a.movedKnown?.delete(approvalId)
  a.movedApprovals = new Set([...(a.movedApprovals ?? []), approvalId])
}

/**
 * One line for each request the mod knew of that is over though nobody here answered it (T3-08): its
 * time ran out, or its turn or its agent ended first. `pending` is what the broker still waits for.
 */
function lostMoved(a: RosterAgent, pending: readonly unknown[] = []): string[] {
  const open = new Set(pending.map((x) => (x as { approvalId?: unknown } | null)?.approvalId))
  const lost = [...(a.movedKnown ?? [])].filter(([id]) => !open.has(id))
  return lost.map(([id, req]) => {
    settleMoved(a, id)
    return `Subagent Roster: ${movedAsk(req)}. That request is over: nobody was asked here before its time ran out or its turn ended, so it was not allowed.`
  })
}

/**
 * Wakes the engine turn that follows the moved agent's open Codex turn (E2, T3-08): its approvals are
 * asked there, and its answer arrives there, once. A message of the person does the same, so nothing
 * is sent once one came, nor for an agent that was stopped. When Claude Code takes no send, or starts
 * no turn for one it took, the mod looks after the turn itself (`attendMoved`).
 */
function wakeMoved($: EngineInterface, a: RosterAgent, tries = 1): void {
  $.clock.after(tries === 1 ? MOVED_WAKE_MS : MOVED_RESEND_MS, () => {
    void (async () => {
      if (!isMovedWaiting(a)) return await attendMoved($, a)
      if (a.engineTurn === true) return
      a.isMovedWoken = true
      let r: { isDelivered: boolean; reason?: string } = { isDelivered: false, reason: 'no answer' }
      const sent = (async () => $.session.send({ to: { agentId: a.agentId }, text: MOVED_WAKE }))().then(
        (x) => void (r = x),
        (x: unknown) => void (r = { isDelivered: false, reason: errorText(x) }),
      )
      const isLate = await isRestoreLate($, sent, MOVED_STEP_MS)
      await writeLine($, eventLog, { t: 'movedWake', agentId: a.agentId, delivered: r.isDelivered, tries, ...(r.reason === undefined ? {} : { reason: r.reason.slice(0, 300) }) })
      if (r.isDelivered) $.clock.after(MOVED_STEP_MS, () => void attendMoved($, a))
      else if (!isLate && tries < MOVED_WAKE_TRIES) wakeMoved($, a, tries + 1)
      else await attendMoved($, a)
    })().catch(() => void attendMoved($, a))
  })
}

/**
 * Looks after a moved agent's open turn that no engine turn follows (E2, T3-08), until one does or
 * the turn is over. The person is told, once, that it goes on unseen; each request it waits for is
 * denied, with the reason shown, since a card is raised only inside the agent's own task; and once it
 * ended a line says that its answer waits. A request the mod knew of that is over by the time it looks
 * gets its own line too. It reads the agent's state, never its events: those stay
 * for the turn that follows it. Never throws.
 */
async function attendMoved($: EngineInterface, a: RosterAgent, isTold = false): Promise<void> {
  const open = a.movedTurn
  if (open === undefined) return
  if (!isMovedWaiting(a)) {
    // Stopped, parked or ended before any turn followed it: what it waited for is over with it.
    if (!hasSessionEnded(a)) for (const line of lostMoved(a)) sayRestore($, line)
    return
  }
  const isStill = () => a.movedTurn === open && isMovedWaiting(a) && a.engineTurn !== true
  let told = isTold
  const tell = () => {
    if (!told) sayRestore($, MOVED_UNWOKEN)
    told = true
  }
  try {
    const link = currentLink()
    if (a.engineTurn !== true && link === undefined) tell()
    else if (a.engineTurn !== true && link !== undefined) {
      const r = await callAgent<AgentState>($, link, 'GET', `/agents/${a.brokerId}`, undefined, a.from)
      const state = r.kind === 'ok' && mismatch(SHAPES.AgentState, r.body) === undefined ? r.body : undefined
      const isGone = state?.status === 'ended' || state?.status === 'ending' || (r.kind === 'http' && r.status === 404)
      const pending = Array.isArray(state?.pending) ? state.pending : []
      if (!isStill()) {
        // A turn follows it by now, or it is over: the next look tells which.
      } else if (isGone || (state !== undefined && state.turnId !== open.turnId)) {
        for (const line of lostMoved(a)) sayRestore($, line)
        return sayRestore($, isGone ? MOVED_ENDED : MOVED_WAITS)
      } else {
        tell()
        noteMoved(a, pending)
        // A read that failed says nothing of what is pending.
        if (state !== undefined) for (const line of lostMoved(a, pending)) sayRestore($, line)
        for (const req of movedRequests(a, pending)) {
          if (!isStill()) break
          if (!(await denyUnattended($, a, link, req))) continue
          settleMoved(a, String(req.approvalId))
          sayRestore($, `Subagent Roster: ${movedAsk(req)}. Claude Code did not start the task of this Codex agent here, so nobody could be asked; it was denied, and the Codex turn continues.`)
        }
      }
    }
  } catch {
    // The next look tries again.
  }
  $.clock.after(MOVED_WATCH_MS, () => void attendMoved($, a, told))
}

/** The requests of the moved agent's state that were not answered here yet. */
function movedRequests(a: RosterAgent, pending: readonly unknown[]): Record<string, unknown>[] {
  return pending.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null && !(typeof (x as { approvalId?: unknown }).approvalId === 'string' && a.movedApprovals?.has((x as { approvalId: string }).approvalId) === true))
}

const MOVED_UNREAD = "Subagent Roster could not read this session's Claude Code settings for a Codex agent that moved here"
const dontAskRefusal = (mode: string | undefined): string | undefined => (mode === 'dontAsk' ? "This session runs in Claude Code's dontAsk mode, where nobody is asked" : undefined)

/**
 * The settings of now for a turn of the Codex agent `a` in `mode`, read as the spawn hook reads them,
 * for a turn that no spawn brings. Undefined when a layer cannot be read. `forbidden` says why no
 * Codex turn may start under them: the policy, or a denyWrite entry that cannot be carried.
 */
async function codexSettings($: EngineInterface, a: RosterAgent, mode: string): Promise<{ settings: TurnSettings; forbidden?: 'policy' | 'denyWrite' } | undefined> {
  const read = await readLayers($)
  const webfetch = await webFetchPresence($)
  const recordAt = { toolUseId: a.toolUseId ?? '', resume: a.agentId }
  if (read.error !== undefined) {
    noteSandboxHold(read.layers, read.unreadable)
    await writeLine($, eventLog, settingsRecord(read, [], recordAt, webfetch))
    return undefined
  }
  await settingsShapeCheck($, read.layers)
  if (webfetch.shape !== undefined) await markFailed($, 'sandbox', 'toolListShape', `Claude Code's tool list answered in a shape it does not know: ${webfetch.shape}`, true)
  const probes: ProbeRecord[] = []
  const home = await readHome($)
  const settings = failClosedSettings(await turnSettings(read.layers, mode, webFetchProbe($, probes), webfetch.state, home, await denyWriteRoots($, home, a.cwd)))
  await writeLine($, eventLog, settingsRecord(read, probes, recordAt, webfetch))
  const forbidden = policyRefusal(read.layers.policy) !== undefined ? 'policy' : settings.refusal !== undefined ? 'denyWrite' : undefined
  return { settings, ...(forbidden === undefined ? {} : { forbidden }) }
}

/**
 * What this session forbids a Codex agent that moved here (E2, T3-13): the settings read now, as the
 * spawn hook reads them, under the permission mode of the resume that moved it. `refusal` is why no
 * request may reach the person: something could not be read, this session would start no Codex agent,
 * or it asks nobody. Never throws.
 */
async function movedSettings($: EngineInterface, a: RosterAgent, mode: string | undefined): Promise<{ settings: TurnSettings; refusal?: string }> {
  const unread = { settings: unreadSettings(mode ?? 'default'), refusal: MOVED_UNREAD }
  try {
    if (mode === undefined) return { ...unread, refusal: "Subagent Roster could not read this session's permission mode for a Codex agent that moved here" }
    const read = await codexSettings($, a, mode)
    if (read === undefined) return unread
    const { settings } = read
    const isForbidden = read.forbidden !== undefined
    return { settings, refusal: isForbidden ? "This session's Claude Code settings hold rules that a Codex agent cannot keep" : dontAskRefusal(mode) }
  } catch {
    return unread
  }
}

/**
 * Step 0 of the first engine turn of an agent that moved here with its Codex turn open (E2, T3-07 and
 * T3-08): no turn is started and none is interrupted. The person's message joins the open turn, the
 * approvals it waits for are put to the person, and its answer is this turn's. Undefined when there
 * is nothing to follow, so the message starts a turn as any other; the answer of an open turn that
 * ended meanwhile goes ahead of it.
 */
async function followMoved($: EngineInterface, e: TurnStepInput, a: RosterAgent, p: PendingTurn | undefined, isWake: boolean, options: Options, next: (e: TurnStepInput) => AsyncGenerator<TurnStepChunk, TurnStepResult>): Promise<Step | undefined> {
  const open = a.movedTurn
  if (open === undefined || a.isEnded || a.isParked === true || a.endingStop !== undefined || a.isKilled === true) {
    a.movedTurn = undefined
    const lost = lostMoved(a)
    if (isWake) return finalStep($, e, a, lost, MOVED_WAKE_LOST, null)
    a.transcript.lines.push(...lost)
    return undefined
  }
  const link = await linkOrEnsure($, options)
  if (link === undefined) return finalStep($, e, a, [], `${wordsOf(a).failed} the broker is unavailable (leftovers unknown).`, null, 'unknown')
  const t = a.transcript
  // T3-13: what this session forbids, on the agent before any request of the turn is read.
  const { settings: s, refusal } = p === undefined ? await movedSettings($, a, open.mode) : p.settings === undefined ? { settings: unreadSettings(p.mode), refusal: MOVED_UNREAD } : { settings: p.settings, refusal: dontAskRefusal(p.parentMode ?? p.mode) }
  a.turnSettings = s
  a.turnParentMode = p === undefined ? open.mode : (p.parentMode ?? p.mode)
  a.relayRefusal = refusal
  // Another session started this turn, in a mode that nobody here knows. A continue of it never counts as
  // refused in Bypass permissions. The next start, or a continue's answer, writes the mode of its own turn.
  a.mode = s.mode === 'bypassPermissions' ? 'default' : s.mode
  const message = isWake || p === undefined ? undefined : p.prompt
  if (message !== undefined) {
    const r = await callAgent($, link, 'POST', `/agents/${a.brokerId}/steer`, { text: message }, a.from)
    await logCall($, a, 'Steer', r, { moved: true })
    if (r.kind === 'ok') t.lines.push('A message from the main conversation joined the Codex turn that was running when this agent moved here.')
    else if (r.kind === 'http' && r.status === 409 && r.code === 'no-active-turn') {
      // It ended meanwhile: its answer first, then the message's own turn.
      a.movedTurn = undefined
      beginTurn(t, open.turnId)
      await awaitOrphanEnd($, a, link)
      t.lines.push(...lostMoved(a))
      t.lines.push(t.answer === undefined ? 'The Codex turn that was running when this agent moved here ended; no answer of it could be read.' : `The Codex turn that was running when this agent moved here ended with this answer:\n${t.answer}`)
      return undefined
    } else if (r.kind === 'unauthorized' || isUnreached(r) || (r.kind === 'http' && (r.status === 404 || r.code === 'agent-ended'))) {
      // No broker runs that turn any more: the message's own turn says what became of the agent.
      a.movedTurn = undefined
      t.lines.push(...lostMoved(a))
      return undefined
    } else {
      // Not known to have joined: it is kept for the agent's next turn, and this one is never interrupted for it.
      ;(a.held ??= []).push(message)
      t.lines.push(`A message from the main conversation could not join the running Codex turn (${describe(r)}); it goes with this agent's next turn.`)
    }
  }
  a.movedTurn = undefined
  a.isNetworkLimited = s.sandbox.enabled || s.mode === 'plan'
  beginTurn(t, open.turnId)
  startHeartbeat($, options, a.from)
  // The approvals it waits for now; one that the move's answer named may be over.
  const st = await callAgent<AgentState>($, link, 'GET', `/agents/${a.brokerId}`, undefined, a.from)
  const now = st.kind === 'ok' && mismatch(SHAPES.AgentState, st.body) === undefined ? st.body.pending : undefined
  const pending = movedRequests(a, Array.isArray(now) ? now : [...(a.movedKnown?.values() ?? [])])
  // One the mod knew of that is over by now: its own line (T3-08).
  t.lines.push(...lostMoved(a, pending))
  t.requests.push(...pending)
  await answerRequests($, a, link)
  for (const x of pending) if (typeof x.approvalId === 'string') settleMoved(a, x.approvalId)
  await writeLine($, eventLog, { t: 'movedTurn', agentId: a.agentId, turnId: open.turnId, approvals: a.approvals.length, message: message !== undefined })
  return followStep($, e, a, next)
}

/** Waits for the current (orphaned) turn's `turn/ended` after an interrupt, a bounded time. */
async function awaitOrphanEnd($: EngineInterface, a: RosterAgent, link: BrokerLink): Promise<void> {
  const t = a.transcript
  // The orphan is the turn the mod still follows (its step overran), or one it never saw start.
  t.otherTurnsEnded.clear()
  const isOver = () => t.agentEnded !== undefined || t.otherTurnsEnded.size > 0 || (t.turnId !== undefined && t.turnEnded !== undefined)
  for (let i = 0; i < INTERRUPT_POLLS && !isOver(); i++) {
    const after = t.cursor
    const r = await callAgent<AgentEventsPage>($, link, 'GET', `/agents/${a.brokerId}/events?after=${after}&wait=${POLL_WAIT_S}`, undefined, a.from)
    if (r.kind !== 'ok') return
    // A4 (feature fix round 1, I2): the carrier reads after this page, so its facts are noted here.
    noteFacts(a, r.body.events, after)
    ingest(t, after, r.body.events, wordsOf(a), a.workflow !== undefined)
    // A move or a skip this page told (claude-pool step 2, Task 5): a toast, never a line. A5a Task
    // 10: its blocks first, in this step, for the call that serves now.
    await noteFoldedOf($, a)
    // A3a (the review of the whole branch, WB-1): the marks of the whole page; a mark taken above counts once.
    await noteSystemMarks($, a, r.body.events)
  }
}

/**
 * A resume waiting for a park, by agent (claude-pool step 5, Task 5; the safety review's B1): the
 * Claude turn it waits under, and whether that turn ended meanwhile. The turn's `turn.complete`
 * marks it cut, as it cuts a switch (`switchCutOff`) or a policy continuation (`policyCutOff`).
 */
const resumeWaits = new Map<string, { turnId: string; isCut: boolean }>()

/**
 * A resume whose Claude turn ended while it waited for a park (B1): no turn is started, since nobody
 * would follow it, and the park's marks stay as the park left them, so the next message resumes the
 * agent and names the park. The step's end carries no text: its turn is over. Logs `resumeCut`.
 */
async function* cutResumeStep($: EngineInterface, e: TurnStepInput, a: RosterAgent): Step {
  await writeLine($, eventLog, { t: 'resumeCut', agentId: a.agentId, brokerId: a.brokerId ?? null, turnId: e.turnId, parked: a.isParked === true })
  const out = endOf(e, a, undefined, null)
  for (const c of out.chunks) yield c
  return out.result
}

/**
 * An automatic start (fix round 2, rule 3; T8-6): a held message's turn or a Workflow retry, which
 * no spawn and no message of the person starts. `signal` is the step's in which its flow began;
 * `undo` puts back what the flow took when its last check fails (`autoCut`), so a start that may no
 * longer act leaves the agent as the flow found it. Fix round 4 (G3): a held turn's messages always
 * go back, in their order; the rest (the final, the turn's fields, a retry's state) only when the
 * step is still the flow's own (`isOwn`). Nothing is given back at any other exit.
 */
export type AutoStart = { signal: AbortSignal | undefined; undo: (isOwn: boolean) => void }

/** The automatic starts, keyed by the pending turn each one posts. */
const autoStarts = new WeakMap<PendingTurn, AutoStart>()

/** The continue's cut, with no mark of its own: `continueCut` reads the mark only for the continue. */
const NO_MARK = { isCut: false }

/**
 * Why an automatic start may not act now, read in the same synchronous step as its post (fix round
 * 2, rule 3; T8-6), or undefined: the cut the limit continue checks (`continueCut`: a superseded
 * instance, an abort of `signal`, the session's end, a kill, a stop), a final already emitted, or a
 * park. The flow begins only on a live agent that is not parked (`isHeldTurnDue`, the retry's
 * `isLive`), so every park it meets came during the flow.
 */
function autoCut(a: RosterAgent, signal: AbortSignal): string | undefined {
  if (a.finalEmitted) return 'not own'
  return continueCut(a, signal, false, NO_MARK) ?? (a.isParked === true || a.brokerParked === true ? 'parked' : undefined)
}

/** `autoCut` from the step that runs the automatic start: the step must still be the flow's own. */
function autoStepCut(a: RosterAgent, auto: AutoStart): string | undefined {
  if (auto.signal === undefined || stepSignals.get(a) !== auto.signal) return 'not own'
  return autoCut(a, auto.signal)
}

/** What an automatic start's post answers when its last check failed: nothing was sent. */
export const START_CUT: Reply<TurnStarted> = { kind: 'http', status: 409, code: 'roster-start-cut', message: 'the automatic start was cut before its post' }

/**
 * Whether an automatic start's flow is still its own now (fix round 4, G3; fix round 5, T8-21): its
 * signal (the step's, or the carrier call's at a repost) is not aborted, and no final was emitted.
 * Read in the step that acts on it, never carried over an await.
 */
function isFlowOwn(a: RosterAgent, signal: AbortSignal | undefined): boolean {
  return signal !== undefined && !signal.aborted && !a.finalEmitted
}

/**
 * The end of an automatic start cut before its post (fix round 2, rule 3): nothing was posted and
 * nothing resumed; what its flow took is put back (`undo`), its fields only when the step is still
 * its own (fix round 4, G3). As the held turn's cut after its read (fix round 1): a step no longer
 * its own, or with no final, ends with nothing; else the final as it stands goes out, and a held
 * turn's messages stay held. Fix round 5 (T8-21): the log line comes first; whose step it is is read
 * after it, in the one synchronous step that rolls back and reads the final. Fix round 5 (T8-29): a
 * step no longer its own ends empty and records no stop on the agent, whose stop is the newer step's.
 */
export async function* autoCutStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, auto: AutoStart, why: string): Step {
  await writeLine($, eventLog, { t: 'autoStartCut', agentId: a.agentId, turnId: e.turnId, step: e.index, why }).catch(() => undefined)
  const isOwnNow = () => stepSignals.get(a) === auto.signal && isFlowOwn(a, auto.signal)
  const isOwn = isOwnNow()
  auto.undo(isOwn)
  // Fix round 6 (T8-21): `finalStep` can await the agent list; it asks `isOwnNow` again after it.
  if (isOwn && a.final !== undefined) return yield* finalStep($, e, a, [], a.final.text, a.final.usage, a.final.end, undefined, isOwnNow)
  if (!isOwn) return yield* notOwnEnd(e)
  const out = endOf(e, a, undefined, null)
  for (const c of out.chunks) yield c
  return out.result
}

/** Unit rows only: the step `signal` runs `a` (`stepSignals`), as a turn's step sets it. */
export function setStepSignalForTests(a: RosterAgent, signal: AbortSignal): void {
  stepSignals.set(a, signal)
}

async function* resumeStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, p: PendingTurn, options: Options): Step {
  const w = wordsOf(a)
  // Fix round 2 (rule 3; T8-6): an automatic start checks at once that its flow may still act, so
  // it resumes no park that came during the flow, and again at its post.
  const auto = autoStarts.get(p)
  if (auto !== undefined) {
    const cut = autoStepCut(a, auto)
    if (cut !== undefined) return yield* autoCutStep($, e, a, auto, cut)
  }
  // Another process's agent: no broker call, and never a create (Task 5f.3; §13, §12).
  if (a.isForeign === true) return yield* finalStep($, e, a, [], FOREIGN, null)
  const s = p.settings ?? unreadSettings(p.mode)
  a.mode = s.mode
  // An earlier turn's create still in flight under a TaskStop (Task 5f.3b remediation, finding 1):
  // one in progress (its decision kept through the reset) or one that handed its stop over to the
  // create. The landing is stopped, so there is no turn to resume, and this answer says so rather
  // than contradict the TaskStop's.
  const c = a.creating
  if (c !== undefined && (c.isStopHandedOver === true || (a.stopDecision !== undefined && (await a.stopDecision)))) {
    await writeLine($, eventLog, { t: 'resumeStopped', agentId: a.agentId, handedOver: c.isStopHandedOver === true, ...(c.isKilled === true ? { by: 'killed' } : {}) })
    const text = c.isKilled === true ? resumeKilledCreate(w) : resumeStoppedCreate(w)
    return yield* finalStep($, e, a, [], text, null, 'ended')
  }
  // An abort Claude Code reported `killed` stopped the Codex agent (Task 5h.B): the resume waits for
  // that stop, bounded as every stop is, and answers that the agent ended. It never starts a turn,
  // so a 409 `agent-ended` while the agent is still ending is never read as a broker restart.
  // A kill's park (M2c Task 4): a normal turn on the same thread, whoever resumed, unless the Codex
  // agent ended meanwhile (the session's end, the lease), which the answer below names.
  // A parked agent whose end has begun (the session's end, a `/clear` not carried included, or a park answered
  // `agent-ended`) is not resumed (the M2c Task 4 remediation, R5): the answer names its end, with no
  // line saying it resumes and never the broker-restart wait.
  let parkedLine: string | undefined
  let parkedBy: 'killed' | 'TaskStop' | undefined
  // Read before `resumeParked` clears it: an answer after the resume's turn was refused still names it.
  const parkCause = a.parkCause
  // S4: what a 409 `signin-busy` puts back, while this step is still the one that runs the agent.
  let parkMarks: ParkMarks | undefined
  const parkCount = a.parkGeneration
  const owner = stepSignals.get(a)
  if (a.endingStop !== undefined && a.endingKind === 'park') {
    // The wait is this Claude turn's: when the turn ends meanwhile, no turn is started (B1).
    const wait = { turnId: e.turnId, isCut: false }
    resumeWaits.set(a.agentId, wait)
    const end = await a.endingStop
    // The park was a refused turn's last (claude-pool step 2, Task 4): its quiet window and due parks end.
    a.transcript.quietTurn = undefined
    a.transcript.parksDue = undefined
    if (resumeWaits.get(a.agentId) === wait) resumeWaits.delete(a.agentId)
    if (wait.isCut) return yield* cutResumeStep($, e, a)
    if (!a.isEnded && (hasSessionEnded(a) || end.isEnding)) return yield* parkedEndedStep($, e, a, 'killed')
    if (!a.isEnded) {
      parkedBy = 'killed'
      parkMarks = parkMarksOf(a)
      parkedLine = await resumeParked($, a, parkedBy, end.isParked === true)
      // Claude-pool step 4, T5b: the resume of a clean routine park writes no line; the log keeps it.
      if (parkCause === 'turnEnd' && end.isParked === true && a.transcript.routinePark === 'quiet') parkedLine = undefined
    }
  } else if (a.isParked === true && a.endingStop === undefined) {
    if (hasSessionEnded(a)) return yield* parkedEndedStep($, e, a, 'TaskStop')
    parkedBy = 'TaskStop'
    parkMarks = parkMarksOf(a)
    parkedLine = await resumeParked($, a, parkedBy, true)
  }
  a.transcript.routinePark = undefined
  if (a.endingStop !== undefined) {
    let end = await a.endingStop
    // A stop that did not complete (neither ended nor ending) is tried again from this resume, never
    // a turn (review finding 3); its outcome replaces the failed one, so a later TaskStop or resume
    // names it.
    const isFailed = () => !a.isEnded && !end.isEnding
    const isRetried = isFailed() && !hasSessionEnded(a)
    if (isRetried) end = await startKilledStop($, options, a, e.turnId)
    await writeLine($, eventLog, { t: 'resumeKilled', agentId: a.agentId, brokerId: a.brokerId ?? null, isEnding: end.isEnding, retried: isRetried, failed: isFailed() })
    // A kill whose stop did not complete names the commands as may still be running (Task 5h.C
    // review, M4): the Codex agent may still be alive.
    return yield* finalStep($, e, a, [], isFailed() ? `${resumeKillFailed(w)}${end.text}.${killFailedAfter(w)}` : `${resumeKilled(w)}${end.text}.${goneOf(w)}`, null, endOfStop(a, end))
  }
  // Killed with no Codex agent to stop: its create was never sent (review finding 2).
  if (a.isKilled === true) {
    await writeLine($, eventLog, { t: 'resumeKilled', agentId: a.agentId, brokerId: null, none: true })
    return yield* finalStep($, e, a, [], resumeKilledNone(w), null, 'ended')
  }
  if (a.brokerId === undefined) return yield* finalStep($, e, a, [], neverCreated(w), null)
  const wasGoverned = a.isGoverned
  const lines: string[] = [...(parkedLine === undefined ? [] : [parkedLine]), ...settingsLines(a, s)]
  const ensured = await linkOrEnsure($, options)
  if (ensured === undefined) return yield* finalStep($, e, a, [], `${w.failed} the broker is unavailable (leftovers unknown).`, null, 'unknown')
  let link: BrokerLink = ensured
  // Block 1, part B: a Claude agent the restarted broker kept detached is claimed first, then its
  // turn starts as any other; a claim the broker refuses ends the turn.
  if (a.engine === 'claude' && (a.brokerRestarted || a.needsClaim === true) && !(await claimRestarted($, options, a))) {
    return yield* finalStep($, e, a, lines, RERUN_REFUSED, null)
  }
  if (a.brokerRestarted) {
    a.brokerRestarted = false
    a.restart = { deadline: (await $.clock.now()) + RESTART_BOUND_MS, isAnnounced: true }
    return yield* carrierStep($, e, a, [...lines, RESTARTED])
  }

  let cwd = a.cwd ?? (await $.session.cwd())
  // A Claude agent's worker runs only in its create folder (decision 0008 §5 (a)): its cwd is sent as
  // it is, and when that folder is gone the broker refuses the turn naming it (503 `claude-unavailable`).
  // So is a Codex agent's in an automatic start: a turn that nobody asked for takes no other folder.
  if (a.engine !== 'claude' && auto === undefined) {
    const kept = await $.fs.stat(cwd).catch(() => undefined)
    if (kept?.kind !== 'dir') {
      const fresh = await $.session.cwd()
      lines.push(`This agent's first working directory ${cwd} no longer exists; this turn runs in ${fresh}.`)
      cwd = fresh
    }
  }
  // A5a Task 7 (D11): the Auto rules read for this start (the resume's spawn, a held message, a retry).
  const body: StartTurn = { cwd, prompt: p.prompt, permissionMode: s.mode, claudeSandbox: s.sandbox, denyRules: s.denyRules, askCommands: s.ask?.ask ?? true, ...autoRulesOf(s) }
  // One StartTurn. `selfTurnWait`'s repost uses it, with its mode decided again at the post.
  // Fix round 2 (rule 1): its posts are one request that can change the worker's mode.
  const ask = newModeAsk()
  // Fix round 2 (rule 3): why an automatic start's last check failed at a post, if it did.
  let cutWhy: string | undefined
  // `signal`: the carrier call's, at the self turn's repost; else this step's.
  const post = async (signal?: AbortSignal): Promise<Reply<TurnStarted>> => {
    // Fix round 2 (rule 3; T8-6): the check of an automatic start, after `linkOrEnsure` and every log
    // line. A start that fails it sends nothing.
    const isCut = (): boolean => {
      if (auto !== undefined) cutWhy = signal !== undefined ? autoCut(a, signal) : autoStepCut(a, auto)
      return cutWhy !== undefined
    }
    if (isCut()) return START_CUT
    // Fix round 1 (T8-2): the mode is decided at each post, the self turn's repost included.
    let mode = s.mode
    const decideMode = () => {
      mode = postedMode(a, s.mode, p.period)
      body.permissionMode = mode
      modePosted(a, ask, mode)
    }
    // `call` has waits of its own, and a park can complete in one. So an automatic start is checked once
    // more after the last of them, in the same synchronous step as the send. Its mode is decided there
    // too: a start that is cut there leaves no mark on the record of the mode, as one that was not sent.
    if (auto === undefined) decideMode()
    const mayGo = () => {
      if (isCut()) return false
      decideMode()
      return true
    }
    let r: Reply<TurnStarted> = { kind: 'down', message: 'the turn start did not return' }
    try {
      r = await call<TurnStarted>($, link, 'POST', `/agents/${a.brokerId}/turns`, body, a.from, auto === undefined ? undefined : mayGo)
    } finally {
      // A5a Task 8 (D5): the record moves on the start's answer, to the mode the worker runs in,
      // through the one function, at once (fix round 1, T8-10; fix round 2, rule 1).
      modeAnswer(a, ask, startVerdict(a, r, mode))
    }
    if (cutWhy !== undefined) return START_CUT
    if (mayHaveRun(r)) workerSent(a)
    await logCall($, a, 'StartTurn', r, { cwd, permissionMode: mode, claudeSandbox: s.sandbox, askCommands: body.askCommands ?? null, profile: r.kind === 'ok' ? r.body.profile : null })
    await logDenyRules($, a, 'StartTurn', s.denyRules)
    return r
  }
  // O3-1 (owner item 281): a broker refuses a turn on a detached Claude agent nobody claimed (409
  // `agent-detached`). Another session may have started it, so this one saw no start and no 401. Or
  // a detach finished between two of this step's sends (a park's retry, the fallback's repost). Every
  // StartTurn of this step goes through `start`, so every such reply meets this one recovery: the
  // agent is claimed, so polls go on from the claim's cursor, and the turn is sent once more. A
  // claim that fails sends no turn and sets the mark, so the next message claims first; the step
  // then ends with `RERUN_REFUSED` (`isDetachRefused`, read before any reply is).
  //
  // The bound, per message (owner item 281: the mod claims, then sends the turn exactly once). A
  // turn post's reply can start five recoveries: D, this claim; U, the 401's claim; C, C2's retry
  // after one `ensure`; P, the park's retry; T, the `turn-active` fallback. D runs once per step.
  // After D's claim, its one repost's reply is final (`isDetachFinal`): no C, U, P, T or second D
  // follows it, and no `selfTurnWait` (W: its carrier call would post again); a 401 or no broker on
  // it sets the mark, and the reply ends the step with today's text. Before D, as built: C or U
  // (never both, and only on the first send's reply), then P, then T, each sending through `start`,
  // so D may follow each of them. One message makes at most three claims (the mark's before any
  // turn, C's or U's, D's) and at most `STOP_POLLS` + 4 turn posts in this step (the first, C's or
  // U's, P's, T's, D's); after D's claim, exactly one, and none later. W starts only on a reply with
  // no D before it; its reposts (the raw `post`, in later carrier calls) are outside this bound.
  let isDetachClaimed = false
  let isDetachRefused = false
  let isDetachFinal = false
  const start = async () => {
    const r = await post()
    if (a.engine !== 'claude' || isDetachClaimed || !(r.kind === 'http' && r.status === 409 && r.code === 'agent-detached')) return r
    isDetachClaimed = true
    if (!(await claimRestarted($, options, a))) {
      a.needsClaim = true
      isDetachRefused = true
      return r
    }
    isDetachFinal = true
    const again = await post()
    // A broker that restarted (a 401), or that no send reached, keeps the agent detached.
    if (again.kind === 'unauthorized' || isUnreached(again)) a.needsClaim = true
    return again
  }

  const started = (body: TurnStarted, out: string[]) => {
    // A4 (feature fix round 2, F5): a worker the park ended is not the one that starts now.
    workerStarted(a)
    a.cwd = cwd
    a.isNetworkLimited = s.sandbox.enabled || s.mode === 'plan'
    // The broker's word, never read from the profile id (§3): it alone knows the list of the agent's sandbox.
    a.isAllowlistChanged = body.networkListNotHeld === true
    beginTurn(a.transcript, body.turnId)
    // The change came before the turn, so its lines stand before every other line of the turn.
    out.unshift(...changeLines(body))
    // The ask line only once the turn started (M2c Task 7f).
    noteAsk(a, s, out)
    // A5a Task 9: the broker parked a worker whose change into Auto did not take and booted one in
    // Auto for this turn, whose own prompt went on. Its record moved on the reply (`startVerdict`).
    // Fix round 2 (WB-10): the flag and the profile are read together: the line says Auto, so it
    // shows only for a worker restarted in `auto`.
    if (body.modeRestarted === true && body.profile === 'auto') void noteRow($, a, MODE_RESTART_LINE)
  }

  // Install, C2 (I3): a turn no broker ran (a broker that ended idle) is sent once more after one
  // `ensure`; a Claude agent the new broker keeps detached is claimed first. That `ensure` is the
  // turn's one: the fallbacks below run no other. C's second send is not the step's last: P and T
  // below may send after it, and D (a second send answered `agent-detached`: the `ensure` found a
  // broker another session started) claims and sends once more (O3-1). The claim's own send may run
  // a second `ensure` when its connection is refused (`claimClaude`). The bound at `start` holds them.
  let claimRefused = false
  // Fix round 2 (SF-7): the park read before this turn's post; a refusal `claude-park-unclean` folds the next.
  const parkedBefore = a.transcript.agentParked
  const told = await retryUnreachedTold(
    $,
    options.brokerPath,
    link,
    (at) => {
      link = at
      return start()
    },
    async (fresh) => {
      // The reply of D's repost is final: no claim and no turn after this `ensure`.
      if (isDetachFinal) return false
      if (a.engine !== 'claude' || fresh.isStarted !== true) return true
      claimRefused = !(await claimRestarted($, options, a))
      return !claimRefused
    },
  )
  let r = told.reply
  const turnEnsured = told.ensured
  if (claimRefused) return yield* finalStep($, e, a, lines, RERUN_REFUSED, null)
  // Block 1, part B: a Claude agent's turn that meets a broker restart the heartbeat has not yet
  // seen (a 401) re-ensures, claims the agent, and starts once more; not after the turn's own
  // `ensure` above (Install, C2), whose second send ran no 401 claim (P, T and D may still send).
  if (a.engine === 'claude' && r.kind === 'unauthorized' && turnEnsured === undefined && !isDetachFinal) {
    const again = await reEnsure($, options.brokerPath)
    if (again === undefined) return yield* finalStep($, e, a, lines, `${w.failed} the broker is unavailable (leftovers unknown).`, null, 'unknown')
    link = again
    if (!(await claimRestarted($, options, a))) return yield* finalStep($, e, a, lines, RERUN_REFUSED, null)
    r = await start()
  }
  // "The wake as native": the worker runs a turn of its own. This turn waits for that self turn's
  // end in its carrier calls (`selfTurnWait`), never in a step, with no Interrupt, then is asked
  // for again. The self turn's answer is its own wake's (`wokenStep`), never this turn's. Not after
  // D's repost (the bound at `start`): that wait would post this message's turn again, so the
  // refusal is the final.
  if (!isDetachFinal && r.kind === 'http' && r.status === 409 && r.code === 'self-turn-active') {
    a.selfWait = {
      start: post,
      started,
      cursor: a.transcript.cursor,
      until: (await $.clock.now()) + WAKE_HOLD_MS,
      // Fix round 2 (rule 3): an automatic start cut at its repost puts back what its flow took;
      // fix round 4 (G3): its fields and an empty final only when the flow is its own, which
      // `selfTurnWait` reads when it calls this (fix round 5, T8-21).
      ...(auto === undefined
        ? {}
        : {
            cut: (isOwn: boolean) => {
              auto.undo(isOwn)
              if (isOwn) a.final ??= { text: '', usage: null }
            },
          }),
    }
    startHeartbeat($, options, a.from)
    return yield* carrierStep($, e, a, lines)
  }
  // The park still runs (M2c Task 4): the broker refuses a turn until it completes. Wait for it,
  // bounded as a stop is, then start this turn once more.
  for (let i = 0; i < STOP_POLLS && !isDetachFinal && r.kind === 'http' && r.status === 409 && r.code === 'agent-parking'; i++) {
    await new Promise<void>((resolve) => $.clock.after(PARKING_RETRY_MS, () => resolve()))
    r = await start()
  }
  let isInterrupted = false
  if (!isDetachFinal && r.kind === 'http' && r.status === 409 && r.code === 'turn-active') {
    // A Codex turn left running by a thrown or overrun step: interrupt it, wait for its end,
    // then start this turn once more.
    isInterrupted = true
    lines.push(`A ${w.turn} from an earlier step was still running; it was interrupted before this turn started.`)
    const ir = await callAgent($, link, 'POST', `/agents/${a.brokerId}/interrupt`, undefined, a.from)
    await logCall($, a, 'Interrupt', ir)
    await awaitOrphanEnd($, a, link)
    lines.push(...takeLines(a.transcript))
    r = await start()
  }
  // Fix round 2 (rule 3): an automatic start whose last check failed at a post sent nothing more.
  if (cutWhy !== undefined && auto !== undefined) return yield* autoCutStep($, e, a, auto, cutWhy)
  // A claim `start` made for `agent-detached` that failed (O3-1): no turn was sent after it.
  if (isDetachRefused) return yield* finalStep($, e, a, lines, RERUN_REFUSED, null)
  if (r.kind === 'ok') {
    const wrong = startedWrong(a, r.body)
    if (wrong !== undefined) return yield* finalStep($, e, a, lines, `${w.failed} the broker's turn reply is outside the contract (${wrong}).`, null)
    started(r.body, lines)
    startHeartbeat($, options, a.from)
    return yield* carrierStep($, e, a, lines)
  }
  if (r.kind === 'http' && r.status === 409 && r.code === 'turn-active') {
    // After D's repost no interrupt was sent (the bound above): the reply alone.
    return yield* finalStep($, e, a, lines, isInterrupted ? `${w.failed} ${describe(r)} (the earlier turn did not end after the interrupt).` : `${w.failed} ${describe(r)}`, null, undefined, replyReason(r))
  }
  const alone = r.kind === 'http' && r.status === 409 && r.code !== undefined ? FINAL_ALONE.get(r.code)?.(w, 'turn') : undefined
  if (alone !== undefined) {
    if (r.kind === 'http' && r.code === 'signin-busy' && stepSignals.get(a) === owner) {
      if (parkMarks !== undefined) putParkBack(a, parkMarks)
      else foundParked(a, parkCount)
    }
    // The governance lines are said once for an agent: the next turn says those that this one leaves out.
    a.isGoverned = wasGoverned
    return yield* finalStep($, e, a, ALONE, alone, null, undefined, replyReason(r))
  }
  if (parkedBy !== undefined && r.kind === 'http' && r.status === 409 && r.code === 'agent-ended') {
    // A parked agent the broker ended meanwhile (the lease, the session's end) is never read as a
    // broker restart, and the answer takes back the line that said it resumes (R5).
    return yield* parkedEndedStep($, e, a, parkedBy, lines.filter((l) => l !== parkedLine), parkCause)
  }
  // A 403 `claude-mode-refused` refuses the turn for its mode: the agent is not gone, so the final
  // names the code (decision 0008 §5 (a)). So does a 403 `cwd-protected`: the turn's folder is one
  // the agent may not write (a pool folder its set still denies, B13 fault 5), and the agent lives
  // on for a message in another folder (A5b, review WB-1). Every other 403 is read as gone.
  const gone = (r.kind === 'http' && ((r.status === 409 && r.code === 'agent-ended') || r.status === 404 || (r.status === 403 && r.code !== 'claude-mode-refused' && r.code !== 'cwd-protected'))) || r.kind === 'down' || r.kind === 'unauthorized'
  if (gone) {
    if (r.kind === 'down' || r.kind === 'unauthorized') {
      // The turn's own `ensure` ran already (Install, C2): its link, and no second `ensure`.
      const again = turnEnsured !== undefined ? turnEnsured.fresh : await reEnsure($, options.brokerPath)
      if (again === undefined) return yield* finalStep($, e, a, lines, `${w.failed} the broker is unavailable (leftovers unknown).`, null, 'unknown')
    }
    const end = await endFromState($, options, a, currentLink() ?? link, r)
    if (end.isEnding) {
      a.restart = { deadline: (await $.clock.now()) + RESTART_BOUND_MS, isAnnounced: true }
      return yield* carrierStep($, e, a, [...lines, RESTARTED])
    }
    if (end.end === 'unsaid') {
      // The turn may be running, so nothing is said of how it runs, nor of an earlier turn.
      a.isGoverned = wasGoverned
      return yield* finalStep($, e, a, ALONE, end.text, null)
    }
    return yield* finalStep($, e, a, lines, end.text, null, end.end)
  }
  // A5a, D4: the turn start in Auto ended the worker, whose boot did not show `auto` (`noAutoTurn`).
  // The line that said this turn resumes a parked agent is taken back, as for `agent-ended` (R5; T5-2).
  const noAuto = noAutoTurn(a, r)
  if (noAuto !== undefined) return yield* finalStep($, e, a, lines.filter((l) => l !== parkedLine), noAuto, null, 'ended', replyReason(r))
  // Fix round 2 (SF-7): the agent is parked, not ended, and its message did not run. The carrier
  // folds the park and ends the turn with T9's fourth line (`uncleanParkEnd`); nothing is posted
  // again. The line that said this turn resumes a parked agent is taken back, as for `noAuto`.
  if (isParkUnclean(r)) {
    a.uncleanPark = { parked: parkedBefore }
    return yield* carrierStep($, e, a, lines.filter((l) => l !== parkedLine))
  }
  return yield* finalStep($, e, a, lines, `${w.failed} ${describe(r)}`, null, undefined, replyReason(r))
}

/**
 * A4 (feature fix round 2, F3): whether a broker may have run a turn or continue the mod sent. A 401,
 * any other answer below 500, and a send that reached no broker (`isUnreached`) ran nothing.
 */
function mayHaveRun(r: Reply<unknown>): boolean {
  return !(r.kind === 'unauthorized' || isUnreached(r) || (r.kind === 'http' && r.status < 500))
}

/**
 * Claims a Claude agent a restarted broker kept detached (block 1, part B): false when the broker
 * refuses. The restarted broker's queue starts again, so polls go on from the claim's cursor.
 */
async function claimRestarted($: EngineInterface, options: Options, a: RosterAgent): Promise<boolean> {
  a.brokerRestarted = false
  a.needsClaim = undefined
  const c = await claimClaude($, options, a.agentId, a.from)
  if (c === undefined) return false
  // Claimed on the broker serving now: a mark the claim's own `ensure` set (Install, C2) is met.
  a.needsClaim = undefined
  a.brokerId = c.agentId
  const cursor = Number(c.cursor)
  a.transcript.cursor = Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : 0
  // A4: the restarted broker's seqs start again; the count goes on only when nothing unread counted
  // (feature fix round 2, F3).
  followQueue(a, a.transcript.cursor, true)
  return true
}

/**
 * Continues a Codex turn in auto mode (Task 5j.B, row 137; owner decision 16). The relay posted the
 * Interrupt when the person's switch to auto left a relayed request with no verdict. This waits a
 * bounded time for the interrupted turn's end, then starts a turn on the same agent in auto mode
 * with `SWITCH_MESSAGE`, the turn's own cwd, sandbox and deny rules, so Codex's auto review decides
 * whatever Codex requests again. The interrupted turn's usage is added to the continuation's final.
 * Nothing is started once the Claude turn ended or was aborted, the agent is killed or stopping, a
 * TaskStop ran, or the session ended (Task 5j.B review, I2): read after the wait, immediately
 * before the StartTurn. Returns the carrier step that follows the continuation; undefined when the
 * step goes on as before (the agent ended meanwhile, or the turn's final is set: the continuation
 * did not start).
 */
async function switchStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, options: Options): Promise<Step | undefined> {
  const sw = a.autoSwitch!
  try {
    return await continueInAuto($, e, a, sw, options)
  } finally {
    if (a.autoSwitch === sw) a.autoSwitch = undefined
  }
}

/**
 * Why a switch may no longer start its continuation (Task 5j.B review, I2), or undefined. The turn's
 * `turn.complete` clears `a.autoSwitch` (`onTurnComplete`), so a switch that is no longer the
 * agent's own belongs to a Claude turn that ended or was aborted.
 */
function switchCutOff(a: RosterAgent, sw: NonNullable<RosterAgent['autoSwitch']>): { why: string; end?: FinalEnd } | undefined {
  if (a.autoSwitch !== sw) return { why: 'this Claude turn ended first' }
  if (hasSessionEnded(a)) return { why: 'the session ended first', end: 'unknown' }
  if (a.isKilled === true || a.endingStop !== undefined) return { why: 'Claude Code killed this agent first', end: 'unknown' }
  if (a.stopInFlight === true || (a.stopsActive ?? 0) > 0 || a.stopDecision !== undefined || a.isEnded) return { why: 'a TaskStop of this agent came first', end: 'unknown' }
  // The continuation sends this turn's own settings, never a stand-in (the Task 2c review's M6): a
  // turn with none recorded, or one whose Codex command may not leave its sandbox (owner decision 29
  // as amended), is never continued in auto. The relay may still record a switch for such a turn
  // (`serveApprove` answers `auto`); only its continuation is cut off here (the Task 2e review's M5).
  if (a.turnSettings === undefined) return { why: "this turn's settings were not recorded" }
  if (a.turnSettings.escape !== undefined) return { why: 'a Codex command of this turn may not leave its sandbox' }
  return undefined
}

async function continueInAuto($: EngineInterface, e: TurnStepInput, a: RosterAgent, sw: NonNullable<RosterAgent['autoSwitch']>, options: Options): Promise<Step | undefined> {
  const t = a.transcript
  const what = describeBinding(sw.binding)
  const link = currentLink() ?? (await reEnsure($, options.brokerPath))
  if (link === undefined || a.brokerId === undefined) {
    a.final = { text: 'Codex turn failed: the broker is unavailable (leftovers unknown).', usage: null, end: 'unknown' }
    return undefined
  }
  // The interrupted turn's end: the drain may have read it already (then it set the turn's final).
  const isOver = () => t.agentEnded !== undefined || t.turnEnded?.turnId === sw.turnId || (sw.turnId !== undefined && t.otherTurnsEnded.has(sw.turnId))
  for (let i = 0; i < INTERRUPT_POLLS && !isOver() && switchCutOff(a, sw) === undefined; i++) {
    const after = t.cursor
    const r = await callAgent<AgentEventsPage>($, link, 'GET', `/agents/${a.brokerId}/events?after=${after}&wait=${POLL_WAIT_S}`, undefined, a.from)
    if (r.kind !== 'ok' || mismatch(SHAPES.AgentEventsPage, r.body) !== undefined) break
    // A4 (feature fix round 1, I2): the continuation reads after this page, so its facts are noted here.
    noteFacts(a, r.body.events, after)
    ingest(t, after, r.body.events, CODEX_WORDS)
    // A5a Task 10 (fix round 1): every fold takes its blocks in its own step (none for a Codex agent).
    void noteBlocksOf($, a)
    const cursor = Number(r.body.cursor)
    if (Number.isSafeInteger(cursor) && cursor > t.cursor) t.cursor = cursor
    // A3a (fix round 1, T1-6): a marked move on this page raises its notice.
    await noteSystemMarks($, a, r.body.events)
  }
  if (t.agentEnded !== undefined) {
    // The agent ended meanwhile: its end is the final, as for any turn.
    a.needsEvictingPoll = true
    settle(a, STAND_IN_MODEL)
    return undefined
  }
  const usage = t.turnEnded?.turnId === sw.turnId ? t.turnEnded?.usage : undefined
  const cut = switchCutOff(a, sw)
  const settings = a.turnSettings
  if (cut !== undefined || settings === undefined) {
    // No continuation: the interrupted turn is this Claude turn's last Codex turn.
    const why = cut?.why ?? "this turn's settings were not recorded"
    await writeLine($, eventLog, { t: 'autoSwitch', agentId: a.agentId, outcome: 'not continued', why })
    a.final = {
      text: `Codex turn stopped: auto mode was switched on during this turn, so Subagent Roster interrupted the Codex turn to continue it in auto mode, but ${why}, so no continuation was started.`,
      usage: mapUsage(usage, STAND_IN_MODEL),
      ...(cut?.end === undefined ? {} : { end: cut.end }),
    }
    return undefined
  }
  a.final = undefined
  // The interrupted turn's other requests are void: Codex failed them at its end (row 87).
  for (const q of a.approvals.splice(0, a.approvals.length)) {
    t.lines.push(`Codex's request for ${describeReq(q.req)} was not put to you: Codex ended that turn first, so the request is void.`)
  }
  const s = { ...settings, mode: 'auto' }
  const cwd = a.cwd ?? (await $.session.cwd())
  const body: StartTurn = { cwd, prompt: SWITCH_MESSAGE, permissionMode: 'auto', claudeSandbox: s.sandbox, denyRules: s.denyRules }
  const r = await call<TurnStarted>($, link, 'POST', `/agents/${a.brokerId}/turns`, body, a.from)
  await logCall($, a, 'StartTurn', r, { cwd, permissionMode: 'auto', claudeSandbox: s.sandbox, profile: r.kind === 'ok' ? r.body.profile : null, reason: 'auto switch' })
  await logDenyRules($, a, 'StartTurn', s.denyRules)
  if (r.kind !== 'ok' || mismatch(SHAPES.TurnStarted, r.body) !== undefined) {
    const why = r.kind === 'ok' ? `the broker's turn reply is outside the contract (${mismatch(SHAPES.TurnStarted, r.body)})` : describe(r)
    a.final = {
      text: `Codex turn failed: auto mode was switched on during this turn, so Subagent Roster interrupted the Codex turn to continue it in auto mode, but the continuation did not start (${why}).`,
      usage: mapUsage(usage, STAND_IN_MODEL),
    }
    return undefined
  }
  a.mode = 'auto'
  a.isNetworkLimited = s.sandbox.enabled
  a.isAllowlistChanged = r.body.networkListNotHeld === true
  a.switchedUsage = usage ?? undefined
  beginTurn(t, r.body.turnId)
  return carrierStep($, e, a, [...takeLines(t), ...changeLines(r.body), switchLine(what)])
}

// ---------------------------------------------------------------------------------------------
// The carrier: one poll, or one restart wait, per call.

async function restartWait($: EngineInterface, a: RosterAgent, options: Options, signal: AbortSignal, deadline: number): Promise<void> {
  const now = await $.clock.now()
  if (now < deadline) {
    try {
      await $.clock.sleep(Math.min(RESTART_STEP_MS, deadline - now), { signal })
    } catch {
      return // aborted: no new read
    }
  }
  const link = currentLink() ?? (await reEnsure($, options.brokerPath))
  if (link === undefined) {
    a.final = { text: `${wordsOf(a).failed} the broker is unavailable (leftovers unknown).`, usage: null, end: 'unknown' }
    return
  }
  const end = await endFromState($, options, a, link)
  if (end.state?.status === 'active') {
    // The same broker still serves the agent (the connection dropped, the broker did not
    // restart): follow its events again from the cursor, and say so (review T1-9).
    a.transcript.lines.push(
      a.restart?.isAnnounced === true
        ? 'The agent was checked and is still active; this agent follows its events again.'
        : 'The connection to the broker dropped; the agent was checked and is still active, so this agent follows its events again.',
    )
    a.restart = undefined
    return
  }
  if (end.state?.status === 'parked' && a.continuing?.wakeAtMs !== undefined) {
    // A pooled agent waiting for a reset (claude-pool step 2, Task 7): the same broker still holds it
    // parked, so the wait goes on at the next carrier call, with no line.
    a.restart = undefined
    return
  }
  if (!end.isEnding) {
    a.final = { text: end.text, usage: null, end: end.end }
    return
  }
  if (a.restart !== undefined && !a.restart.isAnnounced) {
    a.restart.isAnnounced = true
    a.transcript.lines.push(RESTARTED)
  }
  if ((await $.clock.now()) >= deadline) {
    const so = end.state === undefined ? 'leftovers unknown so far' : `so far ${describeLeftovers(end.state)}`
    a.final = {
      text: `${wordsOf(a).failed} the broker restarted and its cleanup of this agent was still in progress after ${Math.round(RESTART_BOUND_MS / 1000)} s (ending); ${so}.`,
      usage: null,
      // The broker's cleanup is under way: the agent's end, unless its leftovers are unknown.
      end: end.state === undefined ? 'unknown' : 'ended',
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The continue at a usage limit (claude-pool step 2, Task 4).

/**
 * Continues that start a worker turn (`moved` or `resumed`), per Claude turn, for a Claude and a Codex
 * agent: a guard against a broker that answers `moved` for ever. Dogfood E4 replaced Task 6's loop
 * guard by the broker's record of the turn's refusals: within one turn the broker moves a task at most
 * once to each enabled account until a reset that account's refusal named has passed, and the mod
 * waits at most `MAX_WAITS` times. The guard is unconditional (dogfood E4, fix round 2): a reset can
 * pass while another account serves the turn, so the waits do not bound the passes through the pool.
 * At 64 the turn ends with the refused text, whatever the pool's size, also when an account is free.
 */
const MAX_CONTINUES = 64

/**
 * Why a create's reply asks for one `ensure` and one more post (claude-pool step 2, Task 8; Install,
 * C2; A3c): `unauthorized` for a 401 (the broker ran no route; a pooled create only), `unreached` for a
 * `down` that no person's stop cut and whose message names `ENOENT` or `ECONNREFUSED` (no broker read
 * the request), `stopping` for a 503 `broker-stopping` (a broker ending, idle or by `stop`, ran nothing
 * for it; `link.ts` `isUnreached`), `account-changed` for a 503 of that code (the picked account failed
 * its last check, no agent was started there, and a new create picks again; B1: or its worker said at its
 * start check that the folder is not signed in, it got no prompt, and a new create passes that folder
 * over); else nothing: a cut call,
 * any other `down` (the reply may be lost after the create landed) and every other `http`.
 */
export function createRetryWhy(r: Reply<unknown>): 'unauthorized' | 'unreached' | 'stopping' | 'account-changed' | undefined {
  if (r.kind === 'unauthorized') return 'unauthorized'
  if (r.kind === 'http' && r.status === 503 && r.code === 'account-changed') return 'account-changed'
  if (!isUnreached(r)) return undefined
  return r.kind === 'down' ? 'unreached' : 'stopping'
}
/**
 * Waits for a reset per Claude turn (claude-pool step 2, Task 7). Native's count: a Workflow waits at
 * most twice per run for a reset still ahead, and twice more for a reset already past; the main
 * session continues at most 3 times per human prompt. A Claude turn of the agent stands for the run,
 * and both kinds count in its two.
 */
const MAX_WAITS = 2
/** The farthest reset a wait takes: native's 24 h, counted from now to the reset. */
const WAIT_MAX_MS = 86_400_000
/** The wake after the reset: 30 to 90 s after it, as native's Workflow wakes. */
const WAIT_AFTER_MIN_MS = 30_000
const WAIT_AFTER_MAX_MS = 90_000
/** The longest wait step (one carrier call), in seconds, and its polls. */
const WAIT_CALL_S = 300
const WAIT_CALL_POLLS = 15
/**
 * The longest a move's hold lasts after its take: the broker's `MOVE_HOLD`. A busy answer names no
 * end, so a folder still held after the busy retries is waited for until this long after the last
 * answer (dogfood D24).
 */
const HOLD_MS = 60_000
/** Steps kept for the work after a wait. */
const WAIT_STEP_MARGIN = 100
/** The most `skipped` answers one refusal takes; the 8th ends the turn with no further post. */
const MAX_SKIPS = 8

/**
 * A Claude turn its account refused at a usage limit, as its continue names it. `mode` (A5a Task 9):
 * the turn was ended by a park for the mode (a change into Auto that did not take), and its continue
 * restarts the agent in Auto.
 */
type Refusal = { turnId: string; text: string; usage: TurnEnded['usage'] | null; mode?: true }

/**
 * The refusal the poll just read, or undefined: a followed turn that ended `failed` with `limit` set,
 * whose final `settle` built, with no agent end read or pending. A Codex agent's turn carries `limit`
 * only at its pool account's usage limit (the Codex pool, part C), or when the vendor refused that
 * account's login (package S1b: the reason `sign-in`); its continue answers `moved` once the broker
 * moved it by copy-then-fork (part D). A Claude agent's turn carries `limit` at its account's usage
 * limit, when the account it moved to does not offer the model, or when a message found its account not
 * signed in (package B3: the reason `sign-in`; the broker then sends that message on at the move). A5a
 * Task 9: a turn that ended `interrupted` with `cause` `mode` is a refusal too, marked `mode`.
 */
function refusalOf(a: RosterAgent): Refusal | undefined {
  const t = a.transcript
  const ended = t.turnEnded
  if (a.final === undefined || a.needsEvictingPoll || t.agentEnded !== undefined) return undefined
  const isMode = ended?.status === 'interrupted' && ended.cause === 'mode'
  if (!isMode && (ended?.status !== 'failed' || ended.limit == null)) return undefined
  return { turnId: ended!.turnId, text: a.final.text, usage: ended!.usage ?? null, ...(isMode ? { mode: true as const } : {}) }
}

/** A refusal's `mode` mark, as each copy of it carries it (A5a Task 9). */
function modeOf(r: { mode?: unknown }): { mode?: true } {
  return r.mode === true ? { mode: true } : {}
}

/** Whether the agent is a served fork whose last step's index is `FORK_LONG_STEP` or more: its carrier calls are long (F1, design 8.7). */
function isLongFork(a: RosterAgent): boolean {
  return isForkServed(a) && (a.steps ?? 0) > FORK_LONG_STEP
}

/** The carrier calls that a wait for a reset at `untilMs` takes. */
function waitCalls(untilMs: number, nowMs: number): number {
  return Math.ceil((untilMs + WAIT_AFTER_MAX_MS - nowMs) / (WAIT_CALL_S * 1000))
}

/** Whether the steps before `FORK_LAST_STEP` are too few for a fork's wait and the work after it (F1, design 8.7). */
function isForkShort(a: RosterAgent, untilMs: number, nowMs: number): boolean {
  return FORK_LAST_STEP - ((a.steps ?? 1) - 1) < waitCalls(untilMs, nowMs) + FORK_STEP_RESERVE
}

/**
 * The first reason a `wait` answer is not taken as a wait (claude-pool step 2, Task 7), or undefined:
 * native's conditions, in order. Pure. A served fork's steps are counted by `isForkShort`.
 */
export function waitRefusal(a: RosterAgent, untilMs: number | undefined, nowMs: number, isInteractive: boolean, isSettingOff: boolean): string | undefined {
  if (untilMs === undefined || !Number.isSafeInteger(untilMs)) return 'no time'
  if (!isInteractive) return 'not interactive'
  if (isSettingOff) return 'setting off'
  if (untilMs - nowMs > WAIT_MAX_MS) return 'past 24 h'
  if ((a.waits ?? 0) >= MAX_WAITS) return 'waited twice'
  if (isForkServed(a) ? isForkShort(a, untilMs, nowMs) : (a.engine === 'claude' ? CLAUDE_MAX_TURNS : MAX_TURNS) - (a.steps ?? 0) < waitCalls(untilMs, nowMs) + WAIT_STEP_MARGIN) return 'steps'
  return undefined
}

/** Claude Code's setting that turns its own wait at a usage limit off. */
const WAIT_SETTING = 'autoContinueAtUsageLimit'

/**
 * Whether Claude Code's `autoContinueAtUsageLimit` reads off, as 2.1.328 reads it (claude-pool step 2,
 * Task 7): the first of the policy, flag and user settings that holds the key decides (a falsy value
 * is off); when none holds it, the key in the project or local settings, with any value, is off. A
 * read that throws is off (the mod's choice). Else on, native's default.
 */
async function isWaitSettingOff($: EngineInterface): Promise<boolean> {
  const holds = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && Object.prototype.hasOwnProperty.call(x, WAIT_SETTING)
  try {
    for (const source of ['policy', 'flag', 'user'] as const) {
      const read: unknown = await $.settings.read({ source })
      if (holds(read)) return !read[WAIT_SETTING]
    }
    for (const source of ['project', 'local'] as const) {
      const read: unknown = await $.settings.read({ source })
      if (holds(read)) return true
    }
    return false
  } catch {
    return true
  }
}

/** Each continue mark's request (fix round 2, rule 1): every post for its refused turn, its wait steps' included. */
const continueAsks = new WeakMap<object, ModeAsk>()

/**
 * The request of `mark`'s continue (fix round 2, rule 1; T8-13). The broker answers a repeat of a
 * continue whose result it stored with that result, whatever mode the repeat names, so the request
 * counts every post (fix round 3, T8-13).
 */
function continueAsk(mark: object): ModeAsk {
  let ask = continueAsks.get(mark)
  if (ask === undefined) {
    ask = newModeAsk()
    continueAsks.set(mark, ask)
  }
  return ask
}

/** A continue's reply, as `modeAnswer` reads it: a valid `moved` or `resumed` for this agent, naming its turn, boots the worker in the mode asked. */
function continueVerdict(a: RosterAgent, r: Reply<AgentContinued>, asked: string): ModeVerdict {
  if (r.kind !== 'ok' || mismatch(SHAPES.AgentContinued, r.body) !== undefined || r.body.agentId !== a.brokerId) return undefined
  return (r.body.outcome === 'moved' || r.body.outcome === 'resumed') && typeof r.body.turnId === 'string' ? { runs: asked } : undefined
}

/**
 * Why the continue may post or act no more, or undefined: read before each post, before each retry
 * and before acting on an answer, from the mark the continue made (never `a.continuing`, which
 * `turn.complete` clears right after it cuts the mark). Before the first post no `turn.complete` has
 * seen a mark, so the turn's end is read from what `onTurnComplete` records at every turn's end
 * (`finalEmitted`). `capped` and `no settings` are read before the first post only. Each reason goes
 * to the event log only.
 */
function continueCut(a: RosterAgent, signal: AbortSignal, isFirst: boolean, mark: { isCut: boolean }): string | undefined {
  if (isFirst && a.finalEmitted) return 'turn ended'
  if (signal.aborted) return 'aborted'
  if (hasSessionEnded(a)) return 'session ended'
  if (a.isKilled === true || a.endingStop !== undefined) return 'killed'
  if (a.stopInFlight === true || (a.stopsActive ?? 0) > 0 || a.stopDecision !== undefined || a.isEnded) return 'stopped'
  if (mark.isCut) return 'turn ended'
  if (isFirst) {
    if ((a.continues ?? 0) >= MAX_CONTINUES) return 'capped'
    if (a.turnSettings === undefined) return 'no settings'
  }
  return undefined
}

/**
 * The mode that a continue of a Codex agent names, from one reading of the session's mode. `refused` is
 * the mode that the refused turn ran in. `sawNotBypass`: an earlier reading for that turn was Not Bypass.
 *
 * | Reading | Refused in Bypass permissions | Refused in another mode |
 * |---|---|---|
 * | Bypass | Bypass permissions | Bypass permissions after a Not Bypass reading, else the refused turn's mode |
 * | Not Bypass, or unreadable | default | the refused turn's mode |
 *
 * One Bypass reading raises nothing by itself, because the query can be wrong. After a Not Bypass
 * reading it says that the session changed in the wait.
 */
export function continuedMode(reading: ModeReading, refused: string, sawNotBypass: boolean): string {
  if (reading === 'bypass' && sawNotBypass) return 'bypassPermissions'
  return refused === 'bypassPermissions' && reading !== 'bypass' ? 'default' : refused
}

/**
 * One reading for a continue of a Codex agent: the session's mode, asked once, and then the settings
 * of now for the mode that `continuedMode` names. Its key and its settings stand in `mark` before
 * the first post that carries the key. Only the answer Not Bypass sets the mark's `sawNotBypass`: an
 * unreadable answer is no sign that the session left Bypass permissions. `why`: nothing may be posted.
 * Never throws.
 */
async function continueReading($: EngineInterface, a: RosterAgent, mark: NonNullable<RosterAgent['continuing']>): Promise<{ key: string; settings: TurnSettings } | { why: string }> {
  const reading = await askMode($)
  // The mode of the refused turn, as each start, the auto switch and a continue's answer wrote it. For a turn
  // whose mode is not known here it is never Bypass permissions (`followMoved`, `takeContinued`).
  const refused = a.mode
  const mode = continuedMode(reading, refused, mark.sawNotBypass === true)
  if (reading === 'notBypass') mark.sawNotBypass = true
  try {
    await writeLine($, eventLog, { t: 'continueMode', agentId: a.agentId, turnId: mark.refusal.turnId, reading, refused, mode })
    const read = await codexSettings($, a, mode)
    if (read === undefined) return { why: 'unreadable' }
    if (read.forbidden !== undefined) return { why: read.forbidden }
    const key = newCreateKey()
    // The parent's mode is known by name only from a spawn, so it stays while the turn's mode does.
    mark.readings.set(key, { ...read.settings, parentMode: mode === refused ? a.turnParentMode : mode })
    return { key, settings: read.settings }
  } catch {
    return { why: 'unreadable' }
  }
}

/**
 * A Codex agent's continue started a turn: the settings of the reading that `r` names become the
 * turn's, so the relay judges its requests by them. An answer with no key says that the turn runs in
 * the refused turn's own mode, and those settings stay. A key that this continue did not make names
 * settings that nobody here knows: the narrow side, for the agent's mode too. Returns the lines of the turn: what the answer
 * tells of a change back from full access, then what is new in the settings since the refused turn.
 */
function takeContinued($: EngineInterface, a: RosterAgent, mark: NonNullable<RosterAgent['continuing']>, r: AgentContinued): string[] {
  const lines = changeLines(r)
  // The broker's word, as for a message's turn. An answer with no key runs the refused turn's own allowlist, and
  // an older broker says nothing of it, so what was said of that turn stands.
  if (typeof r.readingKey === 'string' || r.networkListNotHeld === true) a.isAllowlistChanged = r.networkListNotHeld === true
  if (typeof r.readingKey !== 'string') return lines
  const got = mark.readings.get(r.readingKey)
  if (got === undefined) {
    a.turnSettings = unreadSettings(a.mode)
    a.mode = a.turnSettings.mode
    a.isNetworkLimited = true
    return lines
  }
  const { parentMode, ...s } = got
  const before = a.turnSettings
  a.turnSettings = s
  a.turnParentMode = parentMode
  a.mode = s.mode
  a.isNetworkLimited = s.sandbox.enabled || s.mode === 'plan'
  noteParity($, s.ask)
  lines.push(...s.lines.filter((l) => before?.lines.includes(l) !== true))
  noteAsk(a, s, lines)
  return lines
}

/**
 * Whether a failed answer of the continue route proves the agent parked, being parked or ending (so
 * the turn end awaits the broker's park with no POST of its own), and the `agent/parked` it still
 * owes: a boot refused before its prompt step parks on the old folder (502 `worker-refused`, or A5a's
 * `claude-no-auto`, a limit continue's or a mode refusal's in Auto). A
 * shutdown's 503, a 503 `broker-stopping` and a 502 `the continue failed` prove nothing; a 404 or 405 is a broker built before
 * the route, which parked the agent at the refusal.
 */
function isParkedAnswer(t: RosterAgent['transcript'], r: Extract<Reply, { kind: 'http' }>): boolean {
  // `reload-failed`, `change-open` and `signin-busy` are said of a parked agent alone, and start nothing.
  if (r.status === 409) return r.code === 'not-limited' || (r.code !== undefined && FINAL_ALONE.has(r.code))
  if (r.status === 502) {
    // A5a Task 9: a 502 `claude-no-auto` is a boot refused before its prompt step, as `worker-refused` is.
    if (r.message === 'the continue failed' || (r.code !== 'worker-refused' && r.code !== 'claude-no-auto')) return false
    t.parksDue = (t.parksDue ?? 0) + 1
    return true
  }
  // A 503 `broker-stopping` (Install, C1) is a broker that is ending and ran nothing: read by its code.
  if (r.status === 503) return r.code !== 'broker-stopping' && r.message !== 'the broker is shutting down'
  if (r.status === 403) return r.code === 'claude-mode-refused'
  return r.status === 404 || r.status === 405
}

/**
 * Fix round 2 (SF-1, SF-7): the carrier folds the park of a mode park before it returns the stopped
 * turn. The broker publishes a mode turn's end (and, for a turn start it refused
 * `claude-park-unclean`, its reply) before the park's result, so the park can come on a later page.
 * While `isDue` holds, the carrier polls the agent's events as every carrier poll does (`pollOnce`):
 * no timer of its own and no fixed wait. The followed turn's end and the final are set aside
 * meanwhile, so a page settles no final from the old end and no refusal is read again (as the wait
 * step does). The polls end early, as a carrier's poll ends: on a cut (`continueCut`), a page that
 * brings nothing (the broker held it the whole wait) or an abort, which keep `final`; a failed poll
 * (`pollFailed`: the broker gone, or a restarted broker that keeps the agent detached), whose own
 * final stands; and the agent's end, whose text the next carrier call's evicting poll gives. A
 * dropped connection's restart wait is not taken: the stopped turn is over. Otherwise `final` stands.
 */
async function foldModePark($: EngineInterface, a: RosterAgent, link: BrokerLink, options: Options, model: string, signal: AbortSignal, final: NonNullable<RosterAgent['final']>, isDue: () => boolean): Promise<void> {
  const t = a.transcript
  const ended = t.turnEnded
  const restart = a.restart
  a.final = undefined
  t.turnEnded = undefined
  let polls = 0
  try {
    while (isDue() && continueCut(a, signal, false, NO_MARK) === undefined) {
      polls++
      const read = await pollOnce($, a, currentLink() ?? link, options, model, signal, POLL_WAIT_S)
      if (read !== 'again' || a.final !== undefined || a.needsEvictingPoll || a.restart !== undefined) break
    }
  } finally {
    t.turnEnded ??= ended
  }
  a.restart = restart
  if (a.final === undefined && !a.needsEvictingPoll) a.final = final
  await writeLine($, eventLog, { t: 'modeParkFold', agentId: a.agentId, polls, folded: !isDue(), ended: a.needsEvictingPoll }).catch(() => undefined)
}

/**
 * Fix round 2 (SF-7; the owner's decision of 2026-12-11): a turn start in Auto that the broker refused
 * `claude-park-unclean`. The worker did not take Auto, and the park for the mode left a process or
 * could not tell. The message of that turn start did not run, the agent stays parked, and nothing
 * starts by itself: no retry, no held message's turn, no continue (the agent counts as parked by the
 * broker, `brokerParked`, so the turn's end posts no park and awaits the broker's, and no automatic
 * start runs). The person reads the park's line, with each leftover's pid and reason, and T9's
 * fourth line, the final: the park is folded first (`foldModePark`), from its `agent/parked`, which
 * the broker published before its reply. `parked`: the park the mod had read before the post.
 */
async function uncleanParkEnd($: EngineInterface, a: RosterAgent, link: BrokerLink, options: Options, model: string, signal: AbortSignal, parked: AgentParked | undefined): Promise<void> {
  a.brokerParked = true
  await foldModePark($, a, link, options, model, signal, { text: MODE_STOPPED_LINE, usage: null }, () => a.transcript.agentParked === parked)
  await noteRow($, a, MODE_STOPPED_LINE)
}

/**
 * The continue (claude-pool step 2, Task 4): a Claude agent's turn refused at a usage limit goes on,
 * inside the same Claude turn, as the broker's continue route decides (`POST /agents/{id}/continue`).
 * It runs in the carrier call, never in a step: a pick and a boot can pass a step's budget. It posts
 * no park of its own: a park ends the refusal's chain in the broker.
 *
 * - `moved` or `resumed`: the new turn is followed, and the agent's final is that turn's; the refused
 *   text is never emitted, and its held lines are dropped (the park ended their commands).
 * - `skipped`: the skip's own park is due; the same continue is posted again, up to `MAX_SKIPS`.
 * - 409 `agent-parking`, `turn-active` or `folder-busy` (another agent's move holds the folder; Task
 *   6): posted again after `PARKING_RETRY_MS`, at most `STOP_POLLS` times per post. A lost reply is posted once more, with the same turn: the broker answers the
 *   kept body when the first post moved or resumed. Since dogfood D24, a `folder-busy` past those
 *   retries is a `wait` until `HOLD_MS` after the last answer, taken and refused as below.
 * - Every other ending: the refused text is the final, each held line whose command still runs is
 *   emitted before it, and `brokerParked` is set only when the answer proves the agent parked.
 * - A cut (`continueCut`): nothing more is posted or followed; `a.continuing` is left for
 *   `turn.complete`, whose park ends the chain.
 * - `wait` (Task 7): when `waitRefusal` gives no reason, the agent waits in this Claude turn, with
 *   its worker parked: the mark keeps the reset (`untilMs`) and the wake (`wakeAtMs`, 30 to 90 s
 *   after the reset), the person gets one toast, and the call returns with no final. Each later
 *   carrier call is a wait step (`waiting`): up to `WAIT_CALL_POLLS` polls of the parked agent's
 *   events, at most `WAIT_CALL_S` in all, each between two cut reads and after a read of the
 *   setting, until the wake; then the same continue is posted again, as at a first post. With a
 *   reason, the turn ends as an untaken wait did before.
 *
 * No text of the route or of the wait reaches a model: it goes to the event log, the toast and the
 * terminal's row only. The one exception is the lines of a continued Codex turn (`takeContinued`).
 *
 * A Codex agent goes on in the session's mode of now. Each continue makes one reading of the mode and
 * of the settings before its first post (`continueReading`). Each of its posts, a retry and a repeat
 * after a lost reply included, sends the same body with that reading's key. Each wake after a wait is a new
 * continue, with a new reading. The answer's key says which settings the turn runs with
 * (`takeContinued`). When no settings can be read, or they forbid a Codex turn, nothing is posted and
 * the refused text is the final.
 */
export async function continueAfterLimit(
  $: EngineInterface,
  a: RosterAgent,
  link: BrokerLink,
  options: Options,
  model: string,
  signal: AbortSignal,
  refusal: Refusal,
  waiting?: NonNullable<RosterAgent['continuing']>,
): Promise<void> {
  const t = a.transcript
  const mark: NonNullable<RosterAgent['continuing']> = waiting ?? { isCut: false, refusal: { turnId: refusal.turnId, text: refusal.text, usage: refusal.usage, ...modeOf(refusal) }, readings: new Map() }
  const ask = continueAsk(mark)
  let posts = 0
  let skips = 0
  let retries = 0
  const log = (outcome: string, o: { why?: string; newTurnId?: string; untilMs?: string | null; brokerParked?: boolean } = {}) =>
    writeLine($, eventLog, { t: 'continue', agentId: a.agentId, brokerId: a.brokerId ?? null, turnId: refusal.turnId, outcome, newTurnId: o.newTurnId ?? null, posts, skips, retries, why: o.why ?? null, untilMs: o.untilMs ?? null, brokerParked: o.brokerParked === true })
  if (waiting === undefined) {
    // The Claude turn ended before the first post (its `turn.complete` found no mark): no continue runs,
    // and the refusal ends as it does today. Its held lines go out, and no mark or
    // `brokerParked` is left, since no `turn.complete` is left to clear one.
    if (continueCut(a, signal, true, mark) === 'turn ended') {
      releaseHeld(t)
      return log('cut', { why: 'turn ended' })
    }
    a.continuing = mark
  }
  // The refused text as the final (a carried agent has none yet), and the held lines whose command
  // no park has ended, emitted before it.
  // A5a Task 9: whether the final is a mode refusal's text, so the view gets T9's fourth line too.
  const refusedFinal = (): boolean => {
    a.final ??= { text: refusal.text, usage: mapUsage(addUsage(a.switchedUsage, refusal.usage), model) }
    for (const [id, line] of t.held ?? []) if (id !== null && t.background.has(id)) t.lines.push(line)
    t.held = undefined
    return refusal.mode === true && a.final.text === refusal.text
  }
  const end = async (outcome: string, isBrokerParked: boolean, o: { why?: string; untilMs?: string | null } = {}): Promise<void> => {
    const isStopped = refusedFinal()
    // Dogfood E4, fix round 2: no continue is owed any more; a later fold takes whole pages.
    t.pendingContinue = undefined
    if (isBrokerParked) a.brokerParked = true
    a.continuing = undefined
    a.parkedAtRest = undefined
    // The row after every write of this ending: its log line awaits.
    if (isStopped) await noteRow($, a, MODE_STOPPED_LINE)
    await log(outcome, { ...o, brokerParked: isBrokerParked })
    // Fix round 2 (SF-1): a mode refusal's own park (the chain's first `agent/parked`, which the
    // refused end's fold left unread: `agentParked` cleared, one park due) is folded before the
    // stopped turn returns, so a leftover it names is in what the person reads, however the broker
    // paged the turn's end and the park.
    if (refusal.mode === true && a.final !== undefined && t.agentParked === undefined && (t.parksDue ?? 0) > 0) {
      await foldModePark($, a, link, options, model, signal, a.final, () => t.agentParked === undefined && (t.parksDue ?? 0) > 0)
    }
  }
  const cutOff = async (why: string): Promise<void> => {
    if (refusedFinal()) await noteRow($, a, MODE_STOPPED_LINE)
    await log('cut', { why })
  }
  // A wait taken (Task 7): until `u`, waking 30 to 90 s after it, with the worker parked at rest.
  const takeWait = async (u: number, now: number, raw: string | null = String(u)): Promise<void> => {
    // The reads before it awaited: a cut read meanwhile takes no wait.
    const again = continueCut(a, signal, false, mark)
    if (again !== undefined) return cutOff(again)
    a.waits = (a.waits ?? 0) + 1
    mark.untilMs = u
    mark.wakeAtMs = Math.max(now, u) + WAIT_AFTER_MIN_MS + Math.floor(Math.random() * (WAIT_AFTER_MAX_MS - WAIT_AFTER_MIN_MS + 1))
    a.parkedAtRest = true
    // `refusedFinal` rebuilds it from the mark at any later ending; the held lines stay held.
    a.final = undefined
    await noteWaitOf($, a, u)
    await log('waiting', { untilMs: raw })
  }
  // A wait step (Task 7): one carrier call of up to `WAIT_CALL_S`, as polls of the parked agent.
  if (waiting !== undefined && mark.untilMs !== undefined && mark.wakeAtMs !== undefined) {
    const untilMs = mark.untilMs
    const wakeAtMs = mark.wakeAtMs
    const callEnd = (await $.clock.now()) + WAIT_CALL_S * 1000
    for (let polls = 1; ; polls++) {
      const cut = continueCut(a, signal, false, mark)
      if (cut !== undefined) return cutOff(cut)
      // Native's Workflow ends its wait when it reads the setting off.
      if (await isWaitSettingOff($)) return end('wait', true, { untilMs: String(untilMs), why: 'setting off' })
      const now = await $.clock.now()
      if (a.servingCallId !== undefined) a.waitLine = [a.servingCallId, waitLine(untilMs, now, localOffset(untilMs))]
      const wait = Math.max(1, Math.min(POLL_WAIT_S, Math.ceil((Math.min(wakeAtMs, callEnd) - now) / 1000)))
      // The refused turn's end is set aside while the poll folds: a page of the parked agent then
      // settles no final from it (`absorb`), and a final this poll gives is its own.
      const refused = t.turnEnded
      t.turnEnded = undefined
      let read: Awaited<ReturnType<typeof pollOnce>> = 'done'
      try {
        read = await pollOnce($, a, link, options, model, signal, wait)
      } finally {
        t.turnEnded ??= refused
      }
      // The agent's end, read here, is settled by the next carrier call's evicting poll, as for any
      // turn; a failed poll's final is the final.
      if (a.final !== undefined || a.needsEvictingPoll || a.isEnded) {
        a.continuing = undefined
        a.parkedAtRest = undefined
        return log('ended')
      }
      // A failed poll's restart wait runs first at the next carrier call; the mark stays.
      if (a.restart !== undefined) return
      const after = continueCut(a, signal, false, mark)
      if (after !== undefined) return cutOff(after)
      // Dogfood E4, fix round 2: a turn the broker opened meanwhile (an `account/moved`) is left
      // unread, and the continue is posted at once: its answer names the turn to follow.
      if (read === 'cut') break
      const at = await $.clock.now()
      if (at >= wakeAtMs) break
      // F1: a new line does not end a long call of a fork, and a page that brought one is no reason to stop.
      const isOver = isLongFork(a) ? read === 'done' : polls >= WAIT_CALL_POLLS || t.lines.length > 0
      if (at < callEnd && !isOver && a.approvals.length === 0) continue
      // F1 (design 8.7): a call that returns early costs a fork a step it had counted on, so its sum is made again.
      if (at < callEnd && isForkServed(a) && isForkShort(a, untilMs, at)) return end('wait', true, { untilMs: String(untilMs), why: 'steps' })
      return
    }
    // The wait is over: the same continue is posted again, as at a first post.
    mark.untilMs = undefined
    mark.wakeAtMs = undefined
  }
  let at = link
  let isFirst = true
  let downs = 0
  let tries = 0
  let isClaimed = false
  // A5a Task 7 (D11, S19; fix round 1, T7-1, T7-2): the Auto rules are read once for this continue,
  // before the checks that decide whether to post: every post of it, a repeat after a dropped
  // connection included, sends the same body, and no read stands between an answer and what
  // follows it. A layer that cannot be read, or rules that cannot be given, post nothing: the
  // owner's text is the final, set before `end` so `refusedFinal` keeps it, and only before the
  // first post, after the cut's check.
  // Fix round 3 (T7-1): check, read, check. A call already cut ends before the read, as before
  // Task 7. A cut the check after the read finds (an abort or the turn's end meanwhile) is logged,
  // and nothing else is written: this call no longer owns the turn, and the turn's end has already
  // dealt with the final and the mark.
  const early = continueCut(a, signal, true, mark)
  if (early === 'capped' || early === 'no settings') return end('notSent', true, { why: early })
  if (early !== undefined) return cutOff(early)
  // A5a Task 8 (D5, S6): the mode this continue starts in, from one reading asked here, beside the
  // rules' read and before the check after it: a read that awaits stands before the decisions.
  // Fix round 2 (rule 4; T8-16): its settings are built whole, as at a spawn and at a held
  // message's turn (`startTurnSettings`), the sandbox included, none copied from the refused turn.
  // Fix pass B (WB-3; D11): a definite `skipped` answer reads them again for the next post, which may
  // boot another worker (`isRead`: a read made since the last post).
  // A Codex agent's reading stands in the same place, and is made once: a new one comes only after a wait.
  let read = a.engine === 'claude' ? await startTurnSettings($, a) : undefined
  const reading = a.engine === 'claude' ? undefined : await continueReading($, a, mark)
  let isRead = true
  for (;;) {
    const cut = continueCut(a, signal, isFirst, mark)
    // Fix round 4 (T7-1): the check after the read has one exit, and it writes nothing. `capped` and
    // `no settings` are handled before the read and cannot first arise during it. Fix round 2
    // (WB-12): so does the check after every fresh read (`isRead`: the first, and a skip's): a turn
    // cut during that read no longer owns the agent, and the turn's end has dealt with the final,
    // the mark and the held lines, which may already be a new message's turn's.
    if (cut !== undefined && isRead) return log('cut', { why: cut })
    if (cut !== undefined) return cutOff(cut)
    if (read !== undefined && !('settings' in read)) {
      // The owner's text for the rules, or `claudeRefusal`'s (text 3, the sandbox's), is the final.
      const text = read.stop ?? read.refusal
      if (text !== undefined) a.final = { text, usage: mapUsage(addUsage(a.switchedUsage, refusal.usage), model) }
      // Fix round 3 (T7-2): a failed read never says "parked". It ends as an unknown outcome does
      // (a repeat that also fails): `brokerParked` is not set, so the turn's end posts the park. A
      // worker already parked answers that park with its parked state, and nothing runs. A layer
      // outside the rules' three that cannot be read (fix round 1, T8-5), the policy or a denyWrite
      // entry end the same way, with the refused text.
      return end('failed', false, { why: read.why })
    }
    if (reading !== undefined && 'why' in reading) return end('failed', false, { why: reading.why })
    if (isRead && read !== undefined) {
      // A5a Task 8 (S6): the chosen mode's settings are the turn's from now on, so every post of
      // this continue, and any later one, sends it. The rules travel with this continue only.
      // Fix pass B (WB-3): a read after a skip replaces them; a repeat after an unsure delivery
      // reads nothing and sends the same request.
      a.turnSettings = withAutoRules(read.settings, undefined)
      a.turnParentMode = read.parentMode
    }
    isFirst = false
    isRead = false
    const settings = reading?.settings ?? a.turnSettings!
    // Fix round 1 (T8-2): the mode is decided at each post, a repeat after a dropped connection included.
    // A5a Task 9: a mode refusal's continue names `auto` itself: the carrier can read the turn's end
    // before the mode request's answer moved the record.
    const permissionMode = refusal.mode === true ? 'auto' : postedMode(a, settings.mode, read?.period)
    const body: ContinueAgent = {
      turnId: refusal.turnId,
      permissionMode,
      claudeSandbox: settings.sandbox,
      ...(read === undefined ? {} : autoRulesOf(read.settings)),
      // The broker runs the refused turn's whole mode when the rules or the key are missing, so an empty list is sent too.
      ...(reading === undefined ? {} : { denyRules: settings.denyRules, askCommands: settings.ask?.ask ?? true, readingKey: reading.key }),
    }
    // A post may move the agent: it is no longer parked at rest.
    a.parkedAtRest = undefined
    posts++
    // Fix round 2 (rule 1): every post for this refused turn is one request that can change the
    // worker's mode, and its answer moves the record through the one function, at once.
    modePosted(a, ask, permissionMode)
    const sent = call<AgentContinued>($, at, 'POST', `/agents/${a.brokerId}/continue`, body, a.from)
    const r = await untilAborted(sent, signal)
    if (r === ABORTED) {
      // Its reply is not followed: it is in flight until it arrives, and confirms nothing.
      void sent.then(() => modeAnswer(a, ask, undefined), () => modeAnswer(a, ask, undefined))
      return cutOff('aborted')
    }
    // Task 9 fix round 2 (T9-4): only `resumed` is a mode refusal's restart. Its `moved` answer
    // confirms nothing: the record keeps its mode and stays unverified, as for an overlapped request.
    const isModeMoved = refusal.mode === true && r.kind === 'ok' && r.body.outcome === 'moved'
    modeAnswer(a, ask, isModeMoved ? undefined : continueVerdict(a, r, permissionMode))
    if (mayHaveRun(r)) workerSent(a)
    await logCall($, a, 'ContinueAgent', r, { turnId: refusal.turnId, answer: r.kind === 'ok' ? r.body.outcome : null })
    const after = continueCut(a, signal, false, mark)
    if (after !== undefined) return cutOff(after)
    if (r.kind === 'ok') {
      const wrong = mismatch(SHAPES.AgentContinued, r.body)
      if (wrong !== undefined) return end('failed', false, { why: `the broker's continue reply is outside the contract (${wrong})` })
      // Fix round 2 (rule 1; T8-10): a reply for another agent is no answer to this continue.
      if (r.body.agentId !== a.brokerId) return end('failed', false, { why: "the broker's continue reply names another agent" })
      const outcome = r.body.outcome
      if (outcome === 'moved' || outcome === 'resumed') {
        const turnId = r.body.turnId
        if (typeof turnId !== 'string') return end('failed', false, { why: `the broker's ${outcome} answer names no turn` })
        a.continues = (a.continues ?? 0) + 1
        // A4 (feature fix round 2, F5): the continue's worker is a new one. Its mode moved the
        // record when the reply arrived (`continueVerdict`).
        workerStarted(a)
        a.switchedUsage = addUsage(a.switchedUsage, refusal.usage) ?? undefined
        a.final = undefined
        t.held = undefined
        // The Codex pool, part D: a moved Codex agent's new turn runs on the fork's thread.
        beginTurn(t, turnId, outcome === 'moved' && a.engine !== 'claude')
        if (a.engine !== 'claude') t.lines.push(...takeContinued($, a, mark, r.body))
        a.continuing = undefined
        a.parkedAtRest = undefined
        // A5a Task 9: the agent was restarted in Auto (its record moved on the reply, `continueVerdict`).
        // Fix round 1 (T9-4): only a `resumed` answer is the restart; a `moved` arm notes nothing new.
        if (refusal.mode === true && outcome === 'resumed') await noteRow($, a, MODE_RESTART_LINE)
        await log(outcome, { newTurnId: turnId })
        return
      }
      if (outcome === 'skipped') {
        // The skip parks the agent on its old folder: its `agent/parked` is due.
        t.parksDue = (t.parksDue ?? 0) + 1
        skips++
        if (skips >= MAX_SKIPS) return end('skipCap', true)
        tries = 0
        // Fix pass B (WB-3; D11, S19): the next post may boot another worker, so its settings are
        // read again here, before the loop's checks. A read that fails is refused as at the first.
        if (a.engine === 'claude') {
          read = await startTurnSettings($, a)
          isRead = true
        }
        continue
      }
      if (outcome === 'wait') {
        // A wait as native's (Task 7): taken only under native's conditions, else the turn ends.
        const raw = r.body.untilMs ?? null
        const n = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : Number.NaN
        const u = Number.isSafeInteger(n) ? n : undefined
        const now = await $.clock.now()
        const why = waitRefusal(a, u, now, await isInteractiveSession($), await isWaitSettingOff($))
        if (why !== undefined || u === undefined) return end('wait', true, { untilMs: raw, why: why ?? 'no time' })
        return takeWait(u, now, raw)
      }
      if (outcome === 'none') return end('none', true)
      return end('failed', false, { why: `the broker answered an unknown outcome (${oneLine(outcome, 40)})` })
    }
    // The busy retries end only here, at `STOP_POLLS`, or early by one of these, each of which ends
    // the turn with the refused text:
    // - a cut (`continueCut`, read before and after each post): a superseded instance (a mod reload;
    //   no text), the carrier call's signal aborted, the session's end, a kill or a stop of the agent,
    //   or the turn's end cutting the mark;
    // - the signal aborted during a post (`untilAborted`) or during the sleep between two posts;
    // - a dropped connection whose `cut` is set, a second dropped connection, or a re-ensure that
    //   finds no broker (the `down` arm below);
    // - a 401 (`unauthorized`);
    // - a `detached` answer whose claim fails;
    // - any other HTTP answer (the last line of the loop), such as the broker's ended answer once an
    //   ender was recorded (`unbook`: a 409 `agent-ended` or a 503 `broker-stopping`), which it logs
    //   no line for;
    // - an ok answer outside the contract, or with an unknown outcome, or a `moved` or `resumed`
    //   naming no turn;
    // - an ok answer that ends the chain: `none`, an untaken `wait`, or the `MAX_SKIPS`th `skipped`.
    if (r.kind === 'http' && r.status === 409 && (r.code === 'agent-parking' || r.code === 'turn-active' || r.code === 'folder-busy')) {
      if (tries >= STOP_POLLS) {
        // Dogfood D24: a folder still held after the retries is waited for as every folder out is
        // (Task 7), under native's same conditions, until the hold's longest end. Else, as before.
        if (r.code === 'folder-busy') {
          const now = await $.clock.now()
          const u = now + HOLD_MS
          if (waitRefusal(a, u, now, await isInteractiveSession($), await isWaitSettingOff($)) === undefined) return takeWait(u, now)
        }
        return end('failed', r.code === 'agent-parking' || r.code === 'folder-busy', { why: describe(r) })
      }
      // Another agent's move holds the folder (Task 6): the agent stays `Parked`, with no park of its own to come (Task 7).
      if (r.code === 'folder-busy') a.parkedAtRest = true
      tries++
      retries++
      try {
        await $.clock.sleep(PARKING_RETRY_MS, { signal })
      } catch {
        return cutOff('aborted')
      }
      continue
    }
    if (r.kind === 'down') {
      if (r.cut === true) return cutOff('aborted')
      if (++downs > 1) return end('failed', false, { why: describe(r) })
      const again = currentLink() ?? (await reEnsure($, options.brokerPath))
      if (again === undefined) return end('failed', false, { why: `${describe(r)}; the broker is unavailable` })
      at = again
      // The repeat is a post of its own: its retries are counted afresh.
      tries = 0
      continue
    }
    if (r.kind === 'unauthorized') return end('failed', false, { why: describe(r) })
    // O3-1 (owner item 281): a detached Claude agent nobody claimed takes no continue. It is claimed
    // once, then the same continue is posted once more; a claim that fails ends the refusal as any
    // failed continue does, and leaves the mark, so the next message claims first.
    if (r.kind === 'http' && r.status === 409 && r.code === 'agent-detached' && a.engine === 'claude' && !isClaimed) {
      isClaimed = true
      if (!(await claimRestarted($, options, a))) {
        a.needsClaim = true
        return end('failed', false, { why: 'the agent is detached, and its claim failed' })
      }
      tries = 0
      continue
    }
    // A5c (T2, T3): the broker tells that the change of the agent's thread stopped, or that an earlier one is open.
    // S4: or that the agent's account is being signed in again.
    // No turn ran, so its text takes the place of the refused one. Once the posts are over nothing replaces that.
    const alone = r.kind === 'http' && r.status === 409 && r.code !== undefined ? FINAL_ALONE.get(r.code)?.(wordsOf(a), 'continue') : undefined
    if (alone !== undefined) {
      a.final = { text: alone, usage: mapUsage(addUsage(a.switchedUsage, refusal.usage), model), isAlone: true }
      // This final names no model, and no later one names the refused turn's.
      a.ranOnTurn = refusal.turnId
    }
    return end('failed', isParkedAnswer(t, r), { why: describe(r) })
  }
}

/**
 * One carrier call: polls of the agent's events, the evicting poll, or a restart wait.
 *
 * The polls are batched (Task 5f.4, report F5b; row 119: each carrier call is a row in the agent
 * view). One call keeps polling across pages that bring nothing for a step, each poll asking only
 * what is left of POLL_WAIT_S, and returns at once when a page brings a transcript line, the final,
 * an approval, the agent's end (its evicting poll is the next call's), or a timed-out page (the
 * broker held it for all that was left); and on a restart, a re-ensure, a reply outside the
 * contract or an abort. So a steer's line, an approval and an abort come back within the inner
 * poll that reads them, as before.
 *
 * F1 (design 8.7): from `FORK_LONG_STEP` on a served fork's call lasts up to `WAIT_CALL_S`, in polls of
 * the same length. A line, or a timed-out page, does not end it.
 */
async function carry($: EngineInterface, a: RosterAgent, options: Options, model: string, signal: AbortSignal): Promise<void> {
  if (a.final !== undefined) return
  // A5a Task 8 (D5; S4): the mode query beside this wait, from its start to its end, on every path out.
  const stopFollowing = followDuring($, a)
  try {
    return await carryWait($, a, options, model, signal)
  } finally {
    stopFollowing()
  }
}

/** `carry`'s body: one carrier call's wait (see `carry`). */
async function carryWait($: EngineInterface, a: RosterAgent, options: Options, model: string, signal: AbortSignal): Promise<void> {
  if (a.restart !== undefined) return restartWait($, a, options, signal, a.restart.deadline)
  const link = currentLink() ?? (await reEnsure($, options.brokerPath))
  if (link === undefined) {
    a.final = { text: `${wordsOf(a).failed} the broker is unavailable (leftovers unknown).`, usage: null, end: 'unknown' }
    return
  }
  // Fix round 2 (SF-7): a turn start refused `claude-park-unclean` ends here, after the park's fold.
  const unclean = a.uncleanPark
  if (unclean !== undefined) {
    a.uncleanPark = undefined
    return uncleanParkEnd($, a, link, options, model, signal, unclean.parked)
  }
  // "The wake as native": a message's turn waiting for a self turn's end.
  if (a.selfWait !== undefined) return isLongFork(a) ? longSelfWait($, a, link, signal) : selfTurnWait($, a, link, signal)
  // A pooled agent waiting for a reset (claude-pool step 2, Task 7): this call is a wait step.
  const waiting = a.continuing
  if (waiting?.wakeAtMs !== undefined) {
    return continueAfterLimit($, a, link, options, model, signal, { turnId: waiting.refusal.turnId, text: waiting.refusal.text, usage: (waiting.refusal.usage ?? null) as Refusal['usage'], ...modeOf(waiting.refusal) }, waiting)
  }
  const t = a.transcript
  const isLong = isLongFork(a)
  const deadline = (await $.clock.now()) + (isLong ? WAIT_CALL_S : POLL_WAIT_S) * 1000
  for (let wait: number = POLL_WAIT_S, isFirst = true; ; isFirst = false) {
    // The first poll's own `ensure` (Install, C2) may have moved the link: later polls take it.
    const outcome = await pollOnce($, a, isFirst ? link : (currentLink() ?? link), options, model, signal, wait, isFirst)
    // A5a Task 9 (T9-1): a page that brought the agent's end with the followed turn's park for the
    // mode: no continue follows (`refusalOf`), and the view gets T9's fourth line, which the final holds.
    if (a.final?.end === 'ended' && isModeEnded(t)) await noteRow($, a, MODE_STOPPED_LINE)
    // A turn its account refused at a usage limit goes on, in this carrier call (claude-pool step 2, Task 4).
    // A woken turn posts no continue and no wait ("The wake as native").
    const refusal = a.wokenTurn === undefined ? refusalOf(a) : undefined
    if (refusal !== undefined) return continueAfterLimit($, a, link, options, model, signal, refusal)
    if (outcome !== 'again' && !(isLong && outcome === 'quiet')) return
    if (signal.aborted) return
    if ((t.lines.length > 0 && !isLong) || a.approvals.length > 0 || a.final !== undefined || a.needsEvictingPoll || a.restart !== undefined) return
    wait = Math.min(POLL_WAIT_S, Math.floor((deadline - (await $.clock.now())) / 1000))
    if (wait < 1) return
  }
}

/** A long carrier call of a fork whose message waits for its worker's own turn (`selfTurnWait`): polls of that wait, up to `WAIT_CALL_S`. */
async function longSelfWait($: EngineInterface, a: RosterAgent, link: BrokerLink, signal: AbortSignal): Promise<void> {
  const held = a.selfWait
  let now = await $.clock.now()
  const deadline = now + WAIT_CALL_S * 1000
  while (held !== undefined) {
    const from = { at: now, cursor: held.cursor }
    await selfTurnWait($, a, link, signal, Math.min(POLL_WAIT_S, Math.floor((deadline - now) / 1000)))
    if (signal.aborted || a.selfWait !== held) return
    now = await $.clock.now()
    // A round that neither waited nor read anything is not asked again at once.
    if (deadline - now < 1000 || (now - from.at < 1000 && held.cursor === from.cursor)) return
  }
}

/**
 * One poll of the agent's events, waiting at most `wait` seconds. `again`: a page with events was
 * folded in, so the carrier may poll again if it brought nothing for a step; `cut` (dogfood E4, fix
 * round 2): the fold stopped before a turn the owed continue has not named (`foldedCount`), whose
 * events the next poll reads; `quiet`: the broker held the poll for all of `wait`; `done`: anything
 * else (an abort, the evicting poll, an empty page, a reply outside the contract, a failed poll).
 */
async function pollOnce(
  $: EngineInterface,
  a: RosterAgent,
  link: BrokerLink,
  options: Options,
  model: string,
  signal: AbortSignal,
  wait: number,
  isFirst = false,
): Promise<'again' | 'quiet' | 'done' | 'cut'> {
  // A Claude agent marked for a claim (Install, C2; `ensure.ts` `ensure`): a broker was started under
  // its running turn, and that broker keeps it detached. The turn ends now, as T5a's restart end does;
  // the next message claims it and resumes it.
  if (a.engine === 'claude' && a.needsClaim === true) {
    a.final = { text: restartDetached(wordsOf(a)), usage: null }
    return 'done'
  }
  const t = a.transcript
  const after = t.cursor
  // The engine turn this poll serves (claude-pool step 4, T2): one that ended during an await below asks no redraw.
  const view = viewTurn(a)
  // An abort (the person's, the budget's, a hook above) ends the wait and discards what the poll
  // reads; the carrier never interrupts the Codex turn itself (Task 3).
  let isAborted = false
  const ask = async (at: BrokerLink): Promise<Reply<AgentEventsPage>> => {
    link = at
    const got = await untilAborted(callAgent<AgentEventsPage>($, at, 'GET', `/agents/${a.brokerId}/events?after=${after}&wait=${wait}`, undefined, a.from), signal)
    if (got !== ABORTED) return got
    isAborted = true
    return { kind: 'down', message: 'aborted', cut: true }
  }
  // A carrier call's first poll that no broker ran (a broker that ended idle; Install, C2) is sent
  // once more after one `ensure`. A Claude agent whose `ensure` started a new broker is not polled
  // there: the new broker keeps it detached (T5a, below).
  let ensured: Retried<AgentEventsPage>['ensured']
  let r: Reply<AgentEventsPage>
  if (isFirst) {
    const told = await retryUnreachedTold($, options.brokerPath, link, ask, async (fresh) => !signal.aborted && !(a.engine === 'claude' && fresh.isStarted === true))
    r = told.reply
    ensured = told.ensured
  } else r = await ask(link)
  if (isAborted) return 'done'

  if (a.needsEvictingPoll) {
    // The poll that shows `agent/ended` was read: the broker answers it 404 once the end is
    // committed and evicts the agent, or an empty page while the commit is pending. Both are
    // the normal end (Task B, #13.2).
    a.needsEvictingPoll = false
    settle(a, model)
    // A3a (the review of the whole branch, WB-1): the page this poll received, folded or not, has
    // its marks noted before the return.
    if (r.kind === 'ok' && mismatch(SHAPES.AgentEventsPage, r.body) === undefined) await noteSystemMarks($, a, r.body.events)
    return 'done'
  }
  if (r.kind === 'ok') {
    const wrong = mismatch(SHAPES.AgentEventsPage, r.body)
    if (wrong !== undefined) {
      a.final = { text: `${wordsOf(a).failed} the broker's events reply is outside the contract (${wrong}).`, usage: null, ...turnRun(t) }
      return 'done'
    }
    // Dogfood E4, fix round 2: the part of the page this poll folds (`foldedCount`); every reader
    // below sees only it, and the rest is read again by the next poll.
    const mayContinue = a.wokenTurn === undefined
    const all = r.body.events
    const folded = foldedCount(t, all, mayContinue)
    const body: AgentEventsPage = folded === all.length ? r.body : { ...r.body, events: all.slice(0, folded), cursor: folded === 0 ? String(after) : all[folded - 1]!.seq }
    // "The wake as native": where this turn's own `turn/ended` is, for a keep's watcher.
    const own = t.turnId
    const end = [...body.events].reverse().find((x) => (x.data as { type?: unknown }).type === 'turn/ended' && (x.data as { turnId?: unknown }).turnId === own)
    if (end !== undefined && own !== undefined) a.endSeq = { turnId: own, seq: Number(end.seq) }
    await readWakes($, a, body.events)
    noteRequests(a, body.events)
    // A4: the facts on the record, every turn's (`noteRequests` keeps its own filter); a gap after
    // `after` leaves the count unknown (feature fix round 1, I1).
    noteFacts(a, body.events, after)
    // Step 4, T6, F2-c: a Codex agent's too.
    t.nativeRows = await onlyTerminal($)
    // A Codex agent's rows are taken before the fold, which keeps the sentence of each item no row took (review F5).
    const codexNoted = a.engine === 'claude' ? undefined : noteTools(a, body.events, a.servingCallId, own, await viewNow($, a))
    t.taken = codexNoted?.taken
    absorb(a, after, body, model, mayContinue)
    // A5a Task 10 (fix round 1, T10-2): the blocks this page told, taken in the fold's step for the
    // call that serves now: a fixed line on its row (`noteBlocksOf` pushes before its first await).
    void noteBlocksOf($, a)
    t.taken = undefined
    if (a.engine !== 'claude') readQueued(a, body.events, own)
    // Claude-pool step 4, T2, F2a: the tools this call read, drawn on its row (`toolrows.ts`); a
    // redraw or a hold only while the engine turn this poll serves runs, read after the last await.
    const noted = codexNoted ?? noteTools(a, body.events, a.servingCallId, own, await viewNow($, a))
    if (!signal.aborted && viewTurn(a) === view) redrawTools($, a, noted, own)
    // A move or a skip its events told (claude-pool step 2, Task 5): drawn on this carrier's row and
    // toasted, never a line.
    await noteAccountsOf($, a)
    // A3a (the review of the whole branch, WB-1): the marks of the whole page, the part past the cut
    // too, before the cut: the broker's queue may drop that part before the next poll reads it. The
    // part folded was taken by `noteAccountsOf` above, and a mark is taken once (`noteSystemMarks`).
    await noteSystemMarks($, a, all)
    // The Codex state its events carried (M2c Task 3).
    await noteCodexOf($, a)
    // Inputs are answered at once; approvals wait for their `approve` step (Task 2).
    await answerRequests($, a, link)
    if (folded < all.length) return 'cut'
    return r.body.timedOut ? 'quiet' : all.length === 0 ? 'done' : 'again'
  }
  await pollFailed($, a, link, options, r, ensured)
  return 'done'
}

/**
 * Step 4, T6, B-c: a steer the followed turn's events show read (its `userMessage` of the root thread
 * and that Codex turn, by its text) leaves the row's queued count; the turn's end clears it.
 */
function readQueued(a: RosterAgent, events: readonly AgentEvent[], turnId: string | undefined): void {
  for (const x of events) {
    const d = x.data as { type?: unknown; threadId?: unknown; params?: { turnId?: unknown; threadId?: unknown; item?: { type?: unknown; content?: unknown } } }
    const it = d.params?.item
    if (d.type !== 'item/completed' || it?.type !== 'userMessage' || !Array.isArray(it.content)) continue
    if (turnId === undefined || d.params?.turnId !== turnId || !ownThread(d, d.params, a.transcript.rootThread)) continue
    const at = a.queued?.indexOf(it.content.map((c) => (c as { text?: unknown } | null)?.text).filter((x) => typeof x === 'string').join('')) ?? -1
    if (at >= 0) a.queued!.splice(at, 1)
  }
  if (a.transcript.turnEnded !== undefined || a.transcript.agentEnded !== undefined) a.queued = undefined
}

/** Whether the session's surfaces are exactly `terminal` (claude-pool step 4, T2, F2a's surface rule); false when they cannot be read. */
async function onlyTerminal($: EngineInterface): Promise<boolean> {
  try {
    const surfaces = await $.session.surfaces()
    return surfaces.length === 1 && surfaces[0] === 'terminal'
  } catch {
    return false
  }
}

/** A poll the broker did not answer with a page: a re-ensure, a restart wait, or the turn's end. */
async function pollFailed(
  $: EngineInterface,
  a: RosterAgent,
  link: BrokerLink,
  options: Options,
  r: Exclude<Reply<AgentEventsPage>, { kind: 'ok' }>,
  ensured?: Retried<AgentEventsPage>['ensured'],
): Promise<void> {
  const t = a.transcript
  // A 503 `broker-stopping` (Install, C2): the broker is ending and ran nothing for this poll, as a
  // refused connection. A poll whose own `ensure` already ran (`ensured`) runs no other.
  if (r.kind === 'down' || r.kind === 'unauthorized' || isUnreached(r)) {
    const again = ensured !== undefined ? ensured.fresh : await reEnsure($, options.brokerPath)
    if (again === undefined) {
      a.final = { text: `${wordsOf(a).failed} the broker is unavailable (leftovers unknown).`, usage: null, end: 'unknown', ...turnRun(t) }
      return
    }
    // A 401 is a broker that no longer knows this session: it restarted. A dropped connection may
    // be the same broker; the next read of the agent tells (review T1-9).
    const isRestart = r.kind === 'unauthorized'
    // Block 1, part B: a restarted broker keeps a Claude agent detached, so its turn ends now, with
    // no wait for an end, and the next message claims it and resumes it. Step 4, T5a: a dropped
    // connection whose re-ensure started a broker is a restart too, in the turn's poll and the wait's.
    // Install, C2: so is an agent another request's start marked (`ensure.ts` `ensure`) while this
    // poll was in flight, when the poll's own `ensure` then found that broker running.
    if ((isRestart || again.isStarted === true || a.needsClaim === true) && a.engine === 'claude') {
      // A 401 is a restart no start of this mod saw: the mark is set here. A start marked it already.
      if (isRestart) a.needsClaim = true
      a.final = { text: restartDetached(wordsOf(a)), usage: null }
      return
    }
    a.restart = { deadline: (await $.clock.now()) + RESTART_BOUND_MS, isAnnounced: isRestart }
    if (isRestart) t.lines.push(RESTARTED)
    return
  }
  if (r.status === 404 || r.status === 403) {
    const end = await endFromState($, options, a, link)
    if (end.isEnding) {
      a.restart = { deadline: (await $.clock.now()) + RESTART_BOUND_MS, isAnnounced: true }
      t.lines.push(RESTARTED)
      return
    }
    a.final = { text: end.text, usage: null, end: end.end, ...turnRun(t) }
    return
  }
  a.final = { text: `${wordsOf(a).failed} the events poll failed (${describe(r)}).`, usage: null, ...turnRun(t) }
}

/**
 * Dogfood D4, fix 1: a poll that failed while a Codex turn was started marks its final, which then names the model that ran.
 * Fix 2: so does a page outside the contract, and a poll answered 404 or 403 whatever the state lookup then says.
 */
function turnRun(t: { turnId?: string }): { isTurnRun?: true } {
  return t.turnId === undefined ? {} : { isTurnRun: true }
}

// ---------------------------------------------------------------------------------------------
// D1 (design 5.3): core swap's in-use checks, and no path to native on an unknown case.

/** What a refusal adds when a shape check turned core swap off for the process. */
export const CORE_SWAP_OFF_TAIL = 'Subagent Roster turned core swap off in this Claude Code process; the agents it already runs go on.'

/**
 * `core-swap-step`'s check (`stepShape`): why a step is not in the shape the mod reads, or
 * undefined. Read only for a step that carries an agent id: a non-empty string `agentId`, a string
 * `turnId` and a whole `index` from 0.
 */
export function stepShapeProblem(e: { readonly agentId?: unknown; readonly turnId?: unknown; readonly index?: unknown }): string | undefined {
  if (typeof e.agentId !== 'string' || e.agentId === '') return 'its agent id is not a non-empty string'
  if (typeof e.turnId !== 'string') return 'its turn id is not a string'
  if (typeof e.index !== 'number' || !Number.isSafeInteger(e.index) || e.index < 0) return 'its index is not a whole number from 0'
  return undefined
}

/**
 * `agent-tool-fields`' check (`agentToolFields`) on an `agent.spawn`: the field the mod needs and
 * finds missing or mistyped, in words, or undefined. `routing`: only the fields every call is
 * routed by (the type, and a resume's agent id); otherwise also those a Roster call is bound by
 * (the tool call id, a string, empty for an auto-resume; a new spawn's prompt; the description and
 * the name when present). Every other
 * field passes untouched.
 */
export function spawnFieldProblem(e: unknown, part: 'routing' | 'binding'): string | undefined {
  const x = (typeof e === 'object' && e !== null ? e : {}) as Record<string, unknown>
  const isText = (v: unknown): boolean => typeof v === 'string' && v !== ''
  if (part === 'routing') {
    if (!isText(x.subagentType)) return 'its agent type'
    if (x.resume !== undefined && (typeof x.resume !== 'object' || x.resume === null || !isText((x.resume as { agentId?: unknown }).agentId))) return 'the id of the agent it resumes'
    return undefined
  }
  // An auto-resume's is empty (`""`): a string is what the mod binds by.
  if (typeof x.tool_use_id !== 'string') return 'its tool call id'
  if (x.resume === undefined && typeof x.prompt !== 'string') return 'its prompt'
  if (x.description !== undefined && typeof x.description !== 'string') return 'its description'
  if (x.name !== undefined && typeof x.name !== 'string') return 'its name'
  return undefined
}

/** The refusal of an Agent call a field check failed (D1, design 5.3). */
export function fieldRefusal(what: string): string {
  return `Subagent Roster: Claude Code sent this Agent call with ${what} missing or of a type Subagent Roster does not read, so no agent was started. ${CORE_SWAP_OFF_TAIL}`
}

/**
 * The refusal of a call the spawn hook would hand to native while the routing choice was not read
 * (D1, design 5.3; issue #134): before the start set the gate, the startup words; otherwise the
 * unread choice, with the kind.
 */
export function routingUnreadRefusal(kind: string): string {
  const what = `the ${kindName(kind)} agent`
  if (!isGateKnown()) return `Subagent Roster has not finished starting in this process, so ${what} cannot start.`
  return ROUTING_UNREAD(kind)
}

/** The words of a call refused because the routing choice was not read, once the gate is known and on (D1, #134). */
export function ROUTING_UNREAD(kind: string): string {
  return `Subagent Roster could not read your routing choice (native or your Claude account pool), so the ${kindName(kind)} agent was not started. While the choice is not known, no agent runs on this session's own account in its place. Try again; if it persists, restart Claude Code.`
}

/** The refusal of a resume whose owner cannot be resolved: the agent list could not be read (D1, design 5.3). */
export const FOREIGN_UNRESOLVED =
  "Subagent Roster: Claude Code's agent list could not be read, so this process cannot tell whether the agent being resumed is a Roster agent, and the resume was refused. Try again."

/** The start of each refusal for a pooled mark that could not be read (A6, WB-1, T6-4): each place ends it. */
const MARK_UNREAD = 'Subagent Roster could not check whether this agent ran on a pooled account, so'
/** The words of a step, a tool call and a resume of an agent whose pooled mark could not be read (A6). */
export const STEP_MARK_UNREAD = `${CLAUDE_WORDS.failed} ${MARK_UNREAD} this step was not run. Send the agent a message to try again.`
export const TOOL_MARK_UNREAD = `${MARK_UNREAD} this call is denied. Try the call again.`
export const RESUME_MARK_UNREAD = `${MARK_UNREAD} it was not resumed. Send the message again.`
/** The refusal of a resume under "Pool" of an agent that no new native spawn of this process answered with (A6, P-15). */
export const RESUME_NOT_SEEN = 'Subagent Roster has not seen this agent start since it was last loaded, so it does not know whose agent it is, and it was not resumed. Start a new agent.'
/** The words of a step of an agent that the list names as native and whose pooled mark is set (A6, WB-1). */
export const STEP_MARKED = `${CLAUDE_WORDS.failed} Subagent Roster has a mark that this agent belongs to a pooled account. This step would run on this session's own account, so it was not run. Send the agent a message, and Subagent Roster tries to go on with it.`

/** The words of a step of an agent that the list names as native and whose row the broker answered with (A6b). */
export const STEP_POOLED = `${CLAUDE_WORDS.failed} Subagent Roster's broker answered that this agent belongs to a pooled account. This step would run on this session's own account, so it was not run. Send the agent a message, and Subagent Roster tries to go on with it.`

/** The words of a step 0 the mod refused before any binding (D1, design 5.3). */
export const STEP0_UNLISTED = `${CLAUDE_WORDS.failed} Claude Code's agent list has no entry for this agent, so Subagent Roster cannot tell whether it is a Roster agent, and its first step was not handed on.`
export const STEP0_LIST_UNREAD = `${CLAUDE_WORDS.failed} Claude Code's agent list could not be read, so Subagent Roster cannot tell whether this is a Roster agent, and its first step was not handed on.`
export const STEP0_TYPE_UNREAD = `${CLAUDE_WORDS.failed} Claude Code's agent list names this agent's type in a form Subagent Roster does not read, so its first step was not handed on. ${CORE_SWAP_OFF_TAIL}`
export const STEP0_NO_AGENT_ID = `${CLAUDE_WORDS.failed} Claude Code started this subagent's turn with an agent id and gave its first step none, so Subagent Roster cannot tell whose step it is, and it was not handed on. ${CORE_SWAP_OFF_TAIL}`
/** The words of a step in a shape the mod does not read (`stepShape`). */
export function stepShapeRefusal(problem: string): string {
  return `${CLAUDE_WORDS.failed} Claude Code sent this agent's step in a shape Subagent Roster does not read (${problem}), so it was not handed on. ${CORE_SWAP_OFF_TAIL}`
}

/** A refused step's key: its agent id (none: '') and turn id. */
function refusedKey(e: { readonly agentId?: unknown; readonly turnId?: unknown }): string {
  return `${String(e.agentId ?? '')}\u0000${String(e.turnId)}`
}

/**
 * A failed shape check: core swap off for the process, the check's result kept for `/roster
 * doctor`. The first failure tells the person once, with the reason (decision 0003 §3; D1 fix
 * round 1, D2-10). Never throws.
 */
async function failShape($: EngineInterface, check: CoreSwapCheck, why: string): Promise<void> {
  noteCoreSwapCheck(check, 'failed', why)
  const isFirst = failCoreSwap(`${check}: ${why}`)
  // The safety fix (S-3): a spawn waiting on an exposure reads core swap off now.
  exposureMoved()
  if (isFirst) await announceCoreSwapFailed($, check, why)
}

/**
 * Ends a step the mod refused before any binding (D1, design 5.3): the text and an end_turn stop,
 * never `next(e)`. `fail`, when given, is the shape check that failed. A later step of the same turn
 * is refused with the same text (`refusedSteps`).
 */
async function* refuseStep($: EngineInterface, e: TurnStepInput, text: string, why: string, fail?: CoreSwapCheck): Step {
  // D1 fix round 2: the mark is written before the first await, so a re-entry or the `.catch` of an
  // overrun finds it (`rosterCatch`).
  refusedSteps.set(refusedKey(e), text)
  if (fail !== undefined) await failShape($, fail, why)
  await writeLine($, eventLog, { t: 'stepRefused', agentId: typeof e.agentId === 'string' ? e.agentId : null, step: typeof e.index === 'number' ? e.index : null, why }).catch(() => undefined)
  return yield* replayStep(refusalAnswer(e, text))
}

/** A refused step's whole answer: the text and an end_turn stop. */
function refusalAnswer(e: TurnStepInput, text: string): ForkAnswer {
  return {
    chunks: [{ kind: 'text', index: 0, text }, { kind: 'stop', stopReason: 'end_turn', usage: null }],
    result: { turnId: e.turnId, index: e.index, answer: text, toolUses: [], stopReason: 'end_turn', usage: null },
  }
}

/** Gives a whole answer (F1): a repeat's, or the first arrival's own. Nothing is awaited in it. */
async function* replayStep(answer: ForkAnswer): Step {
  yield* answer.chunks
  return answer.result
}

/**
 * Gives the first arrival's answer of a fork's step (F1, design 8.4), once everything else of the step is done.
 * One act: whose step it is, the answer kept and the repeats woken, the leaves of its carrier call when this
 * answer is the step's and nothing ended the turn meanwhile (`ends`), and the first part. From that part on
 * nothing is awaited and nothing is called: a throw there would let Claude Code ask its own model for the rest.
 */
async function* giveForkAnswer(e: TurnStepInput, a: RosterAgent, slot: StepSlot, built: ForkAnswer, ends: number): Step {
  const now = whoseNow(a.agentId, {}, e.index === 0)
  const answer = now.kind === 'agent' && now.agent === a ? built : refusalAnswer(e, forkFailureText(undefined))
  const kept = publishStep(a.agentId, slot, answer)
  if (kept === built && forkEnds(a) === ends && isLastStep(a.agentId, slot)) giveCarrier(a, kept)
  yield* kept.chunks
  return kept.result
}

/** Runs a step to its end and keeps the whole of it. */
async function wholeAnswer(step: Step): Promise<ForkAnswer> {
  const chunks: TurnStepChunk[] = []
  for (;;) {
    const part = await step.next()
    if (part.done === true) return { chunks, result: part.value }
    chunks.push(part.value)
  }
}

/**
 * Ends one arrival of a fork's step with `text` (F1; design 8.1, "A step that comes twice", and the step of a
 * start that is `ended`). It asks no model. Unlike `refuseStep` it keeps no refusal for the turn: the first
 * arrival, or a later raise of the step, may still be answered.
 */
async function* turnedAway($: EngineInterface, e: TurnStepInput, text: string, why: string): Step {
  await writeLine($, eventLog, { t: 'stepRefused', agentId: e.agentId ?? null, step: e.index, why }).catch(() => undefined)
  return yield* replayStep(refusalAnswer(e, text))
}

/**
 * "The failure text" of a fork's step (design 8.1, 8.3): the text that its record's start ended with (the one
 * that `rosterCatch` gave, when it answered first), or today's text for a step that could not be placed.
 */
function forkFailureText(a: RosterAgent | undefined): string {
  return (a?.fork?.decision === 'ended' ? (a.fork.caughtText ?? a.lastReport) : undefined) ?? STEP_UNOWNED
}

/** What `$.agent.list()` said of one agent: not read (it threw), not listed, or listed with a type. */
export type ListRead = { readonly isRead: false } | { readonly isRead: true; readonly isListed: false } | { readonly isRead: true; readonly isListed: true; readonly type: unknown }

/** Why `nativeVerdict` refused (D1 fix round 1); `marked` and `markUnread`: what the pooled mark said beside it; `pooled`: the broker answered with the agent's row (A6b); `notSeen`: under "Pool", an agent this process did not see start (A6), or one whose id is kept as refused (F1). */
export type NotNative = 'pooled' | 'marked' | 'markUnread' | 'notSeen' | 'roster' | 'routingUnread' | 'routingPool' | 'listUnread' | 'unlisted' | 'typeUnread' | 'typeUnknown' | 'ownerUnknown' | 'replyConflict'

/** `nativeVerdict`'s answer. */
export type NativeVerdict = { readonly isNative: true } | { readonly isNative: false; readonly why: NotNative }

/**
 * What a hand-on to native rests on (D1 fix round 1):
 * - `isMainLoop`: a step with no agent id on a turn no subagent started;
 * - `agentId`: the agent a resume or a step is for; none for a new spawn;
 * - `routing`: a spawn's own read of the routing choice, now; none for a step. `noBroker`: that read's
 *   one start showed that no broker runs (A6, R2);
 * - `line`: the line of A6's table that sorted a new spawn (`NativeLine`); only the spawn hook's
 *   `nativeRun` gives one. `resume`: the spawn hook's body asks for a resume, after its guards of a
 *   pooled agent;
 * - `listed`: what `$.agent.list()` said of `agentId`, when it was read.
 */
export type NativeEvidence = { readonly isMainLoop?: boolean; readonly agentId?: string; readonly routing?: 'native' | 'pool' | 'unread' | 'noBroker'; readonly line?: NativeLine | 'resume'; readonly listed?: ListRead }

/** The lines of A6's table by which a new spawn that names no Roster type runs natively (design D2), and R17, F1's: a fork of a session that keeps no transcript. */
export type NativeLine = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9' | 'R10' | 'R11' | 'R12' | 'R13' | 'R14' | 'R17'

/** The toast of each line. R1 has none: with no extra account listed there is no quota to miss. A fork's R14 has its own words (`nativeRun`). */
export const LINE_REASON: Readonly<Record<NativeLine, NativeReason | undefined>> = {
  R1: undefined,
  R2: 'noBroker',
  R3: 'poolCannotStart',
  R4: 'workflow',
  R5: 'fork',
  R6: 'teammate',
  R7: 'custom',
  R8: 'coreSwapOff',
  R9: 'settingsUnread',
  R10: 'policy',
  R11: 'mode',
  R12: 'sandboxUnchecked',
  R13: 'sandboxOn',
  R14: 'poolCannotStart',
  R17: 'forkNoTranscript',
}

/** The line of each class the pool does not take (A6, R4 to R7); a fork's is that of one that is not the main conversation's (F1). */
const CLASS_LINE: Readonly<Record<SpawnClass, NativeLine | undefined>> = { fork: 'R5', teammate: 'R6', workflow: 'R4', custom: 'R7', builtin: undefined }

/**
 * The line that a new spawn's read and its call alone give, before any check of the hook (A6, R1 to
 * R7, in the design's order); undefined for a spawn that they do not stop. A fork of the main
 * conversation goes on (F1): its transcript is asked for next.
 */
function lineOf(read: SpawnRead, take: { readonly class: SpawnClass }, e: AgentSpawnInput): NativeLine | undefined {
  if (read.kind === 'noBroker') return 'R2'
  if (read.kind !== 'pool') return undefined
  if (read.claude === 'none') return 'R1'
  if (read.claude === 'unusable') return 'R3'
  if (isMainFork(e)) return undefined
  return CLASS_LINE[take.class]
}

/** Whether `t` is an agent type this process knows to be native (`nativeTypes`); never a `subagent-roster:` type. */
export function isKnownNative(t: unknown): boolean {
  return typeof t === 'string' && t !== '' && !t.startsWith('subagent-roster:') && nativeTypes.has(t)
}

/** Notes a type as native (`nativeTypes`): an offered kind, or a spawn handed to native. Bounded. */
function noteNativeType(t: unknown): void {
  if (typeof t !== 'string' || t === '' || t.length > 128 || t.startsWith('subagent-roster:')) return
  nativeTypes.add(t)
  if (nativeTypes.size <= MAX_REMEMBERED) return
  for (const oldest of nativeTypes) {
    if (oldest === FORK_TYPE) continue
    nativeTypes.delete(oldest)
    return
  }
}

/**
 * Notes a native spawn's confirmed reply (D1 fix round 2, S1): the agent it names is native, and a
 * new spawn's reply also teaches its `type` (fix round 3, D2-18: a resume teaches no type). The spawn
 * hook calls it. Returns the reply as it came: the engine takes no deny once the spawn beneath has
 * answered. The whole-branch fix (WB-1, D2-20): a resume was authorized for
 * `resumed` alone, so a reply that names another agent marks nothing native; that agent is recorded
 * as a conflict (`replyConflicts`), and each of its steps is refused with the reason.
 * F1: a fork is native until its turn's end (`noteNativeFork`). One whose step was refused for want of this
 * reply stays refused: nothing is noted. `fork`: the spawn was a fork's, and the last turn of the resumed
 * agent that was over at the hand-on.
 */
export function nativeReplyOf<R extends { readonly agentId?: unknown }>(r: R, resumed: string | undefined, type: unknown, fork?: { readonly isFork: boolean; readonly before: string | undefined }): R {
  if (resumed !== undefined && typeof r.agentId === 'string' && r.agentId !== resumed) {
    if (!agents.has(r.agentId)) {
      replyConflicts.add(r.agentId)
      wakePlaceWaits()
    }
    return r
  }
  if (typeof r.agentId !== 'string' || agents.has(r.agentId)) return r
  const isFork = fork?.isFork === true || type === FORK_TYPE || isRepliedFork(r.agentId)
  // The reply of a new spawn that is no fork's shows that the id was no fork's either: it is refused no more.
  if (!isFork && resumed === undefined) refusedForkIds.delete(r.agentId)
  if (refusedForkIds.has(r.agentId)) return r
  if (isFork) noteNativeFork(r.agentId, fork?.before, notRoster)
  else notRoster.add(r.agentId)
  if (resumed === undefined) {
    spawnedNative.add(r.agentId)
    noteNativeType(type)
  }
  // Its step may wait for a fork's reply, since it may have been that fork's (F1, design 8.3).
  wakePlaceWaits()
  return r
}

/**
 * The one rule (D1, design 5.3; fix round 1): only a call or a step positively known to be native
 * runs natively. Every path from the mod's hooks to native goes through this function: the step
 * hook (through `whoseNow`), the step's `.catch` (`rosterCatch`) and the spawn hook's native
 * branches. The spawn hook's `.catch` asks nothing here: it hands no call on (`caughtRefusal`).
 * Positive knowledge is one of:
 * - the main loop's own step;
 * - for a spawn, a read of the routing choice made now that names native; a resume needs that and
 *   an owner known native;
 * - for a new spawn, such a read that names Pool, with a line of A6's table that the pool cannot take
 *   it by; or the certainty that no broker answers, with R2 (A6, "Mechanism" 4);
 * - for a resume, such a read that names Pool, with `line: 'resume'` and an agent that a new native
 *   spawn of this process answered with (`spawnedNative`): neither the list nor `notRoster` counts there,
 *   since a broker of another build answers that it knows no such agent for a pooled one too (P-15);
 * - an agent this process itself recorded as native (`notRoster`: a spawn it handed to native, or
 *   one the list named with a known native type), or one the list names now with a type the mod
 *   knows is native (`isKnownNative`). The caller reads the pooled mark beside the list: the list's
 *   word counts only for an agent whose mark is read and not set (A6, WB-1).
 * An agent this process records as a Roster agent is never native, nor one a resume's reply named
 * in place of the agent it resumed (`replyConflicts`, WB-1), nor, at a resume, one whose id is kept as
 * refused (`refusedForkIds`, F1). Anything else refuses: an
 * unread or Pool choice, a list that could not be read, an unlisted agent, a type that is not a
 * string, an unfamiliar type, no evidence at all.
 */
export function nativeVerdict(x: NativeEvidence): NativeVerdict {
  const no = (why: NotNative): NativeVerdict => ({ isNative: false, why })
  if (x.isMainLoop === true) return { isNative: true }
  if (x.routing === 'unread') return no('routingUnread')
  if (x.routing === 'pool') {
    if (x.agentId === undefined) return x.line !== undefined && x.line !== 'R2' && x.line !== 'resume' ? { isNative: true } : no('routingPool')
    // A6: the agent's own evidence below decides, for the hook's body alone.
    if (x.line !== 'resume') return no('routingPool')
  }
  if (x.routing === 'noBroker') return x.agentId === undefined && x.line === 'R2' ? { isNative: true } : no('routingUnread')
  if (x.routing === 'native' && x.agentId === undefined) return { isNative: true }
  if (x.agentId === undefined) return no('ownerUnknown')
  if (agents.has(x.agentId)) return no('roster')
  if (replyConflicts.has(x.agentId)) return no('replyConflict')
  if (x.routing === 'pool' && !spawnedNative.has(x.agentId)) return no('notSeen')
  // F1: a message to an agent whose first step was refused for want of its spawn's reply (design, limit 14).
  if (x.line === 'resume' && refusedForkIds.has(x.agentId)) return no('notSeen')
  if (notRoster.has(x.agentId)) return { isNative: true }
  // F1: a fork leaves `notRoster` at its turn's end. A message to one that this process saw start goes on as before.
  if (x.line === 'resume' && isRepliedFork(x.agentId) && spawnedNative.has(x.agentId)) return { isNative: true }
  const l = x.listed
  if (l === undefined) return no('ownerUnknown')
  if (!l.isRead) return no('listUnread')
  if (!l.isListed) return no('unlisted')
  if (typeof l.type !== 'string' || l.type === '') return no('typeUnread')
  if (isRosterType(l.type) || l.type.startsWith('subagent-roster:')) return no('roster')
  return isKnownNative(l.type) ? { isNative: true } : no('typeUnknown')
}

/**
 * Who a step belongs to (D1 fix round 2): an agent, the main loop, or a turn this instance never saw
 * start. The whole-branch fix: `conflict`, a step whose id is not the agent its turn's start named
 * (WB-2); `ambiguous`, a step with neither id while a subagent's turn is live (WB-3). Neither is
 * anyone's: each refuses.
 */
export type StepOwner = { readonly kind: 'agent'; readonly agentId: string } | { readonly kind: 'main' } | { readonly kind: 'unseen' } | { readonly kind: 'conflict' } | { readonly kind: 'ambiguous' }

/** Records a turn's owner at its `turn.start` (`turnOwners`): the agent it names, or the main loop. */
export function noteTurnOwner(turnId: unknown, agentId: unknown): void {
  if (typeof turnId !== 'string') return
  turnOwners.set(turnId, agentId === undefined ? MAIN_TURN : String(agentId))
}

/**
 * The safety fix (S-1): a step that names an agent, in a turn whose start named none, is the
 * stronger evidence. The turn's main-loop mark goes, and the turn is that agent's to its
 * `turn.complete`. So a later step of the turn with no agent id resolves to that agent
 * (`stepOwnerOf`), never to the main loop. The turn step hook and its `.catch` call it first, before
 * any await. A turn another agent's start named keeps its owner: that step is a `conflict`.
 */
export function noteStepOwner(e: { readonly agentId?: unknown; readonly turnId?: unknown }): void {
  if (typeof e.turnId !== 'string' || e.agentId === undefined) return
  if (turnOwners.get(e.turnId) !== MAIN_TURN) return
  turnOwners.set(e.turnId, String(e.agentId))
  stepOwnedTurns.add(e.turnId)
}

/** How long an off-pin spawn waits for an outstanding first exposure's verdict (S-3): `START_WAIT_MS`'s 5 s. */
const EXPOSURE_WAIT_MS = START_WAIT_MS

/**
 * The refusal of an off-pin spawn whose wait for an earlier agent's first step reached its bound
 * (S-3). Safety fix round 2 (S-9): one fact per sentence, and only what is true at the bound. Round 3
 * (S-9): it promises no end to a wait that may last the process's life (named limit 9). Round 4
 * (S-9): a step 0 may be seen and still be matched to no agent (R3), so it says "matched".
 */
export const EXPOSURE_BUSY =
  "Subagent Roster did not start this agent. An earlier agent's first step has not been matched to it yet. New routed agents wait until it is matched or that agent's turn ends. That may not happen before the session restarts. Use the pinned version of Claude Code to avoid this wait."

/** Unit tests only: forget the exposure slot and what it has seen. */
export function resetExposureForTests(): void {
  exposure = undefined
  exposureSeenAt.clear()
  exposureMoved()
}

/** Wakes every spawn that waits on the outstanding exposure (S-3). */
function exposureMoved(): void {
  const wake = wakeExposure
  exposureChanged = new Promise<void>((resolve) => (wakeExposure = resolve))
  wake()
}

/**
 * Whether the one first exposure is outstanding (S-3). Safety fix round 2: open while its agent is
 * not known (before the reply, and after a reply that named none), and while its known agent has had
 * no step 0 seen, nor an aborted turn with no step 0, since the claim. Only evidence closes it.
 */
function isExposureOpen(): boolean {
  const x = exposure
  if (x === undefined) return false
  if (x.agentId === undefined) return true
  return (exposureSeenAt.get(x.agentId) ?? 0) < x.since
}

/** Evidence that an agent's exposed step is over (S-3): its step 0 seen, or its turn aborted with no step 0. */
export function noteExposureSeen(...ids: unknown[]): void {
  for (const id of ids) if (typeof id === 'string') exposureSeenAt.set(id, ++exposureSeq)
  exposureMoved()
}

/** The step-0 form of `noteExposureSeen`: the step's agent id, and its turn's recorded owner. */
function noteStepSeen(e: { readonly agentId?: unknown; readonly turnId?: unknown }): void {
  noteExposureSeen(e.agentId, typeof e.turnId === 'string' ? turnOwners.get(e.turnId) : undefined)
}

/**
 * Claims the one first exposure for a hand-off to the engine (S-3). On the pin it claims nothing
 * (undefined). Off the pin, while another is outstanding, it waits for that one's evidence, at most
 * `EXPOSURE_WAIT_MS`, or until core swap turns off. Safety fix round 2 (S-9): core swap is read
 * before the slot: `off` when it is off, `busy` when the wait reached its bound or no bound could be
 * armed. The bound never frees the slot. The caller checks the answer and core swap again in the
 * same synchronous block as its hand-off (`handOffRefusal`).
 */
async function claimExposure($: Pick<EngineInterface, 'clock'>, agentId: string | undefined): Promise<Exposure | undefined | 'busy' | 'off'> {
  if (isPin(currentEngineVersion())) return undefined
  if (isCoreSwapOn() && isExposureOpen()) {
    let isPast = false
    let timer: { cancel(): void } | undefined
    try {
      timer = $.clock.after(EXPOSURE_WAIT_MS, () => {
        isPast = true
        exposureMoved()
      })
      while (!isPast && isCoreSwapOn() && isExposureOpen()) await exposureChanged
    } catch {
      return isCoreSwapOn() ? 'busy' : 'off'
    } finally {
      timer?.cancel()
    }
  }
  if (!isCoreSwapOn()) return 'off'
  if (isExposureOpen()) return 'busy'
  const mine: Exposure = { since: ++exposureSeq, ...(agentId === undefined ? {} : { agentId }) }
  exposure = mine
  return mine
}

/**
 * The final check before a hand-off (S-3; safety fix round 2). Synchronous: the caller calls it and
 * then, in the same block with nothing awaited between, does its sync setup and `next(e)`. `busy` or
 * `off` refuses; `off` also when core swap turned off after the claim, which then lets the claim go.
 */
function handOffRefusal(held: Exposure | undefined | 'busy' | 'off'): 'busy' | 'off' | undefined {
  // Safety fix round 3 (S-9): core swap off is read first, so a waiter that finds it newly off gets
  // its words, not the busy words.
  if (held === 'off' || !isCoreSwapOn()) {
    if (held !== 'off' && held !== 'busy') dropExposure(held)
    return 'off'
  }
  return held === 'busy' ? 'busy' : undefined
}

/** A reply that names the exposed agent (S-3): the slot waits for that agent's step 0. A reply that names none changes nothing. */
function settleExposure(mine: Exposure | undefined, agentId: unknown): void {
  if (mine === undefined || exposure !== mine) return
  if (typeof agentId === 'string' && mine.agentId === undefined) mine.agentId = agentId
  exposureMoved()
}

/**
 * Lets a claim go: one that reached no hand-off (S-3), so nothing was exposed; or a fork's, whose spawn
 * was denied, threw or named no agent (F1, limit F2-7). No later step can be tied to a fork's claim, so
 * it would be held for the life of the process.
 */
function dropExposure(mine: Exposure | undefined): void {
  if (mine === undefined || exposure !== mine) return
  exposure = undefined
  exposureMoved()
}

/** A step 0 bound an agent to its spawn before the reply (S-3): the spawn's exposure is that agent's. */
function bindExposure(spawn: PendingSpawn, agentId: string): void {
  if (exposure?.spawn === spawn && exposure.agentId === undefined) exposure.agentId = agentId
}

/** Forgets a turn's owner at its `turn.complete`. */
export function endTurnOwner(turnId: unknown): void {
  if (typeof turnId !== 'string') return
  turnOwners.delete(turnId)
  steppedTurns.delete(turnId)
  stepOwnedTurns.delete(turnId)
}

/**
 * The one resolver of a step's owner (D1 fix round 2, the root cause's S3). The step hook,
 * `rosterCatch` and `turn.complete` call it. It answers the step's own agent id; else the owner its
 * turn's `turn.start` recorded (`turnOwners`); else `unseen`. Only `main`, and `unseen`, are the
 * main loop's: `unseen` is a turn whose start this instance never saw (named limit: a reload
 * mid-turn). A turn an agent owns stays that agent's at every step, with or without an id.
 *
 * The whole-branch fix: the stronger record wins, and evidence that conflicts or is missing is no
 * one's. A step whose id is not the agent its turn's start recorded is a `conflict` (WB-2): a
 * recorded Roster owner is never overridden by a step that names a native agent. A step with
 * neither an agent id nor a turn id is `ambiguous` while this process records a live turn of an
 * agent not known native (WB-3); it is `unseen` only while none is live.
 */
export function stepOwnerOf(e: { readonly agentId?: unknown; readonly turnId?: unknown }): StepOwner {
  const owner = typeof e.turnId === 'string' ? turnOwners.get(e.turnId) : undefined
  if (e.agentId !== undefined) {
    const id = String(e.agentId)
    return typeof owner === 'string' && owner !== id ? { kind: 'conflict' } : { kind: 'agent', agentId: id }
  }
  if (owner === MAIN_TURN) return { kind: 'main' }
  if (owner !== undefined) return { kind: 'agent', agentId: owner }
  if (typeof e.turnId !== 'string' && hasLiveSubagentTurn()) return { kind: 'ambiguous' }
  return { kind: 'unseen' }
}

/** Whether this process records a live turn (`turnOwners`) of an agent not known native (WB-3). */
function hasLiveSubagentTurn(): boolean {
  for (const owner of turnOwners.values()) if (typeof owner === 'string' && !nativeVerdict({ agentId: owner }).isNative) return true
  return false
}

/** `nativeVerdict`'s evidence for a step's owner: the main loop, the agent, or none (a conflict or an ambiguous step). */
function ownerEvidence(owner: StepOwner): NativeEvidence {
  if (owner.kind === 'agent') return { agentId: owner.agentId }
  return owner.kind === 'main' || owner.kind === 'unseen' ? { isMainLoop: true } : {}
}

/** Why a turn with no step seen fails `stepShape` (D1 fix round 1, D2-9). */
export const UNSTEPPED_WHY = "a subagent's turn ended with no step the mod saw, so the stand-in model may have taken it"

/** The words of a later step, of a turn an agent owns, that came with no agent id (D1 fix round 2, D2-12). */
export const STEP_NO_AGENT_ID = `${CLAUDE_WORDS.failed} Claude Code started this turn for a subagent and gave this step no agent id, so Subagent Roster cannot tell whose step it is, and it was not handed on. ${CORE_SWAP_OFF_TAIL}`

/** Reads what `$.agent.list()` says of one agent (`ListRead`). Never throws. */
async function listRead($: Pick<EngineInterface, 'agent'>, id: string): Promise<ListRead> {
  try {
    const entry = (await $.agent.list()).find((x) => x.id === id)
    return entry === undefined ? { isRead: true, isListed: false } : { isRead: true, isListed: true, type: entry.type }
  } catch {
    return { isRead: false }
  }
}

/** The words of a later step the mod refused: no record, and no proof the agent is native (D1 fix round 1). */
export const STEP_UNOWNED = `${CLAUDE_WORDS.failed} this Claude Code process has no record of this agent, and Claude Code's agent list does not name it as an agent this process knows to be native, so this step was not handed on.`
/** The words of a step 0 whose listed type is a string the mod does not know as native (D1 fix round 1). */
export const STEP0_TYPE_UNKNOWN = `${CLAUDE_WORDS.failed} Claude Code's agent list names this agent's type as one Subagent Roster does not know, so it cannot tell whether this is a Roster agent, and its first step was not handed on.`
/** The refusal of a resume whose owner is not known native (D1 fix round 1). */
export const FOREIGN_UNOWNED =
  "Subagent Roster: this process has no record of the agent being resumed, and Claude Code's agent list does not name it as an agent this process knows to be native, so the resume was refused."
/** The refusal of a resume, typed as another kind, of an agent the mod records as its own (D1 fix round 1, D2-2). */
export function rosterResumeAs(kind: string, type: string): string {
  return `Subagent Roster refused to resume this agent as ${kindName(kind)}, because it is a ${type} agent, which resumes only as its own type.`
}
/** The refusal of a spawn whose tool call id two Agent calls shared (the whole-branch fix, WB-4). */
export const JOIN_AMBIGUOUS =
  "Subagent Roster saw two Agent calls with this agent's tool call id, so it cannot tell which call's settings (its effort and its worktree) are this agent's, and no agent was started."
/** The words of a step of an agent a native resume's reply named in place of the agent it resumed (the whole-branch fix, WB-1). */
export const STEP_REPLY_OTHER = `${CLAUDE_WORDS.failed} Claude Code answered a resume with this agent in place of the agent it was asked to resume, so Subagent Roster cannot tell whether this agent may run on this session's own account, and its step was not handed on.`
/** The words of a step that names another agent than the one its turn's start named (the whole-branch fix, WB-2). */
export const STEP_OWNER_CONFLICT = `${CLAUDE_WORDS.failed} Claude Code started this turn for one agent and gave this step another agent's id, so Subagent Roster cannot tell whose step it is, and it was not handed on. ${CORE_SWAP_OFF_TAIL}`
/** The refusal of a spawn whose tool call id joins no Agent call (D1 fix round 1, D2-8). */
export const JOIN_MISSING =
  "Subagent Roster could not match this agent to the Agent call that asked for it, so that call's settings (its effort and its worktree) are not known, and no agent was started."

/** A step's refusal for a verdict that is not native: its words, and the check it fails, if any. */
function stepRefusalOf(why: NotNative, isFirst: boolean): Refused {
  if (why === 'replyConflict') return { refused: STEP_REPLY_OTHER, why: "a resume's reply named this agent in place of the one it resumed" }
  if (why === 'pooled') return { refused: STEP_POOLED, why }
  if (why === 'marked') return { refused: STEP_MARKED, why }
  if (why === 'markUnread') return { refused: STEP_MARK_UNREAD, why }
  if (why === 'typeUnread') return { refused: isFirst ? STEP0_TYPE_UNREAD : `${STEP_UNOWNED} ${CORE_SWAP_OFF_TAIL}`, why: 'the agent list names a type in a form the mod does not read', fail: 'spawnBinding' }
  if (!isFirst) return { refused: STEP_UNOWNED, why }
  if (why === 'listUnread') return { refused: STEP0_LIST_UNREAD, why }
  if (why === 'typeUnknown' || why === 'roster') return { refused: STEP0_TYPE_UNKNOWN, why }
  return { refused: STEP0_UNLISTED, why }
}

/** A spawn's refusal for a verdict that is not native (D1 fix round 1). */
function spawnRefusalOf(why: NotNative, kind: string, resumed: string | undefined): string {
  // Fix round 2 (D2-1): Pool read while core swap is off: core swap's words.
  if (why === 'routingPool' && isGateKnown() && !isCoreSwapOn()) {
    const cannot = `the ${kindName(kind)} agent cannot start on your Claude account pool.`
    const failure = coreSwapFailed()
    return failure !== undefined ? `Subagent Roster: core swap is off in this Claude Code process (${failure}), so ${cannot}` : `Subagent Roster: core swap is off for this Claude Code version, so ${cannot}`
  }
  if (why === 'routingUnread' || why === 'routingPool') return routingUnreadRefusal(kind)
  const a = resumed === undefined ? undefined : agents.get(resumed)
  if (why === 'roster' && a !== undefined) return rosterResumeAs(kind, isPooledClaude(a) ? CLAUDE_TYPE : ROSTER_TYPE)
  if (why === 'markUnread') return RESUME_MARK_UNREAD
  if (why === 'notSeen') return RESUME_NOT_SEEN
  if (why === 'listUnread') return FOREIGN_UNRESOLVED
  return FOREIGN_UNOWNED
}

// ---------------------------------------------------------------------------------------------
// The step's registration `.catch`: constant, no `$` call, scoped to Roster agents.

/**
 * Ends a Roster agent's failed step (a throw, a budget overrun) with the failure text of issue #95
 * (`followFailure`) and a stop with no usage. It also answers a refused step, and a step of an agent
 * not known native: one this instance has no record of, or one whose type the step was still reading
 * (`unresolved`, Task 5f.3: it fails closed). Only a native step goes on (in a worker each step is
 * one), and only when `next.called` is not true. When it is true, this throws: the failure stands (N1).
 */
export async function* rosterCatch(
  _$: unknown,
  e: TurnStepInput,
  next: ((e: TurnStepInput) => AsyncGenerator<TurnStepChunk, TurnStepResult>) & { readonly called?: boolean; readonly error?: HookFailure },
): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  if (workerMark()) {
    if (!next.called) return yield* next(e)
    // In a worker the failed step stands: a second `next(e)` would run the stream again (`worker.ts`).
    throw new Error(messageOf(next.error) ?? 'the step beneath failed')
  }
  // D1 fix round 2 (D2-12): the step's owner is `stepOwnerOf`'s, so an id-less step of a turn an
  // agent owns is that agent's. A step refused before this throw keeps its refusal (`refusedSteps`,
  // written before the refusal's first await).
  const refused = refusedSteps.get(refusedKey(e))
  // The safety fix (S-1): a step that names an agent takes the turn from the main loop here too.
  noteStepOwner(e)
  const owner = stepOwnerOf(e)
  const ownerId = owner.kind === 'agent' ? owner.agentId : undefined
  const known = ownerId === undefined ? undefined : agents.get(ownerId)
  const isUnresolved = known === undefined && ownerId !== undefined && unresolved.has(ownerId)
  // F1 (design 8.3): a fork's start that is open ends here. Its time ran out and no create was posted: no
  // worker is there, and the text says so, whatever the step had said. So does a step that was still waiting for its
  // place while a fork that is to be served has no reply: its id is kept as refused.
  if (known?.fork !== undefined) decideFork(known.fork, 'ended')
  if (known === undefined && ownerId !== undefined && !notRoster.has(ownerId) && outstandingForks().served > 0 && isStepOpen(ownerId, e.turnId, e.index)) refusedForkIds.add(ownerId)
  const isForkTimedOut = next.error?.kind === 'timeout' && e.index === 0 && known?.fork?.decision === 'ended' && known.fork.isPosted !== true
  const isRefusedFork = known === undefined && ownerId !== undefined && refusedForkIds.has(ownerId)
  // D1 fix round 1: the one rule decides the hand-on: the main loop's step, or an agent recorded native.
  if (refused === undefined && known === undefined && !isUnresolved && !isRefusedFork && nativeVerdict(ownerEvidence(owner)).isNative) {
    // F1: a native fork's step goes on for its own turn alone, and never beside another arrival of it.
    const isTaken = ownerId !== undefined && isNativeFork(ownerId) && (joinStep(ownerId, e.turnId, e.index).kind !== 'first' || !keepNative(ownerId, e.turnId, notRoster))
    if (next.called || isTaken) throw new Error(messageOf(next.error) ?? 'the step beneath failed')
    return yield* next(e)
  }
  // Its message is read once, and only for the two texts that hold it (A6, T8-3).
  const message = refused === undefined && known === undefined ? messageOf(next.error) : undefined
  const why = next.error?.kind === 'timeout' ? `the step overran its hook budget${message === undefined ? '' : ` (${message})`}` : `the step threw: ${message ?? 'no message'}`
  // A later step of an agent this process has no record of, whose type could not be read: never
  // handed to the stand-in model, never recorded (no broker call follows from it). D1 fix round 1:
  // so is a step of any other agent not known native.
  if (isUnresolved) unresolved.delete(ownerId!)
  const a = known ?? newAgent(ownerId ?? '', undefined)
  const text = refused !== undefined
    ? refused
    : isRefusedFork
    ? forkFailureText(undefined)
    : isUnresolved
    ? `Codex turn failed: this Claude Code process has no record of this agent, and its type could not be read (${why}), so the step was not handed on. If it is a Codex agent another process started, this process cannot reach it; a new Agent spawn starts a fresh agent.`
    : known !== undefined
    ? isForkTimedOut ? FORK_TIMED_OUT : caughtFailure(known, next.error).final
    : `${wordsOf(a).failed} ${why}.`
  a.final = undefined
  clearCarrier(a)
  // F1: the step's body may still run, and gives no leave then.
  endForkCall(a)
  a.restart = undefined
  a.finalEmitted = true
  // F1: nothing was said of the fork's start yet, so this is its failure text. The step's body may still run.
  if (known?.fork?.decision === 'ended' && known.lastReport === undefined) known.fork.caughtText ??= text
  // The failure is the turn's report (Task 5h.A): under the hand-back contract it is handed back
  // here, so a failure never bounces; a later re-entry hands back this text, never a stale one.
  a.lastReport = text
  a.goOnEnd = refused === undefined && known !== undefined && text.endsWith(GO_ON) ? text.length : undefined
  a.failedReason = undefined // an engine's error text: no reason (Task K4)
  a.handbackTries = (a.handbackTries ?? 0) + 1
  const out = a.handback === 'armed' ? handbackOf(e, a, text, text, null) : endOf(e, a, text, null)
  const line = (c: TurnStepChunk) => bufferLine(eventLog, { t: 'chunk', agentId: a.agentId, turnId: e.turnId, step: e.index, chunk: c, caught: next.error?.kind })
  if (ownerId !== undefined && (isRefusedFork || (known !== undefined && isForkAgent(known)))) {
    // F1 (design 8.4): nothing is called once the first part is out.
    for (const c of out.chunks) line(c)
    answerCaught(ownerId, e.turnId, e.index, out)
    return yield* replayStep(out)
  }
  for (const c of out.chunks) {
    line(c)
    yield c
  }
  return out.result
}

// ---------------------------------------------------------------------------------------------
// Session start and hooks.

/** A type that Claude Code took only with no effort, and why it refused the number. */
type Unmarked = { type: string; why: string }

/**
 * Registers a type with `NO_EFFORT_MARK` as its effort. When Claude Code refuses that, it is registered once
 * more with no effort: the fallback. What the fallback throws goes to the caller. The type then stays as it
 * was, and so does `noMark` (`NumberState`).
 * - The number was taken: `noMark` is cleared, but only when `rev` is still what it was before the call. Else
 *   a fallback was called or taken meanwhile, and nothing says which of the two definitions came last.
 * - `rev` and `open` go up before the fallback's call, so that no agent is trusted while it is under way.
 * - What a reply changes is changed at once, with no wait between: no spawn and no step sees a part of it.
 */
async function registerType($: EngineInterface, type: string, spec: Omit<Parameters<EngineInterface['agent']['register']>[0], 'effort'>): Promise<Unmarked | undefined> {
  const n = numberStateOf(type)
  const before = n.rev
  let why: string
  try {
    await $.agent.register({ ...spec, effort: NO_EFFORT_MARK })
    if (n.rev === before) n.noMark = false
    return undefined
  } catch (x) {
    why = errorText(x)
  }
  n.rev++
  n.open++
  try {
    await $.agent.register(spec)
  } catch (x) {
    n.open--
    throw x
  }
  n.open--
  n.rev++
  n.noMark = true
  return { type, why }
}

/** Registers the `subagent-roster:codex` type (`registerType`). */
async function registerCodexType($: EngineInterface): Promise<Unmarked | undefined> {
  return registerType($, ROSTER_TYPE, {
    name: AGENT_NAME,
    description: [
      'Runs the task on a Codex agent (OpenAI Codex, the logged-in account) instead of a Claude model: commands, file edits, Codex sub-agents. Use when the person asks for Codex.',
      "It runs on the person's ChatGPT sign-in, on GPT models: a request for ChatGPT or GPT is a request for this agent.",
    ].join(' '),
    prompt: AGENT_PROMPT,
    tools: [CARRIER, APPROVE],
    model: STAND_IN_MODEL,
    maxTurns: MAX_TURNS,
    omitClaudeMd: true,
  })
}

/** Registers the `subagent-roster:claude` type (`registerType`). */
async function registerClaudeType($: EngineInterface): Promise<Unmarked | undefined> {
  return registerType($, CLAUDE_TYPE, {
    name: CLAUDE_AGENT_NAME,
    description: CLAUDE_DESCRIPTION,
    prompt: CLAUDE_AGENT_PROMPT,
    tools: [CLAUDE_CARRIER],
    model: STAND_IN_MODEL,
    maxTurns: CLAUDE_MAX_TURNS,
    omitClaudeMd: true,
  })
}

/** The notice of these types, whose number Claude Code refused; none for no type. A person reads it. */
function noMarkNotice(types: readonly string[]): string | undefined {
  const [isCodex, isClaude] = [types.includes(ROSTER_TYPE), types.includes(CLAUDE_TYPE)]
  if (isCodex && isClaude) return "Subagent Roster: the `effort` that a Workflow's script names for subagent-roster:codex and subagent-roster:claude agents cannot be read on this Claude Code version, so it is not used. For a Codex agent, write [codex-effort: LEVEL] on the prompt's first line."
  if (isCodex) return "Subagent Roster: the `effort` that a Workflow's script names for subagent-roster:codex agents cannot be read on this Claude Code version, so it is not used. Write [codex-effort: LEVEL] on the prompt's first line."
  if (isClaude) return "Subagent Roster: the `effort` that a Workflow's script names for subagent-roster:claude agents cannot be read on this Claude Code version, so it is not used. Such an agent runs at its model's default effort."
  return undefined
}

/**
 * Tells the event log, with Claude Code's reason, which types a start registered with no number, and the
 * person those of them that still may have none. Another start can have registered a type with its number
 * meanwhile. So that is read after the last wait, right before the toast. Never throws.
 */
async function tellNoMark($: EngineInterface, unmarked: readonly Unmarked[]): Promise<void> {
  if (unmarked.length === 0) return
  await writeLine($, eventLog, { t: 'effortMark', refused: unmarked }).catch(() => undefined)
  try {
    const surfaces = await toastSurfaces($)
    const notice = noMarkNotice(unmarked.map((u) => u.type).filter((type) => numberStateOf(type).noMark))
    if (notice !== undefined) $.ui.toast(toastText(notice, surfaces), { timeoutMs: CHANGE_TOAST_MS })
  } catch {
    // Telling never fails the start.
  }
}

/**
 * The two Roster agent types in a worker, where each is refused at its spawn (A3b; `worker.ts`). Each
 * by itself: a type that is not registered cannot be asked for, and says nothing of the other. It tells
 * nothing of a refused number, since no agent starts here. Never throws.
 */
export async function registerRosterTypes($: EngineInterface): Promise<void> {
  await registerCodexType($).catch(() => undefined)
  await registerClaudeType($).catch(() => undefined)
}

/** Registers the carriers and the Roster types, only while `coreSwap` is on. */
export async function startRoster($: EngineInterface, options: Options): Promise<void> {
  configureLog(eventLog, options.eventLog)
  // The instance line's session id and cwd (Task 5f.2), read before anything is logged.
  if (eventLog.path !== undefined) await readInstanceHeader($, eventLog)
  if (!isCoreSwapOn()) return
  await $.tool.register({
    name: CARRIER_NAME,
    description: 'Internal to Subagent Roster agents: follows the Codex agent. Only the mod calls it; never call it yourself.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    isDeferred: false,
  })
  await $.tool.register({
    name: APPROVE_NAME,
    // What an allowed call does, as the person's card and auto mode's classifier read it; the model
    // step of the auto-session card emits this call when the Codex tool's result asks (Task 2g).
    description: APPROVE_DESCRIPTION,
    inputSchema: APPROVE_SCHEMA,
    isDeferred: false,
  })
  const unmarked: Unmarked[] = []
  try {
    const codex = await registerCodexType($)
    if (codex !== undefined) unmarked.push(codex)
    // The `subagent-roster:claude` type (decision 0008 §5 (a)): its own carrier, and no approve tool,
    // since a Claude worker asks nothing.
    await $.tool.register({
      name: CLAUDE_CARRIER_NAME,
      description: "Internal to Subagent Roster agents: follows the agent's worker. Only the mod calls it; never call it yourself.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      isDeferred: false,
    })
    const claude = await registerClaudeType($)
    if (claude !== undefined) unmarked.push(claude)
  } finally {
    // Also when a registration ended the start: a type that was registered before it is still told.
    await tellNoMark($, unmarked)
  }
  // Way H (pane P6, owner item 353): the Codex model names for the Agent tool's description, read
  // detached: the broker may start each enabled account's app-server to read its list, and the
  // session's start never waits for that. The first request is normally sent after it lands; one
  // sent before gets the fixed sentence, and the names at the next compaction.
  void readCodexLine($, options)
}

/** A short hash of a text: FNV-1a, 32 bits, as 8 hex digits. */
export function shortHash(text: string): string {
  let h = 0x811c9dc5
  for (const b of new TextEncoder().encode(text)) {
    h ^= b
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/**
 * The spawn line's diagnostic fields (Task 5f.2), logging only: the Agent call's `description` (on
 * Desktop it carries the label the CLI puts in `name`, row 110) and a short hash of its prompt, so a
 * reader can join a spawn to a transcript without the prompt in the log.
 */
function spawnDiagnostics(e: { description?: unknown; prompt?: unknown }): { description: string | null; promptHash: string | null } {
  return { description: typeof e.description === 'string' ? e.description : null, promptHash: typeof e.prompt === 'string' ? shortHash(e.prompt) : null }
}

/** The type `$.agent.list()` names for an agent; undefined when unlisted or unreadable. Never throws. */
async function listedType($: Pick<EngineInterface, 'agent'>, id: string): Promise<string | undefined> {
  try {
    const t = (await $.agent.list()).find((x) => x.id === id)?.type
    return typeof t === 'string' ? t : undefined
  } catch {
    return undefined
  }
}

/** A step 0 that the mod cannot tell (D1, design 5.3): refused, never handed on. */
type Refused = { refused: string; why: string; fail?: CoreSwapCheck }

/** How long a step of an agent with no record waits for its reads and the broker's answer (A6b): under the step hook's 10 s budget. */
export const STEP_DECIDE_MS = 6_000

/** How long the last list read of a step that waited for a fork's reply may take (F1, design 8.3), after `STEP_DECIDE_MS`. */
export const STEP_LAST_LIST_MS = 1_000

/** What the race of the question and the bound gave. `row`: an object that is not `null`. `none`: `null`. `noAnswer`: `'down'`, the bound, and any other value. */
export function stepAnswerOf(x: unknown): 'row' | 'none' | 'noAnswer' {
  if (x === null) return 'none'
  return typeof x === 'object' ? 'row' : 'noAnswer'
}

/** What `boundOf`'s sleep gives: no answer of the broker, and no list of surfaces, equals it. */
const BOUND = Symbol('the bound of a step')

/** The one bound of a step's reads, of its question (A6b) and of its wait for a fork's reply (F1). A sleep that fails counts as the bound come. Never rejects. */
async function boundOf($: EngineInterface, ms: number = STEP_DECIDE_MS): Promise<typeof BOUND> {
  try {
    await $.clock.sleep(ms)
  } catch {
    // No clock, so no wait.
  }
  return BOUND
}

/**
 * What a step of an agent with no record reads with. `generation`: the session its hook began in. `shown`: the
 * read of the surfaces for the toast, under the step's bound. `isFirst`: it is a step 0.
 */
type StepAsk = { readonly options: Options; readonly shown: Promise<readonly string[] | typeof BOUND | undefined>; readonly isFirst: boolean }

type AgentEntry = Awaited<ReturnType<EngineInterface['agent']['list']>>[number]

/**
 * What a step has read of its agent so far (F1, design 8.3). `entry`: the agent's place in the list that
 * `listed` tells of. `marking`: the mark's read, begun beside the list's. `last`: the last list result from
 * before a wait, for a later read that fails. `surfaces`: read only for the toast of a question with no answer.
 */
type WhoseRead = {
  /** A tool call's: `every` reads as the guard did before F1, `listed` first asks whether the list names a fork. A step's has none. */
  readonly call?: 'every' | 'listed'
  mark?: PooledMark
  broker?: ReturnType<typeof stepAnswerOf>
  listed?: ListRead
  entry?: AgentEntry
  marking?: Promise<PooledMark>
  last?: { readonly listed: ListRead; readonly entry: AgentEntry | undefined }
  surfaces?: readonly string[]
}

/** Whose agent a step or a tool call belongs to (`whoseNow`). */
type Whose =
  /** A record of this instance; a fork's goes by its decision. */
  | { readonly kind: 'agent'; readonly agent: RosterAgent }
  /** An id that is kept as refused (`refusedForkIds`). */
  | { readonly kind: 'refusedId' }
  | { readonly kind: 'native' }
  /** The mark, or the broker's row, says that a pooled account has the agent; or the mark cannot be read. */
  | { readonly kind: 'protected'; readonly why: 'marked' | 'markUnread' | 'pooled' }
  /** It may be the agent of a fork's spawn that has no reply yet. */
  | { readonly kind: 'notPlaced'; readonly isListed: boolean }
  /** The list names a Roster type, and there is no record: `rosterAgentOf` binds a step 0 by its text. */
  | { readonly kind: 'rosterType' }
  /** Today's list rule refuses it. */
  | { readonly kind: 'refusedByList'; readonly refused: Refused }
  /** One read is missing. */
  | { readonly kind: 'more'; readonly need: 'mark' | 'broker' | 'list' }

/** Whether the list names the agent with a type that is no fork's. */
function isListedOther(l: ListRead | undefined): boolean {
  return l?.isRead === true && l.isListed && l.type !== FORK_TYPE
}

/** Whether the list names the agent as a fork. */
function isListedFork(l: ListRead | undefined): boolean {
  return l?.isRead === true && l.isListed && l.type === FORK_TYPE
}

/**
 * Whose agent a step or a tool call belongs to (F1, design 8.3, the function's second part). It waits for nothing, and
 * each call starts at the first point, so what became known since the last one counts. The caller acts on
 * the answer in the same synchronous step, or asks again.
 * 1. What this instance knows: a record; an id that was refused; a fork that is native for its turn.
 * 2. A6b's rules, for any other agent: the broker's row, as this step read it, stands before a native
 *    reply, and before another step of the agent that went on at its bound.
 * 3. The list, and the mark that is read beside it: a Roster type needs neither the mark nor the broker. A
 *    list that proves no native agent refuses the step before the mark, as before F1, and asks nothing more. While a fork's
 *    spawn has no reply, an agent that is not listed goes on to the next points.
 * 4. The mark: Claude Code may have restored a pooled agent with no spawn, and it then lists it with a
 *    native type (A6, WB-1). Then the broker (A6b).
 * 5. Only then the outstanding forks: one of them may be this agent.
 * A tool call goes by the first point, then by its own reads (`whoseCall`).
 */
function whoseNow(id: string, read: WhoseRead, isFirst: boolean): Whose {
  const agent = agents.get(id)
  if (agent !== undefined) {
    // A tool call of an agent that is no fork goes on by the reads that it began before the record came, as before F1.
    const isBegun = read.call !== undefined && (read.mark !== undefined || read.listed !== undefined)
    return isBegun && !isForkAgent(agent) ? whoseCall(id, read) : { kind: 'agent', agent }
  }
  if (refusedForkIds.has(id)) return { kind: 'refusedId' }
  if (isNativeFork(id)) return { kind: 'native' }
  if (read.call !== undefined) return whoseCall(id, read)
  if (read.broker === 'row') return { kind: 'protected', why: 'pooled' }
  if (replyConflicts.has(id)) return { kind: 'refusedByList', refused: stepRefusalOf('replyConflict', isFirst) }
  if (notRoster.has(id)) return { kind: 'native' }
  const l = read.listed
  if (l === undefined) return { kind: 'more', need: 'list' }
  if (l.isRead && l.isListed && isRosterType(l.type)) return { kind: 'rosterType' }
  if (l.isRead && read.mark === undefined) return { kind: 'more', need: 'mark' }
  const v = nativeVerdict({ agentId: id, listed: l })
  const forks = outstandingForks()
  const mayBeFork = l.isRead && !isListedOther(l) && forks.served + forks.native > 0
  if (!v.isNative && !mayBeFork) return { kind: 'refusedByList', refused: stepRefusalOf(v.why, isFirst) }
  if (read.mark !== 'unmarked') return { kind: 'protected', why: read.mark === 'marked' ? 'marked' : 'markUnread' }
  if (read.broker === undefined) return { kind: 'more', need: 'broker' }
  if (mayBeFork) return { kind: 'notPlaced', isListed: l.isListed }
  return v.isNative ? { kind: 'native' } : { kind: 'refusedByList', refused: stepRefusalOf(v.why, isFirst) }
}

/**
 * `whoseNow` for a tool call of an agent that nothing here binds: the guard's own rules from before F1, in their
 * order. The mark; the list; the broker's kept answer; and a mark that cannot be read, but for an agent that a new
 * native spawn of this process started. Only what the list says of a marked agent is read beside them, since a
 * fork gets its own text. One that may be an outstanding fork is handed on: its step was handed on, or none ran.
 * `listed`: the call gets the same answer whatever else is read, unless the list names a fork.
 */
function whoseCall(id: string, read: WhoseRead): Whose {
  const l = read.listed
  if (read.call === 'listed') {
    if (l === undefined) return { kind: 'more', need: 'list' }
    if (!isListedFork(l)) return { kind: 'native' }
  }
  if (read.mark === undefined) return { kind: 'more', need: 'mark' }
  if (l === undefined) return { kind: 'more', need: 'list' }
  if (read.mark === 'marked') return { kind: 'protected', why: 'marked' }
  if (l.isRead && l.isListed && l.type === CLAUDE_TYPE) return { kind: 'protected', why: 'pooled' }
  if (read.broker === undefined) return { kind: 'more', need: 'broker' }
  if (read.broker === 'row') return { kind: 'protected', why: 'pooled' }
  return read.mark === 'unreadable' && !spawnedNative.has(id) && !agents.has(id) ? { kind: 'protected', why: 'markUnread' } : { kind: 'native' }
}

/** Gets the one thing that `whoseCall` named, into `read`: the first part for a tool call. Never throws. */
async function readCall($: EngineInterface, id: string, read: WhoseRead, need: 'mark' | 'broker' | 'list', options: Options): Promise<void> {
  if (need === 'list') read.listed = await listRead($, id)
  else if (need === 'broker') read.broker = isKnownClaude(await knownClaude($, options, id, true)) ? 'row' : 'none'
  else {
    read.mark = await readPooledMark($, id)
    // The list is still to be read for its text. A throw meanwhile hands nothing on. The text of an earlier check stays.
    if (read.mark === 'marked' && !agents.has(id) && !isNativeFork(id) && !heldCalls.has(id)) heldCalls.set(id, RERUN_DENY)
  }
}

/**
 * The agents with no record that are a pooled account's by their mark or by the broker, each with the text that
 * the guard's `.catch` denies its calls with. A mark that cannot be read is not kept: the next call reads again.
 */
const heldCalls = new Map<string, string>()

/** Notes a fork that a step or a tool call found to be a pooled account's (`heldCalls`). */
function keepHeldFork(id: string, why: 'marked' | 'markUnread' | 'pooled', read: WhoseRead): void {
  if (why !== 'markUnread' && isListedFork(read.listed)) heldCalls.set(id, FORK_DENY)
}

type CheckDenied = { decision: 'deny'; reason: string }

/** Denies a fork's own tool call (9.3). Nothing is parked, and nothing is waited for. */
function denyForkCall($: EngineInterface, e: { readonly tool?: unknown; readonly agentId?: string }, why: string): CheckDenied {
  void writeLine($, eventLog, { t: 'forkDeny', agentId: e.agentId ?? null, tool: typeof e.tool === 'string' ? e.tool : null, why })
  return { decision: 'deny', reason: FORK_DENY }
}

/** Denies a call of a pooled agent that this process has no record of, as before F1. A mark that cannot be read parks nothing and keeps nothing. */
async function denyPooledCall($: EngineInterface, options: Options, e: { readonly tool?: unknown }, id: string, why: 'marked' | 'markUnread' | 'pooled'): Promise<CheckDenied> {
  if (why !== 'markUnread') parkPooledOnce($, options, id)
  await writeLine($, eventLog, { t: why === 'markUnread' ? 'markUnreadDeny' : 'pooledDeny', agentId: id, tool: e.tool })
  return { decision: 'deny', reason: why === 'markUnread' ? TOOL_MARK_UNREAD : RERUN_DENY }
}

/**
 * The tool guard (F1; design 8.3, "The tool guard", and 8.4): what a `tool.check` hook answers for a call inside an
 * agent. It asks whose the call is, and acts in the same synchronous step; after each await it asks again.
 * - A fork that the pool has runs no tool in this process, which is the main session's: only its pending carrier
 *   call is allowed, by the tool's name and the call's id, once. Any other call is denied.
 * - A native fork, and every other agent, gets `asToday`: the hook's answer from before F1, the hand-on included.
 * - An agent with no record that a pooled account has: a fork is denied with its own text. For another one the
 *   guard (`every`) denies with today's text, and a carrier's check (`listed`) answers as it did.
 */
async function checkCall<R>($: EngineInterface, e: { readonly tool?: unknown; readonly tool_use_id?: string; readonly agentId?: string }, options: Options, call: 'every' | 'listed', asToday: () => R | Promise<R>): Promise<R | CheckDenied | { decision: 'allow' }> {
  const id = e.agentId
  if (id === undefined) return asToday()
  const read: WhoseRead = { call }
  for (;;) {
    const w = whoseNow(id, read, false)
    if (w.kind === 'more') {
      await readCall($, id, read, w.need, options)
      continue
    }
    if (w.kind === 'agent' && isForkCall(w.agent)) {
      if (isForkServed(w.agent) && e.tool === CLAUDE_CARRIER && takeCheck(w.agent, e.tool_use_id)) return { decision: 'allow' }
      return denyForkCall($, e, w.agent.fork?.decision ?? 'claimed')
    }
    if (w.kind === 'refusedId') return denyForkCall($, e, 'refusedId')
    if (w.kind === 'protected') {
      keepHeldFork(id, w.why, read)
      if (isListedFork(read.listed)) return denyForkCall($, e, w.why)
      if (call === 'every') return denyPooledCall($, options, e, id, w.why)
    }
    return asToday()
  }
}

/** Whether a check that threw is a fork's that hands nothing on (`checkCall`'s rule, by what is known in this step). */
function isCaughtFork(id: string | undefined): boolean {
  if (id === undefined) return false
  const a = agents.get(id)
  if (a !== undefined) return isForkCall(a)
  return refusedForkIds.has(id) || (!isNativeFork(id) && heldCalls.get(id) === FORK_DENY)
}

/** Why the guard's `.catch` denies the call; undefined: it goes on as before F1. */
function caughtDeny(id: string | undefined): string | undefined {
  if (isCaughtFork(id)) return FORK_DENY
  return hasRefusedPooled(id) || (id !== undefined && !agents.has(id) && !isNativeFork(id) && heldCalls.has(id)) ? RERUN_DENY : undefined
}

/** The agent's place in `$.agent.list()`. Throws as the list does. */
async function listEntry($: Pick<EngineInterface, 'agent'>, id: string): Promise<Pick<WhoseRead, 'listed' | 'entry'>> {
  const entry = (await $.agent.list()).find((x) => x.id === id)
  return { entry, listed: entry === undefined ? { isRead: true, isListed: false } : { isRead: true, isListed: true, type: entry.type } }
}

/**
 * Gets the one thing that `whoseNow` named (F1, design 8.3, the function's first part), into `read`.
 * - `list`: the mark's read begins with it. While they run the id is `unresolved`, so a throw or an overrun
 *   fails closed in `rosterCatch`. A list that throws refuses a step 0 (D1, design 5.3); at a later step it is
 *   the step's own throw. After a wait the last result stands in its place.
 * - `broker`: the question of a step (A6b), raced against `bound`. A row or a "no record" that is kept for
 *   the agent answers it, the tool guard's too; a kept failed start does not, and the step leaves none behind
 *   (`knownClaude`, `'step'`). It stands first in the race, so that a kept answer wins over a bound that has
 *   come.
 */
async function whoseRead($: EngineInterface, id: string, read: WhoseRead, need: 'mark' | 'broker' | 'list', ask: StepAsk, bound: Promise<typeof BOUND>): Promise<void> {
  if (need === 'list') {
    unresolved.add(id)
    read.marking = readPooledMark($, id)
    try {
      Object.assign(read, await listEntry($, id))
    } catch (x) {
      if (read.last === undefined && !ask.isFirst) throw x
      Object.assign(read, read.last ?? { listed: { isRead: false } })
    }
    return
  }
  if (need === 'mark') {
    read.mark = await (read.marking ?? readPooledMark($, id))
    return
  }
  const answer = stepAnswerOf(await Promise.race([knownClaude($, ask.options, id, 'step'), bound]))
  if (answer === 'noAnswer') {
    const surfaces = await ask.shown
    if (surfaces !== BOUND) read.surfaces = surfaces
  }
  read.broker = answer
}

/** The last list read of a step that waited for a fork's reply (F1). It has a bound of its own; one that fails, or comes later, changes nothing. */
async function readLastList($: EngineInterface, id: string, read: WhoseRead): Promise<void> {
  const got = await Promise.race([listEntry($, id).catch(() => undefined), boundOf($, STEP_LAST_LIST_MS)])
  if (got !== BOUND && got !== undefined) Object.assign(read, got)
}

/**
 * Binds the step 0 of an agent that the list names with a Roster type, and that has no record: its spawn's
 * reply has not come yet (`info`, its place in the list). It always makes the record.
 */
async function rosterAgentOf($: EngineInterface, id: string, info: AgentEntry, text: string | null | undefined): Promise<void> {
  // `text`: this turn's text, which step zero took (`takeTurnText`) before any await; `null`, a
  // text a terminal end removed: it matches no record.
  // A step-0 agent pairs only with a pending spawn of its own engine (decision 0008 §5 (a)), so a
  // Codex and a Claude spawn in flight at once never take each other's; the prompt match and the
  // only-one rule run among those. A Workflow spawn is never taken here (claude-pool step 5): its
  // agent is unlisted and binds by the agentId its spawn returns.
  const engine = info.type === CLAUDE_TYPE ? 'claude' : undefined
  const own = pendingSpawns.filter((s) => s.engine === engine && s.workflow === undefined)
  // E2 (#135, T3-01): a listed mark names this child's own call, and only its record is taken: no
  // description is compared, since the engine's is the call's with the mark added. A known text that
  // is not that call's prompt still takes nothing (`rewritten`).
  const listedMark = engine === undefined ? markOf(info.description) : undefined
  const ofMark = listedMark === undefined ? undefined : own.find((s) => s.mark === listedMark)
  const marked = ofMark !== undefined && (text === undefined || ofMark.prompt === text) ? ofMark : undefined
  const rewritten = ofMark !== undefined && marked === undefined ? [ofMark] : []
  const same = own.filter((s) => s.prompt === text)
  // P6 fix 3 (owner item 373): this agent's reply has not come, so its own spawn still waits. A
  // record with no rivals is equal by THE LIST to every spawn that waited beside it, this agent's
  // own included: the first such serves, as before. A contested record (`rivals`) is this agent's
  // only when told apart: its description is the engine's (and the names agree when both have one),
  // and no rival it ever had passes that same test. The rivals are read, never what is left to pick
  // from. The lone-spawn fallback follows the same rule. Otherwise the create is refused, and the
  // step takes nothing: a record is never used for two agents' creates unless they are equal.
  // Merge task, part 2: everything here is read after the list await, fresh, the late steps
  // (`lateSteps`) among the rivals too.
  // Merge task, fix round 1, A: a kept late step (`KeptLate`) is read by its keys.
  const isOwn = (s: LateStep) =>
    isKeptLate(s)
      ? s.descriptionKey === (info.description === undefined ? undefined : keyOf(info.description)) && (info.name === undefined || s.nameKey === undefined || s.nameKey === keyOf(info.name))
      : s.description === info.description && (info.name === undefined || s.name === undefined || s.name === info.name)
  // Merge task, part 4b: a rival whose own reply named another child is excluded; an unnamed one,
  // or one whose reply has not come, still blocks when it passes the same test.
  // Release 1, part Y: a kept one keeps the child its reply named (`namedChild`).
  const isNamedElsewhere = (s: LateStep) => {
    const child = isKeptLate(s) ? s.namedChild : namedChildOf.get(s)
    return child !== undefined && child !== id
  }
  // Release 1, part Y (owner item 442): a known mismatch of the listed child's description or name
  // with a call's (each read on both sides) is evidence that the call is not this child's. An unread
  // one on either side proves nothing.
  const infoKeys = { description: info.description === undefined ? undefined : keyOf(info.description), name: info.name === undefined ? undefined : keyOf(info.name) }
  const isOther = (s: LateStep) => {
    const d = isKeptLate(s) ? s.descriptionKey : s.description === undefined ? undefined : keyOf(s.description)
    const n = isKeptLate(s) ? s.nameKey : s.name === undefined ? undefined : keyOf(s.name)
    return (infoKeys.description !== undefined && d !== undefined && d !== infoKeys.description) || (infoKeys.name !== undefined && n !== undefined && n !== infoKeys.name)
  }
  // Release 1, part Y (the safety review's second Blocking): a record whose description or name is
  // known to differ from the listed child's is never taken, rivals recorded or not.
  // Release 1.1, part P1 (finding 2 of part Z's safety review): a rival with an unread description or
  // name is not told apart by it, so it blocks unless a known mismatch (`isOther`) or a reply naming
  // another child rules it out, as in the scans below.
  const isTold = (s: PendingSpawn) => !isOther(s) && (s.rivals === undefined || (isOwn(s) && !s.rivals.some((r) => !isOther(r.s) && !isNamedElsewhere(r.s))))
  // P6 fix 4: a step whose turn text is known never takes a record of another prompt. With none of
  // its own it takes nothing, and ends as a step with no recorded spawn. Merge task, part 2 (owner
  // items 387, 393): a prompt held inside other text proves nothing, rewritten or not, so a known text
  // takes only a record of its whole prompt. The lone-spawn fallback is for an unknown text only.
  const from = listedMark !== undefined ? (marked === undefined ? [] : [marked]) : same.length > 0 ? same : text === undefined && own.length === 1 ? own : []
  // Merge task, fix round 2, A (finding 1 of the re-review): a known text with no record of its
  // prompt retires no late step of that prompt: the stepping child may be an earlier instance's, so
  // this instance cannot tie it to the late call. This step takes nothing.
  // Release 1, part X (owner item 442): the engine may rewrite a first turn's text, so a text equal to
  // one call's whole prompt may be another call's prompt rewritten, in a way no list can name.
  // Release 1, part Z (the strict rule): before a record is taken, by text or as the lone record,
  // every other call of this engine whose first step may still come (a pending record of another
  // prompt, a late step, a kept late step) is accounted for. One the mod cannot tell apart from this
  // child by description or name (not `isOther`, not named for another child) blocks, unless it is
  // interchangeable with the record the step would take: the same prompt as the known text
  // (`isLateOf`) and the same list key (`isSameByListLate`). For an unknown text every such call
  // blocks (`isOwn`, and part Y's `blindRivals` below). While one blocks, this step's call is not told
  // apart, and its create is refused before any broker call.
  // Release 1.1, part P1 (finding 1 of part Z's safety review): a known text also accounts for each
  // call of this engine whose reply has not come and whose record another step took (`taken`): that
  // step may have been an equal call's, so this call's own first step may still come.
  const candidate = marked ?? from.find(isTold)
  const taken = typeof text === 'string' ? waitingSpawns.filter((s) => s.engine === engine && s.workflow === undefined && !repliedSpawns.has(s) && !pendingSpawns.includes(s)) : []
  const rewrites =
    from.length === 0 || marked !== undefined
      ? []
      : [...own.filter((s) => !from.includes(s)), ...lateSteps.map((slot) => slot.s).filter((s) => s.engine === engine), ...taken].filter((s) =>
          typeof text !== 'string'
            ? isOwn(s) && !isNamedElsewhere(s)
            : !isOther(s) && !isNamedElsewhere(s) && !(candidate !== undefined && isLateOf(s, engine, text) && isSameByListLate(s, candidate)),
        )
  // Release 1, part Y (owner item 442; both reviews' Blocking): an unknown text ties the step to no
  // call, so before the lone-record fallback takes a record it accounts for every other call of this
  // engine, of any prompt, whose first step may still come: each late step, and each spawn whose reply
  // has not come and whose record another step took. Only a known mismatch (`isOther`), or a reply
  // that named another child, rules one out. While one is left, this step's call is not told apart.
  const blindRivals =
    text === undefined && from.length > 0 && marked === undefined
      ? [...lateSteps.map((slot) => slot.s), ...waitingSpawns.filter((s) => s.workflow === undefined && !repliedSpawns.has(s) && !pendingSpawns.includes(s))].filter(
          (s) => s.engine === engine && !from.some((f) => f === s) && !isNamedElsewhere(s) && !isOther(s),
        )
      : []
  // E2 (T3-10): a Codex child listed with no mark (its description unread, or rewritten above this
  // mod) takes a record only when no other Codex call could be the one stepping: an equal call has
  // a mark of its own, and an agent created under a wrong mark, or none, is never found at a restore.
  const unmarkedRivals =
    engine === undefined && listedMark === undefined && candidate !== undefined
      ? [...own, ...lateSteps.map((slot) => slot.s), ...waitingSpawns.filter((s) => s.workflow === undefined && !repliedSpawns.has(s) && !pendingSpawns.includes(s))].filter(
          (s) => s.engine === engine && s !== candidate && !isNamedElsewhere(s) && !isOther(s),
        )
      : []
  const pick = rewrites.length > 0 || blindRivals.length > 0 || unmarkedRivals.length > 0 ? undefined : candidate
  const spawn = pick === undefined ? undefined : pendingSpawns.splice(pendingSpawns.indexOf(pick), 1)[0]
  // D1 (design 5.3), `spawn-binding`'s check: a step 0 of an agent listed with a Roster type while
  // no spawn of its engine is on record (pending, waiting for its reply, or late) was never seen
  // spawned. Its turn fails with the missing-spawn words, and core swap is off for the process. An
  // ambiguous binding (a record of its engine it cannot tell apart) refuses that turn only.
  const isUnseen = spawn === undefined && !pendingSpawns.some((s) => s.engine === engine) && !waitingSpawns.some((s) => s.engine === engine) && !lateSteps.some((slot) => slot.s.engine === engine)
  if (isUnseen) await failShape($, 'spawnBinding', `a step 0 of an agent listed as ${info.type} came while no spawn of its engine was on record`)
  const a = newAgent(id, spawn)
  // E2: the mark is this agent's own: its description's, or its call's when that is known to be the
  // only one it can be.
  if (engine === undefined) a.mark = listedMark ?? spawn?.mark
  if (spawn !== undefined) {
    bindExposure(spawn, id)
    noteCoreSwapCheck('spawnBinding', 'checked', 'a step 0 bound to its spawn')
    tookSpawn.add(a)
    unnamedTakers.push({ a, took: slotOf(spawn), blind: text === undefined })
    pruneWaiting()
  }
  if ((from.length > 0 || (rewritten.length > 0 && same.length > 0)) && pick === undefined) {
    const seen = [...from, ...rewritten, ...rewrites, ...blindRivals, ...unmarkedRivals, ...from.flatMap((s) => (s.rivals ?? []).map((r) => r.s))]
    unsureOf.set(a, isOneCodexAsk(seen) ? CALL_UNSURE : CODEX_UNSURE)
    // Its create step runs, to be refused there: no other call's snapshot rides on it.
    a.pending = { prompt: text ?? '', mode: 'default', toolUseId: '', isResume: false }
  }
  // Listed with the Claude type, it is a Claude agent even with no pending spawn of its own: its
  // final then names no engine.
  if (engine === 'claude') a.engine = engine
  agents.set(id, a)
  // The row (fix round 3): the record is made at its run's first step, so the hold follows it here,
  // whether or not the spawn's reply came first; the reply may rename it later (below, at the reply).
  if (holdsRow(a)) rowRuns($, id)
  // The line under the Agent row (desktop plan, Task K1): its spawn time and timer, for an agent spawned here.
  if (a.pending !== undefined) lineStarts($, a)
}

/** What a carrier's `tool.call` results read: the Codex carrier's, or the Claude carrier's. */
type CarrierResult = { readonly followed: string; readonly aborted: string; readonly failed: string }

/**
 * A carrier's check (each carrier's own hook calls it): allowed for a Roster agent's own pending
 * carrier call, denied with `outside` otherwise.
 */
function checkCarrier($: EngineInterface, e: { tool?: unknown; tool_use_id?: string; agentId?: string; approver?: unknown }, next: unknown, outside: string): { decision: 'allow' } | { decision: 'deny'; reason: string } {
  logCheck($, 'carrier', e, next)
  const a = e.agentId === undefined ? undefined : agents.get(e.agentId)
  if (a !== undefined && a.carrierCallId !== undefined && e.tool_use_id === a.carrierCallId) {
    // Who answers this call's asks: the auto-session card's step reads it for the request this very
    // call gives the model, and for no other (the Task 2g review's M6, the re-review's N2). A
    // surface that attaches during this call's poll voids a `none` reading (the Task 2h review's R3).
    // Claude Code 2.1.322 raises no check here live.
    a.carrierApprover = { callId: e.tool_use_id, approver: approverOf(e.approver) }
    return { decision: 'allow' }
  }
  return { decision: 'deny', reason: outside }
}

/**
 * A carrier's call (each carrier's own hook calls it): one poll of the agent's events for its own
 * pending carrier call, denied with `outside` for any other call. `result` names what it answers.
 */
async function serveCarrier(
  $: EngineInterface,
  e: { tool: string; tool_use_id: string; agentId?: string },
  next: { signal: AbortSignal },
  options: Options,
  outside: string,
  result: CarrierResult,
): Promise<{ deny: string } | { result: string }> {
  const w = e.agentId === undefined ? undefined : whoseNow(e.agentId, {}, false)
  if (w?.kind !== 'agent' || w.agent.carrierCallId === undefined || e.tool_use_id !== w.agent.carrierCallId) return { deny: outside }
  // F1: a fork's one run is the Claude carrier's own, and only while a worker has its task.
  if (isForkAgent(w.agent) && !(isForkServed(w.agent) && e.tool === CLAUDE_CARRIER)) return { deny: outside }
  return runCarrier($, w.agent, e, next, options, result)
}

/** Runs the agent's pending carrier call: it takes the leave for the run first. */
async function runCarrier(
  $: EngineInterface,
  a: RosterAgent,
  e: { tool_use_id: string },
  next: { signal: AbortSignal },
  options: Options,
  result: CarrierResult,
): Promise<{ result: string }> {
  a.carrierCallId = undefined
  // Aborted already: no new poll (Task 3).
  if (next.signal.aborted) return { result: result.aborted }
  // The auto-session card (Task 2g): a request already held whose input no carrier result gave the
  // model yet (one queued behind another: the Task 2g re-review's O1) is given now, with no poll.
  const held = a.approvals[0]
  const isHandOff = held !== undefined && a.final === undefined && usesModelStep(a) && a.relayInput?.approvalId !== held.req.approvalId
  /** The tool's result once the wait threw. */
  let failed: string | undefined
  if (!isHandOff) {
    // The row an account line read during this call is drawn on (claude-pool step 2, Task 5).
    a.servingCallId = e.tool_use_id
    // Fix round 1 (T8-8): the lines noted while no carrier call ran go beside this one.
    takePendingRows(a)
    try {
      await carry($, a, options, STAND_IN_MODEL, next.signal)
    } catch (x) {
      const failure = followFailure(a, 'throw', x)
      a.final ??= { text: failure.final, usage: null, isFollowFailure: true }
      failed = failure.result
    } finally {
      a.servingCallId = undefined
      // A turn that ended or failed for good holds no tool redraw (claude-pool step 4, T2).
      if (a.final !== undefined) toolsEnd($, a)
    }
    // What this call read, in the event log's `agentRecord` line (V2 Task 1).
    await logAgentRecords($, 'carrier')
  }
  // The result that brings a request the model step relays carries the turn's lines and the
  // bound input, and records which request it gave and what this call's own check named.
  const q = a.approvals[0]
  if (q !== undefined && a.final === undefined && usesModelStep(a)) {
    const lines = takeLines(a.transcript)
    const input = approveInput(q.req, a.isNetworkLimited, a.askSandboxOff)
    const approver = a.carrierApprover?.callId === e.tool_use_id ? a.carrierApprover.approver : undefined
    a.relayInput = { approvalId: q.req.approvalId, ...(approver === undefined ? {} : { approver }) }
    await logCarrier($, a, q.req, input, lines.length, !isHandOff)
    return { result: carrierText(lines, input) }
  }
  // The log was written since the failure: the words on how to go on are looked at again (A6, T8-2).
  return { result: failed === undefined ? result.followed : withGoOn(a, failed, failed.endsWith(GO_ON) ? failed.length : undefined).text }
}

/**
 * A carrier call whose hook threw or was ended for its time: the turn's final and the call's result
 * say so (issue #95). For no agent of this process the call answers `result.failed`.
 */
function failCarrier(e: { agentId?: string }, error: HookFailure | undefined, result: CarrierResult): { result: string } {
  const a = e.agentId === undefined ? undefined : agents.get(e.agentId)
  if (a === undefined) return { result: result.failed }
  const failure = caughtFailure(a, error)
  a.final ??= { text: failure.final, usage: null, isFollowFailure: true }
  return { result: failure.result }
}

// ---- "The wake as native" (step 2's last task) ----------------------------------------------
//
// A background Agent-tool Claude agent whose turn left a background job is kept: its worker lives
// on, and a watcher long-polls its events with its own cursor, folding nothing. When the worker
// starts a turn by itself (`turn/started`, `selfStarted`), a pending wake is recorded and
// `$.session.send` wakes the agent's engine turn, only while that turn is not running, one at a
// time. The woken turn's step 0 posts no `/turns`: it follows that self turn (`wokenStep`).

/** The wake's text: it names no limit, folder, label, move or reset. */
export const WAKE = 'A background job of this agent ended. Go on.'
/** The final of a woken turn with no self turn to read. */
export const WAKE_LOST = "This agent's background work ended, and its result could not be read."
/** How often a wake the person's Stop held is sent again. */
export const WAKE_RESEND_MS = 60_000
/** How long a held wake is kept, from its record: the broker's `KEPT_BOUND`. */
export const WAKE_HOLD_MS = 7_800_000
/** A watcher's longest poll, in seconds. */
const WATCH_WAIT_S = 30
/** The end of the engine's refusal of a send while the person's Stop holds (2.1.328, Run 2). */
const STOP_HOLD = 'the session was stopped and nobody has sent input since.'

/**
 * The watchers keep the `$` of the dispatch that started them, as the heartbeat does. At an aborted
 * turn's end, or once a watcher's poll came back cut, every watcher moves to the live dispatch: a
 * new generation starts, and each older loop stops at its next poll's return, reading nothing more.
 */
let watchGen = 0
let isWakeCut = false
/** Each kept agent's watcher cursor, by agent id: the generations of one agent share it. */
const watchCursors = new Map<string, number>()
let resendTimer: { cancel: () => void } | undefined

function moveWakeOffCut($: EngineInterface, isAborted: boolean): void {
  if (!isAborted && !isWakeCut) return
  isWakeCut = false
  watchGen++
  for (const a of agents.values()) if (a.awaitingWake === true) startWatcher($, a)
}

/** The main loop's SendMessage handed on to an agent: its engine turn runs. */
function markHandOn(e: { agentId?: unknown; to?: unknown }): void {
  const a = e.agentId === undefined && typeof e.to === 'string' ? resolveAgent(e.to) : undefined
  if (a !== undefined) a.engineTurn = true
}

/** Keeps the agent: no park, and a watcher awaits its self turn. */
async function keepAgent($: EngineInterface, a: RosterAgent, jobs: number): Promise<void> {
  a.awaitingWake = true
  await writeLine($, eventLog, { t: 'keep', agentId: a.agentId, brokerId: a.brokerId ?? null, jobs })
  startWatcher($, a)
}

/** The agent is no longer kept (a stop, its end, the session's end): its pending wakes are dropped. */
async function unkeep($: EngineInterface, a: RosterAgent, why: string): Promise<void> {
  a.awaitingWake = undefined
  a.wakeInFlight = undefined
  const n = a.wakes?.length ?? 0
  a.wakes = undefined
  a.wakeEvents = undefined
  if (n > 0) await writeLine($, eventLog, { t: 'wakeDropped', agentId: a.agentId, wakes: n, why })
  if (![...agents.values()].some((x) => (x.wakes?.length ?? 0) > 0)) {
    resendTimer?.cancel()
    resendTimer = undefined
  }
}

/** Long-polls the kept agent's events for its self turns, at most `WATCH_WAIT_S` a poll. */
function startWatcher($: EngineInterface, a: RosterAgent): void {
  if (a.watching === watchGen) return
  const gen = watchGen
  a.watching = gen
  // From the kept turn's own `turn/ended`: a self turn that started in its page is read too.
  const end = a.endSeq?.seq
  if (!watchCursors.has(a.agentId)) watchCursors.set(a.agentId, end !== undefined && Number.isSafeInteger(end) ? Math.min(end, a.transcript.cursor) : a.transcript.cursor)
  const isMine = () => a.watching === gen
  void (async () => {
    // A5a Task 8 (D5; S7): the mode query beside the watcher's wait, stopped with the watcher.
    const stopFollowing = followDuring($, a)
    try {
      for (;;) {
        const link = currentLink()
        const cursor = watchCursors.get(a.agentId) ?? a.transcript.cursor
        if (!isMine() || link === undefined || a.awaitingWake !== true || a.isEnded || hasSessionEnded(a)) return
        // One reader at a time: the agent's engine turn reads its events, and the broker's queue
        // drops what a later poll passes. The watcher goes on from that turn's end (`turn.complete`).
        if (a.engineTurn === true) {
          watchCursors.delete(a.agentId)
          return
        }
        const r = await callAgent<AgentEventsPage>($, link, 'GET', `/agents/${a.brokerId}/events?after=${cursor}&wait=${WATCH_WAIT_S}`, undefined, a.from)
        if (!isMine()) {
          // A3a (the review of the whole branch, WB-1): a page a newer watcher replaced has its marks noted.
          if (r.kind === 'ok' && mismatch(SHAPES.AgentEventsPage, r.body) === undefined) await noteSystemMarks($, a, r.body.events)
          return
        }
        if (r.kind === 'down' && r.cut === true) {
          isWakeCut = true
          return
        }
        if (r.kind !== 'ok' || mismatch(SHAPES.AgentEventsPage, r.body) !== undefined) return
        // A4 (feature fix round 2, F1): the broker drops what this poll passes, so its facts, and a
        // gap before its page, are noted here.
        noteFacts(a, r.body.events, cursor)
        // A3a (fix round 1, T1-6): a marked move on this page raises its notice.
        await noteSystemMarks($, a, r.body.events)
        const isNew = await readWakes($, a, r.body.events)
        for (const x of r.body.events) {
          const d = x.data as Record<string, unknown>
          if (d.type === 'agent/parked' || d.type === 'agent/ended') a.awaitingWake = undefined
        }
        const next = Number(r.body.cursor)
        if (Number.isSafeInteger(next) && next > cursor) watchCursors.set(a.agentId, next)
        if (isNew) await sendWake($, a)
      }
    } catch {
      // A dispatch gone under the watcher: it stops; the next keep or move starts another.
    } finally {
      stopFollowing()
      if (isMine()) {
        a.watching = undefined
        if (a.awaitingWake !== true) watchCursors.delete(a.agentId)
      }
    }
  })()
}

/**
 * What a reader of the agent's events brought (the watcher, the carrier's poll, a message's wait):
 * a kept agent's self turn records a pending wake, read from the seq before its `turn/started`
 * (not the self turn this engine turn adopted); the events past the oldest pending wake's seq are
 * kept for its woken turn (`wakeEvents`), as the broker's queue drops what a later poll passes.
 * True when a wake was recorded.
 */
async function readWakes($: EngineInterface, a: RosterAgent, events: AgentEventsPage['events']): Promise<boolean> {
  let isNew = false
  for (const x of events) {
    const d = x.data as Record<string, unknown>
    // Read after the poll returned: an agent no longer kept (a TaskStop, its end) records none (F6).
    if (a.awaitingWake !== true || d.type !== 'turn/started' || d.selfStarted !== true || typeof d.turnId !== 'string' || d.turnId === a.wokenTurn) continue
    if (a.wakes?.some((w) => w.turnId === d.turnId) === true) continue
    ;(a.wakes ??= []).push({ turnId: d.turnId, seq: Number(x.seq) - 1, at: await $.clock.now() })
    isNew = true
  }
  const from = a.wakes?.[0]?.seq
  if (from === undefined) {
    if (a.wakeEvents !== undefined) a.wakeEvents = undefined
    return isNew
  }
  const kept = (a.wakeEvents ?? []).filter((x) => Number(x.seq) > from)
  const last = kept.length > 0 ? Number(kept[kept.length - 1]!.seq) : from
  a.wakeEvents = [...kept, ...events.filter((x) => Number(x.seq) > last)]
  return isNew
}

/**
 * Sends the agent's oldest pending wake, unless one is in flight or its engine turn runs. A refusal
 * while the person's Stop holds keeps it, to be sent again; any other refusal drops it.
 */
export async function sendWake($: EngineInterface, a: RosterAgent, isResend = false): Promise<void> {
  const wake = a.wakes?.[0]
  if (wake === undefined || a.wakeInFlight === true || wake.isSending === true || wake.isDelivered === true || a.engineTurn === true) return
  if (a.isEnded || hasSessionEnded(a)) return unkeep($, a, a.isEnded ? 'ended' : 'session ended')
  a.wakeInFlight = true
  if ((await $.clock.now()) - wake.at >= WAKE_HOLD_MS) {
    a.wakeInFlight = undefined
    a.wakes?.shift()
    await writeLine($, eventLog, { t: 'wakeDropped', agentId: a.agentId, turnId: wake.turnId, why: 'held too long' })
    return sendWake($, a, isResend)
  }
  let r: { isDelivered: boolean; reason?: string }
  wake.isSending = true
  try {
    r = await $.session.send({ to: { agentId: a.agentId }, text: WAKE })
  } catch (x) {
    r = { isDelivered: false, reason: `the send threw: ${errorText(x)}` }
  }
  wake.isSending = undefined
  if (r.isDelivered) {
    wake.isDelivered = true
    // A turn's end while the receipt was out cleared the mark: the delivered wake still waits.
    if (a.wakes?.[0] === wake) a.wakeInFlight = true
    await writeLine($, eventLog, { t: isResend ? 'wakeResent' : 'wakeSent', agentId: a.agentId, turnId: wake.turnId })
    return
  }
  a.wakeInFlight = undefined
  const reason = r.reason ?? ''
  await writeLine($, eventLog, { t: 'wakeRefused', agentId: a.agentId, turnId: wake.turnId, reason: reason.slice(0, 300) })
  if (reason.endsWith(STOP_HOLD)) {
    // One repeating timer, as the heartbeat's, while a held wake is left (`resendWakes` cancels it).
    resendTimer ??= $.clock.every(WAKE_RESEND_MS, () => resendWakes($))
    return
  }
  a.wakes?.shift()
  await writeLine($, eventLog, { t: 'wakeDropped', agentId: a.agentId, turnId: wake.turnId, why: 'refused' })
  return sendWake($, a, isResend)
}

/** Sends again every held wake (the main loop's next turn, the 60 s timer); with none left, the timer stops. */
function resendWakes($: EngineInterface): void {
  const held = [...agents.values()].filter((a) => (a.wakes?.length ?? 0) > 0)
  if (held.length === 0) {
    resendTimer?.cancel()
    resendTimer = undefined
  }
  for (const a of held) void sendWake($, a, true).catch(() => undefined)
}

/**
 * A woken turn's step 0: no `/turns`; it follows the oldest pending wake's self turn, running or
 * ended, from the event before its `turn/started`. Its final is that self turn's answer.
 */
async function* wokenStep($: EngineInterface, e: TurnStepInput, a: RosterAgent, options: Options): Step {
  const view = viewTurn(a)
  const wake = a.wakes!.shift()!
  a.wakeInFlight = undefined
  a.engineTurn = true
  const link = currentLink() ?? (await reEnsure($, options.brokerPath))
  if (link === undefined || a.brokerId === undefined || a.isEnded) {
    await writeLine($, eventLog, { t: 'wakeDropped', agentId: a.agentId, turnId: wake.turnId, why: 'unread' })
    return yield* finalStep($, e, a, [], WAKE_LOST, null)
  }
  a.wokenTurn = wake.turnId
  // Release 1.1, P9b: the woken turn runs, so the line leaves the first turn's end.
  lineWakes($, a)
  a.transcript.cursor = wake.seq
  beginTurn(a.transcript, wake.turnId)
  // What a reader already brought of this self turn, up to the next pending wake's: the broker's
  // queue no longer holds it.
  const next = a.wakes?.[0]?.seq
  const kept = (a.wakeEvents ?? []).filter((x) => Number(x.seq) > wake.seq && (next === undefined || Number(x.seq) <= next))
  noteRequests(a, kept)
  noteFacts(a, kept, wake.seq)
  // Claude-pool step 4, T2: the surface rule read again, and the tools it brought kept under the
  // woken carrier's call.
  if (a.engine === 'claude') a.transcript.nativeRows = await onlyTerminal($)
  if (kept.length > 0) absorb(a, wake.seq, { events: kept, cursor: kept[kept.length - 1]!.seq } as AgentEventsPage, STAND_IN_MODEL)
  // A5a Task 10 (fix round 1, T10-1): the saved blocks are taken at this fold, for the call that
  // serves now or for none, so none waits in the transcript for a later message's carrier.
  void noteBlocksOf($, a)
  if (a.engine === 'claude') {
    const noted = noteTools(a, kept, carrierIdOf(e), wake.turnId, await viewNow($, a))
    if (viewTurn(a) === view) redrawTools($, a, noted, wake.turnId)
  }
  await writeLine($, eventLog, { t: 'wakeAdopted', agentId: a.agentId, turnId: wake.turnId })
  startHeartbeat($, options, a.from)
  return yield* carrierStep($, e, a, [])
}

/**
 * One carrier call of a message's turn refused while a self turn runs (409 `self-turn-active`): it
 * reads the running turn's id from the agent's state and waits, folding nothing, for that turn's
 * `turn/ended`, at most one poll; then it posts the turn's `StartTurn` again (after a park, as
 * `resumeStep` does), and waits again while the answer is `self-turn-active`, until `WAKE_HOLD_MS`
 * after the first refusal. Any other answer ends the wait: the started turn is followed from the
 * next carrier call, and a refusal is the turn's final. `wait`: the poll's length, in seconds.
 */
export async function selfTurnWait($: EngineInterface, a: RosterAgent, link: BrokerLink, signal: AbortSignal, wait: number = POLL_WAIT_S): Promise<void> {
  const held = a.selfWait!
  // Fix round 6 (T8-21): the step that owns the carrier at this flow's entry. A new step installs its
  // signal before its step zero clears the old slot, so only this tells a newer owner at the cut.
  const owner = stepSignals.get(a)
  const parkCount = a.parkGeneration
  const st = await callAgent<AgentState>($, link, 'GET', `/agents/${a.brokerId}`, undefined, a.from)
  const running = st.kind === 'ok' && st.body.status === 'active' ? (st.body.turnId ?? undefined) : undefined
  if (running !== undefined) {
    const after = held.cursor
    const r = await untilAborted(callAgent<AgentEventsPage>($, link, 'GET', `/agents/${a.brokerId}/events?after=${after}&wait=${wait}`, undefined, a.from), signal)
    if (r === ABORTED) return
    if (r.kind === 'ok' && mismatch(SHAPES.AgentEventsPage, r.body) === undefined) {
      // A4 (feature fix round 2, F1): as the watcher's, this poll's facts and gap.
      noteFacts(a, r.body.events, after)
      // A3a (fix round 1, T1-6): a marked move on this page raises its notice.
      await noteSystemMarks($, a, r.body.events)
      const next = Number(r.body.cursor)
      if (Number.isSafeInteger(next) && next > held.cursor) held.cursor = next
      await readWakes($, a, r.body.events)
      const types = r.body.events.map((x) => x.data as { type?: unknown; turnId?: unknown })
      if (!types.some((d) => d.type === 'agent/ended' || d.type === 'agent/parked' || (d.type === 'turn/ended' && d.turnId === running)) && (await $.clock.now()) < held.until) return
    }
  }
  if (signal.aborted) return
  // Fix round 2 (rule 2): a wait a newer start replaced posts no start.
  if (a.selfWait !== held) return
  if (hasSessionEnded(a) || a.isEnded) {
    a.selfWait = undefined
    a.final = { text: `${wordsOf(a).failed} the wait for the agent's own turn was cut off.`, usage: null }
    return
  }
  // Fix round 2 (SF-7): the park read before the repost; a refusal `claude-park-unclean` folds the next.
  const parkedBefore = a.transcript.agentParked
  let r = await held.start(signal)
  for (let i = 0; i < STOP_POLLS && r.kind === 'http' && r.status === 409 && r.code === 'agent-parking'; i++) {
    await new Promise<void>((resolve) => $.clock.after(PARKING_RETRY_MS, () => resolve()))
    if (a.selfWait !== held) return
    r = await held.start(signal)
  }
  // Fix round 2 (rule 3): an automatic start whose last check failed posted nothing.
  if (r === START_CUT) {
    // Fix round 5 (T8-21): whose flow it is, read now, in the step that acts: the slot still holds
    // this wait, and the carrier call is still this flow's. No reason recorded at the post stands for it.
    // Fix round 6 (T8-21): and the step that owns the carrier is still the one of this flow's entry.
    const isOwn = a.selfWait === held && isFlowOwn(a, signal) && stepSignals.get(a) === owner
    if (a.selfWait === held) a.selfWait = undefined
    return held.cut?.(isOwn)
  }
  if (r.kind === 'http' && r.status === 409 && r.code === 'self-turn-active' && (await $.clock.now()) < held.until) return
  // Fix round 4 (G4; T8-22): a wait replaced while its repost was in flight applies nothing to the
  // transcript and clears no slot. It gives nothing back: the broker may have accepted the post.
  if (a.selfWait !== held) return
  a.selfWait = undefined
  // A5a, D4: a repost whose boot the broker refused in Auto ends as `resumeStep`'s does (T5-1).
  const noAuto = noAutoTurn(a, r)
  if (noAuto !== undefined) {
    a.final = { text: noAuto, usage: null, end: 'ended' }
    return
  }
  // Fix round 2 (SF-7): as `resumeStep`'s: the next carrier call folds the park and ends the turn.
  if (isParkUnclean(r)) {
    a.uncleanPark = { parked: parkedBefore }
    return
  }
  // S4: as `resumeStep`'s: the worker was parked at its own turn's end, and the account is being signed in again.
  if (r.kind === 'http' && r.status === 409 && r.code === 'signin-busy') {
    if (stepSignals.get(a) === owner) foundParked(a, parkCount)
    a.final = { text: `${wordsOf(a).failed} ${SIGNIN_TURN}`, usage: null, isAlone: true }
    return
  }
  if (r.kind !== 'ok') {
    a.final = { text: `${wordsOf(a).failed} ${describe(r)}`, usage: null }
    return
  }
  const wrong = startedWrong(a, r.body)
  if (wrong === undefined) return held.started(r.body, a.transcript.lines)
  a.final = { text: `${wordsOf(a).failed} the broker's turn reply is outside the contract (${wrong}).`, usage: null }
}

// ---- A5a Task 8: the mod follows the parent's mode (design D5; S4, S6 to S8, S22, S23) ---------
//
// No hook tells the mod that the session's mode changed, so it asks the mode query (`askMode`)
// beside its waits on a live Claude worker: in the carrier's wait (`carry`, the wait on a self turn
// included) and in the watcher's wait on a kept worker (`startWatcher`), at least every
// `MODE_QUERY_MS`. A reading is acted on by `followMode`: a Not Bypass reading while the worker is
// in Bypass changes it to Auto (Down); a Bypass reading while it is in Auto raises it only after a
// Not Bypass reading since its last spawn (Up); an unreadable one changes nothing but posts an owed
// Down again. The record (`workerMode`) moves only on the broker's answer. A request with no spawn
// of its own (a held message's turn, a Workflow retry, a limit continue) asks one reading first and
// starts in the mode it names (`startModeOf`).

/** How often the mode query is asked while the mod waits on a live Claude worker (D5: at least every 2 s). */
export const MODE_QUERY_MS = 1_500
/** T9, first line: a change into Auto that took. */
export const MODE_DOWN_LINE = 'The session left Bypass permissions, so this agent continues in Auto mode.'
/** T9, second line: a change into Bypass that took. */
export const MODE_UP_LINE = 'The session changed to Bypass permissions, so this agent continues in Bypass permissions.'
/** T9, third line (A5a Task 9): a change into Auto that did not take; the agent was parked and restarted in Auto. */
export const MODE_RESTART_LINE = 'The session left Bypass permissions, so this agent was restarted in Auto mode.'

type WorkerMode = 'bypassPermissions' | 'auto'

function isWorkerMode(m: unknown): m is WorkerMode {
  return m === 'bypassPermissions' || m === 'auto'
}

/** The agents with a mode request in flight (one at a time: S22). */
const modeRequests = new WeakSet<RosterAgent>()

/**
 * The order of an agent's mode readings (fix round 1, T8-2, T8-3; fix round 2, rule 2), this
 * instance's only. Each reading takes the next number when it is asked (`asked`). It acts only when
 * its number is above `floor`, which then becomes its number: so an older reading that returns after
 * a newer one does nothing. A wait's end and a spawn raise `floor` to `asked` (`voidReadings`): every
 * reading asked before them is void, and sets no flag and posts nothing. The numbers only grow: a
 * spawn voids older readings by raising `floor`, never by setting a number back. `last` is the last
 * reading used for the agent (fix round 3, T8-2): Bypass or Not Bypass, set by `takeReading` and by
 * a spawn, whose mode is known by name. Unknown (as for an agent a reload restored) until then.
 * `period` (fix round 4, T8-2, T8-20): the agent's current spawn period, an object made new at each
 * spawn, and at an adoption after a reload (an agent of this instance with no entry yet). A start's
 * body carries the period its mode was chosen in (`PendingTurn.period`).
 */
type ModeOrder = { asked: number; floor: number; last?: 'bypass' | 'notBypass'; period: object }
const modeOrders = new WeakMap<RosterAgent, ModeOrder>()

function orderOf(a: RosterAgent): ModeOrder {
  let o = modeOrders.get(a)
  if (o === undefined) {
    o = { asked: 0, floor: 0, period: {} }
    modeOrders.set(a, o)
  }
  return o
}

/** Every reading of `a` asked so far is void (a wait's end, a spawn); the number of the last one asked. */
function voidReadings(a: RosterAgent): number {
  const o = orderOf(a)
  o.floor = o.asked
  return o.asked
}

/** One reading of the mode query and its number (`ModeOrder`), as `readMode` gives it; `taken` decides whether it may act. */
type AskedReading = { reading: ModeReading; n: number }

/**
 * One reading of the mode query for `a`, with its number. It decides nothing: its caller takes it
 * (`takeReading`) in the same synchronous step in which it uses it (sets a flag, chooses a mode,
 * posts), so no spawn or newer reading can come between the check and the use (fix round 2, rule 2;
 * T8-3).
 */
async function readMode($: EngineInterface, a: RosterAgent): Promise<AskedReading> {
  const o = orderOf(a)
  const n = ++o.asked
  a.modeAskedAt = await $.clock.now()
  return { reading: await askMode($), n }
}

/**
 * The reading `got`, or undefined when it is void now: a newer reading acted first, a wait's end or
 * a spawn came after it was asked, or the agent, the session or this instance ended meanwhile. A
 * reading taken here acts: its number becomes the floor. Its caller uses it in the same synchronous
 * step, with no await between (fix round 2, rule 2). A void reading sets no flag and posts nothing.
 */
function takeReading(a: RosterAgent, got: AskedReading): ModeReading | undefined {
  const o = orderOf(a)
  if (got.n <= o.floor || !isFollowed(a) || a.isEnded || hasSessionEnded(a)) return undefined
  o.floor = got.n
  if (got.reading !== 'unreadable') o.last = got.reading
  return got.reading
}

/**
 * A spawn names its parent's mode (D5): that is the agent's last reading (fix round 3, T8-2). It
 * begins a new spawn period, which it returns (fix round 4).
 */
function spawnReading(a: RosterAgent, mode: WorkerMode): object {
  const o = orderOf(a)
  o.last = mode === 'bypassPermissions' ? 'bypass' : 'notBypass'
  o.period = {}
  return o.period
}

/**
 * The mode a start of `a` posts now (fix round 1, T8-2; fix round 3; fix round 4, T8-2, T8-20):
 * decided at each post, not when its body was built. A body that names `bypassPermissions` is posted
 * as such only when both hold: the last reading used for the agent is Bypass (`ModeOrder.last`), and
 * the body was chosen in the agent's current spawn period of this instance (`period`, the body's
 * `PendingTurn.period`). Else `auto`: a Not Bypass reading since, no reading known, a spawn since the
 * choice, or a body a reload restored. At its first post, and at every repost (the self turn's, a
 * retry after a dropped connection). Both modes translate alike where `bypassPermissions` was left
 * as it was, so the settings need no new read. Fix round 5 (T8-20): the rule holds for every Claude
 * agent's start, a record with no mode yet included (an agent just claimed); only an agent that is
 * not Claude's is passed through.
 */
export function postedMode(a: RosterAgent, mode: string, period: object | undefined): string {
  if (mode !== 'bypassPermissions' || a.engine !== 'claude') return mode
  const o = modeOrders.get(a)
  return o?.last === 'bypass' && period !== undefined && period === o.period ? mode : 'auto'
}

/**
 * Whether the mod follows this agent's mode: a Claude agent with a broker id and a recorded mode, or
 * with no mode yet and a request posted that can change it (fix pass B, WB-2): an agent just claimed
 * whose first start's answer did not confirm a mode (`modeUnverified`). A live worker is in the mode
 * poll whenever the mod holds no verified mode for it. An unknown mode is read as "may be in
 * Bypass": a Not Bypass reading asks for Auto (`wantOf`), and it never asks for a raise.
 */
function isFollowed(a: RosterAgent): boolean {
  return a.engine === 'claude' && a.brokerId !== undefined && (a.workerMode !== undefined || a.modeUnverified === true)
}

/**
 * A resume's spawn names the mode of its start (D5): "a Not Bypass reading was seen" starts over
 * (S8), and every reading asked before it is void. It writes no record and clears no doubt (fix
 * round 2, rule 1; T8-17): the agent may already have a worker, a self turn of its own included,
 * which the broker leaves in its mode until the start is answered. The start's answer moves the
 * record (`modeAnswer`). A spawn that creates the agent gives the record its first value (`newAgent`).
 * Returns the spawn period it begins, which the spawn's pending turn carries (fix round 4).
 */
export function noteSpawnMode(a: RosterAgent, mode: string): object | undefined {
  if (!isWorkerMode(mode)) return undefined
  a.sawNotBypass = undefined
  // Fix round 3 (T8-20): the mode the last spawn named, which S8 lets a start raise the worker to.
  a.spawnMode = mode
  // Fix round 1 (T8-3): every reading asked before the spawn is void. Fix round 3 (T8-2): the
  // spawn's mode is the last reading, which its start's post reads (`postedMode`).
  voidReadings(a)
  return spawnReading(a, mode)
}

/**
 * A request that can change the worker's mode (fix round 2, rule 1): a mode request, a turn start
 * (each post of one `resumeStep`'s body, its self-turn repost included), a limit continue (every
 * post for one refused turn). `posts`: how many times it was posted (fix round 3, T8-13: the broker
 * may answer any repeat with the first post's stored result, whatever mode the repeat names).
 * `isOverlapped`: another such request of the agent was in flight beside one of its posts.
 */
export type ModeAsk = { posts: number; isOverlapped: boolean }

/** The requests of each agent whose post is in flight: posted, and their reply not yet arrived. */
const openAsks = new WeakMap<RosterAgent, Set<ModeAsk>>()

export function newModeAsk(): ModeAsk {
  return { posts: 0, isOverlapped: false }
}

/**
 * One post of `ask` naming `mode` (fix round 2, rule 1), called in the same synchronous step as the
 * call that sends it. The broker may apply two requests in flight together in either order, so
 * neither answer says what the worker's mode is now: each is marked. Every post marks the record
 * unverified (`modeUnverified`) until an answer confirms it (fix round 3, T8-19): a reply that is
 * lost, malformed or names another agent leaves the mark, whatever the post asked. A post that
 * raises a worker the record calls `auto` is also unsure (`upUnsure`; T8-10). A refusal or a cut
 * before the post leaves no doubt.
 */
export function modePosted(a: RosterAgent, ask: ModeAsk, mode: string): void {
  if (a.engine !== 'claude') return
  ask.posts++
  a.modeUnverified = true
  let open = openAsks.get(a)
  if (open === undefined) {
    open = new Set()
    openAsks.set(a, open)
  }
  if (open.size > 0) {
    ask.isOverlapped = true
    for (const o of open) o.isOverlapped = true
  }
  open.add(ask)
  if (mode === 'bypassPermissions' && a.workerMode === 'auto') a.upUnsure = true
}

/**
 * What one answer says of the worker: it runs in `runs` (a worker mode, or the mode its post
 * asked); `stays`, an Up that did not take (the worker stays in `auto`); `parked`, a Down that did
 * not take (the worker was parked); or undefined, no answer: a failed request, a reply outside the
 * contract or for another agent, an outcome the mod does not expect for the request, or an answer
 * that says nothing of the mode (a continue's `skipped`, `wait` or `none`). `idle` (fix pass B, SF-2):
 * the broker has no live worker for the agent, so the request changed no mode. `unconfirmed` (fix
 * round 2, WB-9): an Up whose answer the broker could not judge; the worker's mode is not known.
 */
export type ModeVerdict = { runs: string | undefined } | 'stays' | 'parked' | 'idle' | 'unconfirmed' | undefined

/**
 * The one place the mode record is written and a doubt about the worker is cleared (fix round 2,
 * rule 1; T8-10, T8-13, T8-14, T8-15, T8-17), called by every reply handler (a mode request's, a turn
 * start's, a continue's) in the same synchronous step in which its reply arrived: no await stands
 * between the reply and the record. It confirms only when the answer is one (`verdict`), no other
 * request of the agent that can change the mode was in flight beside any post of this one (the
 * broker may have applied them in either order), and it was posted once (fix round 3, T8-13: the
 * broker may answer a repeat with the first post's stored result, so a repeat's answer says
 * nothing of the worker's mode now, whatever modes the posts named). Otherwise the record stays as
 * it was, and the mark every post set (`modeUnverified`, `modePosted`) stays: a Not Bypass reading,
 * an unreadable reading before a start and an unreadable reading in a wait treat it as a doubt
 * (`wantOf`, `unreadableWant`). No answer (a failed request) changes nothing else: the next reading
 * sends it again. Returns whether it confirmed.
 */
export function modeAnswer(a: RosterAgent, ask: ModeAsk, verdict: ModeVerdict): boolean {
  if (a.engine !== 'claude') return false
  openAsks.get(a)?.delete(ask)
  if (verdict === undefined || ask.isOverlapped || ask.posts !== 1) return false
  if (verdict === 'idle') {
    // Fix pass B (SF-2): no live worker. Its absence settles an owed Down and an unsure Up: the next
    // start boots a worker in the mode that start names. It confirms no mode: the record and its
    // unverified mark stay as they were, and no reading follows at once.
    a.downOwed = undefined
    a.upUnsure = undefined
    return false
  }
  if (verdict === 'unconfirmed') {
    // Fix round 2 (WB-9, WB-10): the broker does not know the worker's mode, and sends the next
    // request whatever its record says. The mod records no mode and keeps the mark of a posted
    // request with no answer (named limit 14): a later Not Bypass reading posts the change into
    // Auto, whatever was recorded (`wantOf`). It confirms nothing, so no reading follows at once.
    a.modeUnverified = true
    if (a.workerMode === 'auto') a.upUnsure = true
    return false
  }
  a.modeUnverified = undefined
  if (verdict === 'stays') {
    // Any answer of the broker to the Up clears its doubt: the worker stays in `auto`.
    a.upUnsure = undefined
    return true
  }
  if (verdict === 'parked') {
    // `parked` is the restart's (Task 9): no worker is left to lower; the worker the restart, or the
    // next start of a kept worker, boots runs in Auto, so the record says `auto`.
    a.workerMode = 'auto'
    a.downOwed = undefined
    a.upUnsure = undefined
    return true
  }
  const mode = verdict.runs
  if (!isWorkerMode(mode)) return true
  a.workerMode = mode
  a.upUnsure = undefined
  if (mode === 'auto') a.downOwed = undefined
  return true
}

/**
 * What is wrong with a turn start's answer to `a`'s start, or undefined (fix round 2, rule 1; T8-10):
 * outside the contract, or for another agent. Such a reply is no answer: the start failed.
 */
function startedWrong(a: RosterAgent, body: TurnStarted): string | undefined {
  return mismatch(SHAPES.TurnStarted, body) ?? (body.agentId === a.brokerId ? undefined : 'agentId: another agent')
}

/**
 * A turn start's reply, as `modeAnswer` reads it: a valid `TurnStarted` for this agent runs in its
 * `profile`'s mode, else in `asked`, the mode its post named. Fix round 2, step AB (WB-9): one that
 * says `modeUnconfirmed` (the start's own raise got no confirmation) is the mode route's
 * `unconfirmed`, whatever its profile.
 */
function startVerdict(a: RosterAgent, r: Reply<TurnStarted>, asked: string): ModeVerdict {
  if (r.kind !== 'ok' || startedWrong(a, r.body) !== undefined) return undefined
  if (r.body.modeUnconfirmed === true) return 'unconfirmed'
  return { runs: isWorkerMode(r.body.profile) ? r.body.profile : asked }
}

/**
 * A reading's flags, and the request it asks for, if any (D5; S4, S8). `at`: in a wait, or before a
 * start with no spawn of its own. A restored record not yet verified (`modeUnverified`, fix round 1,
 * T8-1) may be older than the worker: a Not Bypass reading then asks a Down whatever it says.
 */
function wantOf(a: RosterAgent, reading: ModeReading, at: 'wait' | 'start'): WorkerMode | undefined {
  if (reading === 'notBypass') {
    a.sawNotBypass = true
    // Fix pass B (WB-2): a record with no mode yet may be in Bypass.
    if (a.workerMode === 'bypassPermissions' || a.workerMode === undefined || a.upUnsure === true || a.modeUnverified === true) {
      a.downOwed = true
      return 'auto'
    }
    return undefined
  }
  if (reading === 'bypass') {
    a.downOwed = undefined
    return a.workerMode === 'auto' && a.sawNotBypass === true ? 'bypassPermissions' : undefined
  }
  return unreadableWant(a, at)
}

/**
 * An unreadable reading changes nothing, except that a worker may be stricter than its parent,
 * never weaker: an owed Down or an unsure Up asks `auto`. A record not yet verified (T8-1) asks
 * `auto` before a start; in a wait, only when it says `auto` (an Up may have been lost), since a
 * worker it calls `bypassPermissions` is in Bypass or already stricter.
 */
function unreadableWant(a: RosterAgent, at: 'wait' | 'start'): WorkerMode | undefined {
  if (a.downOwed === true || a.upUnsure === true) return 'auto'
  if (a.modeUnverified === true && (at === 'start' || a.workerMode === 'auto')) return 'auto'
  return undefined
}

/**
 * One reading of the mode query and what follows (D5): the flags first, then the request, one at a
 * time for an agent. A reading that comes while a request is in flight posts nothing. After each
 * answer that confirmed the worker's mode (`modeAnswer`) the mod reads again at once (fix round 1,
 * T8-9), so a parent that left Bypass during an Up, or between an Up's reading and its answer, is
 * followed without waiting out `MODE_QUERY_MS`. That reading may post a Down; it posts an Up only
 * when the answer before it was not `stays`, so an Up the worker cannot take is asked again at the
 * loop's next tick, not at once. A request that failed, and an answer that did not confirm, get no
 * reading at once (fix round 2, rule 1; T8-15): the next tick reads and sends again. The record
 * moves only on the broker's answer (S23). A reading that is void when it returns (`readMode`), or
 * that returns after its wait ended (`signal`), sets no flag and posts nothing (fix round 1, T8-3).
 */
export async function followMode($: EngineInterface, a: RosterAgent, link: BrokerLink, signal?: AbortSignal): Promise<void> {
  const isOver = () => signal?.aborted === true
  // The answer of the request this reading follows at once, if any.
  let after: string | undefined
  for (;;) {
    if (isOver() || !isFollowed(a) || a.isEnded || hasSessionEnded(a)) return
    const got = await readMode($, a)
    // Fix round 1 (T8-3; fix round 2, rule 2): taken here, used from here to the post with no await
    // between. A void reading, or one whose wait ended meanwhile, sets no flag and posts nothing.
    const reading = takeReading(a, got)
    if (reading === undefined || isOver()) return
    let want = wantOf(a, reading, 'wait')
    if (modeRequests.has(a)) return
    if (want === 'bypassPermissions' && after === 'stays') want = undefined
    if (want === undefined || a.isEnded) return
    modeRequests.add(a)
    const ask = newModeAsk()
    let outcome: string | undefined
    try {
      modePosted(a, ask, want)
      // A Claude worker runs only with Claude's sandbox off (D1): the change says so.
      const r = await callAgent<ModeSet>($, link, 'POST', `/agents/${a.brokerId}/mode`, { permissionMode: want, claudeSandbox: { enabled: false } }, a.from)
      outcome = await modeAnswered($, a, ask, want, r, reading)
    } finally {
      modeRequests.delete(a)
      openAsks.get(a)?.delete(ask)
    }
    if (outcome === undefined) return
    after = outcome
  }
}

/**
 * The outcomes a mode request expects (D5; the contract's `ModeSet`): an Up never answers `parked`
 * (fix round 2: a raise never parks a worker and never restarts one), nor a Down `stays` or
 * `unconfirmed`. An Up's `unconfirmed` marks the mode not known (`modeAnswer`) and shows no line.
 */
const MODE_OUTCOMES: Record<WorkerMode, readonly string[]> = { bypassPermissions: ['changed', 'same', 'idle', 'stays', 'unconfirmed'], auto: ['changed', 'same', 'idle', 'parked'] }

/**
 * What an answer of the mode route does (D5; S23), through `modeAnswer` at once, before any await:
 * the answer's outcome when it confirmed the worker's mode, else undefined. A reply is an answer
 * only when it is a `ModeSet` for this agent with an outcome the request expects (fix round 2, rule
 * 1; T8-15): a cut, a 4xx, a 409 `agent-parking`, a 5xx, a reply outside the contract, for another
 * agent or with another outcome is a failed request, and changes nothing. A `changed` answer notes
 * its line whether or not it confirmed (fix round 3, T8-23).
 */
async function modeAnswered($: EngineInterface, a: RosterAgent, ask: ModeAsk, want: WorkerMode, r: Reply<ModeSet>, reading: ModeReading): Promise<string | undefined> {
  const isAnswer = r.kind === 'ok' && mismatch(SHAPES.ModeSet, r.body) === undefined && r.body.agentId === a.brokerId && MODE_OUTCOMES[want].includes(r.body.outcome)
  const outcome = isAnswer ? r.body.outcome : undefined
  const verdict: ModeVerdict = outcome === undefined ? undefined : outcome === 'stays' || outcome === 'parked' || outcome === 'idle' || outcome === 'unconfirmed' ? outcome : { runs: want }
  const isConfirmed = modeAnswer(a, ask, verdict)
  await logCall($, a, 'SetMode', r, { permissionMode: want, reading, answer: outcome ?? null, confirmed: isConfirmed }).catch(() => undefined)
  // Fix round 3 (T8-23): a change the broker answered as taken shows its line, also when the answer
  // does not confirm the record (another request overlapped it, or it was posted again).
  if (outcome === 'changed') await noteRow($, a, want === 'auto' ? MODE_DOWN_LINE : MODE_UP_LINE)
  // A5a Task 9: a park for the mode with no turn of a request running leaves no refusal: T9's third
  // line shows here, and nothing is posted. With one running, the continue notes it when answered.
  if (outcome === 'parked' && r.kind === 'ok' && r.body.turnActive === false) await noteRow($, a, MODE_RESTART_LINE)
  if (!isConfirmed) return undefined
  // The record and its marks ride the reload record's next write (the carrier's end, a step, the
  // turn's end, the heartbeat), as every carried field does: a write from this wait's own dispatch
  // would read that dispatch's one moment and defer the dispatch's later writes.
  return outcome
}

/**
 * The mode a request with no spawn of its own starts in (D5; S6), from one reading asked now: Not
 * Bypass names `auto`; Bypass names `bypassPermissions` only when a Not Bypass reading came since
 * the last spawn or that spawn named it (S8; fix round 3, T8-20), else `auto`, whatever the record
 * says; an unreadable reading names the record when it is verified, else `auto` (an owed Down, an
 * unsure Up, an unverified record). Undefined for an agent the mod does not follow.
 * The record moves when the request is answered (`modeAnswer`). A start that raises the worker is
 * unsure from its post until then, as an Up is (`modePosted`). Each post reads the last reading
 * again (`postedMode`; fix round 3, T8-2). The choice belongs to the spawn period in which its
 * reading was asked (`period`; fix round 4; fix round 5, T8-28), whatever the reading turns out to
 * be, which the start's body carries: a spawn during the query leaves the choice in the older period.
 */
export async function startModeOf($: EngineInterface, a: RosterAgent): Promise<{ mode: WorkerMode; period: object } | undefined> {
  // Fix pass B (WB-2): a record with no mode yet is polled, but its start keeps the spawn's mode.
  if (!isFollowed(a) || a.workerMode === undefined) return undefined
  // Fix round 5 (T8-28): the period is read in the step that asks the query, before its await.
  const period = orderOf(a).period
  const got = await readMode($, a)
  // Fix round 2 (rule 2; T8-3): the reading is taken and used in this one step. A void reading
  // chooses from what the mod knows now, as an unreadable one, and sets no flag (fix round 1).
  const reading = takeReading(a, got)
  const want = reading === undefined ? unreadableWant(a, 'start') : wantOf(a, reading, 'start')
  // Fix round 3 (T8-20): Bypass follows S8, not the record: `bypassPermissions` only after a Not
  // Bypass reading since the last spawn, or when that spawn named it. Not Bypass names `auto`.
  const mode: WorkerMode = reading === 'bypass' ? (a.sawNotBypass === true || a.spawnMode === 'bypassPermissions' ? 'bypassPermissions' : 'auto') : reading === 'notBypass' ? 'auto' : (want ?? a.workerMode ?? 'auto')
  await writeLine($, eventLog, { t: 'startMode', agentId: a.agentId, reading: reading ?? 'void', record: a.workerMode ?? null, mode }).catch(() => undefined)
  return { mode, period }
}

/**
 * The query beside a wait (D5; S7): a loop of its own that asks the mode query every
 * `MODE_QUERY_MS`, from the wait's start to its end, for a Claude agent the mod follows
 * (`isFollowed`; fix pass B, WB-2). Its first reading comes when `MODE_QUERY_MS` has passed since the agent's last
 * query: at once when it has (a carrier call often ends sooner), else after a sleep until then
 * (fix round 1, T8-4), so no gap between two readings exceeds `MODE_QUERY_MS` and the clock's
 * delivery. Then one after each sleep. A sleep that returns before half its time has passed ends
 * it (a clock that does not wait). Returns the stop, which makes every reading asked until then void.
 */
export function followDuring($: EngineInterface, a: RosterAgent): () => void {
  if (!isFollowed(a)) return () => undefined
  const ctl = new AbortController()
  const tick = () => {
    const link = currentLink()
    if (link !== undefined) void followMode($, a, link, ctl.signal).catch(() => undefined)
  }
  void (async () => {
    try {
      const start = await $.clock.now()
      if (ctl.signal.aborted) return
      let ms = a.modeAskedAt === undefined ? 0 : Math.min(MODE_QUERY_MS, Math.max(0, MODE_QUERY_MS - (start - a.modeAskedAt)))
      for (;;) {
        if (ms > 0) {
          const before = await $.clock.now()
          await $.clock.sleep(ms, { signal: ctl.signal })
          if (ctl.signal.aborted) return
          if ((await $.clock.now()) - before < ms / 2) return
          if (ctl.signal.aborted) return
        }
        tick()
        ms = MODE_QUERY_MS
      }
    } catch {
      // An abort, or a dispatch gone under the loop: it stops.
    }
  })()
  // Fix round 1 (T8-3): the wait's end makes every reading asked before it void.
  return () => {
    ctl.abort()
    voidReadings(a)
  }
}

/**
 * A spawn's input with no mark of another task's in its description (E2, #135): a caller that copies
 * a task's words copies its mark, and a native task that carried one would be judged at its restore.
 * A resume's description, and a Workflow agent's, go on as they came; so does every other input.
 */
function withOwnWords<T extends { readonly resume?: unknown; readonly workflow?: unknown; readonly description?: unknown }>(e: T): T {
  return e.resume !== undefined || e.workflow !== undefined || markOf(e.description) === undefined ? e : { ...e, description: withoutMark(e.description) }
}

type MarkedResume = { readonly agentId: string; readonly mark: string; readonly isMessage: boolean }

/**
 * The marked task a resume names, or undefined. `isMessage` (design 12, call 2): Claude Code's own
 * restore appends no message, so its prompt is empty; a message of the person, or of the main loop
 * for them, is the prompt.
 */
function markedResumeOf(e: { readonly resume?: unknown; readonly description?: unknown; readonly prompt?: unknown }): MarkedResume | undefined {
  const agentId = (e.resume as { agentId?: unknown } | undefined)?.agentId
  const mark = markOf(e.description)
  if (typeof agentId !== 'string' || mark === undefined) return undefined
  return { agentId, mark, isMessage: typeof e.prompt === 'string' && e.prompt.trim() !== '' }
}

/** The moves in flight, by task: a restore and a message of one task share one. */
const moves = new Map<string, Promise<string | undefined>>()

/** How long a marked resume waits for the start and the move, from its hook's entry: under the hook's own 10 s, past which Claude Code answers for it (T3-11). */
const RESTORE_WAIT_MS = 8_000

/** The line of a denied restore, in the transcript: Claude Code's own notice does not show it. Never throws. */
function sayRestore($: EngineInterface, line: string): void {
  try {
    $.ui.log(line)
  } catch {
    // The deny stands without its line.
  }
}

/**
 * What the spawn hook's `.catch` answers for a call that the hook did not hand on: the refusal's
 * words, or undefined in a Roster worker for a call that names no Roster type, which goes on there as
 * with no mod. Every other call is refused, under either Mode (owner items 1078, 1079): the hook
 * failed, or Claude Code ended it for its time, and nothing it read is kept for this answer. Every
 * read of the event stands in the guard, so an event that cannot be read is refused too (R-13).
 * `fieldRefusal` is not used here: it says that core swap was turned off, which the hook's body alone
 * does (R-14).
 */
function caughtRefusal($: EngineInterface, raw: AgentSpawnInput): string | undefined {
  try {
    if (workerMark()) return isRosterType(raw.subagentType) ? WORKER_REFUSAL : undefined
    // The resumed id, read once: no object, or no string with a character in it, names no agent.
    const resume: unknown = raw.resume
    const given = typeof resume === 'object' && resume !== null ? (resume as { agentId?: unknown }).agentId : undefined
    const id = typeof given === 'string' && given !== '' ? given : undefined
    if (id !== undefined) {
      // E2 (#135): a marked task's resume. Claude Code shows no reason of a denied restore (T3-11).
      const marked = markedResumeOf({ resume: { agentId: id }, description: raw.description, prompt: raw.prompt })
      if (marked !== undefined) {
        const line = restoreHeld('the spawn hook failed')
        if (!marked.isMessage) sayRestore($, line)
        return line
      }
      // Block 1, part B: a resume the broker named as a pooled Claude agent.
      if (claimables.has(id)) return RERUN_REFUSED
    }
    const known = id === undefined ? undefined : agents.get(id)
    // A resume of a rewritten agent names its kind, never the Roster type (T1's fix round, M1).
    if (known?.kind !== undefined) return poolCaught(known.kind)
    const type: unknown = raw.subagentType
    // A resume of a known Claude agent may come typed as the Codex type (claude-pool step 5, Task 3, B12).
    if (type === CLAUDE_TYPE || (type === ROSTER_TYPE && known?.engine === 'claude')) return 'Subagent Roster: the spawn hook failed, so no subagent-roster:claude agent was started.'
    if (type === ROSTER_TYPE) return 'Subagent Roster: the spawn hook failed, so no Codex agent was started.'
    return poolCaught(typeof type === 'string' ? type : '')
  } catch {
    return poolCaught('')
  }
}

/**
 * What the spawn hook answers a resume of a marked task (E2, #135; design 7.2, 7.4): the deny's line,
 * or undefined for a message that goes on to the agent, which is this session's by then. The line is
 * also written in the transcript (`sayRestore`). A move that ends after the wait still records its
 * agent, and says so. Never throws.
 */
async function answerMarked($: EngineInterface, options: Options, e: { name?: string; tool_use_id: string; background: boolean; permissionMode?: string }, m: MarkedResume, from: Origin | undefined): Promise<string | undefined> {
  const known = agents.get(m.agentId)
  let line: string | undefined
  try {
    if (known !== undefined) {
      if (m.isMessage) return undefined
      line = known.isEnded ? RESTORE_ENDED : (known.movedHere ?? RESTORE_KNOWN)
    } else {
      let moving = moves.get(m.agentId)
      if (moving === undefined) {
        moving = moveHere($, options, e, m, from).finally(() => moves.delete(m.agentId))
        moves.set(m.agentId, moving)
      }
      const told = moving
      const isLate = await isRestoreLate($, told, RESTORE_WAIT_MS)
      const moved = () => agents.get(m.agentId)
      if (isLate) {
        line = RESTORE_LATE
        void told.then((refused) => {
          const a = moved()
          if (refused !== undefined || a === undefined) return
          sayRestore($, a.movedHere ?? RESTORE_KNOWN)
          wakeMoved($, a)
        }).catch(() => undefined)
      } else {
        const refused = await told
        if (refused === undefined && m.isMessage) return undefined
        const a = moved()
        line = refused ?? a?.movedHere ?? RESTORE_KNOWN
        if (refused === undefined && a !== undefined) wakeMoved($, a)
      }
    }
  } catch (x) {
    line = restoreHeld(errorText(x))
  }
  void writeLine($, eventLog, { t: 'markedResume', agentId: m.agentId, message: m.isMessage, line }).catch(() => undefined)
  if (!m.isMessage) sayRestore($, line)
  return line
}

/** Whether `ms` passed before `work` settled; with no timer to arm, it is waited for whole. */
async function isRestoreLate($: EngineInterface, work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: { cancel(): void } | undefined
  try {
    const late = new Promise<true>((resolve) => (timer = $.clock.after(ms, () => resolve(true))))
    return await Promise.race([work.then(() => false, () => false), late])
  } catch {
    return false
  } finally {
    timer?.cancel()
  }
}

/** Moves the marked task's agent to this session and records it; the refusal's line when it did not move. */
async function moveHere($: EngineInterface, options: Options, e: { name?: string; tool_use_id: string; background: boolean; permissionMode?: string }, m: MarkedResume, from: Origin | undefined): Promise<string | undefined> {
  // The restore comes within 10 ms of `session.start`: as any spawn, it waits for the start's verdict.
  if (mustWaitAtEntry(START_WAIT_MS) && (await awaitStartInFlight($, START_WAIT_MS))) return isGateKnown() ? RESTORE_LATE : restoreHeld('Subagent Roster has not finished starting in this process')
  if (isGateKnown() && !isCoreSwapOn()) {
    const failure = coreSwapFailed()
    return restoreHeld(failure !== undefined ? `core swap is off in this Claude Code process: ${failure}` : 'core swap is off for this Claude Code version')
  }
  const moved = await moveMarked($, options, m.agentId, m.mark, from)
  if (moved.kind === 'refused') return moved.line
  recordMoved($, options, e, m, moved, from)
  return undefined
}

/**
 * The record of an agent that moved here (E2, #135): the same Codex agent on its own thread, its
 * events read from the move's cursor on. It has no engine turn and gets no Codex turn here (owner
 * item 776): an interrupted one waits for a message, which starts the next turn as any resume does,
 * and one still open is followed (`followMoved`). Its lease is kept meanwhile.
 */
function recordMoved($: EngineInterface, options: Options, e: { name?: string; tool_use_id: string; background: boolean; permissionMode?: string }, m: MarkedResume, moved: MoveOutcome & { kind: 'moved' }, from: Origin | undefined): void {
  const s = moved.state
  const a = newAgent(m.agentId, undefined)
  a.name = e.name
  a.toolUseId = e.tool_use_id
  a.background = e.background
  a.mark = m.mark
  a.from = from
  if (s.status === 'active' && typeof s.turnId === 'string') a.movedTurn = { turnId: s.turnId, pending: Array.isArray(s.pending) ? s.pending : [], ...(typeof e.permissionMode === 'string' ? { mode: e.permissionMode } : {}) }
  if (a.movedTurn !== undefined) noteMoved(a, a.movedTurn.pending)
  a.movedHere = restoreMoved(a.movedTurn !== undefined)
  a.brokerId = s.agentId
  a.threadId = s.threadId
  a.transcript = newTranscript(s.threadId, moved.cursor)
  a.model = a.runModel = moved.model
  a.effort = a.runEffort = moved.effort
  a.finalEmitted = true
  if (s.status === 'parked') {
    a.isParked = true
    a.parkCause = 'moved'
    a.parkedText = 'it was parked when the conversation moved to this session'
  }
  agents.set(a.agentId, a)
  rowEnds($, a.agentId, viewNow($, a))
  startHeartbeat($, options, a.from)
}

export function registerRoster(on: On, options: Options): void {
  // Each `register` run is a new mod instance with its own event-log file (Task 5f.2): a reload
  // (row 118) or a continuation's new process (row 111) never rewrites another instance's lines.
  openInstance(eventLog, options.eventLog)
  // Issue #126 (6R-23): the instance's first window, in which a call to the spawn hook waits for the
  // first verdict, is measured from the time its `instance` line records.
  openFirstWindow(eventLog.startedAt)

  // The M2c probe (plan M2c Task 1, `m2cprobe.ts`): off by default. On, the hooks below call it
  // first, and the five `classic.*` observers on `approve` are registered; off, none of it runs.
  const isProbe = isM2cProbeOn(options)
  if (isProbe) {
    resetM2cProbe()
    registerClassicObservers(on)
  }
  // Every plugin.register this instance hears, observed and never refused (M2c Task 7i, A1: the
  // plugins whose hooks a native Bash call meets; `pluginhooks.ts`), the probe's line first.
  on('plugin.register', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (isProbe) await probePluginRegister($, e)
    notePluginRegister(e)
    return next(e)
  }).catch(($, e, next) => next(e))
  // A folder added to the session (`/add-dir`, an SDK host's repo root): its settings may enable
  // plugins the mod does not read (M2c Task 7j, ph7i-2; `pluginhooks.ts` source 11). Observed only.
  on('classic.DirectoryAdded', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    noteDirectoryAdded()
    return next(e)
  }).catch(($, e, next) => next(e))

  // The Agent call's own fields, which `agent.spawn` lacks (row 53), joined by `tool_use_id`.
  // A5a (design D8, S11, S13), as A4b changed it (its design, Mechanism 2): a Codex model or effort is
  // read only from the first lines of the spawn's own prompt (a Workflow's spawn, which has no Agent call,
  // may also name its model in `model`: C1). A `subagent-roster:codex` call that names
  // a Codex model in `model`, or a Codex-only effort in `effort` (`hasCodexField`), is changed in every
  // permission mode: they move into the prompt's first lines (`moveCodexName`), where the spawn reads
  // them. Every other call goes on as the same object, with no query and no read of the state.
  // - The call's own faults come first, in every mode: a bad name, effort or first line, and a field and
  //   a first line that name two different models or two different efforts.
  // - An older Claude Code can return a changed call in Auto. A changed call that ended, was not cut
  //   off, and for which no agent start was seen sets the mark (`setCallMark`). The form of its answer
  //   is not read. While the mark stands, the mode query is asked once for each such call: a Bypass
  //   reading passes the changed call on, and any other reading refuses the call with T11.
  // - The caller reads the answer as it came, the same object. No refusal quotes the call.
  // The `.catch` (`agentCallCaught`) refuses a call with such a field that was not passed on. A hook that
  // was left during its reads, the worker's mark among them, does not pass the call on after that, with a
  // signal or without. In a worker every call goes on as it came, also one whose hook was left: the spawn hook
  // refuses a Roster agent there, so nothing starts late.
  on('tool.call', { tool: 'Agent' }, async ($, given, next) => {
    const own = startReading(given)
    let e = given
    try {
      if (workerMark() ?? (await isRosterWorker($, next))) return next(given)
      if (hasCodexField(given)) {
        const moved = moveCodexName(given)
        if (moved.deny !== undefined) {
          await writeLine($, eventLog, { t: 'codexNameRefused', toolUseId: given.tool_use_id, field: moved.deny === NAME_DENY ? 'model' : moved.deny === EFFORT_DENY ? 'effort' : 'firstLine' }).catch(() => undefined)
          return { deny: moved.deny }
        }
        if (await readCallMark($)) {
          const reading = await askMode($)
          if (reading !== 'bypass') {
            const hasModel = Object.prototype.hasOwnProperty.call(given, 'model')
            await writeLine($, eventLog, { t: 'codexNameRefused', toolUseId: given.tool_use_id, field: hasModel ? 'model' : 'effort', isMarked: true, reading }).catch(() => undefined)
            if (!hasModel) return { deny: EFFORT_FIELD_DENY }
            return { deny: moved.effort === undefined ? MODEL_FIELD_DENY : `${MODEL_FIELD_DENY} ${EFFORT_FIELD_DENY} ${BOTH_LINES_ORDER}` }
          }
        }
        // The engine left this hook while it read, so its `.catch` has answered that no agent was created: the
        // call is not passed on late, it is not remembered, and no mark is set. Nobody reads this answer.
        if (wasLeft(own, next)) return { deny: UNCHECKED_DENY }
        e = moved.call
      }
    } finally {
      endReading(given, own)
    }
    // A call with a Codex field goes on as another object, and every other one as it came.
    const isChanged = e !== given
    // Mode 2 (step 4): every kind's call, since any kind may run in the pool. D1 fix round 1 (D2-8):
    // every Agent call is remembered, so a spawn the pool takes on a later read still joins its call.
    // Fix round 2: the call reads no settings. Its read only chose which calls to remember; the
    // spawn reads the choice itself.
    if (e.tool === 'Agent') {
      const given: unknown = e.effort
      const callEffort = typeof given === 'string' || typeof given === 'number' ? given : undefined
      // The whole-branch fix: an `isolation` that is not a string keeps the worktree requirement
      // (WB-6); a second call with a waiting call's id leaves only the mark that they shared it (WB-4).
      const isolation: unknown = e.isolation
      const isIsolated = isolation === 'worktree' || (isolation !== undefined && isolation !== null && typeof isolation !== 'string')
      remember(agentCalls, e.tool_use_id, agentCalls.has(e.tool_use_id) ? { isShared: true } : { effort: str(e.effort), ...(callEffort === undefined ? {} : { callEffort }), ...(isIsolated ? { isIsolated: true as const } : {}) })
    }
    // Owner item 259: any other call goes on as given, key for key. Auto mode drops its review of an
    // Agent call a hook changed, so the mod adds no name (step 4's T5d and T5d-c, withdrawn).
    if (!isChanged) return next(e)
    changedCalls.set(e.tool_use_id, false)
    try {
      return await next(e)
    } finally {
      const isSpawnSeen = changedCalls.get(e.tool_use_id)
      changedCalls.delete(e.tool_use_id)
      // Claude Code raises `agent.spawn` for each agent that the Agent tool starts, so no such event is
      // no agent. A `next` with no signal, an older Claude Code's, counts as not cut off.
      if (isSpawnSeen === false && next.signal?.aborted !== true) await setCallMark($)
    }
  }).catch(($, e, next) => (workerMark() ? next(e) : agentCallCaught(e, next)))

  // Way H (pane P6, owner item 353): one line added to the Agent tool's description, read at the
  // session's start and before each compaction of the main conversation (`readCodexLine`), never
  // here: this hook waits for nothing.
  on('tool.describe', { tool: 'Agent' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    const r = await next(e)
    if (!isCoreSwapOn() || r.description.includes(codexLine)) return r
    return { ...r, description: `${r.description}\n\n${codexLine}` }
  }).catch(($, e, next) => (workerMark() ? next(e) : (next.called ? { description: e.description } : next(e))))

  // The read is bounded (fix 1, safety I-1), as `refreshSettings` bounds its own: past
  // `CODEX_LINE_WAIT_MS` the compaction goes on with the old line, and the read's late result still
  // sets the line for the next compaction (unless a later read has begun).
  on('session.compact', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.agentId === undefined && isCoreSwapOn()) {
      await Promise.race([
        readCodexLine($, options),
        $.clock.sleep(CODEX_LINE_WAIT_MS).then(
          () => undefined,
          () => undefined,
        ),
      ])
    }
    return next(e)
  }).catch(($, e, next) => (workerMark() ? next(e) : (next.called ? Promise.reject(new Error('the compaction beneath failed')) : next(e))))

  // Pane P5: every kind `agent.offer` raises is a row of the pane's kinds table (measurement 5).
  on('agent.offer', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    noteKind((e as { agent?: unknown }).agent)
    // D1 fix round 1: a kind the engine offers, other than the mod's own, is a native type.
    noteNativeType((e as { agent?: unknown }).agent)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('agent.offer', { agent: 'subagent-roster:codex' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (!isCoreSwapOn()) return { isOffered: false }
    return next(e)
  }).catch((_$, e, next) => (workerMark() ? next(e) : ({ isOffered: false })))

  on('agent.offer', { agent: 'subagent-roster:claude' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (!isCoreSwapOn()) return { isOffered: false }
    return next(e)
  }).catch((_$, e, next) => (workerMark() ? next(e) : ({ isOffered: false })))

  // The spawn guard: the gate, governance (§11), then what the settings make the turn send (§3),
  // read at every spawn and resume. Its `.catch` refuses every call it did not hand on (item 1078).
  on('agent.spawn', async ($, raw, next) => {
    // A6 (design D5): the session this hook began in, whose told reasons a native run's toast marks. Read
    // before the mark's line, which can wait (T5-4); it reads one number of this module's memory.
    const generation = currentGeneration()
    if (workerMark() ?? (await isRosterWorker($, next))) return next.signal?.aborted === true || isRosterType(raw.subagentType) ? { deny: WORKER_REFUSAL } : next(raw)
    // C1: whether the type has its number, as this spawn found it: a start can change it during any wait below.
    // The line above changes nothing of it: a start registers a type only once the mark was read, and from
    // then on that line awaits nothing.
    const effortMark = raw.workflow === undefined || !isRosterType(raw.subagentType) ? undefined : effortMarkOf(raw.subagentType)
    // A changed call's spawn was seen (`changedCalls`), whatever this hook then answers: Claude Code let the
    // call through. It stands before every check of this hook. The line above awaits nothing here when there
    // is an entry: the call's own hook has read the worker's mark, and it is kept. A read that was cut off is
    // not kept, but then that hook had ended, and such a call is not passed on and has no entry.
    if (changedCalls.has(raw.tool_use_id)) changedCalls.set(raw.tool_use_id, true)
    // The engine left this hook at the mark's read, so its `.catch` has answered: nothing is read or
    // started, and nobody reads this answer (R-4). In a worker the line above hands nothing on (R-9).
    if (next.signal?.aborted === true) return { deny: poolCaught('') }
    noteLoaded($)
    const given = withOwnWords(raw)
    // E2 (T3-03): the session this resume came in: a claim or a move is asked as that one.
    const from = given.resume === undefined ? undefined : originOf($)
    // E2 (#135; design 7.2): a resume of a marked task is judged before anything of this hook that
    // can reach `next(e)`. Claude Code's own restore is always denied; a message of the person goes
    // on once the agent is this session's. Any other call awaits nothing here.
    const marked = markedResumeOf(given)
    if (marked !== undefined) {
      const deny = await answerMarked($, options, given, marked, from)
      if (deny !== undefined) return { deny }
    }
    // Issue #126: until this instance's first verdict, a call waits here, at most `START_WAIT_MS`
    // from its arrival (`awaitStartInFlight`): in the instance's first window, before any start
    // began (the live order), for the first start; while a start is in flight, until the newest one
    // has finished. Once a start that set the gate has ended, a later start is not waited for (the
    // named limit; the pins 6R-1 to 6R-3); one that set the gate and has not run its `ensure` yet is
    // (V2-T2-1). Nothing of the hook runs before the wait but its read of the session-end count. The
    // hook then runs once, as for a call that came after the start, with the gate and the link as
    // the start left them: no routing is decided at the wait's end (V2 Task 2, fix round 3). A call
    // whose wait reached the bound keeps that outcome to its end: it takes the startup refusal,
    // whatever a start sets meanwhile (6R-9, 6R-21), and is never handed to native (V2-T2-1). Whether
    // this call must wait is decided at once (`mustWaitAtEntry`): a call that need not wait awaits
    // nothing here, so the hook's body runs in the microtask the call came in, as at 3036eb9a
    // (6R-24). Only a call that waits awaits.
    // Release 1, way A, part B: the session-end count at this hook's entry, read before any await
    // of its own, the wait for the start included (THE LIST compares it: `isSameByList`). A terminal
    // end during that wait comes after this spawn's entry (V2-T2-4).
    const endsAtSpawn = sessionEndCount()
    const isEntryTimedOut = mustWaitAtEntry(START_WAIT_MS) ? await awaitStartInFlight($, START_WAIT_MS) : false
    // V2-T2-18: a call whose wait reached its bound is refused first: before any settings read,
    // ownership lookup, broker start or other write, and never handed to native (V2-T2-1). Only its
    // own record is started, not awaited (6R-5).
    if (isEntryTimedOut) {
      void writeLine($, eventLog, { t: 'spawnRefused', resume: given.resume?.agentId ?? null, why: given.resume === undefined ? 'notStarted' : 'noBroker' })
      return { deny: timedOutDeny(given) }
    }
    // Mode 2 (step 4): a new spawn of a built-in kind is rewritten to the Claude type before any other
    // check; any other kind that is not the mod's own runs natively (A6). Off, nothing changes. Pane P5: the
    // mode is read from the broker's store at every spawn and resume, before it is used. It is read
    // once: this hook uses this one read to its end (pane D3, fix A). It keeps it in its own variables
    // alone, so no other hook, and no `.catch`, can take it (T5-11, R-1, R-2).
    // D1 (design 5.3), `agent-tool-fields`' check: the fields every call is routed by (the type, a
    // resume's agent id) are read before anything else. A missing or mistyped one refuses the call.
    const unroutable = spawnFieldProblem(given, 'routing')
    if (unroutable !== undefined) {
      await failShape($, 'agentToolFields', `an agent.spawn came with ${unroutable} missing or mistyped`)
      void writeLine($, eventLog, { t: 'spawnRefused', resume: null, why: 'fields' })
      return { deny: fieldRefusal(unroutable) }
    }
    // A6: a new spawn's read may start the broker once; a resume's is as before.
    const read = given.resume === undefined ? await readForSpawn($, options, next.signal) : await refreshSettings($, options)
    const spawnPool = isPoolMode(read)
    const isChoiceRead = read.isModeRead
    // A6 ("Mechanism" 3): a new spawn that names no Roster type follows its own read, never a kept
    // choice (D1 fix round 1, D2-6). `line`: what its read and its call alone say, R1 to R7. `pool`: a
    // built-in spawn that the pool may take. It is rewritten, also while core swap is off, and each
    // check below that refuses it hands on `given`, the spawn as it came, with that check's line.
    // F1: a fork of the main conversation is taken too, and `given` is handed on also then: its record,
    // made at the reply, says that it is the pool's. `fork`: what its record needs beside the call.
    const outcome = read.read
    const take = given.resume === undefined && !isRosterType(given.subagentType) ? poolTake(given) : undefined
    const isFork = take?.class === 'fork'
    let line = take === undefined ? undefined : lineOf(outcome, take, given)
    let fork: { readonly transcriptPath: string; readonly spawnedAtMs: number } | undefined
    if (isFork && outcome.kind === 'pool' && line === undefined) {
      const spawnedAtMs = await spawnClock($)
      const parent = await readParentTranscript($)
      if (parent.kind === 'none') line = 'R17'
      else if (parent.kind === 'unread' || spawnedAtMs === undefined) line = 'R14'
      else fork = { transcriptPath: parent.path, spawnedAtMs }
    }
    const pool = outcome.kind === 'pool' && line === undefined ? take : undefined
    const e = pool === undefined || fork !== undefined ? given : { ...given, subagentType: CLAUDE_TYPE }
    // Set on the path that ends in the startup refusal (6R-5): its line and its record are started, not awaited.
    let isStartupRefused = false
    // The safety fix (S-3): the first exposure this hook claimed, and whether it reached its hand-off
    // to the engine. A throw before the hand-off exposed nothing, so it lets the claim go.
    let claimedExposure: Exposure | undefined
    let isHandedOff = false
    try {
      return await answer()
    } catch (x) {
      if (!isHandedOff) dropExposure(claimedExposure)
      throw x
    }

    /** The hook's answer: the spawn, and the probe's records around it. */
    async function answer() {
      if (!isProbe) return served()
      // The probe records the spawn before the mod's hook answers, then its answer (Task 1 review, M1).
      await probeFirst($, 'agent.spawn', sawSessionStart())
      const pending = await probeSpawnStart($, e)
      let r: Awaited<ReturnType<typeof serveSpawn>>
      try {
        r = await served()
      } finally {
        // A spawn whose hook threw leaves no pending entry for a later step 0 (Task 1 re-review, N5).
        dropPending(pending)
      }
      if (isStartupRefused) {
        const answered = r
        void probeSpawn($, e, answered, pending)
          .then(() => writeProbeMark($, 'agent.spawn'))
          .catch(() => undefined)
        return r
      }
      await probeSpawn($, e, r, pending)
      await writeProbeMark($, 'agent.spawn')
      return r
    }

    /** The spawn, then the event log's `agentRecord` line with what it recorded (V2 Task 1). */
    async function served() {
      const r = await serveSpawn()
      // The startup refusal starts the record and does not wait for it (6R-5).
      if (isStartupRefused) {
        void logAgentRecords($, 'spawn')
        return r
      }
      await logAgentRecords($, 'spawn')
      return r
    }

    /**
     * A6's native run of a new spawn ("Mechanism" 5; D3): `given`, the spawn as it came, is handed on
     * by `at`, a line of the table, with that line's toast. The read of the surfaces is the last await
     * before the hand-on. From the test of the signal to the hand-on nothing is awaited: the engine
     * leaves a hook at an await, so a hook it left raises no toast and hands nothing on. The pool's
     * path never comes here once its claim is won: a check that fails after that refuses (S16).
     */
    async function nativeRun(at: NativeLine) {
      const reason = isFork && at === 'R14' ? 'forkCannotStart' : LINE_REASON[at]
      const surfaces = reason === undefined ? undefined : await toastSurfaces($)
      // The engine reads this answer no more: the hook's `.catch`, or the person, answered for it. A
      // Claude Code whose `next` has no signal hands on.
      if (next.signal?.aborted === true) return { deny: poolCaught(given.subagentType) }
      const v = nativeVerdict({ routing: outcome.kind === 'unknown' ? 'unread' : outcome.kind, line: at })
      if (!v.isNative) {
        void writeLine($, eventLog, { t: 'spawnRefused', resume: null, why: v.why })
        return { deny: spawnRefusalOf(v.why, given.subagentType, undefined) }
      }
      // A6 (S-1): the call's id is read before the notice. From the notice to the hand-on nothing reads the
      // call and nothing can throw, so a call that is refused uses up no notice.
      const callId = given.tool_use_id
      if (reason !== undefined) tellNative($, reason, generation, surfaces)
      agentCalls.delete(callId)
      return handOnNative(given, undefined, () => void writeLine($, eventLog, { t: 'spawnNative', why: at })) // started, not awaited
    }

    /**
     * Hands `x` on to native, and notes what its reply names (`nativeReplyOf`). A new fork's spawn is counted
     * from right before the hand-on until its reply is noted, or it fails (F1). `handed` runs right after the
     * hand-on.
     */
    async function handOnNative(x: AgentSpawnInput, resumed: string | undefined, handed?: () => void) {
      const counted: ForkSpawn | undefined = isFork ? { route: 'native' } : undefined
      const before = lastForkTurn(resumed)
      if (counted !== undefined) noteForkSpawn(counted)
      try {
        const reply = next(x)
        handed?.()
        return nativeReplyOf(await reply, resumed, x.subagentType, { isFork, before })
      } finally {
        if (counted !== undefined) dropForkSpawn(counted)
      }
    }

    /**
     * Hands on a fork that the pool takes (F1; design 8.2, steps 5 to 7): `given`, as it came. It is bound by
     * its reply alone, so `spawn` goes into no queue a first step takes from. The caller holds the claim, and
     * nothing is awaited from its last check to the hand-on.
     */
    async function handOnFork(spawn: PendingSpawn, of: { readonly transcriptPath: string; readonly spawnedAtMs: number }) {
      const start: ForkStart = { decision: 'undecided', createKey: newCreateKey(), parentModel: given.parentModel, ...of }
      const counted: ForkSpawn = { route: 'served' }
      // Denied, thrown or with no agent: nothing of it stays, the claim included (`dropExposure`).
      const failed = () => {
        decideFork(start, 'ended')
        dropForkSpawn(counted)
        dropExposure(claimedExposure)
      }
      // Claude Code left this hook while it waited: the person stopped the call, or the hook's time ran out.
      // The claim goes and nothing is handed on, as in `nativeRun`.
      if (next.signal?.aborted === true) {
        dropExposure(claimedExposure)
        return { deny: poolCaught(given.subagentType) }
      }
      noteForkSpawn(counted)
      isHandedOff = true
      let r: Awaited<ReturnType<typeof next>>
      try {
        r = await next(given)
      } catch (x) {
        failed()
        throw x
      }
      if (r.agentId === undefined) {
        failed()
        return r
      }
      // One act: the record is there when the spawn is no longer counted.
      settleExposure(claimedExposure, r.agentId)
      // Its step came long before this reply and was refused (8.3): no record, no mark and no create follow.
      if (refusedForkIds.has(r.agentId)) {
        decideFork(start, 'ended')
        dropForkSpawn(counted)
        await writeLine($, eventLog, { t: 'forkRefused', agentId: r.agentId, toolUseId: given.tool_use_id })
        return r
      }
      const a = newAgent(r.agentId, spawn)
      a.fork = start
      a.gotName = false
      agents.set(r.agentId, a)
      dropForkSpawn(counted)
      // Right after that act. Step 0 waits for the answer, and no create is posted without it.
      start.marked = markPooledOnce($, r.agentId)
      lineStarts($, a)
      rowRuns($, r.agentId)
      await writeLine($, eventLog, { t: 'spawn', agentId: r.agentId, resume: false, background: given.background, name: given.name ?? null, toolUseId: given.tool_use_id, ...spawnDiagnostics(given), kind: a.kind })
      // A call of this hook can end with it.
      await start.marked
      return r
    }

    async function serveSpawn() {
      // A6: no broker runs (R2), or the read and the call alone say that the pool cannot take it (R1, R3 to R7).
      if (line !== undefined) return nativeRun(line)
      // A resume of a Roster agent this instance has no record of may come typed otherwise (a
      // continuation's new process typed it `general-purpose` on 2.1.325, with `$.agent.list()`
      // naming the Roster type; M2c Task 5): the list's type decides.
      // Block 1, part B: the broker is asked about every resumed id this process has no record of,
      // started first. One it knows as a pooled Claude agent is claimed below, once the spawn guard
      // admits it; while the broker cannot be started, every such resume is refused, flagged or not.
      let claimable: ClaudeAgentKnown | undefined
      if (e.resume !== undefined && !agents.has(e.resume.agentId)) {
        const k = await knownClaude($, options, e.resume.agentId)
        if (k === 'down') {
          await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume.agentId, why: 'noBroker' })
          return { deny: NO_BROKER_RESUME }
        }
        if (k !== null) {
          claimable = k
          claimables.add(e.resume.agentId)
        }
      }
      // The native-rerun guard (decision 0008): a resume of a pooled agent this process has no
      // record of would run its task again on this session's own account.
      if (claimable === undefined && e.resume !== undefined && !agents.has(e.resume.agentId)) {
        const mark = e.subagentType === CLAUDE_TYPE ? 'marked' : await readPooledMark($, e.resume.agentId)
        if (mark === 'marked' || (await listedType($, e.resume.agentId)) === CLAUDE_TYPE) {
          await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume.agentId, why: 'pooledRerun' })
          parkPooledOnce($, options, e.resume.agentId)
          return { deny: RERUN_REFUSED }
        }
        // A6 (T6-1): a mark that cannot be read may be a pooled agent's, so the owner cannot be told.
        // An agent that a new native spawn of this process started needs no mark (`spawnedNative`), and a
        // call that names the Codex type never reaches native. Nothing is parked: nothing says the agent
        // is a pooled one. Under "Pool" such an agent is refused below whatever its mark says: the same words.
        if (mark === 'unreadable' && !spawnedNative.has(e.resume.agentId) && e.subagentType !== ROSTER_TYPE) {
          const why = isChoiceRead && spawnPool ? 'notSeen' : 'markUnread'
          await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume.agentId, why })
          return { deny: spawnRefusalOf(why, e.subagentType, e.resume.agentId) }
        }
      }
      // E2: so does a resume of an agent that moved here, whose task Claude Code restored as native.
      const isListedRoster = e.subagentType !== ROSTER_TYPE && e.resume !== undefined && (agents.has(e.resume.agentId) ? agents.get(e.resume.agentId)?.movedHere !== undefined : (await listedType($, e.resume.agentId)) === ROSTER_TYPE)
      // Mode 2: a known Claude agent's resume is the mod's whatever its type; a known Codex agent's, typed
      // otherwise, is refused; any other goes on natively where its owner is known native, and under "Pool"
      // only where this process saw it start (A6, D3, P-15).
      // A known agent's mode is its spawn's record; any other resume takes this hook's own read. F1: only
      // "Pool" serves a fork, so a fork's record that this process claimed is one of it, whatever the Mode is now.
      const recordHere = e.resume === undefined ? undefined : agents.get(e.resume.agentId)
      const resumePool = recordHere?.spawnedInPool ?? (spawnPool || (recordHere !== undefined && isForkAgent(recordHere)))
      const isPoolResume = resumePool && e.resume !== undefined && agents.get(e.resume.agentId)?.engine === 'claude'
      if (!isRosterType(e.subagentType) && !isListedRoster && claimable === undefined && !isPoolResume && fork === undefined) {
        // D1 fix round 1: every hand-on to native is `nativeVerdict`'s. A known agent's own record says
        // whether it ran in the pool; with no record, only a read made now does (D2-6).
        const recorded = e.resume === undefined ? undefined : agents.get(e.resume.agentId)?.spawnedInPool
        // Fix round 2 (D2-1): a new spawn always takes the verdict here. Since A6 its read named native,
        // or is not known: `line` and `pool` took every other.
        if (e.resume === undefined || !resumePool || !agents.has(e.resume.agentId) || (recorded === undefined && !isChoiceRead)) {
          const routing = !isChoiceRead ? 'unread' : spawnPool ? 'pool' : 'native'
          const resumed = e.resume?.agentId
          const isUnowned = resumed !== undefined && !agents.has(resumed) && !notRoster.has(resumed)
          const v = nativeVerdict({ routing: recorded === false ? 'native' : routing, ...(resumed === undefined ? {} : { agentId: resumed, line: 'resume' as const }), ...(isUnowned && routing === 'native' ? { listed: await listRead($, resumed) } : {}) })
          if (!v.isNative) {
            void writeLine($, eventLog, { t: 'spawnRefused', resume: resumed ?? null, why: v.why })
            return { deny: spawnRefusalOf(v.why, e.subagentType, resumed) }
          }
          if (resumed !== undefined) noteCoreSwapCheck('foreignAgent', 'checked', 'a resume resolved its owner as native')
          // As `nativeRun`'s test: a hook the engine left hands nothing on (S17). Nothing is awaited from
          // here to the hand-on.
          if (next.signal?.aborted === true) return { deny: poolCaught(e.subagentType) }
          agentCalls.delete(e.tool_use_id)
          // The reply's agent and its type are known native only once the reply names the agent
          // (fix round 2, D2-13): a denied or thrown spawn notes nothing. Fix round 3 (D2-18): a
          // resume's reply confirms only the agent it resumed, which keeps its own type, so a resume
          // teaches no type; only a new spawn's reply does.
          return handOnNative(e, resumed)
        }
        await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume.agentId, why: 'poolResume' })
        // A record here is a Codex agent's: a known Claude agent's resume is the mod's above (T1's fix round, M4).
        return { deny: poolCodexResumeRefusal(e.subagentType) }
      }
      // D1 (design 5.3), `agent-tool-fields`' check: a call the mod routes carries the fields it binds by.
      const unbound = spawnFieldProblem(e, 'binding')
      if (unbound !== undefined) {
        await failShape($, 'agentToolFields', `an agent.spawn the mod routes came with ${unbound} missing or mistyped`)
        if (pool !== undefined) return nativeRun('R14')
        await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume?.agentId ?? null, why: 'fields' })
        return { deny: fieldRefusal(unbound) }
      }
      noteCoreSwapCheck('agentToolFields', 'checked', 'an Agent call the mod routes carried the fields it routes and binds by')
      // A6 (R8 to R14): from the check above to the claim of the first exposure, each check that refuses
      // a spawn runs a rewritten built-in one natively instead, with its line. A refusal added here
      // takes R14, unless the design gives it a line of its own.
      // What cannot start, in the words of a refusal at the gate.
      const cannot = pool !== undefined ? `the ${pool.kind} agent cannot start on your Claude account pool.` : e.subagentType === CLAUDE_TYPE || claimable !== undefined ? 'a subagent-roster:claude agent cannot start.' : 'a Codex agent cannot start.'
      // Issue #126: no start of this instance has set the gate (none was heard, or the one in flight
      // ended without a verdict). That is no verdict: the refusal says so, and waits for nothing
      // (6R-5): its line and its record are started, not awaited. A call whose wait reached its bound
      // was refused at the entry (V2-T2-18).
      if (!isGateKnown()) {
        if (pool !== undefined) return nativeRun('R14')
        isStartupRefused = true
        void writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume?.agentId ?? null, why: 'notStarted' })
        return { deny: `Subagent Roster has not finished starting in this process, so ${cannot}` }
      }
      // With core swap off, a built-in spawn that Pool rewrote runs natively before the claim (A6, R8)
      // and is refused after it. D1 (design 5.3): after a failed shape check the refusal names it.
      const offDeny = () => {
        const failure = coreSwapFailed()
        return failure !== undefined ? `Subagent Roster: core swap is off in this Claude Code process (${failure}), so ${cannot}` : `Subagent Roster: core swap is off for this Claude Code version, so ${cannot}`
      }
      if (!isCoreSwapOn()) return pool !== undefined ? nativeRun('R8') : { deny: offDeny() }
      // The safety fix (S-3), round 2: right before a hand-off to the engine, each path awaits
      // `claimExposure`, then checks its answer and core swap with `handOffRefusal` in the same
      // synchronous block as `next(e)`. A refusal there has dispatched nothing; its line may be awaited.
      const refuseHandOff = async (why: 'busy' | 'off') => {
        await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume?.agentId ?? null, why: why === 'busy' ? 'exposure' : 'coreSwapOff' })
        return { deny: why === 'busy' ? EXPOSURE_BUSY : offDeny() }
      }
      // The two conditions a Claude worker needs are not known while this check runs (pane fix round 1, V6).
      const check = startWorkerCheck()
      // The settings record (Task 5b): one redacted line per spawn and resume, before its outcome.
      const read = await readLayers($)
      // Whether WebFetch is a session tool decides how its allow rules are read (Task 5d, §3).
      const webfetch = await webFetchPresence($)
      const recordAt = { toolUseId: e.tool_use_id, resume: e.resume?.agentId ?? null }
      // A Claude spawn, or a resume of a known Claude agent, which may carry another type: `ROSTER_TYPE`
      // is admitted for a resume above (decision 0008 §5 (a)).
      const isClaude = e.subagentType === CLAUDE_TYPE || (e.resume !== undefined && isPooledClaude(agents.get(e.resume.agentId))) || claimable !== undefined || fork !== undefined
      if (read.error !== undefined) {
        // A source whose read threw counts as newly unreadable for the held state (M2c Task 2j; the Task 2i
        // re-review's M5), so the next read starts from it; the spawn is refused as before.
        noteSandboxHold(read.layers, read.unreadable)
        await writeLine($, eventLog, settingsRecord(read, [], recordAt, webfetch))
        // A6 (R9): whichever source it is, and with no throw.
        if (pool !== undefined) return nativeRun('R9')
        // A5a Task 7 (S19): a Claude worker takes the Auto rules of these three layers: one that cannot
        // be read refuses the spawn with T17. Another layer's failure throws, as before.
        if (isClaude && AUTO_RULES_SOURCES.some((source) => read.unreadable.includes(source))) {
          await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume?.agentId ?? null, why: 'autoRules' })
          return { deny: AUTO_RULES_DENY }
        }
        throw read.error.thrown
      }
      const layers = read.layers
      await settingsShapeCheck($, layers)
      // A tool list of a shape the mod does not know (remediation M4): the translation fails for the process.
      if (webfetch.shape !== undefined) await markFailed($, 'sandbox', 'toolListShape', `Claude Code's tool list answered in a shape it does not know: ${webfetch.shape}`, true)
      const refusal = policyRefusal(layers.policy, isClaude)
      if (refusal !== undefined) {
        await writeLine($, eventLog, settingsRecord(read, [], recordAt, webfetch))
        if (pool !== undefined) return nativeRun('R10')
        await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume?.agentId ?? null, why: 'policy' })
        return { deny: refusal }
      }
      const probes: ProbeRecord[] = []
      const home = await readHome($)
      const translated = await turnSettings(layers, e.permissionMode, webFetchProbe($, probes), webfetch.state, home, await denyWriteRoots($, home, e.resume === undefined ? undefined : agents.get(e.resume.agentId)?.cwd))
      const settings = failClosedSettings(translated)
      noteParity($, settings.ask)
      await writeLine($, eventLog, settingsRecord(read, probes, recordAt, webfetch))
      // What the parent ran in, before any translation (the hand-back canary reads it: RR3).
      const parentMode = e.permissionMode ?? 'default'
      // The two conditions a Claude worker needs, as the pane's Settings shows them (pane P5); the
      // sandbox's not known when the translation fell back and forced it on (V6). Drawing only.
      noteWorkerConditions({ mode: WORKER_MODES.includes(parentMode) && settings.mode === parentMode ? (parentMode as 'bypassPermissions' | 'auto') : undefined, sandboxOff: settings !== translated ? undefined : !settings.sandbox.enabled }, check)
      // A Claude worker asks nothing (decision 0008 §5 (a); A5a, D1): the parent's mode in and out, one of `WORKER_MODES`, sandbox off.
      if (isClaude) {
        const why = claudeRefusal(parentMode, settings, settings !== translated, pool?.kind ?? (e.resume === undefined ? undefined : agents.get(e.resume.agentId)?.kind), !WORKER_MODES.includes(parentMode) && await isOnDesktop($))
        if (why !== undefined) {
          if (pool !== undefined) return nativeRun(claudeRefusalLine(parentMode, settings, settings !== translated) ?? 'R14')
          await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume?.agentId ?? null, why: 'claudeMode' })
          return { deny: why }
        }
      }
      // A Workflow run that keeps its script from plugins gives its agents a placeholder for their
      // task (claude-pool step 5): no worker is started on it. The deny is what `agent()` throws.
      // Keyed on the field's presence, whatever its shape (the review of Task 1, M5).
      if (isClaude && e.workflow !== undefined && e.prompt === WITHHELD_PROMPT) {
        if (pool !== undefined) return nativeRun('R14')
        await writeLine($, eventLog, { t: 'spawnRefused', resume: null, why: 'withheld' })
        return { deny: WORKFLOW_WITHHELD }
      }
      // A denyWrite entry the Codex agent's sandbox cannot carry (M2c Task 7h, A4): no agent starts
      // and no turn runs, never one that could write it.
      if (settings.refusal !== undefined) {
        if (pool !== undefined) return nativeRun('R14')
        await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume?.agentId ?? null, why: 'denyWrite' })
        return { deny: settings.refusal }
      }
      // A5a Task 7 (D11, S17, S19): a Claude worker starts with the Auto rules of the layers user, flag
      // and policy, joined; what cannot be joined, or is over the bound, refuses the spawn with T17.
      const autoJoin: ReturnType<typeof joinAutoRules> = isClaude ? joinAutoRules(layers) : {}
      if ('deny' in autoJoin) {
        if (pool !== undefined) return nativeRun('R9')
        await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume?.agentId ?? null, why: 'autoRules' })
        return { deny: autoJoin.deny }
      }
      const startSettings = withAutoRules(settings, autoJoin.rules)
      const mode = settings.mode
      if (e.resume !== undefined) {
        // Safety fix round 2 (S-8): the awaited setup (the claim of a pooled agent, its record, the
        // spawn line) comes first; then the slot's claim and the final check; then only sync setup and
        // the hand-off. A refusal at the check takes back nothing, because nothing reversible ran.
        let known = agents.get(e.resume.agentId)
        // Block 1, part B: the spawn guard admitted it; the claim makes the agent this session's, and
        // its turn resumes it on its own folder. A claim the broker refuses runs nothing here.
        if (known === undefined && claimable !== undefined) {
          const c = await claimClaude($, options, e.resume.agentId, from)
          if (c === undefined) {
            await writeLine($, eventLog, { t: 'spawnRefused', resume: e.resume.agentId, why: 'claimRefused' })
            return { deny: RERUN_REFUSED }
          }
          const claimed = newAgent(e.resume.agentId, undefined)
          // The name its call gave (fix round 1 of owner item 259, F1): the terminal row draws it
          // (A4, Task 5), and Desktop's rail keeps the engine's row for it.
          claimed.name = e.name
          claimed.engine = 'claude'
          // F1 (design 8.5, 6): a fork's, by the event's type or its flag. Whoever sends the message, the pool has main forks only.
          if (isForkSpawn(e)) claimed.kind = FORK_TYPE
          claimed.brokerId = c.agentId
          claimed.threadId = c.threadId
          claimed.toolUseId = e.tool_use_id
          claimed.background = e.background
          const cursor = Number(c.cursor)
          claimed.transcript = newTranscript(c.threadId, Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : 0)
          await markPooled($, claimed.agentId).catch(() => undefined)
          agents.set(claimed.agentId, claimed)
          wakePlaceWaits()
          await writeLine($, eventLog, { t: 'claudeClaimed', agentId: claimed.agentId, brokerId: c.agentId })
          known = claimed
        }
        // An agentId this process has no record of: another process started it (Task 5f.3; §13).
        // Its turn fails at step 0 with no broker call; the spawn itself goes on, so it never falls
        // through to the stand-in model.
        const a = known ?? { ...newAgent(e.resume.agentId, undefined), name: e.name, isForeign: true }
        // Since V2 (Task 1) nothing is claimed from another process: its answer is the foreign one.
        if (known === undefined) {
          agents.set(a.agentId, a)
          wakePlaceWaits()
        }
        await writeLine($, eventLog, {
          t: 'spawn',
          agentId: a.agentId,
          resume: true,
          ...(a.isForeign === true ? { foreign: true } : {}),
          ...(isListedRoster ? { listedType: ROSTER_TYPE, spawnType: e.subagentType } : {}),
          // The resume's prompt by length only (the Task 5 remediation, R2: a continuation's is empty).
          promptLength: typeof e.prompt === 'string' ? e.prompt.length : null,
          background: e.background,
          toolUseId: e.tool_use_id,
          ...spawnDiagnostics(e),
        })
        // The safety fix (S-3), round 2: the claim, then the final check, in the same synchronous
        // block as the sync setup and the hand-off.
        const held = await claimExposure($, a.agentId)
        const handOff = handOffRefusal(held)
        if (handOff !== undefined) return refuseHandOff(handOff)
        claimedExposure = held as Exposure | undefined
        // The turn's start (Task 5f.3b, re-review R3): what an earlier TaskStop left is reset.
        resetStaleStop(a)
        // The row (step 4, part B; owner item 259; plan A4): every agent's run holds the redraw timer, named or not.
        if (holdsRow(a)) rowRuns($, a.agentId)
        // A5a Task 8 (D5; S8): the resume's spawn names the mode; "a Not Bypass reading was seen" starts
        // over. Fix round 4: it begins a spawn period, the one its pending turn's mode is chosen in.
        const period = a.engine === 'claude' && a.isForeign !== true ? noteSpawnMode(a, mode) : undefined
        a.pending = { prompt: e.prompt, mode, parentMode, toolUseId: e.tool_use_id, isResume: true, settings: startSettings, period }
        // "The wake as native": the agent's engine turn runs from here to its `turn.complete`.
        a.engineTurn = true
        isHandedOff = true
        // Safety fix round 2 (S-7): whatever the reply, the slot is this agent's until its step 0.
        return next(e)
      }
      const joined = agentCalls.get(e.tool_use_id)
      agentCalls.delete(e.tool_use_id)
      // D1 fix round 1 (D2-8): a new spawn the mod routes (not a Workflow agent's) whose tool call id
      // joins no Agent call is refused: its call's settings would be dropped. Fix round 2: from the
      // first spawn on, a reload mid-call included (design 5.3: the call and its spawn share
      // `tool_use_id`). F1: a fork that a person's command started has no Agent call, and an empty id.
      if (joined === undefined && workflowOf(e) === undefined && !(fork !== undefined && e.tool_use_id === '')) {
        if (pool !== undefined) return nativeRun('R14')
        await writeLine($, eventLog, { t: 'spawnRefused', resume: null, why: 'noJoin' })
        return { deny: JOIN_MISSING }
      }
      // The whole-branch fix (WB-4): two calls shared this id, so neither's settings are known to be this spawn's.
      if (joined?.isShared === true) {
        if (pool !== undefined) return nativeRun('R14')
        await writeLine($, eventLog, { t: 'spawnRefused', resume: null, why: 'sharedJoin' })
        return { deny: JOIN_AMBIGUOUS }
      }
      // The run of a Workflow's spawn (claude-pool step 5), for both types: a spawn that joins no Agent
      // call and names its run.
      const workflow = joined === undefined ? workflowOf(e) : undefined
      // A5a (design D8, S12): a new Codex spawn's first lines are read from its own prompt here, and
      // a bad form line refuses the spawn: it never runs on the default model, and the refusal quotes
      // nothing. A resume's prompt is plain text (above).
      // C1: a Workflow's script can name the model in `model` too. The rules for it and a first line are
      // those of an Agent call. The call that `moveCodexName` gives is not used: no `model` of such a
      // spawn is changed. An Agent call's own `model` is on the first line already (the `tool.call` hook).
      const script = workflow !== undefined && e.subagentType === ROSTER_TYPE && e.model !== undefined ? moveCodexName({ subagent_type: ROSTER_TYPE, prompt: e.prompt, model: e.model }) : undefined
      if (e.subagentType === ROSTER_TYPE && (script !== undefined || typeof e.prompt === 'string')) {
        const deny = script === undefined ? readFirstLines(e.prompt).deny : script.deny
        if (deny !== undefined) {
          await writeLine($, eventLog, { t: 'spawnRefused', resume: null, why: deny === NAME_DENY ? 'model' : 'firstLine' })
          return { deny }
        }
      }
      // The safety fix (S-3), round 2: the claim, then the final check, with no await from the check
      // to the hand-off.
      const held = await claimExposure($, undefined)
      // A6: such an answer took nothing, so a rewritten built-in spawn can still run natively. Any other
      // goes to the last check, and what that refuses stays refused (S16).
      if (pool !== undefined && (held === 'busy' || held === 'off')) return nativeRun(held === 'busy' ? 'R14' : 'R8')
      const handOff = handOffRefusal(held)
      if (handOff !== undefined) return refuseHandOff(handOff)
      claimedExposure = held as Exposure | undefined
      const spawn = spawnRecordOf(e, joined, { endsAtSpawn, mode, parentMode, settings: startSettings, spawnPool, kind: pool?.kind, ...(fork === undefined ? {} : { isFork: true as const }) })
      // F1: no first step takes a fork's record, so its claim is tied to no spawn.
      if (fork !== undefined) return handOnFork(spawn, fork)
      if (claimedExposure !== undefined) claimedExposure.spawn = spawn
      // From here on a Workflow's record goes by its own reply alone, and its answer is handed over as a
      // structured result.
      if (workflow !== undefined) {
        spawn.workflow = workflow
        spawn.effortMark = effortMark
      }
      if (script !== undefined) spawn.codexAsk = { ...spawn.codexAsk, model: script.model }
      // A4b: the header of the agent's own view reads the model that Claude Code starts the agent with, so
      // the spawn takes the name that its own prompt names: the one its create asks for. The record says
      // so before the rivals are looked for, since two spawns that differ in it are not equal.
      // C1: a script's own `model` is that name already, so the spawn goes on as the same object, also
      // while the note is set. Only a name given here, to a spawn that came in with none, can set the note.
      const name = script !== undefined || isNameRefused ? undefined : spawn.codexAsk?.model
      if (script !== undefined || name !== undefined) spawn.gotName = true
      if (name !== undefined && e.model === undefined) spawn.mayNote = true
      // P6 fix 3 (owner item 373): a spawn beside another of its engine with its prompt, both still
      // waiting for their replies, that differs from it by THE LIST (`isSameByList`) is contested,
      // both of them: each keeps the other among its rivals.
      if (workflow === undefined) {
        for (const s of waitingSpawns) {
          if (s.engine === spawn.engine && s.workflow === undefined && s.prompt === spawn.prompt && !isSameByList(s, spawn)) {
            ;(s.rivals ??= []).push(slotOf(spawn))
            ;(spawn.rivals ??= []).push(slotOf(s))
          }
        }
        // Merge task, part 2: a call of its prompt whose reply named no agent may still step, late; it
        // is this spawn's rival when they differ by THE LIST. Merge task, fix round 1, A: this spawn's
        // reply does not let it go; a kept one's entry ended, so it differs from this spawn.
        for (const slot of lateSteps) {
          const s = slot.s
          if (isLateOf(s, spawn.engine, spawn.prompt) && (isKeptLate(s) || !isSameByList(s, spawn))) (spawn.rivals ??= []).push(slot)
        }
      }
      // E2 (#135; design 7.1): the mark goes on the task here, before the engine makes it. A Workflow
      // agent's description is not the mod's to change, and no restore names one.
      if (e.subagentType === ROSTER_TYPE && workflowOf(e) === undefined) spawn.mark = newMark()
      pendingSpawns.push(spawn)
      waitingSpawns.push(spawn)
      isHandedOff = true
      // A spawn that throws has no agent: its record is consumed as a reply's that names none (P6 fix 4).
      // Safety fix round 2 (S-7): a throw, or a reply that names no agent, leaves the exposure held:
      // that call may still step, late (`consumeUnnamed`). Only evidence closes it.
      const handed = spawn.mark === undefined && name === undefined ? e : { ...e, ...(spawn.mark === undefined ? {} : { description: withMark(e.description, spawn.mark) }), ...(name === undefined ? {} : { model: name }) }
      let r: Awaited<ReturnType<typeof next>>
      if (spawn.mayNote === true) namedWaits.add(spawn)
      try {
        r = await Promise.resolve(next(handed)).catch((x: unknown) => {
          consumeUnnamed(spawn)
          throw x
        })
        // A4b: a deny can be over the name that the mod gave, and nothing tells it from another one. The
        // spawn is not sent again. A spawn that was cut off says nothing of the name, and neither does a throw.
        if (r.deny !== undefined && spawn.mayNote === true && next.signal?.aborted !== true) isNameRefused = true
        // The agent that this reply names can have ended in an error already.
        if (r.agentId !== undefined && spawn.mayNote === true && errorEnds.has(r.agentId)) isNameRefused = true
      } finally {
        // On every way out, a throw too. Nothing is awaited from here until the agent's record says what it got.
        namedWaits.delete(spawn)
        if (namedWaits.size === 0) errorEnds.clear()
      }
      if (r.agentId === undefined) consumeUnnamed(spawn)
      else {
        settleExposure(claimedExposure, r.agentId)
        // The reply names its agent: its record is this spawn, whole (P6 fix 3, finding 2), whichever
        // pending spawn another step took. Its first step may already have bound it: the record
        // stays, and takes the reply's name (owner item 259). The name serves the addressing; the
        // row reads the engine's.
        const bound = agents.get(r.agentId)
        namedChildOf.set(spawn, r.agentId)
        consumeAtReply(spawn, bound)
        // Release 1, part Y (the safety review's third finding): a reply that comes after its entry's
        // terminal end compacts its slot, so a sibling's rival edge keeps no ended record whole; the
        // kept one keeps the child the reply named (`isNamedElsewhere`). Its own agent keeps its record.
        const slot = slots.get(spawn)
        if (slot !== undefined && spawn.endsAtSpawn !== undefined && spawn.endsAtSpawn < terminalEndMark) compactSlot(slot, spawn)
        if (bound === undefined) {
          agents.set(r.agentId, newAgent(r.agentId, spawn))
          wakePlaceWaits()
          lineStarts($, agents.get(r.agentId)!) // the line's spawn time and timer (Task K1)
        } else bound.name = e.name
        // The row (part B): held by the record, the test its release reads (T1's fix round, M-3), once
        // the reply named it (fix round 3). Plan A4: a name no longer lets go of it.
        const named = agents.get(r.agentId)
        // A4b: a step that was not told apart made its record with no spawn: the reply says what this agent got.
        if (named !== undefined) {
          named.gotName = spawn.gotName === true
          named.mayNote = spawn.mayNote
        }
        if (named !== undefined && spawn.mark !== undefined) named.mark ??= spawn.mark
        if (holdsRow(named)) rowRuns($, r.agentId)
        await writeLine($, eventLog, { t: 'spawn', agentId: r.agentId, resume: false, background: e.background, name: e.name ?? null, toolUseId: e.tool_use_id, ...spawnDiagnostics(e), ...(pool === undefined ? {} : { kind: pool.kind }), ...(workflow === undefined ? {} : { workflow: { runId: workflow.runId, agentIndex: workflow.agentIndex } }) })
      }
      return r
    }
  }).catch(($, raw, next) => {
    // Handed on already: a second `next` answers with the outcome that exists, and runs nothing again.
    // It stands first, and reads nothing of the event (R-13).
    if (next.called) return next(raw)
    const refusal = caughtRefusal($, raw)
    return refusal === undefined ? next(raw) : { deny: refusal }
  })

  on('turn.start', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    // Release 1, part Z (the re-review's finding 2): the entry and its session-end count are set
    // before the first await, so a terminal end during the probe's awaits retires it.
    if (e.agentId !== undefined && !notRoster.has(e.agentId)) turnTexts.set(e.turnId, { text: e.text, endsAtStart: sessionEndCount() })
    // D1 fix round 2: the turn's owner, for every turn, before any await (`stepOwnerOf`).
    noteTurnOwner(e.turnId, e.agentId)
    if (isProbe) {
      await probeFirst($, 'turn.start', sawSessionStart())
      await probeTurnStart($, e)
    }
    // "The wake as native": the agent's engine turn runs from its `turn.start` too.
    const own = e.agentId === undefined ? undefined : agents.get(e.agentId)
    if (own !== undefined) own.engineTurn = true
    // A main-loop turn writes the event log's `agentRecord` line (V2 Task 1).
    if (e.agentId === undefined) await logAgentRecords($, 'turn.start')
    // "The wake as native": a wake the person's Stop held is sent again at the main loop's next turn.
    if (e.agentId === undefined) resendWakes($)
    return next(e)
  })

  // The native-rerun guard (decision 0008). Matched to calls made inside an agent's loop (a query,
  // the mod's own mirrored checks among them, and the main loop's calls carry no `agentId`) of any
  // tool but the mod's own (their own checks below refuse a call from anything but a Roster agent's
  // own step), so nothing else meets this hook; every other agent's call goes on unchanged. When the
  // check beneath fails after it was handed on, that failure stands (the engine fails the check
  // closed), never a second hand-on.
  on('tool.check', { agentId: /./, tool: /^(?!mcp__subagent-roster__)/ }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    // A pooled agent this process has no record of, which Claude Code resumed as a native agent, runs
    // no tool here. Block 1, part B: with no mark and no listed type, the broker is asked (its answer
    // kept per id); while it cannot be started, the mark and the listed type alone decide, as before.
    // A6 (WB-1): a mark that cannot be read may be a pooled agent's. An agent that a new native spawn of
    // this process started needs none, nor one whose record came during the reads. Nothing is parked or
    // kept: the next call reads again.
    // F1: a fork that the pool has runs none here either, with a record or without (`checkCall`).
    return checkCall($, e, options, 'every', () => next(e))
  }).catch(($, e, next) => {
    if (workerMark()) return next(e)
    const reason = caughtDeny(e.agentId)
    if (reason !== undefined) return { decision: 'deny', reason }
    return next.called ? Promise.reject(new Error('the check beneath failed')) : next(e)
  })

  // The carriers' checks: allowed for a Roster agent's own pending carrier call, denied otherwise,
  // so no ask is raised for it (a mod tool is an ask by default, row 61). One hook per carrier, each
  // on its literal name (the Codex type's, and the `subagent-roster:claude` type's: decision 0008 §5 (a)).
  on('tool.check', { tool: 'mcp__subagent-roster__Codex' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    return checkCall($, e, options, 'listed', () => checkCarrier($, e, next, "Subagent Roster: the Codex tool runs only inside a Roster agent's own step."))
  }).catch((_$, e, next) => (workerMark() ? next(e) : ({ decision: 'deny', reason: isCaughtFork(e.agentId) ? FORK_DENY : "Subagent Roster: the Codex tool's check failed." })))

  on('tool.check', { tool: 'mcp__subagent-roster__Claude' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    return checkCall($, e, options, 'listed', () => checkCarrier($, e, next, "Subagent Roster: the Claude tool runs only inside a Roster agent's own step."))
  }).catch((_$, e, next) => (workerMark() ? next(e) : ({ decision: 'deny', reason: isCaughtFork(e.agentId) ? FORK_DENY : "Subagent Roster: the Claude tool's check failed." })))

  // A Workflow agent's structured result the engine refused (step 5, Task 6): the result of the
  // relay's own call (its `tool_use_id`) that is an error starting `SCHEMA_REFUSAL` is recorded, and
  // the next re-entry retries. A check's deny (`Permission to use StructuredOutput denied …`), any
  // other error and any other call are not. A Workflow agent of either type; every result passes as it is.
  on('tool.call', { tool: STRUCTURED_OUTPUT_TOOL } as never, (async ($: EngineInterface, e: { agentId?: string; tool_use_id?: unknown }, next: ((x: unknown) => Promise<unknown>) & { readonly signal?: AbortSignal }) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    const r = await next(e)
    const a = e.agentId === undefined ? undefined : agents.get(e.agentId)
    if (a?.workflow === undefined) return r
    const text = schemaRefusalOf(r)
    const isRelay = e.tool_use_id !== undefined && e.tool_use_id === a.relayCallId
    if (text !== undefined && isRelay) a.refusal = text
    await writeLine($, eventLog, { t: 'workflowCall', agentId: a.agentId, isRelay, refused: text !== undefined })
    return r
  }) as never)
  on('tool.call', { tool: 'mcp__subagent-roster__Codex' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    return serveCarrier($, e, next, options, "Subagent Roster: the Codex tool runs only inside a Roster agent's own step.", CARRIER_RESULT)
  }).catch(($, e, next) => (workerMark() ? next(e) : failCarrier(e, next.error, CARRIER_RESULT)))

  on('tool.call', { tool: 'mcp__subagent-roster__Claude' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    return serveCarrier($, e, next, options, "Subagent Roster: the Claude tool runs only inside a Roster agent's own step.", CLAUDE_CARRIER_RESULT)
  }).catch(($, e, next) => (workerMark() ? next(e) : failCarrier(e, next.error, CLAUDE_CARRIER_RESULT)))

  on('turn.step', async function* ($, e, next) {
    // A6b: the session this hook began in, whose told reasons the toast of a native run marks. Read
    // before the mark's line, which can wait; it reads one number of this module's memory.
    const generation = currentGeneration()
    if (workerMark() ?? (await isRosterWorker($, next))) return yield* next(e)
    if (e.agentId !== undefined) noteLoaded($)
    // D1 fix round 1 (D2-9): a turn whose step this hook saw, whatever it answered. Fix round 2: any
    // turn whose owner is recorded. The whole-branch fix (WB-5): only its step 0 counts, so a turn
    // whose first step the stand-in model may have taken is the one exposure, though a later step
    // came here.
    if (typeof e.turnId === 'string' && e.index === 0 && turnOwners.has(e.turnId)) steppedTurns.add(e.turnId)
    // The safety fix (S-1): a step that names an agent, in a turn whose start named none, makes the
    // turn that agent's, before any await. S-3: a step 0 settles its agent's first exposure.
    noteStepOwner(e)
    if (e.index === 0) noteStepSeen(e)
    try {
      return yield* stepOf()
    } finally {
      // The event log's `agentRecord` line after each Roster step (V2 Task 1). A fork's answer is its step's
      // last act (F1, design 8.4), so its line went out before it.
      const a = e.agentId === undefined ? undefined : agents.get(e.agentId)
      if (a !== undefined && !isForkAgent(a)) await logAgentRecords($, 'step')
    }

    async function* stepOf(): Step {
      // D1 (design 5.3): a step of a turn refused before any binding is refused again (a re-entry).
      const refused = refusedSteps.get(refusedKey(e))
      if (refused !== undefined) return yield* refuseStep($, e, refused, 'refusedTurn')
      const owner = stepOwnerOf(e)
      // The whole-branch fix (WB-2): a step that names another agent than the one its turn's start
      // named is no one's: refused, and the contract is broken (`stepShape`).
      if (owner.kind === 'conflict') return yield* refuseStep($, e, STEP_OWNER_CONFLICT, "a step named another agent than its turn's start", 'stepShape')
      // D1, `core-swap-step`'s check: a step that carries an agent id, of an agent not known to be
      // another's, has the shape the mod reads, or fails its turn and turns core swap off. The
      // whole-branch fix (WB-3): so does a step with neither id while a subagent's turn is live.
      if (owner.kind === 'ambiguous' || (e.agentId !== undefined && !(typeof e.agentId === 'string' && notRoster.has(e.agentId)))) {
        const problem = stepShapeProblem(e)
        if (problem !== undefined) return yield* refuseStep($, e, stepShapeRefusal(problem), `a step came in another shape: ${problem}`, 'stepShape')
        noteCoreSwapCheck('stepShape', 'checked', 'a step came in the shape the mod reads')
      }
      // D1, a missing agent id: a step with none, of a turn a subagent started (its `turn.start`
      // named it), is that agent's (`stepOwnerOf`), never the main loop's. Fix round 2 (D2-12): at
      // every step, not only the first. It goes on only when that agent is recorded native.
      if (e.agentId === undefined && (owner.kind === 'agent' || (e.index === 0 && (turnTexts.has(e.turnId) || endedTurns.has(e.turnId))))) {
        if (e.index === 0) takeTurnText(e.turnId)
        if (nativeVerdict(ownerEvidence(owner)).isNative && owner.kind === 'agent') return yield* next(e)
        if (e.index === 0) return yield* refuseStep($, e, STEP0_NO_AGENT_ID, "a subagent's first step came with no agent id", 'spawnBinding')
        return yield* refuseStep($, e, STEP_NO_AGENT_ID, "a later step of a subagent's turn came with no agent id", 'stepShape')
      }
      // Merge task, part 3: step zero takes its turn's text before any await, once; a later step,
      // a refusal and a throw find nothing left to retire.
      const turnText = e.index === 0 ? takeTurnText(e.turnId) : undefined
      if (isProbe) {
        await probeFirst($, 'turn.step', sawSessionStart())
        await probeStep0($, e, ROSTER_TYPE)
      }
      // Read before any await of this step (M2c Task 7h, lifecycle/REV2): a session end during the
      // step's reads is one its create must see.
      const endsAtStep = sessionEndCount()
      const from = e.index === 0 && e.agentId !== undefined ? originOf($) : undefined
      const id = e.agentId
      // One turn of the microtasks, as before F1: a signal that aborts as the step comes is seen below.
      await Promise.resolve()
      if (id === undefined) {
        // Fix round 2: an id-less step's owner is `stepOwnerOf`'s; only the main loop, or an unseen turn, is
        // the main loop's. D1 fix round 1: the step goes on only on `nativeVerdict`'s word.
        const v = nativeVerdict(ownerEvidence(stepOwnerOf(e)))
        return v.isNative ? yield* next(e) : yield* refuseStep($, e, STEP_UNOWNED, v.why)
      }
      const isFirst = e.index === 0
      let read: WhoseRead = {}
      // A6b: one bound for the reads, the question, the toast's own read and the waits, counted from the first of them.
      let bound: Promise<typeof BOUND> | undefined
      let ask: StepAsk | undefined
      const boundNow = () => (bound ??= boundOf($))
      /** The step's own reservation, when it is the first arrival of a fork's step. */
      let slot: StepSlot | undefined
      /** What was read before a wait counts for nothing after it. The list result alone is kept, for a later read that fails. */
      const readAnew = (): WhoseRead => (read.listed === undefined ? {} : { last: { listed: read.listed, entry: read.entry } })
      let isPast = false
      /** The broker was asked, and nothing was awaited since its answer. */
      let isAsked = false
      let isByText = false
      // Whose step it is (F1, design 8.3). `whoseNow` answers, and the step acts on the answer before
      // anything is awaited. After each await it asks again from the start.
      for (;;) {
        const w = whoseNow(id, read, isFirst)
        // A throw from here on is not one of the type's read. A reloaded agent's step keeps the mark to its end.
        if (w.kind === 'more' ? w.need === 'broker' : w.kind !== 'rosterType' || isFirst) unresolved.delete(id)
        if (w.kind === 'more') {
          // A6: a step that Claude Code left during its first reads asks the broker nothing, and starts none.
          if (w.need === 'broker' && next.signal?.aborted === true) {
            if (slot !== undefined) dropStep(id, slot)
            return yield* notOwnEnd(e)
          }
          const until = boundNow()
          ask ??= { options, shown: Promise.race([toastSurfaces($), until]), isFirst }
          await whoseRead($, id, read, w.need, ask, until)
          isAsked = w.need === 'broker'
          continue
        }
        // A6: a step of an agent with no record, which the engine left (the hook's `.catch`, or the person,
        // answered for it), runs nothing, refuses no turn and fails no check. A6b: one that it left during
        // its question is no one's, also when a record came meanwhile.
        const isLeft = (isAsked || (w.kind !== 'agent' && w.kind !== 'rosterType')) && next.signal?.aborted === true
        isAsked = false
        if (isLeft) {
          if (slot !== undefined) dropStep(id, slot)
          return yield* notOwnEnd(e)
        }
        const isFork = w.kind === 'agent' ? isForkAgent(w.agent) : w.kind === 'notPlaced' || isNativeFork(id) || isListedFork(read.listed)
        if (isFork && slot === undefined) {
          // The first arrival of a fork's step reserves it. A repeat gets the first one's answer (8.1).
          const j = joinStep(id, e.turnId, e.index)
          if (j.kind === 'replay') return yield* replayStep(j.answer)
          if (j.kind === 'busyNative') return yield* turnedAway($, e, forkFailureText(undefined), 'repeatInFlight')
          if (j.kind === 'wait') {
            if (isPast) return yield* turnedAway($, e, forkFailureText(w.kind === 'agent' ? w.agent : undefined), 'repeatPastBound')
            isPast = (await Promise.race([j.until, boundNow()])) === BOUND
            if (!isPast) read = readAnew()
            continue
          }
          slot = reserveStep(id, e.turnId, e.index)
        } else if (!isFork && slot !== undefined && w.kind !== 'refusedId') {
          dropStep(id, slot)
          slot = undefined
        }
        // A kept id refuses each step, but this very step may have its answer already: a repeat gets that one (8.1).
        if (w.kind === 'refusedId' && slot === undefined) {
          const j = joinStep(id, e.turnId, e.index)
          if (j.kind === 'replay') return yield* replayStep(j.answer)
        }
        // Another step of this turn may have been refused during the reads: the turn stays refused.
        const refusedMeanwhile = slot !== undefined || w.kind === 'agent' ? refusedSteps.get(refusedKey(e)) : undefined
        if (refusedMeanwhile !== undefined) {
          if (slot !== undefined) publishStep(id, slot, refusalAnswer(e, refusedMeanwhile))
          return yield* refuseStep($, e, refusedMeanwhile, 'refusedTurn')
        }
        if (w.kind === 'agent') {
          const a = w.agent
          // P6 fix 3 (finding 1): the spawn's reply came during the reads. It named this agent, so its record
          // is this agent's own, whole: the step takes nothing else.
          if (isFirst && !isByText && read.marking !== undefined && read.broker === undefined) noteCoreSwapCheck('spawnBinding', 'checked', "a step 0 bound to its spawn by the agent id the spawn's reply named")
          if (slot === undefined) return yield* agentStep(a, turnText, endsAtStep, from)
          // A later step while the start is open ends it: nothing of the start may go on beside that step.
          if (!isFirst && a.fork !== undefined) decideFork(a.fork, 'ended')
          // A start that ended before its step 0 came has no text yet: the start itself gives it.
          if (a.fork?.decision === 'ended' && (!isFirst || a.lastReport !== undefined)) {
            publishStep(id, slot, refusalAnswer(e, forkFailureText(a)))
            return yield* turnedAway($, e, forkFailureText(a), 'forkEnded')
          }
          // A fork's answer is given whole, so that a repeat gets the same one.
          const ends = forkEnds(a)
          let built = await wholeAnswer(agentStep(a, turnText, endsAtStep, from))
          if (a.fork?.cleanText !== undefined) {
            // Its start failed, and no worker got its task: Claude Code runs it, when that still holds. The
            // surfaces are read before the check, so that nothing is awaited from there to `next`.
            const surfaces = await toastSurfaces($)
            const mine = whoseNow(id, {}, isFirst)
            if (mine.kind === 'agent' && mine.agent === a && forkToNative($, e, a, a.fork, slot, generation, surfaces)) {
              try {
                return yield* next(e)
              } finally {
                endNext(slot)
              }
            }
            built = await wholeAnswer(endFailedFork($, e, a, a.fork, a.fork.cleanText))
          }
          // The step's `agentRecord` line, which any other agent's step writes after its answer.
          await logAgentRecords($, 'step').catch(() => undefined)
          return yield* giveForkAnswer(e, a, slot, built, ends)
        }
        if (w.kind === 'rosterType') {
          if (!isFirst) return yield* reloadedStep(id, read.entry?.type === CLAUDE_TYPE)
          // It makes the record, and the next answer is that record.
          await rosterAgentOf($, id, read.entry!, turnText)
          isByText = true
          continue
        }
        let refusal: Refused | undefined
        if (w.kind === 'refusedByList') refusal = w.refused
        else if (w.kind === 'refusedId') refusal = { refused: forkFailureText(undefined), why: 'refusedId' }
        else if (w.kind === 'protected') {
          // A6b: a row takes the agent out of `notRoster`, so that its next turn comes here again. Nothing is parked.
          if (w.why === 'pooled') notRoster.delete(id)
          keepHeldFork(id, w.why, read)
          refusal = stepRefusalOf(w.why, isFirst)
        } else if (w.kind === 'notPlaced') {
          if (!isPast) {
            // Registered here: a reply that comes from now on wakes it.
            isPast = (await Promise.race([awaitForkReply(), boundNow()])) === BOUND
            // The end of the time: one more look at the list. A reply: what was read before it counts for nothing.
            if (isPast) await readLastList($, id, read)
            else read = readAnew()
            continue
          }
          // No reply and no more time: the last list result decides. A fork that is to be served may be this
          // agent, and an agent that is not listed may be anyone's.
          if (!w.isListed) refusal = stepRefusalOf('unlisted', isFirst)
          else if (outstandingForks().served > 0) refusal = { refused: STEP_UNOWNED, why: 'forkNotPlaced' }
        }
        if (refusal !== undefined) {
          // While a fork that is to be served has no reply, its reply may name this agent: it then finds the id refused.
          if (outstandingForks().served > 0 && !isListedOther(read.listed) && !replyConflicts.has(id)) refusedForkIds.add(id)
          if (slot !== undefined) publishStep(id, slot, refusalAnswer(e, refusal.refused))
          return yield* refuseStep($, e, refusal.refused, refusal.why, refusal.fail)
        }
        // Handed on. The agent is recorded as native first: a fork for this turn alone, and any other agent for
        // good. With no answer of the broker the person is told, once the agent is new here.
        const isNew = !notRoster.has(id)
        if (slot === undefined) notRoster.add(id)
        else if (!keepNative(id, e.turnId, notRoster)) {
          dropStep(id, slot)
          return yield* notOwnEnd(e)
        }
        if (isNew && read.broker === 'noAnswer') tellNative($, 'noBroker', generation, read.surfaces)
        if (next.signal?.aborted === true) {
          if (slot !== undefined) dropStep(id, slot)
          return yield* notOwnEnd(e)
        }
        if (slot === undefined) return yield* next(e)
        claimNext(slot)
        try {
          return yield* next(e)
        } finally {
          endNext(slot)
        }
      }
    }

    /** The later step of a listed Roster agent this process has no record of (a mod reload mid-turn, row 118; Task 5f.3). */
    async function* reloadedStep(id: string, isClaude: boolean): Step {
      // The words of the type the agent is listed with (claude-pool step 5, Task 3, B1).
      const w = isClaude ? CLAUDE_WORDS : CODEX_WORDS
      // A transient record, never stored (it has no broker id): no broker call, usage null (§13).
      // Read again at every step: under the hand-back contract its failure is handed back (Task
      // 5h.A), and a refused one is retried at most MAX_HANDBACK_TRIES times in this turn; when the
      // messages cannot be read it ends on end_turn, and the engine's bounces follow (a known limit).
      const transient: RosterAgent = { ...newAgent(id, undefined), isForeign: true }
      await writeLine($, eventLog, { t: 'unrecorded', agentId: transient.agentId, turnId: e.turnId, step: e.index, why: 'reloaded' })
      await detectHandback($, e, transient)
      const key = `${transient.agentId} ${e.turnId}`
      const tries = reloadedTries.get(key) ?? 0
      if (transient.handback === 'armed' && tries >= MAX_HANDBACK_TRIES) transient.handback = 'off'
      if (transient.handback === 'armed') remember(reloadedTries, key, tries + 1)
      const out = yield* finalStep($, e, transient, takeLines(transient.transcript), RELOADED(w), null)
      unresolved.delete(transient.agentId)
      return out
    }

    /** The step of an agent with a record. It begins in the synchronous step in which it is called. */
    async function* agentStep(a: RosterAgent, turnText: string | null | undefined, endsAtStep: number, from: ReturnType<typeof originOf> | undefined): Step {
      if (e.index === 0) {
        // Before any field of the agent is written, and with no wait before the turn is marked as taken.
        if (isRepeatedStepZero(e, a)) return yield* repeatedStepZero(e, a)
        stepZeroTurns.set(a, e.turnId)
        if (a.pending !== undefined) takenTurns.add(a.pending)
        a.endsAtStep = endsAtStep
        if (a.from !== undefined && a.from.session.left !== undefined) a.hadEndedSession = true
        a.from = from
        // Told now, so that what reads the session's state later reads this step's own (T3-04).
        if (from !== undefined) await sessionOf($, from)
      }
      // A4b: from here on the step is `stepOfAgent`'s, for every reader below and for what is handed on.
      e = stepOfAgent(e, a)
      // The agent's steps in this turn: a Claude agent's are logged at its end against `CLAUDE_MAX_TURNS`;
      // a wait reads them against its carrier's cap.
      a.steps = e.index + 1
      // Dogfood D12 (fix round 1): what `keptJobs` reads of this engine turn.
      stepSignals.set(a, next.signal)
      if (e.index === 0) endAtTurnStart.set(a, a.transcript.turnEnded)
      // Deny answers an aborted or cut `approve` call left unsent (Task 5h.B, row 128) go first, from
      // this step's own dispatch: before anything of this step drops the agent's bindings.
      // At step 0 the earlier turn's unclaimed bindings too: none is dropped unanswered (review finding 5).
      const at = e.index === 0 ? 'turn start' : 'step'
      if (hasUnsentAnswers(a, at)) await flushAnswers($, a, at)

      if (e.index === 0) {
        const p = a.pending
        a.pending = undefined
        a.final = undefined
        a.finalEmitted = false
        // The turn's hand-back state (Task 5h.A): reset, then read from the agent's messages.
        a.handback = undefined
        a.lastReport = undefined
        a.goOnEnd = undefined
        a.failedReason = undefined
        a.handbackTries = 0
        a.lastStop = undefined
        a.handbackCallId = undefined
        a.lastAnswer = undefined
        a.isRelayDone = undefined
        a.relayCallId = undefined
        a.relays = 0
        a.refusal = undefined
        a.isRetrying = undefined
        earlierAnswers.delete(a)
        a.queued = undefined
        if (a.workflow !== undefined || isForkAgent(a)) {
          // A Workflow agent has no hand-back (claude-pool step 5): its re-entry is the structured
          // result's relay. Its messages are not read (`{ deny }` for a Workflow agent). A fork has none either (F1).
          a.handback = 'off'
          await writeLine($, eventLog, { t: 'handback', agentId: a.agentId, turnId: e.turnId, state: 'off', source: a.workflow !== undefined ? 'workflow' : 'fork' })
        } else {
          const handbackRead = await detectHandback($, e, a)
          await handbackCanary($, e, a, p, handbackRead)
        }
        // A degraded agent is told (decision 0003 §3): what fails closed, failed, or runs untested.
        // A Claude agent is not: those are the Codex capabilities.
        if (a.engine !== 'claude') tellDegraded(a)
        clearCarrier(a)
        // Nothing of an earlier turn is answered from this one.
        a.approveCallId = undefined
        a.approvals = []
        a.relayInput = undefined
        a.carrierApprover = undefined
        unbindAgent(a.agentId)
        // The auto switch is per Claude turn (Task 5j.B): a switch the earlier turn never continued
        // (it was aborted first) is dropped; its request was void at the Interrupt.
        a.autoSwitch = undefined
        a.isAutoSwitched = false
        a.switchedUsage = undefined
        a.transcript.movedTurn = undefined
        requests.delete(a)
        // The continue at a usage limit is per Claude turn too (claude-pool step 2, Task 4). A refused
        // turn's quiet window and its due parks end here unless a park is pending: then `resumeStep`
        // ends them once that park is done.
        a.continues = 0
        a.brokerParked = undefined
        a.continuing = undefined
        // The wait at a usage limit is per Claude turn too (Task 7).
        a.waits = 0
        a.parkedAtRest = undefined
        a.waitLine = undefined
        a.transcript.held = undefined
        if (a.endingStop === undefined) {
          a.transcript.quietTurn = undefined
          a.transcript.parksDue = undefined
        }
        // What the relay reads this turn: the settings the turn sends, the narrow side when none were read.
        a.relayRefusal = undefined
        a.turnSettings = p === undefined ? undefined : (p.settings ?? unreadSettings(p.mode))
        a.turnParentMode = p === undefined ? undefined : (p.parentMode ?? p.mode)
        // "The wake as native": a turn with no recorded spawn or message takes the agent's oldest
        // pending wake; a woken turn with none ends with the fixed text. After the person's Stop the
        // engine delivers a wake as a resume (`agent.spawn` with `resume`, then this turn with the
        // wake's text): that turn takes the same wake, by the same adoption, and its spawn is no message.
        a.selfWait = undefined
        a.endSeq = undefined
        // A delivery, only on an agent that can be kept (a Claude agent with background jobs and no
        // Workflow, or a Claude-type agent this instance never recorded a spawn of): a resume whose
        // prompt is `WAKE`, or a turn with no spawn or message whose text has `WAKE` as a line (the
        // engine's frame around a sent text). On every other agent both take the paths they took
        // before the wake. A delivery with no wake in flight to adopt (the in-flight mark, or the head
        // wake sending or delivered: its receipt may come after this step) posts nothing to the
        // worker: it ends with the fixed text.
        // E2 (T3-08): the first turn of an agent that moved here with its Codex turn open follows that one.
        // Its wake's words are the mod's only once the mod sent them (T3-14): a person's are a message.
        const isMovedWake = a.isMovedWoken === true && (p === undefined ? (turnText ?? '').split('\n').includes(MOVED_WAKE) : p.isResume && p.prompt === MOVED_WAKE)
        if (isMovedWake || (a.movedTurn !== undefined && p !== undefined)) {
          const s = await followMoved($, e, a, p, isMovedWake, options, next)
          if (s !== undefined) return yield* s
        }
        const isKeepable = a.engine === 'claude' && a.workflow === undefined && (a.backgroundJobs === true || a.toolUseId === '')
        const isDelivery = isKeepable && (p === undefined ? (turnText ?? '').split('\n').includes(WAKE) : p.isResume && p.prompt === WAKE)
        if ((p === undefined || (isDelivery && (a.wakeInFlight === true || a.wakes?.[0]?.isSending === true || a.wakes?.[0]?.isDelivered === true))) && (a.wakes?.length ?? 0) > 0) return yield* wokenStep($, e, a, options)
        if (isDelivery) return yield* finalStep($, e, a, [], WAKE_LOST, null)
        if (p === undefined) return yield* finalStep($, e, a, [], noSpawnText(a), null)
        // Messages held for this turn go with its prompt in the order they were sent (Task 3,
        // review T3-2): after a create's spawn prompt, ahead of a resume's prompt.
        const held = takeHeld(a, p.prompt, p.isResume)
        const turn: PendingTurn = { ...p, prompt: held.prompt }
        if (held.count > 0) {
          const one = held.count === 1
          a.transcript.lines.push(
            p.isResume
              ? `${one ? 'A message from the main conversation, held while the last turn closed, starts' : `${held.count} messages from the main conversation, held while the last turn closed, start`} this turn.`
              : `${one ? 'A message from the main conversation, sent before this agent started, follows' : `${held.count} messages from the main conversation, sent before this agent started, follow`} its task in this turn.`,
          )
        }
        if (a.fork !== undefined && a.fork.decision !== 'served') return yield* forkStart($, e, a, a.fork, turn, options, next.signal)
        if (!turn.isResume) return yield* createStep($, e, a, turn, options)
        return yield* resumeStep($, e, a, turn, options)
      }

      // A step after the turn's final (Task 5h.A; row 125): the engine re-entered the agent. No Codex
      // poll follows a final, and its usage is never repeated.
      if (a.finalEmitted) return yield* postFinalStep($, e, a, options)

      if (a.carrierCallId !== undefined) {
        // The carrier never ran: something refused it. The Codex turn may still be running; the
        // next message to this agent interrupts it first (409 `turn-active`).
        clearCarrier(a)
        const lines = takeLines(a.transcript)
        return yield* finalStep(
          $,
          e,
          a,
          lines,
          a.final?.text ?? refusedCarrier(a),
          a.final?.usage ?? null,
          a.final?.end,
        )
      }
      if (a.approveCallId !== undefined) {
        // The `approve` call never reached the relay: something above it refused it. The request is
        // answered `deny` here, at once, rather than left to the broker's timeout.
        const b = bindings.get(a.approveCallId)
        bindings.delete(a.approveCallId)
        a.approveCallId = undefined
        if (b !== undefined && !b.isClaimed) {
          a.transcript.lines.push(`The approval call for Codex's request for ${describeBinding(b)} was refused before Subagent Roster could put it to you.`)
          await answerApproval($, a, b, 'deny', 'the approval call was refused', 'step')
        }
      }
      // Auto mode was switched on during this turn (Task 5j.B): continue it in auto mode.
      if (a.autoSwitch !== undefined) {
        const s = await switchStep($, e, a, options)
        if (s !== undefined) return yield* s
      }
      /** A served fork's last step: the worker's end is looked at first, then the fork is ended. */
      const isLastOfFork = isForkServed(a) && e.index >= FORK_LAST_STEP
      if (isLastOfFork && a.needsEvictingPoll && a.final === undefined) {
        // The agent's end was read, and no carrier call comes that would make its final.
        a.needsEvictingPoll = false
        settle(a, STAND_IN_MODEL)
      }
      if (a.final !== undefined) {
        for (const q of a.approvals.splice(0, a.approvals.length)) {
          // Codex fails a request pending at a turn transition itself (row 87); nobody declines it.
          a.transcript.lines.push(`Codex's request for ${describeReq(q.req)} was not put to you: Codex ended that turn first, so the request is void.`)
        }
        if (a.isAllowlistChanged === true && a.transcript.turnEnded !== undefined) {
          // The broker ran this turn with the network off; its profile is quoted, never parsed (§3).
          a.isAllowlistChanged = false
          a.transcript.lines.push(allowlistChangedLine(a.transcript.turnEnded.profile))
        }
        const lines = takeLines(a.transcript)
        // Lines first, in a step of their own, so the final message is Codex's answer alone. A fork's last step
        // has no step after it: its lines stand before the answer, and no held message starts another turn.
        if (lines.length > 0 && !isLastOfFork) return yield* carrierStep($, e, a, lines)
        // Messages held during this task: one more worker turn before the final (step 4, T4), under
        // the settings read again now; on a refusal they stay held and a later resume gives the reason.
        if (!isLastOfFork && isHeldTurnDue(a)) {
          const final = a.final
          const read = await startTurnSettings($, a)
          // Fix round 1 (T8-6): check, read, check, as the limit continue does. After the read, the
          // step must still be this agent's own (not aborted, no later step, no final emitted, this
          // instance not superseded), the final the same, no stop under way, and the held turn still
          // due (the agent live and not parked). Otherwise no turn field is assigned and no message
          // taken: a step no longer its own ends with nothing, else the final as it stands.
          const isOwn = !next.signal.aborted && stepSignals.get(a) === next.signal && !a.finalEmitted
          const isStill = isOwn && a.final === final && (a.stopsActive ?? 0) === 0 && a.stopDecision === undefined && isHeldTurnDue(a)
          if (!isStill) {
            await writeLine($, eventLog, { t: 'heldTurnCut', agentId: a.agentId, turnId: e.turnId, step: e.index, own: isOwn, final: a.final !== undefined })
            // Fix round 6 (T8-30): whose step it is, read again after the log line. A step no longer
            // its own ends empty and records no stop on the agent, whose stop is the newer step's.
            if (!(!next.signal.aborted && stepSignals.get(a) === next.signal && !a.finalEmitted)) return yield* notOwnEnd(e)
            if (a.final === undefined) {
              const out = endOf(e, a, undefined, null)
              for (const c of out.chunks) yield c
              return out.result
            }
          } else {
            if ('settings' in read) return yield* heldTurnStep($, e, a, options, read.settings, read.parentMode, read.period)
            await writeLine($, eventLog, { t: 'heldTurnRefused', agentId: a.agentId, turnId: e.turnId, step: e.index, why: read.why })
            // A5a Task 7 (S19): no turn is posted; the worker's answer ends the turn, then the owner's text.
            if (read.stop !== undefined) return yield* finalStep($, e, a, [], `${a.final.text}\n\n${read.stop}`, a.final.usage, a.final.end)
          }
        }
        return yield* finalStep($, e, a, a.final.isAlone === true ? ALONE : lines, a.final.text, a.final.usage, a.final.end)
      }
      if (isLastOfFork) {
        // F1 (design 8.4, 4): the worker still works, and Claude Code's own bound is near. The turn's end parks it.
        // The text stands without the worker's last lines, and without a note on commands that this park ends.
        takeLines(a.transcript)
        // A message that still waits for the worker's own turn: the end on record is an earlier turn's, and its jobs keep no worker.
        if (a.selfWait !== undefined) a.transcript.turnEnded = undefined
        return yield* finalStep($, e, a, [], FORK_STEPS_END, null, 'ended')
      }
      return yield* followStep($, e, a, next)
    }
  }).catch(rosterCatch)

  // Steer and held messages (Task 3): the main loop's SendMessage to a Roster agent, by agentId or
  // by name. Every other message goes on untouched.
  // "The wake as native": the hand-on starts the agent's engine turn, so no wake goes out until it completes.
  on('tool.call', { tool: 'SendMessage' }, async ($, e, next) => (workerMark() ?? (await isRosterWorker($, next))) ? next(e) : serveSendMessage($, e as never, ((x: never) => (markHandOn(e as never), next(x))) as never) as never).catch(($, e, next) => (workerMark() ? next(e) : sendCaught(e as never, next as never) as never))

  // Interrupt on abort (Task 3, Task 5h.B): a Roster agent's turn that ended `aborted` sends its
  // unsent deny answers, then interrupts its Codex turn, unless a stop or the agent's end is in
  // flight; when Claude Code reports the agent `killed`, its Codex agent is parked too (M2c Task 4),
  // detached, so `next(e)` never waits for that park. The turn ends whatever this hook does.
  on('turn.complete', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    // D1 fix round 1 (D2-9; design §6): off the pin, a subagent's turn that ends, not aborted, with
    // no step this hook saw was never seen by `turn.step`: the stand-in model may have taken its step
    // on the main session's account. That is the one exposure the design accepts: core swap turns
    // off for the process, as a failed check does. Fix round 2: the owner is `stepOwnerOf`'s, from
    // the turn's own start, so a turn whose spawn has not replied yet counts; only an agent recorded
    // native does not.
    // The whole-branch fix: the owner is the one the turn's start recorded, which a conflicting id
    // does not override (WB-2), and the turn counts as seen only when its step 0 was (WB-5).
    // Safety fix round 2 (S-6): a turn whose start named no agent and whose end names one is that
    // agent's, by S-1's rule (the stronger evidence wins). A turn whose start this process never saw
    // stays the main loop's (named limit NL-5), as `stepOwnerOf` reads it.
    const recorded = typeof e.turnId === 'string' ? turnOwners.get(e.turnId) : undefined
    const owner = typeof recorded === 'string' ? recorded : recorded === MAIN_TURN && typeof e.agentId === 'string' ? e.agentId : undefined
    const isStepped = typeof e.turnId === 'string' && steppedTurns.has(e.turnId)
    // Safety fix round 3 (S-6): exit (c) takes only an agent the turn's start recorded. An agent named
    // only at the end, or set by a step whose step 0 was not seen, frees nothing. (A bound step 0
    // marks the turn stepped, and its step 0 has freed the slot already.)
    const startOwner = typeof recorded === 'string' && typeof e.turnId === 'string' && !stepOwnedTurns.has(e.turnId) ? recorded : undefined
    const isUnstepped = owner !== undefined && !nativeVerdict({ agentId: owner }).isNative && !isStepped && e.reason !== 'aborted' && !isPin(currentEngineVersion())
    endTurnOwner(e.turnId)
    // Merge task, part 3: a turn's text that no step took ends with its turn, before any await.
    turnTexts.delete(e.turnId)
    // A4b: an end in an error is Claude Code's own, since the mod answers its own failures as a text. It is
    // noted before any await of this hook, so a spawn that comes meanwhile gets no name.
    const ended = owner ?? (typeof e.agentId === 'string' ? e.agentId : undefined)
    if (e.reason === 'error' && ended !== undefined) noteErrorEnd(ended)
    // F1: a native fork is native for its turn alone. After every read of `notRoster` for this end, and before any await.
    if (ended !== undefined && typeof e.turnId === 'string') endForkTurn(ended, e.turnId)
    // F1: so do the leaves of a fork's carrier call.
    const over = ended === undefined ? undefined : agents.get(ended)
    if (over !== undefined) endForkCall(over)
    // The safety fix (S-3), round 2: a turn end credits the exposure slot nothing, but for one case
    // (exit c): a turn of the agent that ended aborted with no step 0 ran no step, and a new turn of
    // it would be a resume, which claims again. A spawn that waits reads core swap, which
    // `failShape` turns off before its first await.
    if (startOwner !== undefined && !isStepped && e.reason === 'aborted') noteExposureSeen(startOwner)
    if (isUnstepped) await failShape($, 'stepShape', UNSTEPPED_WHY)
    // The probe reads `$.agent.list()` first, before any broker call or deny flush (M2c Task 1), and
    // logs what it read only after the mod's own work, so nothing else of it runs before the
    // Interrupt (Task 1 review, M3).
    const probed = isProbe ? await probeTurnComplete($, e) : undefined
    // An Agent-tool Claude agent's turn that ended without `aborted`: its worker is parked, never left
    // running idle (decision 0008 §5 (b); claude-pool step 5, Task 5, owner item 103), whether the turn
    // emitted the worker's answer, a failure text, or no final (the step cap). A message resumes it on
    // the same thread. Read before `onTurnComplete`, which may settle the agent and sets `finalEmitted`
    // at every turn's end. A Workflow agent takes this park only while its create has not settled;
    // once it has, it takes `isWorkflowEnd`, so the two never hold together. Never after the
    // session's end, which runs no `ensure`: the broker ends the session's workers then.
    const a = e.agentId === undefined ? undefined : agents.get(e.agentId)
    // The view's part (claude-pool step 4, T2): contained where each call is made, and nothing
    // waits for its clock read, so it never stops or delays the clean-up, the park or the interrupt.
    if (a !== undefined) toolsEnd($, a)
    // Every agent of the mod has its end time stamped (fix round 3). Its release lets go of the
    // row timer's hold, a named agent's too: since A4 (Task 5) a named agent's terminal row is the
    // mod's, and its run holds the timer.
    if (a !== undefined) rowEnds($, a.agentId, viewNow($, a))
    // The line's end (desktop plan, Task K1, E1 and E2): done, or failed when the turn ended failed;
    // an aborted turn was stopped.
    if (a !== undefined) void endAs($, a, e.reason === 'aborted' ? 'stopped' : a.transcript.turnEnded?.status === 'failed' ? 'failed' : 'done')
    // A resume this turn's step waits on for a park starts no turn now (`resumeWaits`; B1).
    const wait = e.agentId === undefined ? undefined : resumeWaits.get(e.agentId)
    if (wait !== undefined && wait.turnId === e.turnId) wait.isCut = true
    // A continue at a usage limit still in flight (claude-pool step 2, Task 4): its mark is cut
    // first, so the carrier posts and follows nothing more, and the agent is parked from this
    // dispatch, unless a stop, a kill or an end owns it. A client that leaves does not cut the broker's move, so the move may finish unfollowed:
    // this park ends it, or the broker's own park when it answers. It marks the stop in flight, so no
    // Interrupt is sent; no other turn-end park follows it. A TaskStop in
    // flight that core then denies is followed by this park (below, after `onTurnComplete`).
    const continuing = a?.continuing
    const isContinueCut = a !== undefined && continuing !== undefined
    // The cut found only a stop in flight owning the agent: a TaskStop core may still deny. Its
    // outcome is asked for in the same tick as that read, before any await, so a denial that lands
    // while this dispatch goes on (the `continueCut` line, `onTurnComplete`) is still read as one.
    // The wait is bounded (`TASKSTOP_DECISION_MS`): a TaskStop core never decides is read as `late`,
    // and the cut parks then, as after a denial.
    let stopOutcome: Promise<boolean | 'late' | undefined> | undefined
    if (a !== undefined && isContinueCut) {
      if (continuing !== undefined) continuing.isCut = true
      const isOwned = a.stopInFlight === true || a.endingStop !== undefined || a.isEnded || hasSessionEnded(a)
      if (isOwned && a.endingStop === undefined && !a.isEnded && !hasSessionEnded(a)) {
        let timer: { cancel: () => void } | undefined
        const late = new Promise<'late'>((resolve) => {
          try {
            timer = $.clock.after(TASKSTOP_DECISION_MS, () => resolve('late'))
          } catch {
            // No timer: the wait stays unbounded.
          }
        })
        stopOutcome = Promise.race([taskStopStops(a), late]).then((stops) => {
          timer?.cancel()
          return stops
        })
      }
      const how: 'park' | 'stop' | null = isOwned ? null : canAct('park') ? 'park' : 'stop'
      if (how !== null) {
        a.parkCause = 'turnEnd'
        void startKilledStop($, options, a, e.turnId, how)
      }
      a.continuing = undefined
      await writeLine($, eventLog, { t: 'continueCut', agentId: a.agentId, turnId: e.turnId, how })
    }
    const isFollowedOut = !isContinueCut && a?.engine === 'claude' && !(a.workflow !== undefined && a.creating === undefined) && e.reason !== 'aborted' && a.brokerId !== undefined && !a.isEnded && a.isParked !== true && a.endingStop === undefined && !hasSessionEnded(a)
    // "The wake as native": a background Agent-tool agent whose turn left a background job is kept,
    // not parked. After a woken turn read its self turn to the end, the broker parks or keeps the
    // worker itself.
    const jobs = a?.transcript.turnEnded?.backgroundTasks ?? 0
    const isKept = isFollowedOut && a.workflow === undefined && a.backgroundJobs === true && jobs > 0
    const isWokenEnd = isFollowedOut && a.wokenTurn !== undefined && a.transcript.turnEnded?.turnId === a.wokenTurn
    const isUnfollowed = isFollowedOut && !isKept && !isWokenEnd
    const hasFinal = a?.finalEmitted === true
    // Where the broker cannot park, a turn that emitted a final leaves its worker running: a stop would
    // end an agent a message could resume. A turn with no final is stopped.
    const unfollowedHow: 'park' | 'stop' | undefined = canAct('park') ? 'park' : hasFinal ? undefined : 'stop'
    // A Workflow's Claude agent's worker ends with its turn, for every reason (claude-pool step 5,
    // Task 2): nothing can resume a Workflow agent. The enforce re-entry after it reads only
    // `a.lastAnswer`, never the worker. Never after the session's end. A Codex agent's turn end
    // kills nothing, so a Workflow's Codex agent is not parked here.
    const isWorkflowEnd = !isContinueCut && a?.engine === 'claude' && a.workflow !== undefined && a.brokerId !== undefined && !a.isEnded && a.isParked !== true && a.endingStop === undefined && a.creating === undefined && !hasSessionEnded(a)
    // Both parks start before `onTurnComplete` and mark the stop in flight at once, so an abort is
    // not interrupted, and a message admitted meanwhile waits for the park
    // (`resumeStep`) instead of starting a turn the park would end. Nothing waits for them here.
    const turnEndHow = isWorkflowEnd ? (canAct('park') ? 'park' : 'stop') : isUnfollowed ? unfollowedHow : undefined
    if (a !== undefined && turnEndHow !== undefined) {
      a.parkCause = 'turnEnd'
      // Claude-pool step 4, T5b: the routine park of an Agent-tool Claude agent, quiet when clean.
      if (turnEndHow === 'park' && a.engine === 'claude' && a.workflow === undefined) a.transcript.routinePark = 'due'
      // After a continue that ended the turn with the agent proved parked (claude-pool step 2, Task 4),
      // the park awaits the broker's own and posts nothing: a POST would answer with no event of its own.
      // So too after a turn refused with `signin-busy` (S4, `foundParked`).
      void startKilledStop($, options, a, e.turnId, turnEndHow, a.brokerParked !== true)
    }
    if (a !== undefined) a.brokerParked = undefined
    if (a !== undefined) {
      a.engineTurn = undefined
      a.wakeInFlight = undefined
      a.wokenTurn = undefined
      a.selfWait = undefined
      a.uncleanPark = undefined
      // A wake delivered once is never sent again: one this turn did not adopt is dropped.
      const head = a.wakes?.[0]
      if (head?.isDelivered === true) {
        a.wakes?.shift()
        await writeLine($, eventLog, { t: 'wakeDropped', agentId: a.agentId, turnId: head.turnId, why: 'delivered, not adopted' })
      }
    }
    await onTurnComplete($, e, (a, how) => void startKilledStop($, options, a, e.turnId, how))
    moveWakeOffCut($, e.reason === 'aborted')
    if (a !== undefined && isKept) await keepAgent($, a, jobs)
    else if (a?.awaitingWake === true) startWatcher($, a)
    if (a !== undefined) await sendWake($, a)
    // The continue cut left the agent to a TaskStop in flight (claude-pool step 2, Task 4): its
    // decision, taken at the cut, is waited for detached (core's TaskStop may wait on this very
    // dispatch). A denied one parks nothing, and one undecided at the bound may never decide, so the
    // cut's park runs then, as with no stop in flight: a moved worker is never left running
    // unfollowed. Not when another path owns the agent by then, or a new turn began.
    if (a !== undefined && stopOutcome !== undefined) {
      void stopOutcome.then((stops) => {
        if ((stops !== false && stops !== 'late') || !a.finalEmitted || a.endingStop !== undefined || a.isEnded || a.isParked === true || hasSessionEnded(a)) return
        a.parkCause = 'turnEnd'
        void startKilledStop($, options, a, e.turnId, canAct('park') ? 'park' : 'stop')
      })
    }
    if (a?.engine === 'claude') {
      await writeLine($, eventLog, { t: 'turnSteps', agentId: a.agentId, turnId: e.turnId, steps: a.steps ?? 0, cap: CLAUDE_MAX_TURNS, reason: e.reason, parked: isUnfollowed && unfollowedHow !== undefined, workflowEnd: isWorkflowEnd, ...(isKept ? { kept: true } : {}) })
    }
    // A heartbeat whose step a person's stop cut moves to this dispatch (M2c Task 7j, LC7i-1's class).
    moveHeartbeatOffCut($, options, e.reason === 'aborted')
    // The turn's end in the event log's `agentRecord` line (V2 Task 1).
    if (e.agentId !== undefined && agents.has(e.agentId)) await logAgentRecords($, 'turn.complete')
    if (probed !== undefined) {
      await probed()
      await probeFirst($, 'turn.complete', sawSessionStart())
      await writeProbeMark($, 'turn.complete')
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // The relay (Task 2). Its check denies a call that is not one of the mod's own `approve` calls
  // before anything else, mirrors Claude Code's deny rules, then asks by approver; a thrown or
  // overrunning check is a deny.
  on('tool.check', { tool: 'mcp__subagent-roster__approve' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    logCheck($, 'approve', e, next)
    if (isProbe) {
      // The confirm-only probe's own in-flight call alone is answered by the probe (M2c Task 1).
      const p = await probeApproveCheck($, e)
      if (p !== undefined) return p
    }
    return checkCall($, e, options, 'listed', () => checkApprove($, e))
  }).catch((_$, e, next) => (workerMark() ? next(e) : isCaughtFork(e.agentId) ? { decision: 'deny', reason: FORK_DENY } : checkCaught()))

  // Serves the `approve` call: the card beneath, the pass signal, the broker's deadline. A thrown
  // serving hook answers the broker `deny` at once.
  on('tool.call', { tool: 'mcp__subagent-roster__approve' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (isProbe) {
      // The confirm-only probe's own in-flight call alone is answered by the probe (M2c Task 1).
      const p = await probeApproveCall($, e, next as never)
      if (p !== undefined) return p
    }
    return serveApprove($, e as never, next as never, STAND_IN_MODEL)
  }).catch(($, e, next) => (workerMark() ? next(e) : serveCaught($, e as never)))

  // Stop (Task 4, Task 5f.3): TaskStop of a Roster agent, by agentId or name, lets core stop its
  // task first, then stops it through the broker, waits a bounded time for its end and appends
  // the outcome; a deny from beneath sends no stop.
  on('tool.call', { tool: 'TaskStop' }, async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    // "The wake as native": a stopped agent is no longer kept, and its pending wakes are dropped.
    const id = (e as { task_id?: unknown }).task_id
    const a = typeof id === 'string' ? resolveAgent(id) : undefined
    if (a !== undefined) await unkeep($, a, 'stopped')
    return serveTaskStop($, e as never, next as never, options) as never
  }).catch(($, e, next) => (workerMark() ? next(e) : stopCaught(e as never, next as never) as never))

  // Session end (Task 4): cancel the heartbeat, end the session's agents, write the marker. Every
  // reason takes this path: `/clear`, a plugin reload (`unload`) and a continuation included (V2,
  // Task 1: the carry across `/clear` and the hand-over are gone).
  on('session.end', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    // E2 (T3-04): which session ended, and which agents are its, before anything is awaited. The late
    // end of one this instance left already touches that one's agents alone, and no mark or count.
    const ending = beginSessionEnd($, e.sessionId)
    if (ending.isCurrent) noteSessionEndBegun()
    const endsHere = sessionEndCount()
    const own = [...agents.values()].filter((a) => ending.isCurrent || a.from?.session === ending.session)
    if (isProbe) {
      await probeFirst($, 'session.end', sawSessionStart())
      await probeSessionEnd($, e)
      await writeProbeMark($, 'session.end')
    }
    // "The wake as native": no wake outlives the session.
    for (const a of own) await unkeep($, a, 'session ended')
    // Release 1, part F (finding 7): a terminal end. Its mark is set first and never reset; after it,
    // no late step whose spawn came before it keeps a prompt body (`keepLateSmall`).
    if (!ending.isCurrent) {
      await endSession($, e.reason, ending)
      return next(e)
    }
    terminalEndMark = Math.max(terminalEndMark, endsHere)
    try {
      await endSession($, e.reason, ending)
    } finally {
      keepLateSmall()
      // Release 1, part X (the contract review's finding 1): no turn started before this end keeps its text.
      dropEndedTurnTexts(endsHere)
    }
    // Release 2's keys the start could not clear (S-1): written null once more, after `endSession`
    // and never awaited (S-2), so a write that hangs or is refused changes nothing in the end path.
    void clearRelease2AtEnd($)
    return next(e)
  }).catch(($, e, next) => next(e))
  registerReport(on, agents)
}
