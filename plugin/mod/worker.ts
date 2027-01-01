// The mod inside a Roster worker (A3b, design 6.4). A worker on the default login loads the person's
// own plugins, this mod among them. The broker marks every worker's environment
// (`SUBAGENT_ROSTER_WORKER=1`), and a mod that sees the mark stands aside: it starts no broker, claims
// nothing, registers no command and draws nothing. So a worker's own subagents are native ones.
//
// - Every hook of the mod starts with the same line, before anything of its own:
//   `if (workerMark() ?? (await isRosterWorker($, next))) return next(e)`. In a worker its event goes on as
//   with no mod. The line stands in each hook, in no shared wrapper: the engine's loader takes a hook
//   only as a function literal, or the name of one, at its own `on("<event>", hook)`.
//   `test/live-mod/plugin-imports.test.ts` checks that no hook lacks it. One statement may stand before
//   it, in `agent.spawn` and `turn.step` alone: the read of the session the hook began in, a number this
//   mod keeps. The `tool.call` hook of the Agent tool first makes the record of a call that it would change
//   (`startReading`, in `roster.ts`), and the line is then the first one of its `try`.
// - Two hooks do something in a worker: `session.start` registers the two Roster agent types alone,
//   and `agent.spawn` refuses them with `WORKER_REFUSAL`. That hook hands no other call on once Claude
//   Code has left it (its `next.signal` is aborted): its `.catch` has answered for it.
// - A `.catch` that would answer in the mod's own way starts with `workerMark()`; the spawn hook's
//   starts with the replay of a call that was handed on, and reads the mark next (`caughtRefusal`). In
//   a worker nothing beneath runs twice, and its failure stands as with no mod. A second `next(e)` answers an ordinary
//   call with the outcome it already has, so those `.catch`es hand on. It runs a stream again, so the
//   step's (`rosterCatch`) throws once the step was handed on.
// - The first hook called reads the mark, and the hooks that come before the answer wait for that read
//   (`isRosterWorker`). The answer is kept for the instance's life, so from then on the line awaits
//   nothing, and a hook runs in the microtask its event came in, as before (6R-24).
// - A read that throws is no mark (named limit 8).

import type { EngineInterface } from 'claude-code'

/** What a Roster agent type asked for inside a worker answers (design section 7, W5). */
export const WORKER_REFUSAL = 'A Roster worker does not start Roster agents.'

let kept: boolean | undefined
/** The read of the mark that is out, which every hook that comes before its answer waits for. */
let reading: Promise<boolean | undefined> | undefined

/** Whether this process is a Roster worker, once it was read (`isRosterWorker`); undefined before. */
export function workerMark(): boolean | undefined {
  return kept
}

/** Forgets the answer: a new instance (`register`) reads for itself. */
export function resetWorkerMark(): void {
  kept = undefined
  reading = undefined
}

/**
 * Whether this process is a Roster worker: the mark is read once, and the answer kept. Never throws.
 * `next`: the calling hook's own; its `signal` says that the hook has ended.
 *
 * The first hook reads; the others wait for that read, and go on in the order they came. A call on
 * `$` can end with the hook that made it, answered or not. So when that hook ends first, its read
 * counts for nothing: the first hook that waited reads in its place, and the rest wait for that one.
 */
export async function isRosterWorker($: Pick<EngineInterface, 'env'>, next?: { readonly signal?: AbortSignal }): Promise<boolean> {
  while (kept === undefined) {
    const isOwn = reading === undefined
    const mine = (reading ??= readMark($, next?.signal))
    const answer = await mine
    if (answer !== undefined) {
      kept ??= answer
    } else {
      if (reading === mine) reading = undefined
      if (isOwn) return false // this hook has ended: nothing it does counts
    }
  }
  return kept
}

/** One read of the mark; undefined when the hook that makes it ended first. A read that throws is no mark. */
async function readMark($: Pick<EngineInterface, 'env'>, signal: AbortSignal | undefined): Promise<boolean | undefined> {
  if (signal?.aborted) return undefined
  const ended = new Promise<undefined>((resolve) => signal?.addEventListener('abort', () => resolve(undefined), { once: true }))
  const read = async (): Promise<boolean | undefined> => {
    try {
      return (await $.env.get('SUBAGENT_ROSTER_WORKER')) === '1'
    } catch {
      return signal?.aborted ? undefined : false
    }
  }
  return Promise.race([read(), ended])
}
