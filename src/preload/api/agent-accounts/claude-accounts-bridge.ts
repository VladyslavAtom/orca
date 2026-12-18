import { ipcRenderer } from 'electron'
import { subscribeToIpc } from '../subscribe-to-ipc'
import type {
  ClaudeAccountSelectionChange,
  ClaudeHostRunningSessionsMove
} from '../../../shared/agent-accounts/managed-account-types'
import type { ClaudeHostSelectionChange } from '../../../shared/agent-accounts/claude/claude-pane-account-folder'
import type {
  ClaudeAccountBinding,
  ClaudeTabAccountQuery
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import type { PreloadApi } from '../../api-types'

export const claudeAccountsApi = {
  list: () => ipcRenderer.invoke('claudeAccounts:list'),
  add: (args?: { runtime?: 'host' | 'wsl'; wslDistro?: string | null; copyLink?: boolean }) =>
    ipcRenderer.invoke('claudeAccounts:add', args),
  cancelPendingLogin: (): Promise<boolean> =>
    ipcRenderer.invoke('claudeAccounts:cancelPendingLogin'),
  reauthenticate: (args: { accountId: string; copyLink?: boolean }) =>
    ipcRenderer.invoke('claudeAccounts:reauthenticate', args),
  waitForSignInLink: (): Promise<string | null> =>
    ipcRenderer.invoke('claudeAccounts:waitForSignInLink'),
  remove: (args: { accountId: string }) => ipcRenderer.invoke('claudeAccounts:remove', args),
  rename: (args: { accountId: string; displayName: string | null }) =>
    ipcRenderer.invoke('claudeAccounts:rename', args),
  select: (args: {
    accountId: string | null
    runtime?: 'host' | 'wsl'
    wslDistro?: string | null
  }) => ipcRenderer.invoke('claudeAccounts:select', args),
  pinnedPaneKeys: (paneKeys: string[]): Promise<string[]> =>
    ipcRenderer.invoke('claudeAccounts:pinnedPaneKeys', paneKeys),
  sessionAccount: (query: ClaudeTabAccountQuery): Promise<ClaudeAccountBinding | null> =>
    ipcRenderer.invoke('claudeAccounts:sessionAccount', query),
  moveUnheldRunningSessions: (args: {
    change: ClaudeHostSelectionChange
    heldPtyIds: string[]
  }): Promise<ClaudeHostRunningSessionsMove | undefined> =>
    ipcRenderer.invoke('claudeAccounts:moveUnheldRunningSessions', args),
  onSelectedElsewhere: (callback: (change: ClaudeAccountSelectionChange) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, change: ClaudeAccountSelectionChange) =>
      callback(change)
    return subscribeToIpc('claudeAccounts:selectedElsewhere', listener)
  }
} satisfies PreloadApi['claudeAccounts']
