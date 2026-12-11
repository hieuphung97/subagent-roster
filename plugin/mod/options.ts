// The option boundary (A7, spec D1): what the mod reads of the options Claude Code passes.
//
// - A release shows two options, `codexModel` and `codexEffort` (`KEPT_KEYS`). The seven others are
//   retired from it (`RETIRED_KEYS`): the event log, the four probe switches, the broker path and the
//   pool switch. A 0.1.0 install may still have saved one, so a release reads only the kept keys
//   (`releaseOptions`). A development checkout reads every option as before.
// - Whether this build is a release is the constant `IS_RELEASE`. It is false in the source tree.
//   `scripts/release.sh` rewrites its line to `true` in the packaged copy alone, and refuses the
//   release unless that line was rewritten exactly once. So `register`, which is synchronous, filters
//   the options before it registers any hook or reads any option: in a release no probe hook is
//   registered from a saved value, and no reader ever sees a retired key. The release marker
//   (`pair.ts`, `<plugin root>/release.json`) is not read for this.
// - `setReleaseForTests` is the kit's seam, for a row that calls `register` itself: it sets the seam,
//   calls `register` and puts the seam back. It can only turn a release on. The plugin the kit
//   loads is a module instance apart from the test file's (`tests/stub.ts`), so the seam does not
//   reach it.

import type { Register } from 'claude-code'

/** The options Claude Code passes to `register`. */
export type Options = Parameters<Register>[1]

/** True in a packaged release only: `scripts/release.sh` rewrites this line. Keep it on one line, as written. */
export const IS_RELEASE = true

/** The options a release no longer shows, and whose saved values a release ignores. */
export const RETIRED_KEYS: readonly string[] = ['eventLog', 'renderProbe', 'm2cProbe', 'approveStepProbe', 'approveStepDecline', 'brokerPath', 'claudePool']

/** The options a release shows. */
export const KEPT_KEYS: readonly string[] = ['codexModel', 'codexEffort']

/** In a release, the kept keys of `options` that are present; otherwise `options` itself. */
export function releaseOptions(options: Options, isRelease: boolean): Options {
  if (!isRelease) return options
  const kept: Record<string, Options[string]> = {}
  for (const k of KEPT_KEYS) if (Object.hasOwn(options, k)) kept[k] = options[k]!
  return kept
}

let isReleaseForTests = false

/** Whether this build is a release: `IS_RELEASE`, or a kit row's seam. The seam can only make a build stricter. */
export function isRelease(): boolean {
  return IS_RELEASE || isReleaseForTests
}

/** Makes `register` act as a release (true) or as this build (false), for a kit row that calls `register` itself. */
export function setReleaseForTests(isOn: boolean): void {
  isReleaseForTests = isOn
}
