import { useEffect, useId, useState } from 'react'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ClaudeAccountBinding } from '../../../../../shared/agent-accounts/claude/claude-account-binding'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../../shared/execution-host/execution-host'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '../../ui/select'
import { ClaudeAccountBadge } from '@/components/agent/claude-account-badge/ClaudeAccountBadge'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import type { SettingsSearchEntry } from '../search/settings-search'
import { searchKeywordTranslator } from '../search/settings-search-keywords'

// Radix forbids empty item values.
const FOLLOW_GLOBAL_VALUE = '__follow_global__'
const SYSTEM_DEFAULT_VALUE = '__system_default__'

export function getRepositoryClaudeAccountSearchEntry(
  t: Translate = translate
): SettingsSearchEntry {
  const keyword = searchKeywordTranslator(t)
  return {
    title: t('components.RepositoryClaudeAccountSection.title', 'Claude account'),
    description: t(
      'components.RepositoryClaudeAccountSection.description',
      'Claude Code terminals, chats and background tasks in this project use this account. Running sessions keep the account they started with.'
    ),
    keywords: [
      ...keyword('components.RepositoryClaudeAccountSection.keywordAccount', 'claude account'),
      ...keyword('components.RepositoryClaudeAccountSection.keywordLogin', 'login'),
      ...keyword('components.RepositoryClaudeAccountSection.keywordSubscription', 'subscription')
    ]
  }
}

/** Bindings route this desktop's Claude launches; paired runtimes keep their own selection. */
export function showsRepositoryClaudeAccount(repo: Repo): boolean {
  return getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
}

const loadLocalClaudeAccounts = (): Promise<ClaudeRateLimitAccountsState> =>
  window.api.claudeAccounts.list()

function bindingValue(binding: ClaudeAccountBinding | undefined): string {
  if (!binding) {
    return FOLLOW_GLOBAL_VALUE
  }
  return binding.kind === 'system-default' ? SYSTEM_DEFAULT_VALUE : binding.accountId
}

function valueBinding(value: string): ClaudeAccountBinding | null {
  if (value === FOLLOW_GLOBAL_VALUE) {
    return null
  }
  return value === SYSTEM_DEFAULT_VALUE
    ? { kind: 'system-default' }
    : { kind: 'account', accountId: value }
}

export function RepositoryClaudeAccountSection({
  repo,
  updateRepo,
  forceVisible = false,
  loadAccounts = loadLocalClaudeAccounts
}: {
  repo: Repo
  updateRepo: (repoId: string, updates: { claudeAccount: ClaudeAccountBinding | null }) => unknown
  forceVisible?: boolean
  loadAccounts?: () => Promise<ClaudeRateLimitAccountsState>
}): React.JSX.Element | null {
  const t = useTranslate()
  const entry = getRepositoryClaudeAccountSearchEntry(t)
  const selectLabelId = useId()
  const [state, setState] = useState<ClaudeRateLimitAccountsState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const local = showsRepositoryClaudeAccount(repo)

  useEffect(() => {
    if (!local) {
      return
    }
    let closed = false
    loadAccounts().then(
      (next) => !closed && setState(next),
      (cause: unknown) => !closed && setError(errorText(cause))
    )
    return () => {
      closed = true
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- load once per project
  }, [local, repo.id])

  if (!local) {
    return null
  }
  const accounts = (state?.accounts ?? []).filter((account) => account.managedAuthRuntime !== 'wsl')
  const value = bindingValue(repo.claudeAccount)
  const boundAccountId =
    repo.claudeAccount?.kind === 'account' ? repo.claudeAccount.accountId : null
  const boundMissing =
    boundAccountId !== null && state !== null && !accounts.some((a) => a.id === boundAccountId)

  const apply = async (next: string): Promise<void> => {
    if (next === value || saving) {
      return
    }
    setSaving(true)
    setError(null)
    try {
      const result = await Promise.resolve(
        updateRepo(repo.id, { claudeAccount: valueBinding(next) })
      )
      if (result === false) {
        setError(
          t(
            'components.RepositoryClaudeAccountSection.saveFailed',
            'Could not save the Claude account.'
          )
        )
      }
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SearchableSetting
      title={entry.title}
      description={entry.description}
      keywords={[repo.displayName, ...(entry.keywords ?? [])]}
      className="space-y-3 py-3"
      forceVisible={forceVisible}
    >
      <div className="min-w-0 space-y-1">
        <div className="text-sm font-semibold">{entry.title}</div>
        <p className="text-xs text-muted-foreground">{entry.description}</p>
      </div>
      <div className="space-y-1.5">
        <span id={selectLabelId} className="text-xs text-muted-foreground">
          {t('components.RepositoryClaudeAccountSection.selectLabel', 'Account')}
        </span>
        <Select value={value} disabled={!state || saving} onValueChange={(v) => void apply(v)}>
          <SelectTrigger
            size="sm"
            className="h-auto! min-h-8 w-full text-left whitespace-normal wrap-anywhere"
            aria-labelledby={selectLabelId}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={FOLLOW_GLOBAL_VALUE}>
              {t(
                'components.RepositoryClaudeAccountSection.followGlobal',
                'Follow the global account'
              )}
            </SelectItem>
            <SelectSeparator />
            <SelectItem value={SYSTEM_DEFAULT_VALUE}>
              <ClaudeAccountBadge accountId={null} />
              {t('components.RepositoryClaudeAccountSection.systemDefault', 'System default')}
            </SelectItem>
            {accounts.map((account) => (
              <SelectItem key={account.id} value={account.id}>
                <ClaudeAccountBadge accountId={account.id} />
                {account.displayName || account.email}
              </SelectItem>
            ))}
            {boundMissing && boundAccountId ? (
              <SelectItem value={boundAccountId} disabled>
                {t('components.RepositoryClaudeAccountSection.removedAccount', 'Removed account')}
              </SelectItem>
            ) : null}
          </SelectContent>
        </Select>
      </div>
      {boundMissing ? (
        <p className="text-xs text-destructive">
          {t(
            'components.RepositoryClaudeAccountSection.removedHint',
            'This account is no longer in Orca, so Claude launches in this project are refused. Choose another account.'
          )}
        </p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </SearchableSetting>
  )
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
