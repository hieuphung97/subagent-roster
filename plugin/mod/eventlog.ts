// The optional event log (`eventLog` userConfig, plan M2b Task 1; one file per mod instance, Task
// 5f.2): one JSON line per emitted chunk and per broker call the mod makes or answers, for the live
// rows to read.
//
// - One file per module instance. `$.fs` has no append, and several instances of the mod can log
//   under one option: an options change reloads every live session's mod (row 118), a session-list
//   continuation runs a new process (row 111), and a surface may host more than one session. So
//   each instance (each `register` run) writes its own `<stem>.<instanceId>.jsonl`, where the stem
//   is the option's path with a trailing `.jsonl` removed and the instance id is 16 random hex
//   digits. No instance ever writes another's file. Its first line is
//   `{t: 'instance', instanceId, sessionId, cwd, startedAt}`; `sessionId` and `cwd` are read from
//   the engine once (`null` when unreadable).
// - Every line carries `at`, the wall-clock milliseconds when it was logged, so readers merge every
//   `<stem>.*.jsonl` of one surface by time (live/mod/eventlog.ts).
// - Lines go to an in-memory buffer. One serialized writer rewrites the instance's file with
//   `$.fs.write` after each line, so two hooks logging at once never lose a line to a stale
//   snapshot: every write is queued behind the previous one and writes the buffer as it stands when
//   its turn comes. The file is capped below 4 MiB: past the cap one marker line is kept and later
//   lines are dropped. Unset, nothing is buffered or written.

import type { EngineInterface } from 'claude-code'

/** The cap on one instance's file, in bytes: below 4 MiB. */
export const LOG_CAP_BYTES = 4 * 1024 * 1024 - 64 * 1024

const encoder = new TextEncoder()

/** The engine reads the instance line needs; either may throw. */
type SessionReads = { session: { id: () => Promise<unknown>; cwd: () => Promise<unknown> } }

/** One instance's log: its file, its first line, its buffer and its write queue. */
export type EventLog = {
  /** The option's path without a trailing `.jsonl`; undefined: off. */
  stem: string | undefined
  /** This instance's file, `<stem>.<instanceId>.jsonl`. */
  path: string | undefined
  instanceId: string
  startedAt: number
  sessionId: string | null
  cwd: string | null
  /** Whether `sessionId` and `cwd` were read from the engine (once). */
  isHeaderRead: boolean
  lines: string[]
  bytes: number
  isCapped: boolean
  chain: Promise<void>
}

/** 16 random hex digits. */
function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Wall-clock milliseconds; 0 if the runtime has no clock. */
function wallClock(): number {
  try {
    return Date.now()
  } catch {
    return 0
  }
}

export function newLog(): EventLog {
  return {
    stem: undefined,
    path: undefined,
    instanceId: randomId(),
    startedAt: wallClock(),
    sessionId: null,
    cwd: null,
    isHeaderRead: false,
    lines: [],
    bytes: 0,
    isCapped: false,
    chain: Promise.resolve(),
  }
}

/** The stem an option value names: its trimmed path without a trailing `.jsonl`; empty or not a string: off. */
export function logStem(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined
  const p = value.trim()
  return p.endsWith('.jsonl') && p.length > '.jsonl'.length ? p.slice(0, -'.jsonl'.length) : p
}

/** An instance's file under a stem. */
export function instancePath(stem: string, instanceId: string): string {
  return `${stem}.${instanceId}.jsonl`
}

/** Sets the file from the option; an empty or non-string value turns the log off. Keeps the instance. */
export function configureLog(log: EventLog, value: unknown): void {
  log.stem = logStem(value)
  log.path = log.stem === undefined ? undefined : instancePath(log.stem, log.instanceId)
}

/**
 * A new module instance (each `register` run): a fresh instance id and start time, an empty buffer,
 * and its own file under the option's stem. Lines an earlier instance buffered stay in its file.
 */
export function openInstance(log: EventLog, value: unknown): void {
  const fresh = newLog()
  Object.assign(log, { ...fresh, chain: log.chain })
  configureLog(log, value)
}

/** Reads the instance line's `sessionId` and `cwd` from the engine, once. Never throws. */
export async function readInstanceHeader($: SessionReads, log: EventLog): Promise<void> {
  if (log.isHeaderRead) return
  log.isHeaderRead = true
  // The engine wants `$.noun.event(...)` spelled at each call site; a `$` without them throws here.
  try {
    const id: unknown = await $.session.id()
    log.sessionId = typeof id === 'string' ? id : null
  } catch {
    log.sessionId = null
  }
  try {
    const cwd: unknown = await $.session.cwd()
    log.cwd = typeof cwd === 'string' ? cwd : null
  } catch {
    log.cwd = null
  }
}

/** The instance line, the first line of the file. */
export function instanceLine(log: EventLog): string {
  return JSON.stringify({ t: 'instance', instanceId: log.instanceId, sessionId: log.sessionId, cwd: log.cwd, startedAt: log.startedAt, at: log.startedAt })
}

/** Adds a line to the buffer without writing; the next write carries it. */
export function bufferLine(log: EventLog, record: Record<string, unknown>): void {
  if (log.path === undefined || log.isCapped) return
  const at = wallClock()
  let line: string
  try {
    line = JSON.stringify({ ...record, at })
  } catch {
    line = JSON.stringify({ t: 'unserializable', kind: String(record.t), at })
  }
  const size = encoder.encode(line).length + 1
  // The instance line counts against the cap with room for the engine's session id and cwd.
  const header = encoder.encode(instanceLine(log)).length + 1 + 8 * 1024
  if (header + log.bytes + size > LOG_CAP_BYTES) {
    log.isCapped = true
    log.lines.push(JSON.stringify({ t: 'capped', capBytes: LOG_CAP_BYTES, at }))
    return
  }
  log.lines.push(line)
  log.bytes += size
}

/** The file as it stands: the instance line and every buffered line, newline-terminated. */
export function logText(log: EventLog): string {
  return log.lines.length === 0 ? '' : `${[instanceLine(log), ...log.lines].join('\n')}\n`
}

/**
 * Adds a line and queues one whole-file write of this instance's file behind every earlier one.
 * The first write reads the instance line's session id and cwd if `session.start` has not. Never
 * rejects.
 */
export function writeLine($: { fs: Pick<EngineInterface['fs'], 'write'> }, log: EventLog, record: Record<string, unknown>): Promise<void> {
  const path = log.path
  if (path === undefined) return Promise.resolve()
  bufferLine(log, record)
  const instanceId = log.instanceId
  const next = log.chain.then(async () => {
    // A write queued before `openInstance` reset this log never writes the new instance's buffer.
    if (log.instanceId !== instanceId) return
    try {
      if (!log.isHeaderRead) await readInstanceHeader($ as unknown as SessionReads, log)
      await $.fs.write(path, logText(log))
    } catch {
      // A log that cannot be written never fails the turn.
    }
  })
  log.chain = next
  return next
}
