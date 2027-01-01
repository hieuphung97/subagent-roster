// The restore of a marked task (E2, issue #135; design
// `docs/superpowers/specs/2026-12-12-e2-end-paths-design.md`, sections 7.2 and 7.4).
//
// Claude Code restores a continued conversation's Codex agent as a native agent. The spawn hook
// (`roster.ts`) always denies that, and `moveMarked` asks the broker to move the agent to this
// session: first whose agent it is (no row), then the move with the `continued-in` row that leads
// from its owner to this session. Without that row nothing is asked to move (owner item 774). It is
// read from the file that the owner named as its transcript: at the agent's create, or after the move
// that gave it the agent (T3-02; design 13.7 (1)). Each refusal has its own line (13.7 (3)).
// Nothing here runs a turn, and nothing here throws: every end is an outcome with its words.

import type { EngineInterface } from 'claude-code'

import { call, describe, originOf, sessionOf, type Origin, type Reply } from './broker'
import { SHAPES, type Accepted, type AgentMoved, type AgentState, type ContinuedIn } from './contract.gen'
import { mismatch } from './ensure'
import { currentLink, isUnreached, reEnsure, retryUnreachedTold } from './link'
import { noteTranscript, rowLeadingHere } from './succession'

type Options = Readonly<Record<string, unknown>>

const TASK = 'Subagent Roster: this background task'
/** Design 7.2, word for word (owner item 759). */
export const RESTORE_ENDED = `${TASK} was a Codex agent that has ended, so it was not resumed. Start a new Codex agent to go on.`
/** Design 13.7 (3), word for word (owner item 883): nothing shows that this session continues the agent's owner. */
export const RESTORE_NO_PROOF = 'Subagent Roster: this background task is a Codex agent of an earlier session, and this session could not be shown to continue it, so it was not resumed. Start a new Codex agent to go on.'
/** Design 13.7 (3), word for word (owner item 883): the broker recorded another session as the one that continues the owner's. */
export const RESTORE_OTHER = 'Subagent Roster: this background task is a Codex agent, and another session was already recorded as the one that continues its session, so it was not resumed here. Start a new Codex agent to go on.'
/** The agent is this session's own, and this mod instance has no record of it: the mod was reloaded (#131). */
export const RESTORE_RELOADED = `${TASK} is a Codex agent that this session started before the Subagent Roster mod was reloaded, so it cannot be reached here and was not resumed. Start a new Codex agent to go on.`
export const RESTORE_NO_BROKER = `${TASK} is a Codex agent, and the broker could not be reached, so it was not resumed. Send it a message to try again.`
const RESTORE_FAILED = (why: string): string => `${TASK} is a Codex agent, and it could not be moved to this session (${why}), so it was not resumed. Send it a message to try again.`
/** The broker, or this instance's start, did not answer within the hook's time (T3-11). */
export const RESTORE_LATE = `${TASK} is a Codex agent, and the broker did not answer in time, so it was not resumed. Send it a message to try again.`
/** The moved agent: no turn was started (owner item 776). `isRunning`: Codex still had its turn open at the move. */
export const restoreMoved = (isRunning: boolean): string =>
  `${TASK} is a Codex agent, and it moved to this session. ${isRunning ? 'Its last turn goes on, and its answer will be shown here. A message you send it now joins that turn.' : 'Its last turn was interrupted when the conversation moved, and nothing was run again. Send it a message to go on.'}`
/** This session's own agent, which a restore with no message names. */
export const RESTORE_KNOWN = `${TASK} is a Codex agent of this session, so Claude Code did not resume it. Send it a message to go on.`

/**
 * The second mark of an agent. A release before this one ended an agent of full access that got a
 * sandbox, and made a new one with this mark. Nothing writes it now. It is still asked for, because a
 * conversation of such a release can name one.
 */
export const recreatedMark = (mark: string): string => `${mark}-r`

/** What a move came to: the moved agent, or the line that says why not. */
export type MoveOutcome = { kind: 'moved'; state: AgentState; cursor: number; model?: string; effort?: string } | { kind: 'refused'; line: string }

/** How often one request of the move is sent at most: a 500 and a lost reply may be sent again. */
const MOVE_TRIES = 3

/** One request of the move (`POST /agents/move`, or the name of this session's transcript); undefined when no broker could be reached. */
async function post<T>($: EngineInterface, options: Options, path: string, body: unknown, from: Origin): Promise<Reply<T> | undefined> {
  let link = currentLink() ?? (await reEnsure($, options.brokerPath))
  let r: Reply<T> | undefined
  for (let i = 0; i < MOVE_TRIES && link !== undefined; i++) {
    const told = await retryUnreachedTold($, options.brokerPath, link, (at) => call<T>($, at, 'POST', path, body, from))
    r = told.reply
    if (r.kind === 'down' || r.kind === 'unauthorized' || isUnreached(r)) {
      link = told.ensured !== undefined ? told.ensured.fresh : await reEnsure($, options.brokerPath)
      r = undefined
      continue
    }
    if (r.kind !== 'http' || r.status !== 500) return r
  }
  return r
}

/**
 * Asks the broker to move the marked agent of the task `claudeAgentId` to this session. Never
 * throws. `from`: the resume it answers, else the call's own moment. An agent that an earlier release made again has another mark (`recreatedMark`), asked when the first ended.
 */
export async function moveMarked($: EngineInterface, options: Options, claudeAgentId: string, mark: string, from: Origin = originOf($)): Promise<MoveOutcome> {
  const refused = (line: string): MoveOutcome => ({ kind: 'refused', line })
  const ask = (m: string, succession: ContinuedIn[]) => post<AgentMoved>($, options, '/agents/move', { mark: m, claudeAgentId, succession }, from)
  try {
    for (const m of [mark, recreatedMark(mark)]) {
      let r = await ask(m, [])
      if (r?.kind === 'ok' && r.body.outcome === 'refused-no-succession') {
        const owner = r.body.claudeSessionId
        if (typeof owner === 'string' && owner === (await $.session.id())) return refused(RESTORE_RELOADED)
        // Only the owner names its transcript. With no name, as after a move, nothing is read.
        const row = typeof owner === 'string' ? await rowLeadingHere($, owner, r.body.transcriptId) : undefined
        if (row === undefined) return refused(RESTORE_NO_PROOF)
        r = await ask(m, [row])
      }
      if (r === undefined) return refused(RESTORE_NO_BROKER)
      if (r.kind !== 'ok') return refused(RESTORE_FAILED(describe(r)))
      const { outcome, agent, cursor, model, effort } = r.body
      if (outcome === 'refused-ended') continue
      if (outcome === 'refused-other-session') return refused(RESTORE_OTHER)
      if (outcome !== 'moved') return refused(RESTORE_NO_PROOF)
      const wrong = mismatch(SHAPES.AgentState, agent)
      if (wrong !== undefined) return refused(RESTORE_FAILED(`the broker's reply is outside the contract: ${wrong}`))
      const state = agent as AgentState
      if (state.status === 'ending' || state.status === 'ended') return refused(RESTORE_ENDED)
      // This instance's own look needs it from here on (`succession.ts` `fateOf`), and the session that
      // continues this one needs the broker to have it (design 13.7 (1)).
      await nameOwnTranscript($, options, m, claudeAgentId, from)
      const at = Number(cursor)
      return { kind: 'moved', state, cursor: Number.isSafeInteger(at) && at >= 0 ? at : 0, ...(typeof model === 'string' ? { model } : {}), ...(typeof effort === 'string' ? { effort } : {}) }
    }
    return refused(RESTORE_ENDED)
  } catch {
    return refused(RESTORE_FAILED('the mod failed while it asked'))
  }
}

/**
 * Design 13.7 (1): the session that the agent moved to names its own transcript to the broker, which
 * keeps it only from the agent's owner of that generation, read when it acts (`name_transcript`). The
 * file named is the one of the move's own session, read by its path, which names that session: a
 * session that changed meanwhile names nothing, and its call is refused here or by the broker. Apart
 * from the move, so a repeated move's kept answer is never a name. Never throws.
 */
async function nameOwnTranscript($: EngineInterface, options: Options, mark: string, claudeAgentId: string, from: Origin): Promise<void> {
  try {
    const s = await sessionOf($, from)
    if (s?.id === undefined || s.left !== undefined) return
    const own = await noteTranscript($, s.id)
    if (own === undefined || s.left !== undefined) return
    await post<Accepted>($, options, '/agents/transcript', { mark, claudeAgentId, transcriptId: own }, from)
  } catch {
    // Unnamed: the next continuation's restore is denied with its line (limit 8).
  }
}

/** The words of a marked resume refused before the broker is asked: `why`, as the mod names it elsewhere. */
export const restoreHeld = (why: string): string => RESTORE_FAILED(why)
