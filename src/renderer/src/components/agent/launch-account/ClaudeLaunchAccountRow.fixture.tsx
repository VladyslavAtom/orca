import type { AgentPickerEntry } from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { ClaudeLaunchAccountRow, ClaudeLaunchAccountScope } from './ClaudeLaunchAccountRow'

const accounts: ClaudeRateLimitAccountsState = {
  accounts: [
    {
      id: 'acct-work',
      email: 'work@example.test',
      displayName: 'Work',
      authMethod: 'subscription-oauth',
      createdAt: 0,
      updatedAt: 0,
      lastAuthenticatedAt: 0
    }
  ],
  activeAccountId: 'acct-work'
}
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the row reads only agent and surfaces
const entry = { agent: 'claude', surfaces: ['terminal', 'chat'] } as unknown as AgentPickerEntry
const draft = { agent: 'claude' as const, surface: 'terminal' as const, choices: {} }

function fixture(open: boolean) {
  return defineFixture({
    width: 420,
    store: {
      repos: [
        {
          id: 'repo-1',
          path: '/repos/acme-web',
          displayName: 'acme-web',
          badgeColor: '#3b82f6',
          addedAt: 0
        }
      ]
    },
    render: () => (
      <ClaudeLaunchAccountScope.Provider value="repo-1::/repos/acme-web">
        <ClaudeLaunchAccountRow
          panel={{ entry, draft, getDraft: () => draft, onDraftChange: () => {} }}
          loadAccounts={() => Promise.resolve(accounts)}
        />
      </ClaudeLaunchAccountScope.Provider>
    ),
    ...(open && {
      interact: async (frame: HTMLElement) => {
        await new Promise((resolve) => setTimeout(resolve, 50))
        frame.querySelector<HTMLElement>('[role="combobox"]')?.click()
      }
    })
  })
}

export const closed = fixture(false)
export const open = fixture(true)
