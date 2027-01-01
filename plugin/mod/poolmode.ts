// Mode 2 (plan `docs/_plans/claude-pool.md`, step 4, task T1, part A): with the pool mode on (the
// store's `mode`; with none stored it is on: A6, design D1), a spawn of a built-in kind (its provider
// `{ plugin: "engine", tier: "core" }`) is rewritten to `subagent-roster:claude` before any other
// check, and its kind is kept on the agent's record. A fork of the main conversation is taken too, and
// its spawn is not rewritten (F1; `isMainFork`). Every other new spawn the hook sees runs natively, with
// one toast for each class (A6, design D2, R4 to R7; `roster.ts` `nativeRun`): a fork that a subagent or
// a Workflow starts, a teammate, a Workflow's agent, and a custom kind (a project's, the user's,
// `--agents`' or another plugin's). The Roster types are never rewritten. No text here names an account's label, a folder or
// a move (the safety contract, clause 6). A message to an agent that ran natively goes on natively too
// (design D3; `roster.ts` `nativeVerdict`).

import type { AgentSpawnInput } from 'claude-code'
import { stripUnsafe } from './safe'

type Spawn = Pick<AgentSpawnInput, 'subagentType' | 'provider' | 'fork' | 'isTeammate' | 'workflow' | 'resume' | 'parentAgentId'>

/**
 * Whether mode 2 is on (pane plan, Task P5): the effective settings' `mode` (`rostersettings.ts`
 * `currentSettings`, read from the broker's store at every spawn). On by default (A6, design D1): only
 * "Native subagents" turns it off.
 */
export function isPoolMode(s: { readonly mode?: unknown }): boolean {
  return s.mode !== 'native'
}

/** A kind as a refusal names it: one line, nothing a reader cannot see. */
export function kindName(kind: string): string {
  return stripUnsafe(kind).slice(0, 80) || 'unnamed'
}

/** What a new spawn that names no Roster type is, sorted from the call alone (A6, "Mechanism" 1). */
export type SpawnClass = 'fork' | 'teammate' | 'workflow' | 'builtin' | 'custom'

/** Whether an `agent.spawn` is a fork's, by its type or by its flag: a new spawn, or the resume that a message to one raises (F1). */
export function isForkSpawn(e: Pick<Spawn, 'subagentType' | 'fork'>): boolean {
  return e.fork === true || e.subagentType === 'fork'
}

/**
 * The class of a new spawn of a type that is not the mod's own, and its kind as a text names it. The
 * pool takes `builtin`, and of `fork` those of the main conversation (`isMainFork`). The first class that fits is the spawn's: a fork inside a Workflow is a
 * fork, and a Workflow's agent of a custom kind is a Workflow's agent. A resume is never sorted.
 */
export function poolTake(e: Spawn): { kind: string; class: SpawnClass } {
  const kind = kindName(e.subagentType)
  if (isForkSpawn(e)) return { kind, class: 'fork' }
  if (e.isTeammate === true) return { kind, class: 'teammate' }
  if (e.workflow !== undefined) return { kind, class: 'workflow' }
  const p = e.provider as { plugin?: unknown; tier?: unknown } | undefined
  return { kind, class: p?.plugin === 'engine' && p.tier === 'core' ? 'builtin' : 'custom' }
}

/**
 * Whether a new spawn is a fork of the main conversation (F1): not one that a subagent makes, which names
 * its `parentAgentId`, and not one in a Workflow.
 */
export function isMainFork(e: Spawn): boolean {
  return poolTake(e).class === 'fork' && e.parentAgentId === undefined && e.workflow === undefined
}

/** Mode 2's answer to a resume, typed as another kind, of a Codex agent the mod runs: it resumes only as its own type. Names the type, not the engine's word (row S1). */
export function poolCodexResumeRefusal(kind: string): string {
  return `Subagent Roster: pool mode refused to resume this agent as ${kindName(kind)}, because it is a subagent-roster:codex agent, which resumes only as its own type.`
}

/** Mode 2's answer when the spawn hook failed before it handed the spawn on: a deny, never native. */
export function poolCaught(kind: string): string {
  return `Subagent Roster: the spawn hook failed, so the ${kindName(kind)} agent was not started.`
}
