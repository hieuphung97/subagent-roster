// The report of a failed or stopped turn (decision 0010, design 3.3; owner item 299; desktop plan,
// Task K4). An `agent.report` hook, on every surface, for the agents in this mod instance's own
// map: a `failed` or `stopped` report says so in its first line, then carries the agent's text; a
// `completed` report is unchanged. Any other agent's report, of any kind, is passed on unchanged.
//
// The parent model reads the report, so its first line names no account and holds no text an agent,
// an engine or the runtime chose. The failed line's reason is only ever one the mod recorded where
// it built that failure: `replyReason`, P3's key-free `describe` (`broker.ts`) of a reply that is not
// `down`, passed to `finalStep` (`roster.ts`) and kept in `RosterAgent.failedReason`. Every other
// final records none: every `finalStep` call sets the field, `rosterCatch` and step 0 clear it, and
// each report of the agent takes it, so a later run's report never reads an earlier run's reason.
// No reason is ever read from `lastReport` or any other text. With no reason the line gives P3's
// fixed sentence.

import type { On } from 'claude-code'
import { wordsOf, type RosterAgent } from './agent'
import { describe, olderBrokerSentence, type Reply } from './broker'
import { endAs } from './agentline'
import { isRosterWorker, workerMark } from './worker'

/** The first line of a failed or stopped report (decision 0010, design 3.3). The trailing `.` is not doubled. */
export function reportFirstLine(kind: 'Codex' | 'Claude', status: 'failed' | 'stopped', reason: string | undefined): string {
  if (status === 'stopped') return `Subagent Roster: the ${kind} agent was stopped before it finished.`
  const why = (reason ?? olderBrokerSentence(undefined)).trim()
  return `Subagent Roster: the ${kind} agent's turn failed: ${why.endsWith('.') ? why : `${why}.`}`
}

/** The report: `first` alone when `text` is empty, else `first`, a newline, then `text`. */
export function reportText(first: string, text: string): string {
  return text === '' ? first : `${first}\n${text}`
}

/**
 * The reason a failed reply gives the report: P3's `describe`, which is key-free (a new broker's
 * `safe`, else P3's fixed sentence). Undefined for a `down` reply, whose text is the runtime's own.
 */
export function replyReason(r: Exclude<Reply, { kind: 'ok' }>): string | undefined {
  return r.kind === 'down' ? undefined : describe(r)
}

/**
 * Registers the `agent.report` hook on every surface, filtered on `agents.has(agentId)`. `onEnd`
 * hears each end of an agent in the map, whatever its status.
 */
export function registerReport(on: On, agents: ReadonlyMap<string, RosterAgent>, onEnd?: (a: RosterAgent, status: 'completed' | 'failed' | 'stopped') => void): void {
  on('agent.report', async ($, e, next) => {
    if (workerMark() ?? (await isRosterWorker($, next))) return next(e)
    if (e.agentId === undefined || !agents.has(e.agentId)) return next(e)
    const a = agents.get(e.agentId)!
    // Taken by this report, whatever its status: a later run that builds no final (a held step)
    // never reads this run's reason.
    const reason = a.failedReason
    a.failedReason = undefined
    const status = e.status
    if (status === 'completed' || status === 'failed' || status === 'stopped') onEnd?.(a, status)
    if (status === 'failed' || status === 'stopped') void endAs($, a, status) // the line's end (Task K1, E5 and E6)
    if (status !== 'failed' && status !== 'stopped') return next(e)
    const kind = a.engine !== 'claude' ? 'Codex' : 'Claude'
    const first = reportFirstLine(kind, status, status === 'failed' ? reason : undefined)
    return next({ ...e, text: reportText(first, e.text) })
  }).catch(($, e, next) => next(e)) // a failed rewrite passes the report on unchanged
}
