import { translate } from '@/i18n/i18n'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { isWebRuntimeSessionActive } from '@/runtime/web-session-tabs-sync/identity/web-runtime-session-environment'
import type { useAppStore } from '@/store/index'
import { CLAUDE_ACCOUNT_PIN_ENV } from '../../../../../../shared/agent-accounts/claude/claude-account-binding'
import type { LaunchAgentInNewTabArgs } from './launch-agent-in-new-tab-args'

/** A chosen account must never quietly become another: only local terminals take a per-session pick. */
export function claudePinRefusal(
  store: ReturnType<typeof useAppStore.getState>,
  args: Pick<LaunchAgentInNewTabArgs, 'agent' | 'claudeAccount' | 'worktreeId'>,
  chat: boolean
): string | null {
  if (args.agent !== 'claude' || !args.claudeAccount) {
    return null
  }
  const remote = isWebRuntimeSessionActive(
    runtimeEnvironmentIdOrLocalUnlessTwin(store, args.worktreeId)
  )
  return chat || remote
    ? translate(
        'agentPicker.claudeAccount.terminalOnly',
        'A Claude account picked for one session applies to terminal sessions on this computer. Set the project’s Claude account to use it in chats.'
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
