import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  claudeAccountBadges,
  type ClaudeAccountBadgeSpec
} from '../../../../../shared/agent-accounts/claude/claude-account-badge'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'

type BadgeState = { key: string; state: ClaudeRateLimitAccountsState | null }

const listeners = new Set<() => void>()
let current: BadgeState = { key: '', state: null }
let requestedKey: string | null = null

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** One account list for every badge, read again when accounts, names or the selection change. */
function load(key: string): void {
  if (requestedKey === key || !window.api?.claudeAccounts) {
    return
  }
  requestedKey = key
  void Promise.resolve(window.api.claudeAccounts.list()).then(
    (state) => {
      if (requestedKey === key && state) {
        current = { key, state }
        listeners.forEach((listener) => listener())
      }
    },
    () => {
      if (requestedKey === key) {
        requestedKey = null
      }
    }
  )
}

export type ClaudeAccountBadgeView = {
  badges: ReadonlyMap<string, ClaudeAccountBadgeSpec>
  /** The global selection; null is System default. */
  activeAccountId: string | null
}

export function useClaudeAccountBadges(): ClaudeAccountBadgeView {
  const settingsKey = useAppStoreKey('settings', (settings) =>
    JSON.stringify([
      settings?.claudeManagedAccounts?.map((account) => [account.id, account.updatedAt]),
      settings?.managedAccountDisplayNames?.claude,
      settings?.activeClaudeManagedAccountId
    ])
  )
  const hasAccounts = useAppStoreKey(
    'settings',
    (settings) => (settings?.claudeManagedAccounts?.length ?? 0) > 0
  )
  useEffect(() => {
    if (hasAccounts) {
      load(settingsKey)
    }
  }, [hasAccounts, settingsKey])
  const { state } = useSyncExternalStore(subscribe, () => current)
  return useMemo(
    () => ({
      badges: state && hasAccounts ? claudeAccountBadges(state) : new Map(),
      activeAccountId: state?.activeAccountId ?? null
    }),
    [state, hasAccounts]
  )
}
