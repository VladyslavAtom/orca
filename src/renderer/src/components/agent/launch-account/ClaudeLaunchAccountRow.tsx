import { createContext, useContext, useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../../shared/execution-host/execution-host'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'

/** Set only by launchers that pass `draft.claudeAccount` on; other pickers never show the row. */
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
  const worktreeId = useContext(ClaudeLaunchAccountScope)
  const repoId = worktreeId ? getRepoIdFromWorktreeId(worktreeId) : null
  const repo = useAppStoreKey('repos', (repos) => repos.find((entry) => entry.id === repoId))
  const local = repo !== undefined && getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
  const shown = entry.agent === 'claude' && local && entry.surfaces.includes('terminal')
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
  const projectName = !binding
    ? t('agentPicker.claudeAccount.global', 'global: {{name}}', {
        name: nameOf(state.activeAccountId) ?? systemDefault
      })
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
        <SelectTrigger size="sm" className="h-7 min-w-0 flex-1 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={PROJECT_VALUE}>
            {t('agentPicker.claudeAccount.project', 'Project default ({{name}})', {
              name: projectName
            })}
          </SelectItem>
          <SelectItem value={SYSTEM_DEFAULT_PIN}>{systemDefault}</SelectItem>
          {accounts.map((account) => (
            <SelectItem key={account.id} value={account.id}>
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
