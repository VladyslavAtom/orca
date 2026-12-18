import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ClaudeAccountBinding } from '../../../../shared/agent-accounts/claude/claude-account-binding'
import {
  CLAUDE_PROFILE_POINTER_ENV,
  CLAUDE_USER_CONFIG_DIR_ENV
} from '../../../../shared/agent-accounts/claude/claude-profile-routing'
import type { ClaudeManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import { writeFileAtomically } from '../../../filesystem/atomic-file-publication'
import type { ClaudeEnvPatch } from '../../runtime-auth/environment'
import type { ClaudeRuntimeAuthPreparation } from '../../runtime-auth/runtime-auth-types'
import { isDirectory } from '../claude-profile-homes'
import type { ClaudeProfileDescriptor } from '../claude-profile-paths'
import { readUserClaudeConfigDirAsSet } from '../claude-profile-paths'
import type { ClaudeProfileSetupReport } from '../setup/claude-profile-setup'
import { claudeHostLaunchEnv } from './claude-account-usage-preparation'
import { claudeAccountBindingGone, claudeProfileMissing } from './claude-profile-launch-errors'
import { prepareClaudeProfileForLaunch } from './claude-profile-launch-preparation'

export type ClaudeBoundRoutingDeps = {
  readonly args: { readonly dataRoot: string; readonly refreshWaitMs?: number }
  readonly env: NodeJS.ProcessEnv
  readonly envReady: Promise<unknown>
  savedAccount: (accountId: string) => ClaudeManagedAccount | undefined
  coveredBySystemDefault: (accountId: string) => boolean
  describe: (accountId: string) => ClaudeProfileDescriptor
  setUp: (profile: ClaudeProfileDescriptor) => Promise<ClaudeProfileSetupReport>
  setUpInBackground: (profile: ClaudeProfileDescriptor) => void
  systemDefaultHome: () => string
}

/** A project or session binding: its own account, never the global selection or a substitute. */
function boundProfile(
  deps: ClaudeBoundRoutingDeps,
  binding: ClaudeAccountBinding
): ClaudeProfileDescriptor | null {
  if (binding.kind === 'system-default') {
    return null
  }
  const saved = deps.savedAccount(binding.accountId)
  if (!saved || saved.managedAuthRuntime === 'wsl') {
    throw claudeAccountBindingGone()
  }
  return deps.coveredBySystemDefault(binding.accountId) ? null : deps.describe(binding.accountId)
}

/** Bound panes read their own pointer, so typed `claude` follows the binding, not the global one. */
function writeBoundPointer(
  deps: ClaudeBoundRoutingDeps,
  binding: ClaudeAccountBinding,
  content: string
): string {
  const name = binding.kind === 'account' ? binding.accountId : 'system-default'
  const pointer = join(deps.args.dataRoot, 'claude-profiles', 'bound', name)
  if (!existsSync(pointer) || readFileSync(pointer, 'utf8') !== content) {
    mkdirSync(dirname(pointer), { recursive: true, mode: 0o700 })
    writeFileAtomically(pointer, content, { mode: 0o600 })
  }
  return pointer
}

/** Throws when the bound account is gone or its folder is missing. */
export function boundClaudePreparation(
  deps: ClaudeBoundRoutingDeps,
  binding: ClaudeAccountBinding
): ClaudeRuntimeAuthPreparation {
  const profile = boundProfile(deps, binding)
  const home = profile?.home ?? null
  if (home !== null && !isDirectory(home)) {
    throw claudeProfileMissing()
  }
  const pointer = writeBoundPointer(deps, binding, home ?? '')
  return {
    configDir: home ?? deps.systemDefaultHome(),
    runtime: 'host',
    wslDistro: null,
    wslLinuxConfigDir: null,
    envPatch: claudeHostLaunchEnv(pointer, home),
    provenance: profile ? `profile:${profile.accountId}` : 'system',
    readingAccount: { accountId: profile?.accountId ?? null, runtime: 'host', wslDistro: null }
  }
}

export async function prepareBoundClaudeLaunch(
  deps: ClaudeBoundRoutingDeps,
  binding: ClaudeAccountBinding
): Promise<ClaudeRuntimeAuthPreparation> {
  const profile = boundProfile(deps, binding)
  // System default reads the user's own folder from the login shell.
  await (profile
    ? prepareClaudeProfileForLaunch(profile, (value) => deps.setUp(value), deps.args.refreshWaitMs)
    : deps.envReady)
  return boundClaudePreparation(deps, binding)
}

/** A broken binding must not prevent opening a terminal; its `claude` refuses with the reason. */
export function boundClaudeTerminalEnv(
  deps: ClaudeBoundRoutingDeps,
  binding: ClaudeAccountBinding
): ClaudeEnvPatch {
  const userConfigDir = readUserClaudeConfigDirAsSet(deps.env)
  const user: ClaudeEnvPatch = userConfigDir ? { [CLAUDE_USER_CONFIG_DIR_ENV]: userConfigDir } : {}
  try {
    const preparation = boundClaudePreparation(deps, binding)
    const accountId = preparation.readingAccount?.accountId
    if (accountId) {
      deps.setUpInBackground(deps.describe(accountId))
    }
    return { ...user, ...preparation.envPatch }
  } catch (error) {
    const reason = `Orca: ${error instanceof Error ? error.message : String(error)}`
    return { ...user, [CLAUDE_PROFILE_POINTER_ENV]: writeBoundPointer(deps, binding, reason) }
  }
}
