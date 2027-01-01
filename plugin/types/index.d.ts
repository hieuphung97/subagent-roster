// State the Subagent Roster mod keeps in `$.state` for the session.

/** A capability the version gate can turn off. */
export type RosterCapability = 'coreSwap'

/**
 * Why a capability is on or off: the version is in the tested range, the pinned Claude Code (V2);
 * newer than that, patch, minor or major (on, with one line: not checked on this version; decision
 * 0007 §1); older than that, however old (on, with the same line; D1, D2); unreadable; or the range
 * does not read.
 */
export type RosterGateReason = 'in-range' | 'newer' | 'older' | 'unreadable' | 'bad-range'

/** The gate's verdict on one capability. */
export type RosterVerdict = {
  capability: RosterCapability
  /** What the person reads: `core swap`. */
  label: string
  isEnabled: boolean
  reason: RosterGateReason
  /** The tested range as drawn, floor to top: the pin twice, `2.1.346–2.1.346` (V2). */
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

declare module 'claude-code' {
  interface PluginState {
    'subagent-roster': {
      gate: RosterGate | null
      broker: RosterBroker
      trial: string
      /** Whether this session has raised a newer build's toast (decision 0007 §1), which is raised once per session; a capability off raises its toast every time (Task 5h.E review, F2). */
      warned: boolean
      /**
       * Release 2's records (the instance mark, the broker-session record, the late carries). V2
       * (Task 1) removed the hand-over family that wrote them: each `session.start` writes them
       * `null` unread (`release2.ts` `clearRelease2`), so none is left in the process. A refused write is
       * tried again at once, then at `session.end`; if the store refuses those too, the old value stays.
       */
      instance: null
      brokerSession: null
      lateAgents: null
      /** The M2c probe's record of the mod instance that last wrote it (plan M2c Task 5; `m2cprobe.ts`), only while `m2cProbe` is on. */
      probeMark: { tag: string; loadedAt: number; lastAt: number; lastWhere: string } | null
      /**
       * A Codex Agent call that the mod changed ended, was not cut off, and no agent start was seen for
       * it (`roster.ts`, the Agent `tool.call` hook). `true` or never written, and without `lasts`. It
       * says nothing of the call: no name, no id, no text.
       */
      changedCallReturned: true
    }
  }
}
