// Mode 2 (plan `docs/_plans/claude-pool.md`, step 4, task T1, part A): with the pool mode on (the
// store's `mode`, else the switch `claudePool`; pane P5), every Agent-tool subagent runs in the pool. A spawn of a built-in kind (its
// provider `{ plugin: "engine", tier: "core" }`) is rewritten to `subagent-roster:claude` before any
// other check, and its kind is kept on the agent's record. Every other new spawn the hook sees is
// refused, with one sentence that names the kind and why: a fork, a teammate, a Workflow agent of a
// native kind, a project, user or `--agents` kind, and another plugin's. The Roster types are never
// rewritten. No text here names an account's label, a folder or a move (the safety contract,
// clause 6).

import type { AgentSpawnInput } from 'claude-code'
import { stripUnsafe } from './safe'

type Spawn = Pick<AgentSpawnInput, 'subagentType' | 'provider' | 'fork' | 'isTeammate' | 'workflow' | 'resume'>

/**
 * Whether mode 2 is on (pane plan, Task P5): the effective settings' `mode` (`rostersettings.ts`
 * `currentSettings`, read from the broker's store at every spawn); for a value with no `mode` (the
 * plugin's options), the `claudePool` switch, a boolean `true`. Off by default (mode 1).
 */
export function isPoolMode(s: { readonly mode?: unknown; readonly claudePool?: unknown }): boolean {
  if (s.mode === 'pool' || s.mode === 'native') return s.mode === 'pool'
  return s.claudePool === true
}

/** A kind as a refusal names it: one line, nothing a reader cannot see. */
export function kindName(kind: string): string {
  return stripUnsafe(kind).slice(0, 80) || 'unnamed'
}

/**
 * What mode 2 does with a new spawn of a type that is not the mod's own: `{ kind }` when it is a
 * built-in kind the pool takes, `{ kind, deny }` otherwise. A resume is never rewritten (its type is
 * fixed); the spawn hook refuses one it does not own (`poolResumeRefusal`).
 */
export function poolTake(e: Spawn): { kind: string; deny?: string } {
  const kind = kindName(e.subagentType)
  const refused = (why: string) => ({ kind, deny: `Subagent Roster: pool mode refused the ${kind} agent, because ${why}.` })
  if (e.fork === true || e.subagentType === 'fork') return refused('a fork copies this conversation, which an agent on your Claude account pool cannot take')
  if (e.isTeammate === true) return refused('a teammate cannot run on your Claude account pool')
  if (e.workflow !== undefined) return refused('a Workflow agent of a built-in kind cannot run on your Claude account pool')
  const p = e.provider as { plugin?: unknown; tier?: unknown } | undefined
  if (p?.plugin === 'engine' && p.tier === 'core') return { kind }
  const from = p?.plugin === 'project' ? "this project's agents" : p?.plugin === 'flag' ? 'the --agents flag' : p?.tier === 'user' ? 'your own agents' : typeof p?.plugin === 'string' ? `the ${kindName(p.plugin)} plugin` : 'an origin Claude Code did not name'
  return refused(`only built-in kinds run on your Claude account pool, and this one comes from ${from}`)
}

/** Mode 2's answer to a resume of an agent the mod does not run: it ran on this session's own account. */
export function poolResumeRefusal(kind: string): string {
  return `Subagent Roster: pool mode refused to resume the ${kindName(kind)} agent, because it ran on this session's own account, not on your Claude account pool.`
}

/** Mode 2's answer to a resume, typed as another kind, of a Codex agent the mod runs: it resumes only as its own type. Names the type, not the engine's word (row S1). */
export function poolCodexResumeRefusal(kind: string): string {
  return `Subagent Roster: pool mode refused to resume this agent as ${kindName(kind)}, because it is a subagent-roster:codex agent, which resumes only as its own type.`
}

/** Mode 2's answer when the spawn hook failed before it handed the spawn on: a deny, never native. */
export function poolCaught(kind: string): string {
  return `Subagent Roster: the spawn hook failed, so the ${kindName(kind)} agent was not started.`
}
