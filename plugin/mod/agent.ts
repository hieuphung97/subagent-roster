// The per-agent record of a Roster agent and its event folding (plan M2b Tasks 1 and 2), shared by
// the step and carrier (`roster.ts`) and the approval relay (`relay.ts`).
//
// - `agents` holds every Roster agent of the session, keyed by Claude Code's agentId.
// - Each agent keeps its current turn's hand-back state (Task 5h.A): whether Claude Code holds it to
//   the auto-mode SubagentHandback contract, its report, and its last final's stop.
// - `absorb` folds one events page into an agent: the transcript, the cursor, and the turn's or the
//   agent's end. Requests (`approval/requested`, `input/requested`) are left on the transcript for
//   the relay to answer.
// - The event log and the line the mod writes per broker call it makes.

import type { EngineInterface, TurnUsage } from 'claude-code'

import type { Origin, Reply } from './broker'
import type { AgentEventsPage, AgentParked, ApprovalRequested, TurnStarted, Usage } from './contract.gen'
import { newLog, writeLine } from './eventlog'
import type { TokenFacts } from './facts'
import { endForkCall, type ForkStart } from './fork'
import { CLAUDE_EFFORTS } from './codexname'
import type { HandbackState } from './handback'
import type { Binding } from './relay'
import type { TurnSettings } from './settings'
import { CLAUDE_WORDS, CODEX_WORDS, FAILED_LEAD, finalOfAgentEnded, finalOfTurn, foldedCount, ingest, isModeEnded, MODE_STOPPED_LINE, type Transcript, type Words } from './transcript'
import { addUsage, mapUsage } from './usage'

/** A pending turn: what the next step 0 starts. */
export type PendingTurn = {
  prompt: string
  /** The mode to send: the parent's as `agent.spawn` reported it (`default` when absent), Task 4's rules applied. */
  mode: string
  /**
   * The parent's mode as `agent.spawn` reported it (`default` when absent), before any translation:
   * what the hand-back canary reads (the Task 2b re-review's RR3), since an `auto` parent is sent as
   * `default` while a Codex command may not leave its sandbox. Absent: read `mode`.
   */
  parentMode?: string
  toolUseId: string
  isResume: boolean
  /** What the settings make this turn send (Task 4), read at its spawn or resume. */
  settings?: TurnSettings
  /**
   * The spawn period of this instance in which its mode was chosen (A5a Task 8, fix round 4; S8): a
   * body that names `bypassPermissions` is posted as such only in that period (`postedMode`). An
   * identity, kept by a spread.
   */
  period?: object
}

/** A Codex approval request waiting to be put to the person, and when the broker declines it. */
export type QueuedApproval = { req: ApprovalRequested; deadline: number }

/** One Roster agent, keyed by Claude Code's agentId. */
/**
 * What a final answer knows of the Codex agent's end (Task 5h.C; decision 0002 §13), which decides
 * the paragraph naming the commands still running: `ended`, the answer is the agent's end (its
 * `agent/ended`, its end read from `GET /agents/{id}`, a stop or a kill that ended it, or a cleanup
 * the broker has under way), and names none; `unknown`, the answer could not learn whether it ended
 * (the broker unavailable, leftovers unknown, a stop that did not complete), and says they may still
 * be running; `unsaid`, the answer is of a turn that may be running, and it is the whole final;
 * absent, the agent is not known to have ended, and the paragraph names them. An end
 * the mod already read decides before either (`isEndRead`, `agent/ended`; Task 5h.C2): no
 * paragraph, whatever the final knows.
 */
export type FinalEnd = 'ended' | 'unknown' | 'unsaid'

/** Who a check named as its approver: `none` when it named nobody, `other` for one the d.ts does not document. */
export type Approver = 'person' | 'host' | 'none' | 'other'

/** The approver a check event names, as `Approver`. */
export function approverOf(approver: unknown): Approver {
  return approver === undefined ? 'none' : approver === 'person' || approver === 'host' ? approver : 'other'
}

export type RosterAgent = {
  agentId: string
  /** The spawn's `name` (`Agent({ name })`), for SendMessage and TaskStop by name. */
  name?: string
  toolUseId: string
  /** Whether the spawn ran in the background, as Claude Code decided. */
  background: boolean
  /** The Agent call's effort level (a Claude level), joined by `tool_use_id`. */
  agentEffort?: string
  /**
   * A4: the Agent call's effort as given, a level or a number, joined by `tool_use_id` for a Claude
   * spawn. A Claude create sends `workerEffort` of it (`roster.ts`); a record without it falls back
   * to `agentEffort`.
   */
  callEffort?: string | number
  /** The broker's agent id, once created. */
  brokerId?: string
  threadId?: string
  /** The cwd sent with the latest turn; a resume reuses it while it exists. */
  cwd?: string
  /** The mode sent with the latest create or turn. Never Bypass permissions for a turn whose mode this mod does not know. */
  mode: string
  /** The Codex model name and effort its spawn's own prompt named on its first lines (A5a, design D8; `readFirstLines`). For a Workflow's agent the model can be the one its script named in `model` (C1). */
  codexAsk?: { model?: string; effort?: string }
  /** A4b: its spawn gave Claude Code the name in `codexAsk` as the agent's model, so its steps name that one (`roster.ts` `stepOfAgent`). False: its spawn's reply came, and the spawn gave none. Absent: not known yet. */
  gotName?: boolean
  /** C1: the mod gave that name, to a spawn that came in with no `model`, so an end in an error sets the note "names are not taken" (`roster.ts` `noteErrorEnd`). Absent for a name that a script gave. */
  mayNote?: true
  /** The first turn's model and effort as sent (absent: not sent). */
  model?: string
  effort?: string
  /** Dogfood D4: the Codex model the thread ran on, as the broker last named it (the create's reply, a `turn/ended`). A4: a Claude agent's, the model its worker named (`claude/model`, `facts.ts`); drawn text only, never sent. */
  runModel?: string
  /** Dogfood D4, fix 1: the Codex reasoning effort the broker last named (the create's reply, a `turn/ended`); the line uses it when no effort was sent. */
  runEffort?: string
  /** Dogfood D4, fix 1: the Codex turn whose end a final already named the model of; a later final with no turn of its own (a resume, a stop) names none. */
  ranOnTurn?: string
  /** Whether the latest turn's network is limited (Claude's sandbox on, or plan): approvals carry the network note. */
  isNetworkLimited?: boolean
  /** The broker says that this turn runs without the network allowlist it named (`networkListNotHeld`): its end quotes the profile. */
  isAllowlistChanged?: boolean
  /** Whether the once-per-agent governance lines were written. */
  isGoverned?: boolean
  /** What the next step 0 starts. */
  pending?: PendingTurn
  /** The events cursor, the transcript and the turn's state; kept across turns. */
  transcript: Transcript
  /** The last degraded-capability line this agent's transcript got (`capability.ts` `tellDegraded`). */
  capsTold?: string
  /** Step 4, T6, G-c (b): that line, until the next carrier step draws it on its row (`accountRows`). */
  capsLine?: string
  /** The carrier call the current step emitted and the carrier has not served yet. */
  carrierCallId?: string
  /**
   * F1: the carrier call of a fork that one `tool.check` may still allow. The leave for its one run is
   * `carrierCallId`, apart, since Claude Code runs a call that the mod answers without a check. An agent that is
   * no fork has none: its check goes by `carrierCallId`.
   */
  carrierCheckId?: string
  /** The `approve` call the current step emitted and the relay has not served yet. */
  approveCallId?: string
  /**
   * Who Claude Code said answers the asks of the carrier call `callId`, as that call's own check
   * named it (`approver`: `none` when absent, `other` for an approver the d.ts does not document).
   * The approver is per evaluation (the d.ts: "who answers this evaluation's asks"), so it is read
   * only for the request that very call gave the model (`relayInput`), never for a later one (the
   * Task 2g re-review's N2). A surface that attaches after the check voids a `none` reading
   * (`voidNobodyReadings`; the Task 2h review's R3). Claude Code 2.1.322 raises no check for the carrier call (the Task 2g
   * remediation's live rows), so live the step is never skipped for nobody to ask; the `approve`
   * call's own check then denies (row 177).
   */
  carrierApprover?: { callId: string; approver: Approver }
  /**
   * The request whose input the last carrier result gave the model (`carrierText`), with the
   * approver that carrier call's own check named, if it raised one. The auto-session card's model
   * step relays only that request: a request queued behind another first gets a carrier call of its
   * own, which gives its input (the Task 2g re-review's O1). Cleared once its step takes it.
   */
  relayInput?: { approvalId: string; approver?: Approver }
  /** Codex approval requests waiting for their `approve` step, oldest first. */
  approvals: QueuedApproval[]
  /**
   * The current Claude turn's final answer, once known; the next step emits it. `end` says what the
   * answer knows of the Codex agent's end (Task 5h.C, `FinalEnd`).
   */
  /** `isTurnRun`: a Codex turn was started and its poll then failed, so the final names the model that ran (dogfood D4, fix 1). */
  /** `isFollowFailure`: a failed step's text (issue #95), whose last words may say how to go on: they are checked again as it is sent (A6, T8-2). */
  /** `isAlone`: the text of a continue, or of a repost after the worker's own turn, whose turn did not run, which is the whole final (`ALONE` in `roster.ts`). */
  final?: { text: string; usage: TurnUsage | null; end?: FinalEnd; isTurnRun?: true; isFollowFailure?: true; isAlone?: true }
  /** Whether the current Claude turn's final stop was emitted. */
  finalEmitted: boolean
  /**
   * The current turn's hand-back state (Task 5h.A; `handback.ts`): `armed` when Claude Code holds
   * this agent to the auto-mode SubagentHandback contract, `off` when it does not, `unknown` when
   * its messages could not be read. Read at step 0.
   */
  handback?: HandbackState
  /** The current turn's report, once its final was emitted: what a later hand-back sends. */
  lastReport?: string
  /** Where the words on how to go on end in `lastReport`, when it holds them (`withGoOn`, `roster.ts`): a later hand-back checks them again. */
  goOnEnd?: number
  /**
   * The reason the mod recorded for its latest final (desktop plan, Task K4; `report.ts`): P3's
   * `describe` of a reply that is not `down`, where the mod builds that failure. Set by every
   * `finalStep` (undefined unless its caller passed one; `landCreate` holds it for its own
   * `finalStep`), cleared at step 0 and by `rosterCatch`, and taken by the agent's next
   * `agent.report`. Never read from any text.
   */
  failedReason?: string
  /** How many finals and hand-backs the current turn emitted (`MAX_HANDBACK_TRIES`). */
  handbackTries?: number
  /** The stop the current turn's last final or hand-back emitted: `tool_use` for a hand-back. */
  lastStop?: 'end_turn' | 'tool_use'
  /** The id of the current turn's last SubagentHandback call, whose result tells whether it was delivered. */
  handbackCallId?: string
  /**
   * Set while a restarted broker cleans up: until when the mod waits, and whether the restart line
   * was written (a dropped connection waits for the agent's read before saying which it was).
   */
  restart?: { deadline: number; isAnnounced: boolean }
  /** Set by a heartbeat that saw the broker restart (Task 4): the next turn reads the end. */
  brokerRestarted: boolean
  /** Set once `agent/ended` or a recorded end was read: the Codex agent is gone. Cleared as `isEndRead` is; `isGone` leaves out a create in flight. */
  isEnded: boolean
  /**
   * Set once the mod read its Codex agent's end from `GET /agents/{id}` (`recordStateEnd`: a
   * resume's, a stop's or the heartbeat's read; Task 5h.C2). `isEnded` alone does not say so: a 404,
   * a 403 or a failed create set it too. With the transcript's `agent/ended` it decides that no
   * later final names a command as running or as may still be running. It belongs to the Codex
   * agent it was read of, so only a create that lands a new one clears it (`recordCreated`).
   */
  isEndRead?: boolean
  /** Set when `agent/ended` was held and the evicting poll has not run yet. */
  needsEvictingPoll: boolean
  /**
   * Messages the main loop sent while the Codex turn was over but this agent's Claude turn had not
   * emitted its final stop (row 51, Task 3): they start the agent's next turn, oldest first.
   */
  held?: string[]
  /**
   * Set when a stop of this agent is in flight (Task 4's TaskStop): an abort sends no Interrupt.
   * TaskStop sets it before core stops its task (Task 5f.3) and clears it when core denies the TaskStop.
   * A turn's start clears a stale one (`resetStaleStop`, Task 5f.3b).
   */
  stopInFlight?: boolean
  /** Whether this agent's last turn asked before each command (owner decision 41; `roster.ts` `noteAsk`). */
  askState?: boolean
  /** Whether that turn asked because Claude's sandbox reads off (owner decision 42): the card says so. */
  askSandboxOff?: boolean
  /** The key of this agent's latest create (M2c Task 7e, A1): `GET /agents/created/{key}` finds it. */
  createKey?: string
  /** Set while a create's reply was lost and the find could not read what became of it (A1): its key. */
  lostCreate?: string
  /**
   * Set when an abort came before step 0 sent its create and Claude Code no longer lists the agent
   * (a continuation, or a list that cannot be read: M2c Task 7e, A2 (a)): the create is never sent.
   */
  isContinuedBeforeCreate?: string
  /**
   * Set while an abort that found no Codex agent reads Claude Code's status (M2c Task 7g, A2; the
   * combined review's continuation-lifecycle/F1): step 0 does not send its create until it settles
   * (bounded, `CREATE_HOLD_MS`), so the abort's check and its mark are one step with no create sent
   * between them.
   */
  createHold?: Promise<void>
  /**
   * How many `session.end`s this instance had begun when this agent's current step started
   * (`session.ts` `sessionEndCount`; M2c Task 7h, lifecycle/REV2): a create is never sent once the
   * session ended after that, and one in flight then is stopped once it lands.
   */
  endsAtStep?: number
  /**
   * The event this agent's current turn came from (E2, T3-03; `broker.ts` `originOf`): its step 0, or
   * the resume that moved it here. Every call on this agent is sent as that session.
   */
  from?: Origin
  /** E2 (T3-04): an earlier turn of this agent was in a session that is over: that end is still the agent's until a create or a turn lands. */
  hadEndedSession?: boolean
  /**
   * Set by a TaskStop once it marks the stop in flight (Task 5f.3 review, P1): resolves `false` when
   * core's TaskStop was denied (or threw), `true` when the Codex agent is to be stopped. A create not
   * yet sent waits for it and is never sent on `true`; one that landed meanwhile follows no turn.
   * A turn's start clears a resolved one (`resetStaleStop`, Task 5f.3b), so it never reaches a later
   * turn.
   */
  stopDecision?: Promise<boolean>
  /**
   * How many TaskStops of this agent are in progress (Task 5f.3b): from the in-flight mark to their
   * result. While one is, a turn's start leaves the mark and the decision alone.
   */
  stopsActive?: number
  /**
   * Set when an abort Claude Code reports `killed` started this agent's stop (Task 5h.B; owner
   * decision 15, rows 126, 127): the detached `StopAgent` and its bounded wait, never rejecting. A
   * TaskStop meanwhile waits on it rather than post a second stop, and a resume answers that the
   * Codex agent ended.
   */
  endingStop?: Promise<{ text: string; isEnding: boolean; isLive?: boolean; isParked?: boolean }>
  /**
   * What the kill's `endingStop` is (M2c Task 4; decision 0003 §4): `park` for a Codex agent that
   * was running when Claude Code killed the agent (every kill parks), `stop` for one whose create was
   * in flight at the kill (a killed abort while a create is in flight still stops the agent).
   */
  endingKind?: 'park' | 'stop'
  /**
   * Set once the agent's Codex agent is parked, or being parked (M2c Task 4; decision 0003 §4): a
   * kill or a TaskStop ended its processes and kept its thread. While it is set no Codex turn is
   * active (`isTurnActive` reads false), so a model's SendMessage goes through Claude Code's own
   * admission, and the next resume that reaches the mod starts a normal turn on the same thread,
   * whoever resumed (owner decision 18 as amended), and clears it.
   */
  isParked?: boolean
  /** The park's outcome, in words (`parkAgent`): a later TaskStop names it. */
  parkedText?: string
  /**
   * Why the mod parked a Claude agent's worker (claude-pool step 5, Task 5): `'turnEnd'` for the park
   * its turn's end starts (`turn.complete`: an Agent-tool agent's unfollowed park and the Workflow-end
   * park). Unset for every other park (a TaskStop's, a kill's); cleared with the park's other marks
   * when a resume starts (`resumeParked`). The texts that say when the park happened read it.
   * `'moved'` (E2): the broker parked the agent before it moved to this session.
   */
  parkCause?: 'turnEnd' | 'moved'
  /** E2 (#135): the mark of a Codex agent's task (`succession.ts`), which its create sends and a move names. */
  mark?: string
  /**
   * E2: an agent that moved here from the session this one continues (`roster.ts` `recordMoved`), and
   * the line the person was told: a restore of its task is denied with it again.
   */
  movedHere?: string
  /**
   * E2 (T3-07, T3-08): the Codex turn that was open when the agent moved here, and the approvals it
   * waited for, until an engine turn of this session follows it (`roster.ts` `followMoved`).
   */
  movedTurn?: { readonly turnId: string; readonly pending: readonly unknown[]; readonly mode?: string }
  /**
   * E2 (T3-13): why no request of the followed turn may reach the person: what this session forbids
   * could not be read, or it runs in `dontAsk`. Every request is then denied with it. Per engine turn.
   */
  relayRefusal?: string
  /** E2 (T3-14): the mod asked Claude Code to wake this moved agent, so its wake's words are the mod's. */
  isMovedWoken?: boolean
  /** E2: the approvals taken from the moved agent's state, or denied before any turn followed it: an event that brings one again asks nothing. */
  movedApprovals?: ReadonlySet<string>
  /** E2 (T3-08): the moved turn's requests the mod knows of and has not accounted for yet, by id: each gets its own line. */
  movedKnown?: Map<string, Record<string, unknown>>
  /**
   * Counts the parks and the resumes that supersede them (the M2c Task 4 remediation, R4): a park
   * marks the agent parked (`isParked`) only while no resume came after it, so a TaskStop's park that
   * completes after a resume started its turn never marks the running turn parked.
   */
  parkGeneration?: number
  /**
   * Set when an abort Claude Code reports `killed` decided to stop this agent (Task 5h.B review,
   * finding 2), whether or not a Codex agent was there to stop: a create not yet sent is never
   * sent (`postCreate` reads it immediately before it would send), and a resume says the agent was
   * killed. Since M2c Task 4 (owner decision 18 as amended) Claude Code decides who may resume a
   * killed agent: a resume of a parked agent clears it (`resumeParked`, `roster.ts`); a kill with no
   * Codex agent, or one whose create was in flight, keeps it.
   */
  isKilled?: boolean
  /**
   * The approval answers still to be sent (Task 5h.B, row 128), each a deny: its `approve` call's
   * dispatch was aborted, so a POST from it would be cut, or its POST came back `down`. The turn's
   * abort (`turn.complete`) or its next step sends them.
   */
  unsentAnswers?: Binding[]
  /** Set while a create is in flight, from `POST /agents` to its reply (Task 5f.3b). A TaskStop waits on it. */
  creating?: Creation
  /** An end `GetAgent` read (Task 5f.3), in words: a later TaskStop names it. Cleared when a create lands a new agent. */
  recordedEnd?: string
  /**
   * Set for an agent this process has no record of, met at its resume (Task 5f.3; decision 0002
   * §13): another process of the conversation started it (a continuation, row 111; `/exit`, row
   * 113; a mod reload, row 118). The session nonce lives in memory only (§12), so this process
   * cannot reach its Codex agent: no broker call is made for it.
   */
  isForeign?: boolean
  /** What the current Claude turn sent with its create or StartTurn: a continuation sends it again. */
  turnSettings?: TurnSettings
  /** The current Claude turn's parent mode before any translation (`PendingTurn.parentMode`, else its `mode`): the auto-session card reads it (`usesModelStep`). */
  turnParentMode?: string
  /**
   * Set by the relay when auto mode was switched on during this turn and the request got no verdict
   * (Task 5j.B, row 137): the Interrupt was posted, and the agent's next step continues the Codex
   * turn (`turnId`, the interrupted one) in auto mode. The request is not answered (the Interrupt
   * voids it, row 87). Cleared by that step once it is done, by the turn's `turn.complete`
   * (`onTurnComplete`: completed or aborted) and at the next turn's start. The step reads it again
   * immediately before its StartTurn, and starts none once it is cleared (Task 5j.B review, I2).
   */
  autoSwitch?: { binding: Binding; turnId?: string }
  /** Set once this Claude turn was continued in auto mode: at most one switch per turn. Reset at step 0. */
  isAutoSwitched?: boolean
  /**
   * The interrupted Codex turn's usage, added to the continuation's on the final stop (Task 5j.B); for
   * a Claude agent, the usage of a turn refused at a usage limit, added to the turn its continue
   * started (claude-pool step 2, Task 4).
   */
  switchedUsage?: Partial<Usage>
  /** Continues that started a worker turn (`moved` or `resumed`) in this Claude turn (claude-pool step 2, Task 4). */
  continues?: number
  /**
   * The broker parked this agent at a usage-limit refusal that ended the turn (claude-pool step 2,
   * Task 4): an answer of the continue route proved it parked, being parked or ending. So does a turn's
   * 409 `signin-busy` for an agent that the mod did not know as parked (S4; `foundParked`). The turn-end
   * park awaits that park with no POST.
   */
  brokerParked?: true
  /**
   * A continue is in flight (claude-pool step 2, Task 4), with the refusal it posts. `mode`
   * (A5a Task 9): a mode refusal, whose continue names `auto`.
   * `turn.complete` sets `isCut` and parks; the carrier reads the mark it made, never this field.
   * While the continue waits for a reset (claude-pool step 2, Task 7), and only then, the mark also
   * holds the reset the broker named (`untilMs`) and the time the wait ends (`wakeAtMs`): the mark
   * stays set for the whole wait.
   * For a Codex agent (`continueReading`): `readings` holds the settings of each reading by its key,
   * from before the first post that carries the key, with the parent mode they stand for. `sawNotBypass`
   * says that a reading for this refused turn was Not Bypass. The agent's own `sawNotBypass` is a Claude
   * worker's, and is another thing.
   */
  continuing?: {
    isCut: boolean
    refusal: { turnId: string; text: string; usage: unknown; mode?: true }
    untilMs?: number
    wakeAtMs?: number
    readings: Map<string, TurnSettings & { parentMode?: string }>
    sawNotBypass?: true
  }
  /** Waits for a reset begun in this Claude turn (claude-pool step 2, Task 7): at most `MAX_WAITS`. Reset at step 0. */
  waits?: number
  /**
   * The last continue answer proved the agent `Parked` with no park of its own still to come, and no
   * post went out since (claude-pool step 2, Task 7): a 409 `folder-busy`, or a wait taken. A park
   * posted then resolves on the `agent/parked` already read (`parkAgent`). Never set for a Codex agent.
   */
  parkedAtRest?: true
  /**
   * The wait line (claude-pool step 2, Task 7): the carrier call id of the latest wait step and the
   * line its terminal row draws (`waitLineOf`, `accountline.ts`). Read only by the row drawing, never by
   * text a model reads. Not in `accountRows`.
   */
  waitLine?: [string, string]
  /** The highest `account/*` event's `seq` already told (claude-pool step 2, Task 5; `accountline.ts`). */
  accountSeq?: number
  /**
   * A3a (design 5.5): the last marked `account/moved` (`systemAccount`) whose notice this agent has
   * taken: its broker agent and its `seq`. Every reader of a page takes each mark once
   * (`noteSystemMarks`, `accountline.ts`), so a mark read twice, by two readers, counts once.
   */
  systemMark?: { brokerId: string | undefined; seq: number }
  /**
   * The account lines drawn on carrier rows (claude-pool step 2, Task 5): each the carrier call's id
   * and the line, the last 8. Read only by the terminal's row drawing (`rowLinesOf`), never by text a
   * model reads.
   */
  accountRows?: [string, string][]
  /**
   * A5a Task 8, fix round 1 (T8-8): the lines `noteRow` noted while no carrier call ran (a kept
   * worker's watcher), the last 8, put beside the agent's next carrier call (`takePendingRows`).
   */
  pendingRows?: string[]
  /**
   * A5a Task 10: the highest `worker/blocked` event's `seq` already taken (`noteBlocksOf`).
   */
  blockSeq?: number
  /** The carrier call whose `carry` runs now (claude-pool step 2, Task 5): the row an account line is drawn on. */
  servingCallId?: string
  /** The agent's engine (decision 0008 §5 (a)): absent means Codex; the mod writes only `'claude'`. */
  engine?: AgentEngine
  /** A Claude agent's steps in its current turn, from the step index (logged at the turn's end). */
  steps?: number
  /** The run a Workflow's `agent()` spawned this agent in (claude-pool step 5), for both types. Unset for an agent of an Agent call. */
  workflow?: WorkflowRef
  /** C1: for a Workflow's agent, the state of its type's registered number when its spawn came in (`roster.ts` `effortMarkOf`). Absent when the type may have had no number then: its first step's effort is never read. */
  effortMark?: number
  /** Step 4, T6, B-c: the steers a Codex agent's running turn took and its events have not shown yet, oldest first; its row counts them. */
  queued?: string[]
  /** The mod's clock at the spawn (desktop plan, Task K1): the line's time starts here. */
  spawnedAtMs?: number
  /** The mod's clock when `endAs` first set an end state (Task K1): the line's time stops here. */
  endedAtMs?: number
  /** How the agent's run ended, for the line (Task K1; `agentline.ts` `endAs`). */
  endState?: 'done' | 'failed' | 'stopped'
  /** Set at the run's first account move (Task K1): the line reads `changed account`, naming no account. */
  isMoved?: true
  /**
   * A4: the token facts from the engine's own reports (`facts.ts`). A spawn's record gets an empty
   * one; a record with none draws no count.
   */
  tokenFacts?: TokenFacts
  /** Mode 2 (step 4): the built-in kind a spawn asked for (`Explore`), rewritten to the Claude type, or `fork` (F1); a resume of an agent recorded here reads it here, never from its own event. A claim records `fork` when the resume's event is a fork's, and no other kind. */
  kind?: string
  /** Mode 2 (step 4, part C): its Agent call asked `isolation: "worktree"`, so its worker runs only in the worktree `$.agent.list()` names. */
  isolated?: true
  /** Pane P5, D3 fix A: the pool mode read once at its spawn (true: Pool). Its create, worktree, cwd and resume read this, never the current mode. Unset for an agent with no spawn here (claimed): those read the current mode, but for a claimed fork's resume, which is the pool's whatever the mode (F1). */
  spawnedInPool?: boolean
  /**
   * A Workflow agent's answer (step 5), of either type: the agent's own answer of a turn that ended
   * `completed` with no events dropped, before the lines, the still-running note and a Codex agent's
   * "Ran on" line; unset for any other final.
   */
  lastAnswer?: string
  /** Whether this turn's structured-result relay, or its end with no JSON, was sent (step 5). */
  isRelayDone?: boolean
  /** The `tool_use_id` of this turn's last structured-result relay (step 5, Task 6). */
  relayCallId?: string
  /** How many structured-result relays this Claude turn sent (step 5, Task 6). */
  relays?: number
  /** The engine's refusal of the last relay, read by the `StructuredOutput` hook (step 5, Task 6). */
  refusal?: string
  /** Set while a retry turn after a refusal runs: its end is a relay, never a final (step 5, Task 6). */
  isRetrying?: boolean
  /** Block 1, part B: a Claude agent the restarted broker kept detached; its next message claims it. */
  needsClaim?: true
  /**
   * "The wake as native": a background Agent-tool Claude agent with a recorded spawn. Its creates
   * send `backgroundJobs: true`.
   */
  backgroundJobs?: true
  /** Kept: its worker lives past its turn's end with a background job, and a wake is awaited. */
  awaitingWake?: true
  /**
   * The self turns whose wake is pending, oldest first: the turn, the event seq before its
   * `turn/started`, when recorded (ms), whether its send was delivered (never sent again), and
   * whether a send of it waits for its receipt.
   */
  wakes?: { turnId: string; seq: number; at: number; isDelivered?: true; isSending?: true }[]
  /**
   * The events read past the oldest pending wake's seq, by any reader: the broker's queue drops
   * what a later poll passes (`Queue::after`), so a woken turn reads its self turn here first.
   */
  wakeEvents?: AgentEventsPage['events']
  /** A wake was sent and its engine turn has not completed. */
  wakeInFlight?: true
  /** The agent's engine turn runs: from its resume's `agent.spawn` or the SendMessage hand-on, to its `turn.complete`. */
  engineTurn?: true
  /** The self turn this engine turn adopted. */
  wokenTurn?: string
  /** The generation of the watcher that polls for its self turns. */
  watching?: number
  /**
   * A5a Task 8 (design D5): the mode of the Claude worker, in the mod's own record. The mode of the
   * last start the mod sent (a spawn's, or a start's answer), then the mode of each change the
   * broker answered `changed` or `same` (or `idle`). Per-turn records (`turnSettings`,
   * `turnParentMode`) cannot hold it: a woken turn clears them.
   */
  workerMode?: 'bypassPermissions' | 'auto'
  /** A5a Task 8 (S8): a Not Bypass reading came for this agent since its last spawn. */
  sawNotBypass?: boolean
  /**
   * A5a Task 8, fix round 3 (T8-20; S8): the mode the agent's last spawn named, the creating one or a
   * resume. A start with no spawn of its own names `bypassPermissions` on a Bypass reading only after
   * a Not Bypass reading since that spawn, or when that spawn named it.
   */
  spawnMode?: 'bypassPermissions' | 'auto'
  /**
   * A5a Task 8 (S4): a Not Bypass reading came while the record was `bypassPermissions` (or an Up
   * was unsure), and no request into Auto has been answered since. A Bypass reading clears it, and
   * so does an answer `changed`, `same`, `idle` or `parked` to a request into Auto.
   */
  downOwed?: boolean
  /**
   * A5a Task 8: a request into Bypass was sent and no answer to it was read, so the worker may be in
   * Bypass while the record says `auto`. An answer of the broker to that request clears it, and so
   * does an answer to a later request into Auto; a failed request leaves it.
   */
  upUnsure?: boolean
  /**
   * A5a Task 8, fix round 1 (T8-1): the agent's mode record is not yet verified. Set by every post of
   * a request that can change the mode
   * (fix round 3, T8-19), and cleared only by an answer that confirms the record. While it is set, a Not Bypass reading posts a Down whatever the
   * record says; an unreadable reading before a start names `auto`; an unreadable reading in a wait
   * posts a Down only when the record says `auto`.
   */
  modeUnverified?: true
  /** A5a Task 8: the mod's clock at the last mode query for this agent (`MODE_QUERY_MS`). */
  modeAskedAt?: number
  /** The seq of this engine turn's own `turn/ended`, as the carrier read it: a keep's watcher starts there. */
  endSeq?: { turnId: string; seq: number }
  /**
   * A message's turn refused while a self turn ran (409 `self-turn-active`): its carrier calls wait
   * for that self turn's end, from `cursor`, until `until` (ms), then post `start` again; `started`
   * takes the turn it starts. `cut`: an automatic start's end when its repost's last check fails
   * (`roster.ts`; fix round 2, rule 3; fix round 4, G3); `isOwn` is read when it is called (fix round 5).
   */
  selfWait?: { start: (signal?: AbortSignal) => Promise<Reply<TurnStarted>>; started: (body: TurnStarted, lines: string[]) => void; cursor: number; until: number; cut?: (isOwn: boolean) => void }
  /**
   * Fix round 2 (SF-7): a turn start the broker refused `claude-park-unclean`: the next carrier call
   * folds the park's `agent/parked` (the first one other than `parked`, the park read before the
   * post) and ends the turn with T9's fourth line (`roster.ts` `uncleanParkEnd`). Per Claude turn.
   */
  uncleanPark?: { parked: AgentParked | undefined }
  /** F1: the start of a fork of the main conversation that the pool takes (`fork.ts`). Unset for every other agent. */
  fork?: ForkStart
}

/** A Workflow agent's run and its index in it, from the spawn's `workflow` (2.1.328 d.ts). */
export type WorkflowRef = { runId: string; agentIndex: number }

/** The engine that does an agent's work. */
export type AgentEngine = 'codex' | 'claude'

/** The one question "is this a pooled Claude agent" (F1), read from the record's engine: a type's name, `fork` too, never answers it. */
export function isPooledClaude(a: RosterAgent | undefined): boolean {
  return a?.engine === 'claude'
}

/** The words an agent's finals use: a Claude agent's name no engine (decision 0008 §5 (a)). */
export function wordsOf(a: Pick<RosterAgent, 'engine'>): Words {
  return a.engine === 'claude' ? CLAUDE_WORDS : CODEX_WORDS
}

/** How a create in flight settled: its reply recorded, a failure recorded, or its reply lost. */
export type CreationOutcome = 'landed' | 'failed' | 'lost'

/** A create in flight (Task 5f.3b), as a TaskStop waiting on it sees it. */
export type Creation = {
  /** Resolves once the create settled, before the step yields anything. */
  settled: Promise<void>
  /** How it settled; absent while in flight. */
  outcome?: CreationOutcome
  /**
   * Set by a TaskStop whose wait on the create ran out (`STOP_WAIT_MS`): the create's own path then
   * stops the Codex agent if the create lands, and sends a refused create no second time. A TaskStop
   * that saw the create land stops it itself.
   * It lives on the creation, not in the agent's stop decision, so a resume's reset
   * (`resetStaleStop`) or a later TaskStop's deny never drops it (Task 5f.3b remediation, finding 1).
   */
  isStopHandedOver?: boolean
  /**
   * Set with `isStopHandedOver` when the hand-over came from an abort Claude Code reports `killed`
   * (Task 5h.B), not from a TaskStop: the landing's stop and a resume say so.
   */
  isKilled?: boolean
}

/**
 * Starts a create in flight on the agent and returns how to settle it. Settling records the
 * outcome, clears `a.creating` and resolves `settled`, in that order and in one tick.
 */
export function beginCreation(a: RosterAgent): { creation: Creation; settle: (outcome: CreationOutcome) => void } {
  let resolve!: () => void
  const creation: Creation = { settled: new Promise<void>((r) => (resolve = r)) }
  a.creating = creation
  const settle = (outcome: CreationOutcome) => {
    if (creation.outcome !== undefined) return
    creation.outcome = outcome
    if (a.creating === creation) a.creating = undefined
    resolve()
  }
  return { creation, settle }
}

/**
 * A turn's start (Task 5f.3b, re-review R3): a resume's record resets what an earlier TaskStop
 * left behind, a resolved stop decision and the in-flight mark (a broker stop that failed or timed
 * out leaves both), so a later abort interrupts again. A TaskStop still in progress keeps both. A
 * stop handed over to a create in flight is kept on the creation (`Creation.isStopHandedOver`), which this never clears.
 */
export function resetStaleStop(a: RosterAgent): void {
  if ((a.stopsActive ?? 0) > 0) return
  a.stopInFlight = undefined
  a.stopDecision = undefined
}

/**
 * Whether a TaskStop under way stops this agent, once core decided (M2c Task 7h, lifecycle/REV3 and
 * REV4): `true` when it stops it, `false` when core denied it (or threw, which `keep()` reads the
 * same), `undefined` when none is under way. A path that a TaskStop pre-empted (the park of a
 * continuation's landing) waits on this, and goes on when it is `false`: a denied TaskStop
 * never leaves the agent running unfollowed. A newer TaskStop that began meanwhile is waited for in
 * turn. `stopsActive` and `stopDecision` are set in one tick (`stop.ts` `serveTaskStop`), so a stop
 * counted with no decision left is one `keep()` already cleared: denied.
 */
export async function taskStopStops(a: RosterAgent): Promise<boolean | undefined> {
  let seen: Promise<boolean> | undefined
  for (;;) {
    const d = a.stopDecision
    if (d === undefined) return (a.stopsActive ?? 0) > 0 || seen !== undefined ? false : undefined
    if (d === seen) return await d
    seen = d
    if (await d) return true
  }
}

/** Every Roster agent of the session. */
export const agents = new Map<string, RosterAgent>()

/**
 * A surface attached (`session.attach`): a "nobody to ask" reading a carrier call's check gave
 * before it is void, so the request that call gives the model runs its model step and its `approve`
 * call's own check is asked who answers now (the Task 2h review's R3: one carrier call polls for up
 * to 20 s after its check, and a person who attaches inside that window is asked). A reading that
 * names a person or a host stands. Answers how many readings it voided.
 */
export function voidNobodyReadings(): number {
  let n = 0
  for (const a of agents.values()) {
    if (a.carrierApprover?.approver === 'none') {
      a.carrierApprover = undefined
      n++
    }
    if (a.relayInput?.approver === 'none') {
      a.relayInput = { approvalId: a.relayInput.approvalId }
      n++
    }
  }
  return n
}

/**
 * Whether the agent is gone: its end is recorded, and no create of it is in flight. An agent whose
 * create runs is still found by its name (A6, T8-1).
 */
export function isGone(a: RosterAgent): boolean {
  return a.isEnded && a.creating === undefined
}

/**
 * The Roster agent a spawn `name` or an agentId addresses (Tasks 3 and 4). An agent whose end is
 * recorded is addressed by its agentId only: its name may now be another agent's (review T3-4).
 */
export function resolveAgent(to: string): RosterAgent | undefined {
  const byId = agents.get(to)
  if (byId !== undefined) return byId
  for (const a of agents.values()) if (a.name === to && !isGone(a)) return a
  return undefined
}

/** For tests and the heartbeat (Task 4): marks agents so their next turn reads their end. */
export function markBrokerRestarted(): void {
  for (const a of agents.values()) if (!a.isEnded && a.brokerId !== undefined) a.brokerRestarted = true
}


/**
 * An `ensure` started a new broker (Install, C2; `ensure.ts` `ensure`, the one place that reads a
 * start's result): the new broker keeps every Claude agent detached, with its event queue started
 * again, so each live Claude agent is claimed before its next
 * turn (`roster.ts` `claimRestarted`), whichever request started it.
 */
export function markClaudeRestarted(): void {
  for (const a of agents.values()) if (a.engine === 'claude' && !a.isEnded && a.brokerId !== undefined) a.needsClaim = true
}

/**
 * Records that a stop of this agent is in flight. The `TaskStop` hook calls it before core stops
 * its task (Task 5f.3), so the abort core's kill raises, and any later one, sends no `Interrupt`
 * (Task 3).
 */
export function markStopInFlight(a: RosterAgent): void {
  a.stopInFlight = true
  // F1: a stop, a kill or a park takes a fork's leaves back.
  endForkCall(a)
}

/** This mod instance's event log (its own `<stem>.<id>.jsonl`, Task 5f.2): off unless the `eventLog` option names a path. */
export const eventLog = newLog()

/**
 * A line on an account row that names an account or a move to one (claude-pool step 2, Task 5).
 * The `agentRecord` line leaves it out, so the log names no account.
 */
function isNamingLine(line: string): boolean {
  return line.startsWith('account ') || line.startsWith('the move to account ') || line.startsWith('the move to another account failed (')
}

/**
 * A permission mode as the `agentRecord` line writes it (T1-6): one of Claude Code's modes as given,
 * anything else `"other"`. Compared one by one, so nothing is built at import (T1-42).
 */
function knownMode(v: string): string {
  return v === 'default' || v === 'acceptEdits' || v === 'plan' || v === 'bypassPermissions' || v === 'dontAsk' || v === 'auto' ? v : 'other'
}

/**
 * The last `agentRecord` entry written for each agent of a log instance, so an unchanged agent is not
 * written again. Made at the first line written, never while the event log is off (T1-42).
 */
let recordsWritten: Map<string, string> | undefined

/**
 * Writes one `agentRecord` line (V2 Task 1) when the event log is on: for each agent with a broker
 * id that has not ended and is not foreign, the facts the kit's rows read, at the sites where
 * release 2 saved its record. It holds no prompt or answer text, no account label and no e-mail
 * address: `held` and `final` are given as a count and a flag only (fix rounds 1, 3, 4 and 5;
 * T1-6, T1-40, T1-45, T1-46). No model name is written, the requested one included: `runModelSame`
 * says whether the model the broker names is the one the mod requested for that agent (`false` when
 * the broker names none), and is left out only when the mod requested none. An effort is written
 * only as one of `CLAUDE_EFFORTS` (the levels the mod checks a worker's effort against): `effort`, the
 * requested one, so; `runEffort`, the one the broker names, so when it also equals the requested one;
 * anything else `"other"`. A mode is written only as one of Claude Code's modes and a broker id only
 * as 32 hex digits, else `"other"`; a token count's request keys are replaced by their place; each
 * account row line is one the mod builds from fixed words and a date, the lines that name an account
 * left out. An agent is written again only
 * when its entry changed. With the log off it returns at once, and computes nothing.
 */
export async function logAgentRecords($: { fs: Pick<EngineInterface['fs'], 'write'> }, site: string): Promise<void> {
  if (eventLog.path === undefined) return
  const changed: Record<string, unknown>[] = []
  for (const a of agents.values()) {
    if (a.brokerId === undefined || a.isEnded || a.isForeign === true) continue
    const f = a.tokenFacts
    const entry: Record<string, unknown> = {
      agentId: a.agentId,
      brokerId: /^[0-9a-f]{32}$/.test(a.brokerId) ? a.brokerId : 'other',
      ...(a.engine === 'claude' ? { engine: 'claude' } : {}),
      ...(a.model === undefined ? {} : { runModelSame: a.runModel === a.model }),
      ...(a.effort === undefined ? {} : { effort: CLAUDE_EFFORTS.includes(a.effort) ? a.effort : 'other' }),
      ...(a.runEffort === undefined ? {} : { runEffort: a.runEffort === a.effort && CLAUDE_EFFORTS.includes(a.runEffort) ? a.runEffort : 'other' }),
      ...(f === undefined ? {} : { tokenFacts: { ...(f.input === undefined ? {} : { input: f.input }), ended: f.ended, open: f.open.map(([, n], i) => [String(i), n]), ...(f.lost === true ? { lost: true } : {}) } }),
      ...(a.workerMode === undefined ? {} : { workerMode: knownMode(a.workerMode) }),
      ...(a.upUnsure === true ? { upUnsure: true } : {}),
      ...(a.sawNotBypass === true ? { sawNotBypass: true } : {}),
      ...(a.downOwed === true ? { downOwed: true } : {}),
      ...(a.turnParentMode === undefined ? {} : { turnParentMode: knownMode(a.turnParentMode) }),
      ...(a.turnSettings === undefined ? {} : { turnSettings: { mode: knownMode(a.turnSettings.mode) } }),
      ...(a.accountRows === undefined ? {} : { accountRows: a.accountRows.filter(([, line]) => !isNamingLine(line)) }),
      heldCount: a.held?.length ?? 0,
      ...(a.final !== undefined && a.continuing === undefined ? { hasFinal: true } : {}),
    }
    const text = JSON.stringify(entry)
    const key = `${eventLog.instanceId}/${a.agentId}`
    recordsWritten ??= new Map()
    if (recordsWritten.get(key) === text) continue
    recordsWritten.set(key, text)
    changed.push(entry)
  }
  if (changed.length > 0) await writeLine($, eventLog, { t: 'agentRecord', site, agents: changed })
}

/**
 * Logs one dispatch of a `tool.check` hook (Task 5f.2), logging only: `next.origin`, whether the
 * event carried a `tool_use_id`, `e.tool`, and the approver the engine named (`null` when absent;
 * the Task 2g review's M6 reads the carrier's). Queued without waiting, so it never delays the check
 * (row 117: which dispatch `cc-plugin-sec-default` passes on past this mod is open).
 */
export function logCheck($: Pick<EngineInterface, 'fs'>, hook: string, e: { tool?: unknown; tool_use_id?: unknown; agentId?: unknown; approver?: unknown }, next: unknown): void {
  let origin: unknown = null
  try {
    origin = (next as { origin?: unknown } | undefined)?.origin ?? null
  } catch {
    origin = 'unreadable'
  }
  void writeLine($, eventLog, {
    t: 'toolCheck',
    hook,
    tool: typeof e.tool === 'string' ? e.tool : null,
    origin,
    hasToolUseId: typeof e.tool_use_id === 'string' && e.tool_use_id !== '',
    agentId: typeof e.agentId === 'string' ? e.agentId : null,
    approver: typeof e.approver === 'string' ? e.approver.slice(0, 40) : null,
  })
}

/** Any line break, the Unicode line and paragraph separators included. */
const LINE_BREAK = new RegExp(`[\\r\\n${String.fromCharCode(0x2028, 0x2029)}]`)

/** A failure's text for the event log: its first line, whitespace collapsed, at most `n` characters. */
export function oneLine(s: string, n = 200): string {
  const nl = s.search(LINE_BREAK)
  const one = (nl < 0 ? s : s.slice(0, nl)).replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

/**
 * Logs one broker call the mod made. A dropped connection (`down`) carries the engine's text
 * (`message`, Task 5h.B): on 2.1.321 a fetch its dispatch's abort cut reads as one (row 128).
 */
export function logCall($: Pick<EngineInterface, 'fs'>, a: RosterAgent | undefined, route: string, r: Reply, extra: Record<string, unknown> = {}): Promise<void> {
  return writeLine($, eventLog, {
    t: 'call',
    route,
    agentId: a?.agentId,
    brokerId: a?.brokerId,
    outcome: r.kind,
    status: r.kind === 'down' ? null : r.status,
    code: r.kind === 'http' ? (r.code ?? null) : null,
    ...(r.kind === 'down' ? { message: oneLine(r.message) } : {}),
    ...extra,
  })
}

/**
 * Sets the turn's final answer from what the transcript holds, when the turn is over. The agent's
 * end read with a failed turn gives the end's text, led as the failed turn's would be (dogfood D10,
 * fix round 1).
 */
export function settle(a: RosterAgent, model: string): void {
  const t = a.transcript
  if (t.agentEnded !== undefined) {
    a.isEnded = true
    const lead = t.turnEnded?.status === 'failed' ? FAILED_LEAD : ''
    // A5a Task 9 (T9-1): the followed turn's park for the mode, read with the agent's end, is a
    // restart that cannot follow: the end's notice, then T9's fourth line.
    const stopped = isModeEnded(t) ? `\n\n${MODE_STOPPED_LINE}` : ''
    a.final = { text: `${lead}${finalOfAgentEnded(t.agentEnded, wordsOf(a))}${stopped}`, usage: mapUsage(addUsage(a.switchedUsage, t.turnEnded?.usage), model), end: 'ended' }
    return
  }
  if (t.turnEnded !== undefined) {
    a.final = { text: finalOfTurn(t, t.turnEnded, wordsOf(a)), usage: mapUsage(addUsage(a.switchedUsage, t.turnEnded.usage), model) }
    t.turnId = undefined
  }
}

/**
 * Folds one events page (asked from `after`) into the agent. Once `agent/ended` is read the agent
 * waits for its evicting poll; otherwise the turn settles when it ended. `mayContinue`: the reader is
 * the carrier's poll, whose continue takes a usage-limit refusal it folds (`ingest`; claude-pool
 * step 2, Task 4).
 */
export function absorb(a: RosterAgent, after: number, page: AgentEventsPage, model: string, mayContinue = false): void {
  const t = a.transcript
  // Dogfood E4, fix round 2: a fold that stopped before the page's end (`foldedCount`) keeps the
  // cursor at its last folded event, so the page's cursor is not taken.
  const isWhole = foldedCount(t, page.events, mayContinue) === page.events.length
  ingest(t, after, page.events, wordsOf(a), a.workflow !== undefined, mayContinue)
  const cursor = Number(page.cursor)
  if (isWhole && Number.isSafeInteger(cursor) && cursor > t.cursor) t.cursor = cursor
  if (t.agentEnded !== undefined) {
    a.isEnded = true
    a.needsEvictingPoll = true
    return
  }
  settle(a, model)
}
