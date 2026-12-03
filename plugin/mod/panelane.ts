// One resource's queue of broker requests (owner item 345; the lane design, section 1, rules A1 to
// A10). The pane has two: the accounts lane and the settings lane (`pane.tsx`).
//
// - A lane has at most ONE request out (`send`), and at most ONE waiting read (`ask`).
// - A request is out from its send until its reply comes or its bound passes, whichever is first.
//   The bound is `LANE_MS` on the mod's own clock (the `after` the caller passes: `$.clock.after`).
// - A reply after the bound is late. `send` hands it to `onLate` and to nothing else: the caller
//   never sees it. A late reply of a request sent before `reset` reaches nobody.
// - The lane's read is one job (`read`, given to `makeLane`). The lane is busy while the job runs and
//   while any request is out, so a request the job sends after its first (the limits read) is
//   never out beside another of this lane.
// - `ask` runs the read now when the lane is free. When it is busy, the ask becomes the one waiting
//   read, which runs as soon as the lane is free; a second ask joins it and adds nothing. Every
//   caller that asked awaits that one run.
// - The lane is freed one step after `send`'s caller has its outcome. So the caller draws the
//   reply, and may ask the read an uncertain write needs (A7), before the waiting read is sent:
//   that ask joins the waiting read, and one read is sent.
// - `reset` (a new instance's memory, `resetPaneForTests`): every request out is dropped (its reply
//   is late and reaches nobody), and every waiter is resolved, never left pending: the waiting
//   read's, and the read job's own while it runs (between two sends). A job that began before the
//   reset frees nothing after it; the caller's read job checks its own life after each await, so it
//   publishes nothing (lane fix round 1, M1).
// - `bounded` is the bound alone, for a request in no lane (the job's clock sample). It and `send`
//   arm the deadline BEFORE the request is sent: a deadline that cannot be armed is the bound at
//   once, and nothing is sent (M2). No request is ever out with no deadline.
//
// A lane sends nothing of its own: `send` sends what its caller gives it, and the waiting read is
// the caller's `read`. Nothing here draws, and nothing here throws.

/** The bound of one lane request, in ms: above one request's own `ensure` (10 s start, 10 s adoption gate). */
export const LANE_MS = 30_000

/** The mod's clock's one-shot timer (`$.clock.after`). */
export type After = (ms: number, fn: () => void) => { cancel: () => void }

/** What `send` gives its caller: the reply, or the bound passed first. */
export type Outcome<T> = { kind: 'reply'; reply: T } | { kind: 'bound' }

/** One resource's queue (see the header). */
export type Lane = {
  /** A request is out, or the read job runs. */
  isBusy(): boolean
  /** The read: now when the lane is free, else the one waiting read. Resolves when that run ends. */
  ask(): Promise<void>
  /** Sends one request; the caller checked `isBusy` first (A1). `request` must not throw. */
  send<T>(after: After, request: () => Promise<T>, onLate: (r: T) => void): Promise<Outcome<T>>
  /** Drops every request out and the waiting read; resolves every waiter, the running job's too. */
  reset(): void
}

/** One request raced against `LANE_MS`, and how to drop it (its outcome the bound; its reply then reaches nobody). */
type Bounded<T> = { outcome: Promise<Outcome<T>>; drop: () => void }

/**
 * `request` raced against `LANE_MS` on `after` (see the header). The deadline is armed first: when
 * it cannot be, the outcome is the bound at once and `request` is never called (M2). A reply after
 * the bound goes to `onLate` alone; a rejected request is the bound. Never throws.
 */
function race<T>(after: After, request: () => Promise<T>, onLate: (r: T) => void): Bounded<T> {
  let resolve!: (o: Outcome<T>) => void
  const outcome = new Promise<Outcome<T>>((r) => (resolve = r))
  let isDone = false
  let isDropped = false
  let timer: { cancel: () => void } | undefined
  const finish = (o: Outcome<T>): boolean => {
    if (isDone) return false
    isDone = true
    try {
      timer?.cancel()
    } catch {
      // A timer that cannot be cancelled fires into a finished race: nothing.
    }
    resolve(o)
    return true
  }
  const drop = () => {
    isDropped = true
    finish({ kind: 'bound' })
  }
  try {
    timer = after(LANE_MS, () => void finish({ kind: 'bound' }))
  } catch {
    // No deadline: nothing is sent (M2).
    finish({ kind: 'bound' })
    return { outcome, drop }
  }
  let sent: Promise<T>
  try {
    sent = request()
  } catch {
    finish({ kind: 'bound' })
    return { outcome, drop }
  }
  sent.then(
    (reply) => {
      if (!finish({ kind: 'reply', reply }) && !isDropped) onLate(reply)
    },
    () => void finish({ kind: 'bound' }),
  )
  return { outcome, drop }
}

/** `request`, in no lane, bounded by `LANE_MS` (see the header): its outcome, never a rejection. */
export function bounded<T>(after: After, request: () => Promise<T>): Promise<Outcome<T>> {
  return race(after, request, () => undefined).outcome
}

/** A lane whose read job is `read` (see the header). */
export function makeLane(read: () => Promise<void>): Lane {
  /** Bumped by `reset`: what began before it touches nothing after. */
  let life = 0
  let isJob = false
  /** The request out, if any: its own token, so a release frees only its own request. */
  let current: object | undefined
  let waiting: { promise: Promise<void>; resolve: () => void } | undefined
  /** The outcome of every send not yet settled, by its drop: `reset` settles each. */
  const unsettled = new Set<() => void>()
  /** The waiters of the read job that runs, by their resolver: `reset` settles each (M1). */
  const running = new Set<() => void>()

  const isBusy = () => isJob || current !== undefined

  /** Sends the waiting read when the lane is free. */
  function pump(): void {
    if (isBusy() || waiting === undefined) return
    const w = waiting
    waiting = undefined
    void run().then(w.resolve)
  }

  /** Runs the read job once; the lane is busy until it ends. Resolves when it ends, or at `reset`. */
  function run(): Promise<void> {
    const at = life
    isJob = true
    return new Promise<void>((resolve) => {
      running.add(resolve)
      void read()
        .catch(() => undefined)
        .then(() => {
          running.delete(resolve)
          if (at === life) {
            isJob = false
            pump()
          }
          resolve()
        })
    })
  }

  return {
    isBusy,
    ask() {
      if (waiting !== undefined) return waiting.promise
      if (!isBusy()) return run()
      let resolve!: () => void
      const promise = new Promise<void>((r) => (resolve = r))
      waiting = { promise, resolve }
      return promise
    },
    send<T>(after: After, request: () => Promise<T>, onLate: (r: T) => void): Promise<Outcome<T>> {
      const at = life
      const token = {}
      current = token
      return new Promise<Outcome<T>>((resolve) => {
        const b = race(after, request, (r: T) => void (at === life && onLate(r)))
        unsettled.add(b.drop)
        void b.outcome.then((o) => {
          unsettled.delete(b.drop)
          resolve(o)
          // Freed one step after the caller has `o` (see the header).
          void Promise.resolve()
            .then(() => undefined)
            .then(() => {
              if (at !== life || current !== token) return
              current = undefined
              pump()
            })
        })
      })
    },
    reset() {
      life += 1
      isJob = false
      current = undefined
      const w = waiting
      waiting = undefined
      for (const drop of [...unsettled]) drop()
      w?.resolve()
      for (const done of [...running]) done()
      running.clear()
    },
  }
}
