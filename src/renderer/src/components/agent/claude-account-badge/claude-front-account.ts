import { useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'

const accountByTab = new Map<string, string>()
const listeners = new Set<() => void>()

const notify = (): void => listeners.forEach((listener) => listener())

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** A Claude tab's badge names its account here, so the status bar marks the same one. */
export function publishClaudeTabAccount(entityId: string, accountKey: string): () => void {
  accountByTab.set(entityId, accountKey)
  notify()
  return () => {
    accountByTab.delete(entityId)
    notify()
  }
}

/** Badge key of the account the tab in front runs on; undefined when it is not a Claude tab. */
export function useClaudeFrontAccountKey(): string | undefined {
  const entityId = useAppStore((state) => selectFrontTab(state)?.entityId)
  return useSyncExternalStore(subscribe, () => (entityId ? accountByTab.get(entityId) : undefined))
}
