import { createContext, useContext, useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { claudeAccountRepoForWorkspace } from '../../../../../shared/agent-accounts/claude/claude-account-workspace-repo'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../../shared/execution-host/execution-host'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import { ClaudeAccountBadge } from '../claude-account-badge/ClaudeAccountBadge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'

/** Repo id or `folder:<id>`; set only by launchers that pass `draft.claudeAccount` on, other pickers never show the row. */
export const ClaudeLaunchAccountScope = createContext<string | null>(null)

export type ClaudeLaunchAccountPanel = {
  entry: AgentPickerEntry
  draft: AgentPickerDraft
  getDraft: () => AgentPickerDraft | undefined
  onDraftChange: (draft: AgentPickerDraft, edit: 'choice') => void
}

const PROJECT_VALUE = '__project__'
const SYSTEM_DEFAULT_PIN = 'system-default'

export function ClaudeLaunchAccountRow({
  panel,
  loadAccounts = loadLocalClaudeAccounts
}: {
  panel: ClaudeLaunchAccountPanel
  loadAccounts?: () => Promise<ClaudeRateLimitAccountsState>
}): React.JSX.Element | null {
  const { entry, draft } = panel
  const onChange = (claudeAccount: string | undefined): void => {
    const current = panel.getDraft()
    if (current) {
      panel.onDraftChange({ ...current, claudeAccount }, 'choice')
    }
  }
  const t = useTranslate()
  const scope = useContext(ClaudeLaunchAccountScope)
  const repo = useAppStoreFields(['repos', 'folderWorkspaces', 'projectHostSetups'], (state) =>
    claudeAccountRepoForWorkspace(scope ?? undefined, {
      repos: state.repos,
      folderWorkspace: (id) => state.folderWorkspaces.find((folder) => folder.id === id),
      projectHostSetups: state.projectHostSetups,
      isLocal: (candidate) => getRepoExecutionHostId(candidate) === LOCAL_EXECUTION_HOST_ID
    })
  )
  // A local folder workspace without an owning project follows the global account.
  const projectlessFolder = useAppStoreKey('folderWorkspaces', (folders) => {
    const folder = scope?.startsWith('folder:')
      ? folders.find((candidate) => `folder:${candidate.id}` === scope)
      : undefined
    return folder !== undefined && getRepoExecutionHostId(folder) === LOCAL_EXECUTION_HOST_ID
  })
  const shown = entry.agent === 'claude' && (repo !== undefined || projectlessFolder)
  const [state, setState] = useState<ClaudeRateLimitAccountsState | null>(null)
  useEffect(() => {
    if (!shown) {
      return
    }
    let closed = false
    void loadAccounts().then(
      (next) => !closed && setState(next),
      () => undefined
    )
    return () => {
      closed = true
    }
  }, [shown, loadAccounts])
  if (!shown || !state) {
    return null
  }
  const accounts = state.accounts.filter((account) => account.managedAuthRuntime !== 'wsl')
  const nameOf = (id: string | null) => {
    const account = accounts.find((candidate) => candidate.id === id)
    return account ? account.displayName || account.email : null
  }
  const systemDefault = t('agentPicker.claudeAccount.systemDefault', 'System default')
  const binding = repo?.claudeAccount
  const globalName = nameOf(state.activeAccountId) ?? systemDefault
  const projectName = !binding
    ? t('agentPicker.claudeAccount.global', 'global: {{name}}', { name: globalName })
    : binding.kind === 'system-default'
      ? systemDefault
      : (nameOf(binding.accountId) ?? t('agentPicker.claudeAccount.removed', 'removed account'))
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border px-3 py-1.5">
      <span className="text-xs text-muted-foreground">
        {t('agentPicker.claudeAccount.label', 'Account')}
      </span>
      <Select
        value={draft.claudeAccount ?? PROJECT_VALUE}
        onValueChange={(value) => onChange(value === PROJECT_VALUE ? undefined : value)}
      >
        <SelectTrigger size="sm" className="min-w-0 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={PROJECT_VALUE}>
            <ClaudeAccountBadge
              accountId={
                !binding ? 'global' : binding.kind === 'account' ? binding.accountId : null
              }
            />
            {repo
              ? t('agentPicker.claudeAccount.project', 'Project default ({{name}})', {
                  name: projectName
                })
              : t(
                  'agentPicker.claudeAccount.folderGlobal',
                  'Follows the global account ({{name}})',
                  {
                    name: globalName
                  }
                )}
          </SelectItem>
          <SelectItem value={SYSTEM_DEFAULT_PIN}>
            <ClaudeAccountBadge accountId={null} />
            {systemDefault}
          </SelectItem>
          {accounts.map((account) => (
            <SelectItem key={account.id} value={account.id}>
              <ClaudeAccountBadge accountId={account.id} />
              {account.displayName || account.email}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function loadLocalClaudeAccounts(): Promise<ClaudeRateLimitAccountsState> {
  return window.api.claudeAccounts.list()
}
