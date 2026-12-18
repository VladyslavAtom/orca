import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ClaudeAccountBinding } from '../../../shared/agent-accounts/claude/claude-account-binding'
import {
  getManagedAccountDisplayName,
  getManagedAccountPrimaryLabel
} from '../../../shared/agent-accounts/managed-account-display-names'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { writeFileAtomically } from '../../filesystem/atomic-file-publication'
import { claudeConversationOwnersFile } from '../profiles/routing/claude-route-paths'

type LabelSettings = Pick<GlobalSettings, 'claudeManagedAccounts' | 'managedAccountDisplayNames'>

export function claudeAccountLabel(
  settings: LabelSettings | undefined,
  accountId: string | null
): string {
  if (!accountId) {
    return 'System default'
  }
  const account = settings?.claudeManagedAccounts.find((entry) => entry.id === accountId)
  if (!account) {
    return 'an account that was removed from Orca'
  }
  const displayName = getManagedAccountDisplayName(
    settings?.managedAccountDisplayNames,
    'claude',
    accountId
  )
  return getManagedAccountPrimaryLabel({ email: account.email, displayName }).replace(/\s+/g, ' ')
}

/** Mirrors conversation owners where the `claude` shell function can grep them: typed
 *  `claude --resume <id>` refuses a conversation that belongs to another account. */
export function writeClaudeConversationOwners(
  dataRoot: string,
  conversations: Readonly<Record<string, { binding: ClaudeAccountBinding }>>,
  settings: LabelSettings
): void {
  const lines = Object.entries(conversations)
    .filter(([id]) => /^[A-Za-z0-9-]{1,128}$/.test(id))
    .map(([id, { binding }]) => {
      const accountId = binding.kind === 'account' ? binding.accountId : null
      return `${id} ${accountId ?? 'system-default'} ${claudeAccountLabel(settings, accountId)}\n`
    })
  const file = claudeConversationOwnersFile(dataRoot)
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileAtomically(file, lines.join(''), { mode: 0o600 })
  } catch (error) {
    console.warn('[claude-accounts] Could not write conversation owners:', error)
  }
}
