// What tells the mod that a conversation went on in another Claude Code process (E2, issue #135;
// design `docs/superpowers/specs/2026-12-12-e2-end-paths-design.md`, sections 7.1 to 7.4; readings
// `docs/research/measurements/2026-12-e2-pin.md`).
//
// - The mark (`[roster:<16 hex>]`) on a Codex agent's task description. A restore brings a task back
//   with its description whole and nothing else of Roster's, so the mark says which task it was. It
//   is a reference: the broker binds it to one agent at the create, and its spelling proves nothing.
// - The `continued-in` row: Claude Code writes it as the last row of a session's transcript when the
//   conversation goes on in another session. A row that is not the last proves nothing: a later
//   `claude --resume` of that session wrote after it. Named limit: it is a file that the person's own
//   programs can write, so it proves a succession between honest sessions only.
// - A path says nothing about the file at it: any program may put another one there. So the session
//   that creates a marked agent names its own transcript's device and inode with that create
//   (`noteTranscript`), the broker keeps them with the agent (`transcriptId`), and the next session's
//   mod reads a transcript only when the file it opened is that one (T3-02, `PROOF_SCRIPT`). After a
//   move the new owner names its own the same way (`move.ts`, design 13.7 (1)), so an agent follows a
//   chain of continuations. Until the owner named it, as when its create named none, nothing proves
//   the next one, and its restore is denied. So is that of an agent whose transcript Claude Code
//   itself replaced. `$.state` is one process's, and `$.store` across processes is unmeasured, so
//   neither carries it.
// - A superseded instance: it draws on no surface and its own transcript ends in its own
//   `continued-in` row. `surfaces()` alone is `[]` in a `-p` run and in a detached session too. A look
//   that cannot tell decides nothing (design 13.7 (2), T3-21): the session is taken as here, and the
//   next heartbeat looks again.

import type { EngineInterface } from 'claude-code'

import type { ContinuedIn } from './contract.gen'

type Reads = Pick<EngineInterface, 'session' | 'clock' | 'process'>

const MARK = / ?\[roster:([0-9a-f]{16})\]/
const MARKS = new RegExp(MARK.source, 'g')

/** A new mark: 16 random hex characters. */
export function newMark(): string {
  return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The mark a task's description carries, or undefined. */
export function markOf(description: unknown): string | undefined {
  return typeof description === 'string' ? MARK.exec(description)?.[1] : undefined
}

/** A text without any mark: what the mod compares and draws. Any other value is given back as it is. */
export function withoutMark<T>(text: T): T {
  return typeof text === 'string' && MARK.test(text) ? (text.replace(MARKS, '') as T & string) : text
}

/** A description with `mark` as its one mark, at its end; the rest stays byte for byte (T3-01). */
export function withMark(description: string | undefined, mark: string): string {
  const own = withoutMark(description) ?? ''
  return `${own === '' ? '' : `${own} `}[roster:${mark}]`
}

/**
 * What tells one file from every other: its device and inode, its names and its kind, by `stat` alone. No byte of it is read.
 * `noteTranscript` spells this vector out in its call, since a start site's vector must be a literal
 * (`test/live-mod/start-sites.test.ts`); `test/proof-script.test.ts` holds the two equal.
 */
export const IDENTITY = ['/usr/bin/stat', '-f', '%d %i %l %HT'] as const

/** The variables that hand `PROOF_SCRIPT` its path and identity, so that every argument of its shell is a literal (`test/live-mod/start-sites.test.ts`). */
export const PROOF_PATH = 'ROSTER_PROOF_PATH'
export const PROOF_ID = 'ROSTER_PROOF_ID'

/**
 * Reads the proof from one transcript: `$1` its path, `$2` what tells it (`IDENTITY`'s device and
 * inode), taken while its session was live. Both come in the environment (`PROOF_PATH`, `PROOF_ID`),
 * and its first line makes them `$1` and `$2`. It opens the file once and decides on what it opened
 * (T3-02): whatever was put at the path since then is another file, and no byte of it is read.
 *
 * - The open file must have that device and inode, be a regular file, and have one name only. `stat`
 *   with no operand reads its standard input's own file; `/dev/fd/3` would not do, since macOS gives
 *   the device of its fd filesystem there.
 * - The last line is read from that open file, and counts only whole: ended by its newline, and one
 *   flat JSON object with no escape, parsed from its first to its last character (T3-17), whose
 *   `type`, `sessionId` and `continuedInSessionId` come once each. A shell variable drops a NUL, so each
 *   becomes a byte 1 before, which no such object may hold.
 * - It prints `row` and the two ids; `none` for the right file with another last line; `unknown` for
 *   any other file. No other byte of the file leaves it, and none is ever an argument of a program:
 *   `printf` is the shell's own.
 */
export const PROOF_SCRIPT = `set -- "$ROSTER_PROOF_PATH" "$ROSTER_PROOF_ID"
LC_ALL=C
export LC_ALL
unknown() { echo unknown; exit 0; }
[ -f "$1" ] || unknown
exec 3<"$1" || unknown
[ "$(/usr/bin/stat -f '%d %i %l %HT' <&3)" = "$2 1 Regular File" ] || unknown
nl='
'
last=$(/usr/bin/tail -n 1 <&3 | /usr/bin/tr '\\000' '\\001' && printf x) || unknown
case "$last" in *"$nl"x) ;; *) echo none; exit 0 ;; esac
printf '%s\\n' "\${last%"$nl"x}" | /usr/bin/awk '
BEGIN {
  str = "\\"[^\\"\\\\\\\\[:cntrl:]]*\\""
  num = "-?(0|[1-9][0-9]*)([.][0-9]+)?([eE][-+]?[0-9]+)?"
  pair = str ":(" str "|" num "|true|false|null)"
  whole = "^[{]" pair "(," pair ")*[}]$"
}
function once(key,  s) { s = $0; return gsub("\\"" key "\\":", "", s) == 1 }
function id(key) {
  if (!once(key) || !match($0, "\\"" key "\\":\\"[A-Za-z0-9_-]+\\"")) return ""
  return substr($0, RSTART + length(key) + 4, RLENGTH - length(key) - 5)
}
NR == 1 && $0 ~ whole && once("type") && index($0, "\\"type\\":\\"continued-in\\"") {
  from = id("sessionId"); to = id("continuedInSessionId")
}
END { if (from != "" && to != "") print "row " from " " to; else print "none" }'`

/** The programs' whole answers: nothing else of them is ever read. */
const PROOF = /^row ([A-Za-z0-9_-]{1,200}) ([A-Za-z0-9_-]{1,200})\n$/
const FILE = /^(\d{1,20} \d{1,20}) 1 Regular File\n$/
const TRANSCRIPT_ID = /^\d{1,20} \d{1,20}$/

/** What tells each transcript of this instance's own sessions, by path: the first answer there was. */
const told = new Map<string, string>()

/**
 * What tells this session's own transcript, at the path Claude Code gives for it: read at each create,
 * whose agent alone carries it to the broker (`transcriptId`), and after a move, for this instance's own
 * look (`fateOf`) and for the broker (`move.ts`). By then Claude Code has written to it. Undefined when it
 * is no regular file with one name, or another file than at this session's first read, or, with
 * `session`, when the path is not that session's own file: the session changed meanwhile. Never throws.
 */
export async function noteTranscript($: Reads, session?: string): Promise<string | undefined> {
  try {
    const { transcriptPath } = await $.session.info()
    if (!transcriptPath.startsWith('/')) return undefined
    if (session !== undefined && !transcriptPath.endsWith(`/${session}.jsonl`)) return undefined
    const r = await $.process.run(['/usr/bin/stat', '-f', '%d %i %l %HT', transcriptPath], { timeoutMs: 5_000 })
    const now = r.exitCode === 0 ? FILE.exec(r.stdout)?.[1] : undefined
    if (now === undefined) return undefined
    const first = told.get(transcriptPath) ?? now
    told.set(transcriptPath, first)
    return first === now ? now : undefined
  } catch {
    return undefined
  }
}

/**
 * The last row of the transcript at `path` when that is the file `id` tells and the row is a
 * `continued-in` one; `none` for that file with another last line, `unknown` for any other file.
 * Rejects as a run does.
 */
async function lastRow($: Reads, path: string, id: string): Promise<ContinuedIn | 'none' | 'unknown'> {
  const r = await $.process.run(['/bin/sh', '-c', PROOF_SCRIPT, 'roster-proof'], { timeoutMs: 5_000, env: { [PROOF_PATH]: path, [PROOF_ID]: id } })
  const ids = r.exitCode === 0 ? PROOF.exec(r.stdout) : null
  if (ids !== null) return { sessionId: ids[1]!, continuedInSessionId: ids[2]! }
  return r.exitCode === 0 && r.stdout === 'none\n' ? 'none' : 'unknown'
}

/** A session id that may be a file's name: no separator, no dot. */
const FILE_ID = /^[A-Za-z0-9_-]{1,200}$/

/**
 * The `continued-in` row that leads from the session `owner` to this one: the last row of the owner's
 * transcript, beside this session's own, in the file that the owner named (`id`). Undefined when that
 * is not proved. Never throws.
 */
export async function rowLeadingHere($: Reads, owner: string, id: unknown): Promise<ContinuedIn | undefined> {
  try {
    if (!FILE_ID.test(owner) || typeof id !== 'string' || !TRANSCRIPT_ID.test(id)) return undefined
    const { transcriptPath } = await $.session.info()
    if (!transcriptPath.startsWith('/')) return undefined
    const row = await lastRow($, `${transcriptPath.slice(0, transcriptPath.lastIndexOf('/') + 1)}${owner}.jsonl`, id)
    return typeof row === 'object' && row.sessionId === owner && row.continuedInSessionId === (await $.session.id()) ? row : undefined
  } catch {
    return undefined
  }
}

/** Whether this instance was seen to draw somewhere: only then does an empty `surfaces()` say something new. */
let wasDrawn = false

/** The session started with a person at a terminal (`session.ts` `noteSessionStart`), or drew at its start (`register.tsx`). */
export function noteDrawn(): void {
  wasDrawn = true
}

/**
 * How long a check waits before it looks again when a session that drew has no surface and no row
 * yet: Claude Code drops the surface first and writes the row up to 1.15 s after the move.
 */
export const ROW_WAIT_MS = 2_000

/** This instance's sessions that it keeps nothing of any more, for good: each with its `continued-in` row. */
const gone = new Map<string, ContinuedIn>()

/** The row a look found for good for the session `id`: its conversation went on where the row says. */
export function goneAs(id: string | undefined): ContinuedIn | undefined {
  return id === undefined ? undefined : gone.get(id)
}

type Look = ContinuedIn | 'here' | 'bare'

/**
 * One look: `bare` is a session that drew, draws nowhere now, and whose transcript ends in an ordinary
 * row. A look that cannot tell (no name of the transcript, another file at its path, a read that
 * failed, ran out or was cut) decides nothing: it is `here` (design 13.7 (2), T3-21).
 */
async function look($: Reads): Promise<Look> {
  try {
    const own = await $.session.id()
    const before = gone.get(own)
    if (before !== undefined) return before
    const surfaces: unknown = await $.session.surfaces()
    if (Array.isArray(surfaces) && surfaces.length > 0) {
      wasDrawn = true
      return 'here'
    }
    const { transcriptPath } = await $.session.info()
    if (!transcriptPath.startsWith('/')) return 'here'
    const id = told.get(transcriptPath)
    if (id === undefined) return 'here'
    const row = await lastRow($, transcriptPath, id)
    if (typeof row === 'object' && row.sessionId === own) {
      gone.set(own, row)
      return row
    }
    return row === 'none' && wasDrawn ? 'bare' : 'here'
  } catch {
    return 'here'
  }
}

/**
 * Where this instance's conversation is, by the signs Claude Code itself leaves on the old session,
 * which no other process can be late with: its own `continued-in` row, once it went on in another
 * process, for good (`goneAs`); else `here`. A session that drew and draws nowhere with an ordinary last
 * row is read once more `ROW_WAIT_MS` later, since Claude Code writes the row after it drops the
 * surface; an ordinary row again is a detached session, and `here`. So is one that never drew, and
 * every look that cannot tell: it ends nothing, and the next heartbeat looks again (design 13.7 (2)).
 * Never throws.
 */
export async function fateOf($: Reads): Promise<ContinuedIn | 'here'> {
  const first = await look($)
  if (first !== 'bare') return first
  try {
    await new Promise<void>((resolve) => void $.clock.after(ROW_WAIT_MS, () => resolve()))
  } catch {
    return 'here'
  }
  const again = await look($)
  return again === 'bare' ? 'here' : again
}

/** Before a poll: whether its conversation is known to have gone on elsewhere. One look, with no wait. Never throws. */
export async function isElsewhere($: Reads): Promise<boolean> {
  return typeof (await look($)) === 'object'
}
