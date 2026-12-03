// State the Subagent Roster mod keeps in `$.state` for the session.

/** A capability the version gate can turn off. */
export type RosterCapability = 'coreSwap'

/**
 * Why a capability is on or off: the version is in the tested range, from the table's floor to the
 * version Subagent Roster was built on; newer than that, patch, minor or major (on, with one line
 * naming the build; decision 0007 §1); below the floor; unreadable; or the range does not read.
 */
export type RosterGateReason = 'in-range' | 'newer' | 'below' | 'unreadable' | 'bad-range'

/** The gate's verdict on one capability. */
export type RosterVerdict = {
  capability: RosterCapability
  /** What the person reads: `core swap`. */
  label: string
  isEnabled: boolean
  reason: RosterGateReason
  /** The tested range as drawn, floor to developed-on version: `2.1.317–2.1.332`. */
  tested: string
}

/** What the gate read and decided. */
export type RosterGate = {
  /** The engine version as read (`$.session.version().version`), `''` when it could not be read. */
  version: string
  verdicts: RosterVerdict[]
}

/** Where the broker stands for this session, as `ensure` last found it. */
export type RosterBroker =
  | { state: 'idle' }
  | { state: 'starting'; path: string }
  | { state: 'ready'; path: string; socket: string; buildId: string; registered: 'started' | 'registered' }
  | { state: 'failed'; path: string; reason: string }

/**
 * The broker-session record the mod keeps in its own `$.state` (M2c Task 5d; owner decision 38;
 * `mod/reload.ts`): the socket, the broker session id (the nonce's SHA-256), the nonce, the Claude
 * session id it was written under, its writer's tag, and what the mod keeps of each live agent.
 */
export type RosterSessionRecord = {
  /** 1, or 2 once the session's pair is known (Install, C3): then the four pair fields below are set. */
  v: 1 | 2
  owner: string
  /** The writer's place in the instance order (its load time; the Task 5d remediation, R1). */
  gen?: number
  socket: string
  brokerSession: string
  nonce: string
  claudeSessionId: string
  agents: Record<string, unknown>[]
  /** Shape 2: the broker executable the session started with. */
  brokerPath?: string
  /** Shape 2: the plugin folder the session started from. */
  pluginRoot?: string
  /** Shape 2: the protocol number the session's broker speaks. */
  protocol?: number
  /** Shape 2: whether the session was told an update is installed. */
  updateTold?: boolean
  /** Shape 2: the one-time lines the session was already told (a later reload tells none again). */
  told?: string[]
}

declare module 'claude-code' {
  interface PluginState {
    'subagent-roster': {
      gate: RosterGate | null
      broker: RosterBroker
      trial: string
      /** Whether this session has raised a newer build's toast (decision 0007 §1), which is raised once per session; a capability off raises its toast every time (Task 5h.E review, F2). */
      warned: boolean
      /**
       * The mod instance that ran `session.start` last in this process (M2c Task 5): its random tag
       * and when. A reload replays `session.start` into the new instance, and `$.state` survives the
       * reload while a continuation's new process starts without it, so a record of another tag
       * read at `session.start` means a reload. It names no agent, no session and no nonce.
       */
      instance: { tag: string; startedAt: number } | null
      /**
       * The broker-session record (M2c Task 5d; owner decision 38; `mod/reload.ts`): the socket, the
       * broker session id, the nonce, the Claude session id it was written under, its writer's tag and
       * what the mod keeps of each live agent. A reloaded instance verifies it and continues the same
       * broker session. Other installed plugins can read it (owner decision 37; row 204).
       */
      brokerSession: RosterSessionRecord | null
      /**
       * What an instance a reload superseded noted for the newer one (the Task 5d remediation, R3):
       * the carry of each agent the newer instance's record does not name as the older one has it (a
       * create that landed after the reload, a turn spawned there), its writer's place in the instance
       * order beside it. Never the nonce.
       */
      lateAgents: { entries: Record<string, unknown>[] } | null
      /** The M2c probe's record of the mod instance that last wrote it (plan M2c Task 5; `m2cprobe.ts`), only while `m2cProbe` is on. */
      probeMark: { tag: string; loadedAt: number; lastAt: number; lastWhere: string } | null
    }
  }
}
