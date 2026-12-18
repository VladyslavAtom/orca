import {
  claudeAccountBadgeKey,
  type ClaudeAccountBadgeSpec
} from '../../../../../shared/agent-accounts/claude/claude-account-badge'
import type { ClaudeAccountBinding } from '../../../../../shared/agent-accounts/claude/claude-account-binding'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
import type {
  InactiveAccountUsage,
  ProviderRateLimits
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createPendingProviderSnapshot } from '../composition/status-bar-provider-visibility'

const SYSTEM_DEFAULT = claudeAccountBadgeKey(null)

export type ClaudeAccountUsage = {
  binding: ClaudeAccountBinding
  /** The global selection, whose reading the provider's own chip holds. */
  selected: boolean
  limits: ProviderRateLimits
}

/** Accounts in badge order, so a switch never moves them. A login System default shares with a
 *  saved account has one badge and is listed once. */
export function claudeAccountUsageRow(
  badges: ReadonlyMap<string, ClaudeAccountBadgeSpec>,
  activeAccountId: string | null,
  selectedLimits: ProviderRateLimits | null,
  inactive: readonly InactiveAccountUsage[]
): ClaudeAccountUsage[] {
  const system = badges.get(SYSTEM_DEFAULT)
  const ids = [...badges.keys()].map((key) => (key === SYSTEM_DEFAULT ? null : key))
  const twin = ids.find((id) => id !== null && badges.get(id) === system)
  const hidden = twin === undefined ? undefined : activeAccountId === null ? twin : null
  return ids
    .filter((id) => id !== hidden)
    .map((id) => {
      const selected = id === activeAccountId
      const usageId = id ?? HOST_SYSTEM_DEFAULT_USAGE_IDS.claude
      const reading = selected
        ? selectedLimits
        : inactive.find((account) => account.accountId === usageId)?.rateLimits
      return {
        binding: id ? { kind: 'account', accountId: id } : { kind: 'system-default' },
        selected,
        limits: reading ?? { ...createPendingProviderSnapshot('claude'), status: 'unavailable' }
      }
    })
}
