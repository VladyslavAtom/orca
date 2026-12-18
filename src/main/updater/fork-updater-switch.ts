import { app } from 'electron'

/** Fork switch: this build must never replace itself with an upstream release. */
const FORK_UPDATER_DISABLED = true

/** Packaged and allowed to check, nudge, download or install; otherwise behaves like a dev build. */
export function isAppUpdaterEnabled(): boolean {
  // Why: upstream updater tests exercise the packaged path and stay untouched for easy merges.
  return app.isPackaged && (!FORK_UPDATER_DISABLED || process.env.VITEST === 'true')
}
