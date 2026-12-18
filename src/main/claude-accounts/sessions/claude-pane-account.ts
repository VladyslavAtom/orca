import {
  claudeAccountBindingsEqual,
  type ClaudeAccountBinding
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { isFloatingWorkspaceId } from '../../../shared/workspace/identity/floating-workspace-worktree'
import { getPtyIdForPaneKey } from '../../ipc/pty/pane/key-state'
import {
  getClaudeGlobalSelection,
  getClaudeLaunchBindingSource,
  getClaudeSessionAccountRecords,
  localProjectRepo,
  projectClaudeBinding
} from './claude-launch-binding'
import {
  claudeRunningAccount,
  observeClaudePane,
  observedClaudePaneAccount
} from './claude-running-account'
import type {
  ClaudeSessionAccountRecord,
  ClaudeSessionAccountRecords
} from './claude-session-account-records'

function paneRouteUnchanged(pane: ClaudeSessionAccountRecord): boolean {
  if (pane.source === 'pin' || pane.fixedRoute) {
    return true
  }
  const project = projectClaudeBinding(pane.worktreeId)
  return pane.source === 'project'
    ? claudeAccountBindingsEqual(pane.binding, project)
    : project === null && pane.selection === getClaudeGlobalSelection()
}

type ClaudePaneSession = {
  paneKey: string
  sessionId: string
  agentType?: string
  transcriptPath?: string
}

/** Hook reports: a new conversation belongs to the account whose folder its Claude writes to. The
 *  pane's launch account proves nothing once the project or the global selection changed. */
export function linkClaudeConversations(
  links: readonly ClaudePaneSession[],
  ptyIdForPane: (paneKey: string) => string | undefined = getPtyIdForPaneKey
): void {
  const current = getClaudeLaunchBindingSource()
  if (!current) {
    return
  }
  const accounts = current.getSettings().claudeManagedAccounts
  const owned: Parameters<ClaudeSessionAccountRecords['linkConversations']>[0][number][] = []
  for (const { paneKey, sessionId, agentType, transcriptPath } of links) {
    const pane = current.records.pane(paneKey)
    const ptyId = ptyIdForPane(paneKey)
    if ((agentType !== undefined && agentType !== 'claude') || !transcriptPath || !ptyId) {
      continue
    }
    const project = projectClaudeBinding(pane?.worktreeId)
    const binding = claudeRunningAccount(transcriptPath, current.dataRoot, accounts, [
      pane?.binding ?? null,
      project
    ])
    observeClaudePane(paneKey, { sessionId, transcriptPath, ptyId, binding })
    if (pane && binding && pane.ptyId === ptyId) {
      const followsProject =
        !claudeAccountBindingsEqual(binding, pane.binding) &&
        claudeAccountBindingsEqual(binding, project)
      owned.push({ paneKey, sessionId, binding, source: followsProject ? 'project' : pane.source })
    }
  }
  current.records.linkConversations(owned)
}

export function isLocalClaudeWorkspace(worktreeId: string): boolean {
  if (isFloatingWorkspaceId(worktreeId)) {
    return true
  }
  if (!worktreeId.startsWith('folder:')) {
    return localProjectRepo(worktreeId) !== undefined
  }
  const folder = getClaudeLaunchBindingSource()?.getFolderWorkspace(
    worktreeId.slice('folder:'.length)
  )
  return (
    folder !== undefined &&
    !folder.connectionId &&
    (parseExecutionHostId(folder.executionHostId)?.id ?? LOCAL_EXECUTION_HOST_ID) ===
      LOCAL_EXECUTION_HOST_ID
  )
}

/** The account a pane's Claude runs on, for display: what it reported, else its launch account
 *  while that still holds. null: unknown, or not a Claude of this host's accounts. */
export function claudePaneAccount(
  paneKey: string | undefined,
  worktreeId: string,
  ptyIdForPane: (paneKey: string) => string | undefined = getPtyIdForPaneKey
): ClaudeAccountBinding | null {
  const records = getClaudeSessionAccountRecords()
  const pane = paneKey ? records?.pane(paneKey) : undefined
  // After an app restart a pane is not attached yet: its last recorded PTY is still the one.
  const ptyId = paneKey && (ptyIdForPane(paneKey) ?? pane?.ptyId)
  if (!records || !ptyId || !isLocalClaudeWorkspace(worktreeId)) {
    return null
  }
  const observed = observedClaudePaneAccount(paneKey, ptyId)
  if (observed !== undefined) {
    return observed
  }
  if (pane?.ptyId !== ptyId) {
    return null
  }
  return pane.reported ?? (paneRouteUnchanged(pane) ? pane.binding : null)
}
