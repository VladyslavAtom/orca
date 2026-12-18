import {
  isClaudePanePinned,
  stageClaudeGlobalMove
} from '../../../claude-accounts/sessions/claude-launch-binding'
import type { AutomaticSwitchTerminalAdapter } from '../../../providers/accounts/automatic-switch-adapter'

/** A move's restart resumes on the global selection; only its successful spawn rewrites the owner. */
export { stageClaudeGlobalMove }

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
