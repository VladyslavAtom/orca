import type { ClaudeAccountBinding } from '../../../../../shared/agent-accounts/claude/claude-account-binding'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { RepositoryClaudeAccountSection } from './RepositoryClaudeAccountSection'

const account = (id: string, email: string, displayName?: string) => ({
  id,
  email,
  ...(displayName ? { displayName } : {}),
  authMethod: 'subscription-oauth' as const,
  createdAt: 0,
  updatedAt: 0,
  lastAuthenticatedAt: 0
})

const accounts: ClaudeRateLimitAccountsState = {
  accounts: [
    account('acct-work', 'work@example.test', 'Work'),
    account('acct-home', 'home@example.test')
  ],
  activeAccountId: 'acct-home'
}

function fixture(claudeAccount?: ClaudeAccountBinding, open = false) {
  const repo: Repo = {
    id: 'repo-1',
    path: '/repos/acme-web',
    displayName: 'acme-web',
    badgeColor: '#3b82f6',
    addedAt: 0,
    ...(claudeAccount ? { claudeAccount } : {})
  }
  return defineFixture({
    width: 640,
    render: () => (
      <RepositoryClaudeAccountSection
        repo={repo}
        updateRepo={() => {}}
        loadAccounts={() => Promise.resolve(accounts)}
      />
    ),
    ...(open && {
      interact: async (frame: HTMLElement) => {
        await new Promise((resolve) => setTimeout(resolve, 50))
        frame.querySelector<HTMLElement>('[role="combobox"]')?.click()
      }
    })
  })
}

export const followGlobal = fixture()
export const boundAccount = fixture({ kind: 'account', accountId: 'acct-work' })
export const removedAccount = fixture({ kind: 'account', accountId: 'acct-gone' })
export const open = fixture(undefined, true)
