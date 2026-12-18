import type { ClaudeAccountBinding } from '../../../../shared/agent-accounts/claude/claude-account-binding'
import type { ClaudeAccountSelectionTarget } from '../../selection/runtime-selection'
import { boundClaudeTerminalEnv } from './claude-profile-bound-routing'
import { getClaudeProfileRouter } from './claude-profile-installed-router'

// Apart from the installed router: scan workers import that one and must not load launch code.
export function withClaudeProfileTerminalEnv<Env extends Record<string, string> | undefined>(
  env: Env,
  target: ClaudeAccountSelectionTarget,
  binding?: ClaudeAccountBinding | null
): Env | Record<string, string> {
  const installed = getClaudeProfileRouter()
  const profileEnv =
    installed && binding && target.runtime !== 'wsl'
      ? boundClaudeTerminalEnv(installed, binding)
      : installed?.terminalEnv(target)
  return profileEnv ? { ...env, ...profileEnv } : env
}
