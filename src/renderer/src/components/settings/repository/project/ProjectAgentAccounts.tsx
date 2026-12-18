import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { ClaudeAccountBinding } from '../../../../../../shared/agent-accounts/claude/claude-account-binding'
import { claudeAccountBadgeKey } from '../../../../../../shared/agent-accounts/claude/claude-account-badge'
import { useClaudeAccountBadges } from '@/components/agent/claude-account-badge/claude-account-badge-state'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import {
  RepositoryClaudeAccountSection,
  showsRepositoryClaudeAccount
} from '../RepositoryClaudeAccountSection'

// Agents whose launches in a project can be pinned to one of their accounts. Only Claude so far;
// another agent joins the hub row, its summary and the subpage here.

export function showsProjectAgentAccounts(repo: Repo): boolean {
  return showsRepositoryClaudeAccount(repo)
}

/** The hub row's value: each agent with the account the project uses. */
export function useProjectAgentAccountsSummary(repo: Repo): string {
  const t = useTranslate()
  const { badges } = useClaudeAccountBadges()
  const binding = repo.claudeAccount
  const account = binding
    ? (badges.get(claudeAccountBadgeKey(binding))?.name ??
      (binding.kind === 'system-default'
        ? t('settings.project.hub.agentAccountsSystemDefault', 'System default')
        : t('settings.project.hub.agentAccountsRemoved', 'removed account')))
    : t('settings.project.hub.agentAccountsGlobal', 'global')
  return `Claude: ${account}`
}

export function ProjectAgentAccountsSubpage({
  repo,
  updateRepo
}: {
  repo: Repo
  updateRepo: (repoId: string, updates: { claudeAccount: ClaudeAccountBinding | null }) => unknown
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <SettingsGroup title={t('settings.project.hub.agentAccounts', 'Agent accounts')}>
      <RepositoryClaudeAccountSection repo={repo} updateRepo={updateRepo} forceVisible />
    </SettingsGroup>
  )
}
