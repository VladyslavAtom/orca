import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  claudeAccountPinValue,
  parseClaudeAccountPin,
  type ClaudeAccountBinding
} from '../../../../shared/agent-accounts/claude/claude-account-binding'
import {
  CLAUDE_PROFILE_POINTER_ENV,
  CLAUDE_ROUTE_SUFFIX,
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
import {
  claudeBoundConversationOwnersFile,
  claudeConversationOwnersFile,
  claudeProjectBindingOf,
  claudeRouteFile,
  claudeRoutesDir
} from './claude-route-paths'

export type ClaudeBoundRoutingDeps = {
  readonly args: { readonly dataRoot: string; readonly refreshWaitMs?: number }
  readonly env: NodeJS.ProcessEnv
  readonly envReady: Promise<unknown>
  readonly envResolved: boolean
  savedAccount: (accountId: string) => ClaudeManagedAccount | undefined
  coveredBySystemDefault: (accountId: string) => boolean
  describe: (accountId: string) => ClaudeProfileDescriptor
  setUp: (profile: ClaudeProfileDescriptor) => Promise<ClaudeProfileSetupReport>
  setUpInBackground: (profile: ClaudeProfileDescriptor) => void
  systemDefaultHome: () => string
  selectedProfile: () => ClaudeProfileDescriptor | null
  routedHome: () => string | null
}

/** A pane's route: its project (follows the project's current account) or one account (pins, resumes). */
export type ClaudeRouteTarget =
  | { kind: 'project'; repoId: string }
  | { kind: 'binding'; binding: ClaudeAccountBinding }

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

type Route = { key: string; home: string | null }

/** Throws when the account is gone or its folder is missing. null binding: the global selection. */
function resolveRoute(deps: ClaudeBoundRoutingDeps, binding: ClaudeAccountBinding | null): Route {
  if (!binding) {
    const home = deps.routedHome()
    return {
      key: home ? (deps.selectedProfile()?.accountId ?? 'system-default') : 'system-default',
      home
    }
  }
  const home = boundProfile(deps, binding)?.home ?? null
  if (home !== null && !isDirectory(home)) {
    throw claudeProfileMissing()
  }
  return { key: claudeAccountPinValue(binding), home }
}

function routeName(target: ClaudeRouteTarget): string {
  return target.kind === 'project'
    ? `project-${target.repoId}`
    : `account-${claudeAccountPinValue(target.binding)}`
}

function targetBinding(target: ClaudeRouteTarget): ClaudeAccountBinding | null {
  return target.kind === 'project' ? claudeProjectBindingOf(target.repoId) : target.binding
}

function refusal(error: unknown): string {
  return `Orca: ${error instanceof Error ? error.message : String(error)}`
}

/** Before the login shell env resolves, System default coverage is unknown: keep the old route. */
function writeRoute(deps: ClaudeBoundRoutingDeps, file: string, content: () => string): void {
  const exists = existsSync(file)
  if (!deps.envResolved && exists) {
    return
  }
  const next = deps.envResolved
    ? content()
    : 'Orca: Claude account routing is still loading. Try again in a moment.\n\n\n'
  if (!exists || readFileSync(file, 'utf8') !== next) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileAtomically(file, next, { mode: 0o600 })
  }
}

function routeContent(deps: ClaudeBoundRoutingDeps, binding: ClaudeAccountBinding | null): string {
  const ownersFile = binding ? claudeConversationOwnersFile : claudeBoundConversationOwnersFile
  const owners = ownersFile(deps.args.dataRoot)
  try {
    const { key, home } = resolveRoute(deps, binding)
    return `${key}\n${home ?? ''}\n${owners}\n`
  } catch (error) {
    return `${refusal(error)}\n\n\n`
  }
}

function writeTargetRoute(deps: ClaudeBoundRoutingDeps, target: ClaudeRouteTarget): string {
  const file = claudeRouteFile(deps.args.dataRoot, routeName(target))
  writeRoute(deps, file, () => routeContent(deps, targetBinding(target)))
  return file
}

/** Rewrite every route file: account removal, sign-in, selection or System default login change. */
export function refreshClaudeRoutes(deps: ClaudeBoundRoutingDeps): void {
  if (!deps.envResolved) {
    return
  }
  let names: string[]
  try {
    names = readdirSync(claudeRoutesDir(deps.args.dataRoot))
  } catch {
    return
  }
  for (const name of names) {
    const stem = name.endsWith(CLAUDE_ROUTE_SUFFIX)
      ? name.slice(0, -CLAUDE_ROUTE_SUFFIX.length)
      : ''
    const binding = stem.startsWith('account-') ? parseClaudeAccountPin(stem.slice(8)) : null
    const target: ClaudeRouteTarget | null = stem.startsWith('project-')
      ? { kind: 'project', repoId: stem.slice(8) }
      : binding && { kind: 'binding', binding }
    try {
      if (target) {
        writeTargetRoute(deps, target)
      }
    } catch (error) {
      console.warn('[claude-profile] Could not refresh a Claude account route:', error)
    }
  }
}

/** Throws when the bound account is gone or its folder is missing. */
/** The folder a bound launch runs in, read without writing routes; `identity` skips the folder check. */
export function boundClaudeHome(
  deps: ClaudeBoundRoutingDeps,
  binding: ClaudeAccountBinding,
  purpose: 'read' | 'identity'
): string {
  const home =
    purpose === 'identity'
      ? (boundProfile(deps, binding)?.home ?? null)
      : resolveRoute(deps, binding).home
  return home ?? deps.systemDefaultHome()
}

export function boundClaudePreparation(
  deps: ClaudeBoundRoutingDeps,
  binding: ClaudeAccountBinding
): ClaudeRuntimeAuthPreparation {
  const { home } = resolveRoute(deps, binding)
  const pointer = writeTargetRoute(deps, { kind: 'binding', binding })
  return {
    configDir: home ?? deps.systemDefaultHome(),
    runtime: 'host',
    wslDistro: null,
    wslLinuxConfigDir: null,
    envPatch: claudeHostLaunchEnv(pointer, home),
    provenance: home && binding.kind === 'account' ? `profile:${binding.accountId}` : 'system',
    readingAccount: {
      accountId: home && binding.kind === 'account' ? binding.accountId : null,
      runtime: 'host',
      wslDistro: null
    }
  }
}

export async function prepareBoundClaudeLaunch(
  deps: ClaudeBoundRoutingDeps,
  binding: ClaudeAccountBinding
): Promise<ClaudeRuntimeAuthPreparation> {
  const profile = boundProfile(deps, binding)
  // System default coverage reads the user's own folder from the login shell.
  await deps.envReady
  if (profile) {
    await prepareClaudeProfileForLaunch(
      profile,
      (value) => deps.setUp(value),
      deps.args.refreshWaitMs
    )
  }
  return boundClaudePreparation(deps, binding)
}

/** A broken route must not prevent opening a terminal; its `claude` refuses with the reason. */
export function claudeRouteTerminalEnv(
  deps: ClaudeBoundRoutingDeps,
  target: ClaudeRouteTarget
): ClaudeEnvPatch {
  const userConfigDir = readUserClaudeConfigDirAsSet(deps.env)
  const user: ClaudeEnvPatch = userConfigDir ? { [CLAUDE_USER_CONFIG_DIR_ENV]: userConfigDir } : {}
  const pointer = writeTargetRoute(deps, target)
  if (!deps.envResolved) {
    return { ...user, [CLAUDE_PROFILE_POINTER_ENV]: pointer }
  }
  try {
    const { key, home } = resolveRoute(deps, targetBinding(target))
    if (home) {
      deps.setUpInBackground(deps.describe(key))
    }
    return { ...user, ...claudeHostLaunchEnv(pointer, home) }
  } catch {
    return { ...user, [CLAUDE_PROFILE_POINTER_ENV]: pointer }
  }
}
