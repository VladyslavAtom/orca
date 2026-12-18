import React, { useEffect } from 'react'
import { useClaudeAccountBadges } from '@/components/agent/claude-account-badge/claude-account-badge-state'
import { useClaudeFrontAccountKey } from '@/components/agent/claude-account-badge/claude-front-account'
import { useSectionOnScreen } from '@/components/right-sidebar/source-control/panel/section-viewport-presence'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { claudeAccountBadgeKey } from '../../../../../shared/agent-accounts/claude/claude-account-badge'
import type { ClaudeAccountBinding } from '../../../../../shared/agent-accounts/claude/claude-account-binding'
import { claudeAccountUsageRow } from './claude-account-usage-row'
import { ProviderIcon } from './provider-usage-labels'
import { ProviderSegment, type ProviderSegmentProps } from './StatusBarProviderSegment'

// Just past the service's own limit on how often it reads the accounts that are not selected.
const FRONT_ACCOUNT_RETRY_MS = 65_000

/** Every Claude account of this computer with its own usage; the open tab's account is outlined. */
function ClaudeAccountsSegment(props: ProviderSegmentProps): React.JSX.Element {
  const { badges, activeAccountId } = useClaudeAccountBadges()
  const inactive = useAppStoreKey('rateLimits', (limits) => limits.inactiveClaudeAccounts)
  const frontKey = useClaudeFrontAccountKey()
  const accounts = claudeAccountUsageRow(badges, activeAccountId, props.p, inactive)
  // Compared by badge: System default and the saved account it is signed in to share one.
  const frontBadge = frontKey === undefined ? undefined : badges.get(frontKey)
  const isFront = (binding: ClaudeAccountBinding): boolean =>
    frontBadge !== undefined && badges.get(claudeAccountBadgeKey(binding)) === frontBadge
  const front = accounts.find((account) => isFront(account.binding))
  // An account just put to use gets its first reading soon, not at the next regular poll.
  const frontMissing =
    !props.measuring && front !== undefined && !front.selected && front.limits?.status !== 'ok'
  useEffect(() => {
    if (!frontMissing) {
      return
    }
    const read = (): void => void appStoreActions.fetchInactiveClaudeAccountUsage()
    read()
    const timer = setInterval(read, FRONT_ACCOUNT_RETRY_MS)
    return () => clearInterval(timer)
  }, [frontMissing, frontKey])
  return (
    <span className="inline-flex items-center gap-2">
      <ProviderIcon provider="claude" size={12} />
      {accounts.map(({ binding, limits }) => {
        const key = claudeAccountBadgeKey(binding)
        return (
          <ProviderSegment
            {...props}
            key={key}
            p={limits}
            claudeAccount={{
              id: binding.kind === 'account' ? binding.accountId : null,
              current: isFront(binding)
            }}
          />
        )
      })}
    </span>
  )
}

/** One provider's place in the status bar row. */
export function UsageRowSegment(props: ProviderSegmentProps): React.JSX.Element {
  const { badges } = useClaudeAccountBadges()
  const onHost = useAppStoreKey('rateLimits', (limits) => limits.claudeTarget.runtime === 'host')
  return props.p?.provider === 'claude' && !props.hostLabel && onHost && badges.size > 0 ? (
    <ClaudeAccountsSegment {...props} />
  ) : (
    <ProviderSegment {...props} />
  )
}

/** A chip in the clipping status bar row: clipped chips stop their countdown wakes. */
export function ClippedUsageRowSegment(props: ProviderSegmentProps): React.JSX.Element {
  const [ref, onScreen] = useSectionOnScreen('viewport')
  return (
    <span ref={ref} className="inline-flex items-center">
      <UsageRowSegment {...props} countdownActive={onScreen} />
    </span>
  )
}
