// `ensure`: make sure a broker serves this session (decision 0001 §2).
//
// It does exactly two things, both of which decision 0001 §2 allows a client:
//   1. runs `roster-broker start --nonce-hash <sha256>` through `$.process.run`. `start` either
//      forks a detached broker or registers this session with the one already serving;
//   2. asks `GET /health` (peer uid checked, no nonce) over the socket `start` named.
// It never signals a process and never calls `/shutdown`. It reads no broker file: the socket path
// comes from `start`'s own reply. The one act on the broker's own file is the mod's (Install, C3;
// `pair.ts` `ensureExecutable`): before the first `start` of the broker shipped in the plugin folder,
// its executable bit is read with `/bin/test -x` and, if lost, set for the owner with `/bin/chmod u+x`.
// No `xattr` is run and no quarantine is stripped.
//
// It is the one place where the mod runs `roster-broker start` and reads its result (Install, C2).
// A start that reports `started` forked a new broker, which keeps every earlier Claude agent detached
// with its event queue started again; so `ensure` marks every live Claude agent for a claim before
// its next turn (`agent.ts` `markClaudeRestarted`), whoever called it: `link.ts` `runEnsure` (and so
// `reEnsure`, the panel's Check broker button and `session.start`) and the reload's restart of the
// record's broker (`reload.ts`, whose carried agents the mark reaches too).

import type { EngineInterface } from 'claude-code'
import type { RosterBroker } from '../types/index.d.ts'
import { markClaudeRestarted } from './agent'
import { isAbortError } from './broker'
import { PROTOCOL_VERSION, SHAPES } from './contract.gen'
import { bundledPath, type Marker } from './pair'

/** `start` returns within 2 s (gate G1); the rest is margin for a slow machine. */
export const START_TIMEOUT_MS = 10_000

/** The `socketPath` limit of `$.http.fetch` is near 100 bytes. */
const MAX_SOCKET_PATH = 100

/** The broker built in this repository, relative to the repository root. */
const DEV_BROKER = 'broker/target/release/roster-broker'

type Host = Pick<EngineInterface, 'process' | 'http'>

/** The `codex` of the last `/health` a ready `ensure` read (M2c Task 3). */
let healthCodex: unknown

/** The `codex` of the last `/health` a ready `ensure` read, for `codex.ts` to note. */
export function lastHealthCodex(): unknown {
  return healthCodex
}

/**
 * The broker executable: the `brokerPath` option when it is set (it must be absolute); else, with a
 * release's marker (`pair.ts` `readMarker`), the broker shipped in the plugin folder
 * (`<plugin root>/broker/roster-broker`); else the development build beside the plugin folder
 * (`<repo>/broker/target/release/roster-broker`). The path is one argument: a space in it is kept.
 */
export function brokerPath(pluginRoot: string, configured: unknown, marker?: Marker): string {
  if (typeof configured === 'string' && configured.trim() !== '') return configured.trim()
  if (marker !== undefined) return bundledPath(pluginRoot)
  const repo = pluginRoot.replace(/\/+$/, '').replace(/\/[^/]+$/, '')
  return `${repo}/${DEV_BROKER}`
}

/** Whether the option is set, so that `brokerPath` answers it. */
export function isConfigured(configured: unknown): boolean {
  return typeof configured === 'string' && configured.trim() !== ''
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A fresh session nonce and its SHA-256, which is all the broker ever stores. */
export async function newSession(): Promise<{ nonce: string; nonceHash: string }> {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce))
  return { nonce, nonceHash: hex(new Uint8Array(digest)) }
}

type Kind = 'string' | 'integer' | 'number' | 'boolean' | 'array' | 'object' | 'null' | 'any'

/** Why `value` does not carry the required fields of an envelope, or undefined when it does. */
export function mismatch(shape: Readonly<Record<string, Kind>>, value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'not a JSON object'
  const v = value as Record<string, unknown>
  for (const [field, kind] of Object.entries(shape)) {
    const x = v[field]
    const ok =
      kind === 'any' ? field in v
      : kind === 'string' ? typeof x === 'string'
      : kind === 'integer' ? Number.isSafeInteger(x)
      : kind === 'number' ? typeof x === 'number' && Number.isFinite(x)
      : kind === 'boolean' ? typeof x === 'boolean'
      : kind === 'array' ? Array.isArray(x)
      : kind === 'object' ? typeof x === 'object' && x !== null && !Array.isArray(x)
      : x === null
    if (!ok) return `${field} is not ${kind === 'any' ? 'present' : `a JSON ${kind}`}`
  }
  return undefined
}

function lastJsonLine(stdout: string): Record<string, unknown> | null {
  const line = stdout.trim().split('\n').pop() ?? ''
  try {
    const v: unknown = JSON.parse(line)
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function message(x: unknown): string {
  return (x instanceof Error ? x.message : String(x)).slice(0, 300)
}

/** What `ensure` answers; `cut` when a call failed only because its own dispatch's abort cut it (`broker.ts` `isAbortError`). */
export type Ensured = RosterBroker & { cut?: true }

/** Starts or joins the broker at `path` for the session whose nonce hashes to `nonceHash`. */
export async function ensure($: Host, path: string, nonceHash: string): Promise<Ensured> {
  const failed = (reason: string): RosterBroker => ({ state: 'failed', path, reason })
  if (!path.startsWith('/')) return failed(`the broker path must be absolute: ${path}`)

  let run
  try {
    run = await $.process.run([path, 'start', '--nonce-hash', nonceHash], { timeoutMs: START_TIMEOUT_MS })
  } catch (x) {
    return { ...failed(`cannot run ${path}: ${message(x)}`), ...(isAbortError(x) ? { cut: true as const } : {}) }
  }
  const reply = lastJsonLine(run.stdout)
  const status = reply?.status
  if (run.exitCode !== 0 || (status !== 'started' && status !== 'running')) {
    const why = typeof reply?.error === 'string' ? reply.error : run.stderr.trim().slice(0, 300) || `exit ${run.exitCode}`
    return failed(`roster-broker start failed: ${why}`)
  }
  // A new broker was forked: every live Claude agent is marked for a claim, whatever follows.
  if (status === 'started') markClaudeRestarted()
  if (status === 'running' && reply?.session !== 'registered') {
    return failed('roster-broker start found a broker but did not report this session registered')
  }
  const socket = reply?.socket
  if (typeof socket !== 'string' || !socket.startsWith('/') || socket.length > MAX_SOCKET_PATH) {
    return failed(`roster-broker start named no usable socket: ${JSON.stringify(socket)}`)
  }

  let res
  try {
    res = await $.http.fetch('http://roster-broker/health', { socketPath: socket })
  } catch (x) {
    return { ...failed(`GET /health over ${socket} failed: ${message(x)}`), ...(isAbortError(x) ? { cut: true as const } : {}) }
  }
  if (res.status !== 200) return failed(`GET /health answered ${res.status}: ${res.text.slice(0, 200)}`)
  let body: unknown
  try {
    body = JSON.parse(res.text)
  } catch {
    return failed('GET /health answered a body that is not JSON')
  }
  const wrong = mismatch(SHAPES.Health, body)
  if (wrong !== undefined) return failed(`GET /health answered outside the contract: ${wrong}`)
  const health = body as { buildId: string; protocolVersion: number }
  if (health.protocolVersion !== PROTOCOL_VERSION) {
    return failed(`the broker speaks protocol ${health.protocolVersion}; this mod speaks ${PROTOCOL_VERSION}`)
  }
  if (typeof reply?.buildId === 'string' && reply.buildId !== health.buildId) {
    return failed(`start reported build ${reply.buildId} but /health answered build ${health.buildId}`)
  }
  // The Codex the broker runs, as `/health` reports it (M2c Task 3); `codex.ts` notes it.
  healthCodex = (body as { codex?: unknown }).codex
  return {
    state: 'ready',
    path,
    socket,
    buildId: health.buildId,
    registered: status === 'started' ? 'started' : 'registered',
  }
}
