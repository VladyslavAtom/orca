import {
  CLAUDE_ACCOUNT_MOVE_ENV,
  CLAUDE_ACCOUNT_NOTICE_ENV,
  CLAUDE_ACCOUNT_PIN_ENV,
  parseClaudeAccountPin
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import type { AgentProviderSessionMetadata } from '../../../shared/agent-session/lifecycle/agent-session-resume'
import type { ClaudeRuntimeAuthPreparation } from '../runtime-auth/runtime-auth-types'
import type { ClaudeAccountSelectionTarget } from '../selection/runtime-selection'
import {
  claudePaneKey,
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

const NOTICE_SUBJECT = {
  pin: 'the account chosen for this session',
  project: "this project's Claude account",
  global: 'the Claude account selected in Orca'
} as const

/** The account a pane spawn routes `claude` to. Host panes only: WSL keeps its own selection. */
export function resolveClaudeSpawnBinding(
  args: SpawnArgs,
  target: ClaudeAccountSelectionTarget
): ClaudeSpawnBinding {
  const env = args.env
  const globalMove = env?.[CLAUDE_ACCOUNT_MOVE_ENV] === '1'
  if (env && CLAUDE_ACCOUNT_MOVE_ENV in env) {
    delete env[CLAUDE_ACCOUNT_MOVE_ENV]
  }
  const resume = args.resumeProviderSession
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
  if (!spawn.resolved.unrecordedResume) {
    return env
  }
  const notice = `Orca: this conversation's original Claude account was not recorded; it resumes on ${NOTICE_SUBJECT[spawn.resolved.source]}.`
  console.warn(`[claude-accounts] ${notice}`, { paneKey: spawn.scope.paneKey })
  return { ...env, [CLAUDE_ACCOUNT_NOTICE_ENV]: notice }
}

/** Remember the account a Claude launch, or a bound terminal, runs on. */
export function recordClaudeSpawn(
  spawn: ClaudeSpawnBinding,
  claudeAuth: ClaudeRuntimeAuthPreparation | null,
  target: ClaudeAccountSelectionTarget
): void {
  if (target.runtime === 'wsl') {
    return
  }
  try {
    if (claudeAuth) {
      const accountId =
        claudeAuth.provenance === 'system' ? null : (claudeAuth.readingAccount?.accountId ?? null)
      recordClaudeLaunch(spawn.scope, spawn.resolved, accountId)
    } else if (spawn.resolved.binding) {
      recordClaudeLaunch(spawn.scope, spawn.resolved, null)
    }
  } catch (error) {
    console.warn('[claude-accounts] Could not record the session account:', error)
  }
}
