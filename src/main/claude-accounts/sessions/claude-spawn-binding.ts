import {
  CLAUDE_ACCOUNT_MOVE_ENV,
  CLAUDE_ACCOUNT_NOTICE_ENV,
  CLAUDE_ACCOUNT_PIN_ENV,
  claudeAccountBindingsEqual,
  parseClaudeAccountPin,
  type ClaudeAccountBinding
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import { CLAUDE_PROFILE_POINTER_ENV } from '../../../shared/agent-accounts/claude/claude-profile-routing'
import type { ClaudeRouteTarget } from '../profiles/routing/claude-profile-bound-routing'
import type { AgentProviderSessionMetadata } from '../../../shared/agent-session/lifecycle/agent-session-resume'
import type { ClaudeRuntimeAuthPreparation } from '../runtime-auth/runtime-auth-types'
import type { ClaudeAccountSelectionTarget } from '../selection/runtime-selection'
import {
  claudeAccountNoticeWanted,
  claudeLaunchAccountLabel,
  claudePaneKey,
  claudeRouteProjectId,
  claudeSessionRecordsLost,
  concreteBinding,
  hasFixedRoute,
  isClaudeGlobalMoveStaged,
  projectClaudeBinding,
  recordClaudeLaunch,
  resolveClaudeLaunchBinding,
  type ClaudeLaunchScope,
  type ResolvedClaudeLaunch
} from './claude-launch-binding'

export type ClaudeSpawnBinding = { scope: ClaudeLaunchScope; resolved: ResolvedClaudeLaunch }

type SpawnArgs = {
  worktreeId?: string
  tabId?: unknown
  leafId?: unknown
  env?: Record<string, string>
  resumeProviderSession?: AgentProviderSessionMetadata
}

/** The account a pane spawn routes `claude` to. Host panes only: WSL keeps its own selection. */
export function resolveClaudeSpawnBinding(
  args: SpawnArgs,
  target: ClaudeAccountSelectionTarget
): ClaudeSpawnBinding {
  const env = args.env
  const resume = args.resumeProviderSession
  const globalMove = env?.[CLAUDE_ACCOUNT_MOVE_ENV] === '1' || isClaudeGlobalMoveStaged(resume?.id)
  if (env && CLAUDE_ACCOUNT_MOVE_ENV in env) {
    delete env[CLAUDE_ACCOUNT_MOVE_ENV]
  }
  const scope: ClaudeLaunchScope = {
    worktreeId: args.worktreeId,
    paneKey: claudePaneKey(args.tabId, args.leafId),
    pin: parseClaudeAccountPin(env?.[CLAUDE_ACCOUNT_PIN_ENV]),
    ...(resume?.id ? { resume: { id: resume.id, transcriptPath: resume.transcriptPath } } : {}),
    globalMove
  }
  if (target.runtime === 'wsl') {
    return { scope, resolved: { binding: null, source: 'global', unrecordedResume: false } }
  }
  return { scope, resolved: resolveClaudeLaunchBinding(scope) }
}

/** Tells the pane which account resumes a conversation whose launch account was never recorded. */
export function withClaudeAccountNotice(
  env: Record<string, string> | undefined,
  spawn: ClaudeSpawnBinding
): Record<string, string> | undefined {
  if (!spawn.resolved.unrecordedResume || !claudeAccountNoticeWanted(spawn.scope.worktreeId)) {
    return env
  }
  const why = claudeSessionRecordsLost()
    ? "was not found (Orca's account records were unreadable and kept aside)"
    : 'was not recorded'
  const label = claudeLaunchAccountLabel(spawn.resolved.binding)
  // The log keeps no account names.
  console.warn('[claude-accounts] Resuming a conversation without a recorded account', {
    paneKey: spawn.scope.paneKey,
    source: spawn.resolved.source
  })
  const notice = `Orca: this conversation's original Claude account ${why}; it resumes on ${label}.`
  return { ...env, [CLAUDE_ACCOUNT_NOTICE_ENV]: notice }
}

/** The pane's route: its project's when the launch follows the project (or global), so a later
 *  project change reaches typed `claude`; otherwise the launch's own account. */
export function claudeSpawnRoute(spawn: ClaudeSpawnBinding): ClaudeRouteTarget | null {
  const { binding } = spawn.resolved
  if (binding && hasFixedRoute(spawn.scope, spawn.resolved)) {
    return { kind: 'binding', binding }
  }
  const repoId = claudeRouteProjectId(spawn.scope.worktreeId)
  // A global launch in a project that gained its own account keeps the global pointer.
  return repoId && claudeAccountBindingsEqual(binding, projectClaudeBinding(spawn.scope.worktreeId))
    ? { kind: 'project', repoId }
    : null
}

/** A Claude launch reads the same route file as the pane's later typed `claude`. */
export function withPaneClaudeRoute(
  auth: ClaudeRuntimeAuthPreparation | null,
  env: Record<string, string> | undefined,
  target: ClaudeAccountSelectionTarget
): ClaudeRuntimeAuthPreparation | null {
  const pointer = env?.[CLAUDE_PROFILE_POINTER_ENV]
  if (!auth || !pointer || target.runtime === 'wsl' || !auth.envPatch[CLAUDE_PROFILE_POINTER_ENV]) {
    return auth
  }
  return { ...auth, envPatch: { ...auth.envPatch, [CLAUDE_PROFILE_POINTER_ENV]: pointer } }
}

/** The account a host spawn really runs on; null: WSL, or a global launch without auth prep. */
export function claudeSpawnAccount(
  spawn: ClaudeSpawnBinding,
  claudeAuth: ClaudeRuntimeAuthPreparation | null,
  target: ClaudeAccountSelectionTarget
): ClaudeAccountBinding | null {
  if (target.runtime === 'wsl') {
    return null
  }
  if (!claudeAuth) {
    return spawn.resolved.binding
  }
  const accountId =
    claudeAuth.provenance === 'system' ? null : (claudeAuth.readingAccount?.accountId ?? null)
  return concreteBinding(spawn.resolved, accountId)
}

/** After a spawn really started (never a reattach): remember the account it runs on, so a
 *  failed or refused spawn leaves the records unchanged. */
export function recordClaudeSpawn(
  spawn: ClaudeSpawnBinding,
  claudeAuth: ClaudeRuntimeAuthPreparation | null,
  target: ClaudeAccountSelectionTarget,
  ptyId: string
): void {
  if (target.runtime === 'wsl') {
    return
  }
  try {
    if (claudeAuth) {
      const accountId =
        claudeAuth.provenance === 'system' ? null : (claudeAuth.readingAccount?.accountId ?? null)
      recordClaudeLaunch(spawn.scope, spawn.resolved, accountId, ptyId)
    } else if (spawn.resolved.binding) {
      recordClaudeLaunch(spawn.scope, spawn.resolved, null, ptyId)
    }
  } catch (error) {
    console.warn('[claude-accounts] Could not record the session account:', error)
  }
}
