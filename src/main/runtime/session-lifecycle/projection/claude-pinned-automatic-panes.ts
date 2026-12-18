import {
  isClaudePanePinned,
  recordClaudeGlobalMove
} from '../../../claude-accounts/sessions/claude-launch-binding'
import { claudeLaunchAccountId } from '../../../../shared/agent-accounts/claude/claude-pane-account-folder'
import type { ClaudeRateLimitAccountsState } from '../../../../shared/agent-accounts/managed-account-types'
import type { AutomaticSwitchTerminalAdapter } from '../../../providers/accounts/automatic-switch-adapter'

export { recordClaudeGlobalMove }

/** The running-pane mover restarts on the account selected now; its record follows. */
export function recordClaudeMoveToSelected(
  paneKey: string,
  sessionId: string,
  selected: Pick<ClaudeRateLimitAccountsState, 'accounts' | 'activeAccountId'>
): void {
  recordClaudeGlobalMove(
    paneKey,
    sessionId,
    claudeLaunchAccountId(selected, selected.activeAccountId)
  )
}

/** Sessions bound to a project or chosen account stay on it when the global account changes. */
export const unpinnedClaudePane = (pane: {
  paneKey: string
  pty: { worktreeId?: string | null }
}): boolean => !isClaudePanePinned(pane.paneKey, pane.pty.worktreeId ?? undefined)

/** Sessions bound to a project or chosen account never follow, nor trigger, a global switch. */
export function withoutPinnedClaudePanes(
  adapter: AutomaticSwitchTerminalAdapter
): AutomaticSwitchTerminalAdapter {
  const { paneForKey } = adapter
  return {
    ...adapter,
    panes: async () => (await adapter.panes()).filter(unpinnedClaudePane),
    ...(paneForKey && {
      paneForKey: (paneKey: string) => {
        const pane = paneForKey(paneKey)
        return pane && unpinnedClaudePane(pane) ? pane : null
      }
    })
  }
}
