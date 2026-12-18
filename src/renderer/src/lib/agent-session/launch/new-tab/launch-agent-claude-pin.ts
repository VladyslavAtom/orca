import { translate } from '@/i18n/i18n'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { isWebRuntimeSessionActive } from '@/runtime/web-session-tabs-sync/identity/web-runtime-session-environment'
import type { useAppStore } from '@/store/index'
import { CLAUDE_ACCOUNT_PIN_ENV } from '../../../../../../shared/agent-accounts/claude/claude-account-binding'
import type { LaunchAgentInNewTabArgs } from './launch-agent-in-new-tab-args'

/** A chosen account must never quietly become another: remote hosts keep their own selection. */
export function claudePinRefusal(
  store: ReturnType<typeof useAppStore.getState>,
  args: Pick<LaunchAgentInNewTabArgs, 'agent' | 'claudeAccount' | 'worktreeId'>
): string | null {
  if (args.agent !== 'claude' || !args.claudeAccount) {
    return null
  }
  const remote = isWebRuntimeSessionActive(
    runtimeEnvironmentIdOrLocalUnlessTwin(store, args.worktreeId)
  )
  return remote
    ? translate(
        'agentPicker.claudeAccount.localOnly',
        'A Claude account picked for one session applies only to sessions on this computer.'
      )
    : null
}

export function withClaudePinEnv(
  env: Record<string, string> | undefined,
  agent: LaunchAgentInNewTabArgs['agent'],
  claudeAccount: string | undefined
): { env?: Record<string, string> } {
  if (agent !== 'claude' || !claudeAccount) {
    return env ? { env } : {}
  }
  return { env: { ...env, [CLAUDE_ACCOUNT_PIN_ENV]: claudeAccount } }
}
