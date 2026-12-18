import type { ClaudeAccountSelectionTarget } from '../../selection/runtime-selection'
import { claudeRouteTerminalEnv, type ClaudeRouteTarget } from './claude-profile-bound-routing'
import { getClaudeProfileRouter } from './claude-profile-installed-router'

// Apart from the installed router: scan workers import that one and must not load launch code.
export function withClaudeProfileTerminalEnv<Env extends Record<string, string> | undefined>(
  env: Env,
  target: ClaudeAccountSelectionTarget,
  route?: ClaudeRouteTarget | null
): Env | Record<string, string> {
  const installed = getClaudeProfileRouter()
  const profileEnv =
    installed && route && target.runtime !== 'wsl'
      ? claudeRouteTerminalEnv(installed, route)
      : installed?.terminalEnv(target)
  return profileEnv ? { ...env, ...profileEnv } : env
}
