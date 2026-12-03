// The recent moves of this session's agents, as the pane's Agents section draws them (pane plan,
// Task P3; decision 0009, "The pane"). Kept in this module's memory only: never in `$.state`, never
// in `$.store`. A reload or a new mod instance starts with none. At most `MAX_MOVES` are kept, the
// oldest dropped first.
//
// `from` and `to` are keys (`account/moved`'s structured fields). The pane draws them as the
// accounts' names, read from the accounts view; it never draws a key.

/** How many moves are kept. */
export const MAX_MOVES = 20

/** One move: when the mod heard it, which agent, from and to which key, why, and the reset. */
export type Move = { atMs: number; agentId: string; from: string; to: string; reason: string; resetAtMs?: number }

const moves: Move[] = []

/** Keeps one move; past `MAX_MOVES` the oldest goes. */
export function noteMove(m: Move): void {
  moves.push({ ...m })
  if (moves.length > MAX_MOVES) moves.splice(0, moves.length - MAX_MOVES)
}

/** The latest moves, newest first, at most `limit` (and at most `MAX_MOVES`). */
export function recentMoves(limit = MAX_MOVES): readonly Move[] {
  return moves.slice(-Math.max(0, Math.min(limit, MAX_MOVES))).reverse()
}

/** Unit rows only: a new instance's empty memory. */
export function resetMovesForTests(): void {
  moves.length = 0
}
