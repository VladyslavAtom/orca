import { useContext, useEffect, useState } from 'react'
import { cn } from '@/lib/class-names'
import type { ClaudeAccountBinding } from '../../../../../shared/agent-accounts/claude/claude-account-binding'
import {
  claudeAccountBadgeKey,
  type ClaudeAccountBadgeSpec
} from '../../../../../shared/agent-accounts/claude/claude-account-badge'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'
import { ClaudeComposerChatContext } from './claude-composer-chat'
import { useClaudeAccountBadges } from './claude-account-badge-state'
import { publishClaudeTabAccount } from './claude-front-account'

// One class per color slot (CLAUDE_ACCOUNT_BADGE_COLORS).
const COLORS = [
  'bg-blue-500/20 text-blue-700 dark:text-blue-300',
  'bg-orange-500/20 text-orange-700 dark:text-orange-300',
  'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300',
  'bg-fuchsia-500/20 text-fuchsia-700 dark:text-fuchsia-300',
  'bg-yellow-500/25 text-yellow-800 dark:text-yellow-300',
  'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300'
]

export function ClaudeAccountBadgeMark({
  badge,
  className
}: {
  badge: ClaudeAccountBadgeSpec
  className?: string
}): React.JSX.Element {
  return (
    <span
      role="img"
      aria-label={badge.name}
      title={badge.name}
      data-claude-account-badge={badge.text}
      className={cn(
        'inline-flex h-3.5 shrink-0 items-center rounded px-1 text-3xs font-semibold leading-none',
        COLORS[badge.color],
        className
      )}
    >
      {badge.text}
    </span>
  )
}

/** The badge of one account; `null` is System default, 'global' the current selection. */
export function ClaudeAccountBadge({
  accountId,
  className
}: {
  accountId: string | null | 'global'
  className?: string
}): React.JSX.Element | null {
  const { badges, activeAccountId } = useClaudeAccountBadges()
  const id = accountId === 'global' ? activeAccountId : accountId
  const badge = badges.get(
    claudeAccountBadgeKey(id ? { kind: 'account', accountId: id } : { kind: 'system-default' })
  )
  return badge ? <ClaudeAccountBadgeMark badge={badge} className={className} /> : null
}

export type ClaudeBadgeTarget = {
  id: string | null
  runtimeTarget: { runtime: 'host' | 'wsl' }
}

/** A switcher row of this computer's accounts; WSL keeps its own list. */
export function ClaudeRowAccountBadge({
  target
}: {
  target: ClaudeBadgeTarget
}): React.JSX.Element | null {
  return target.runtimeTarget.runtime === 'wsl' ? null : (
    <ClaudeAccountBadge accountId={target.id} />
  )
}

/** A project bound to its own account; projects that follow the global one stay unmarked. */
export function ClaudeProjectAccountBadge({ repo }: { repo: Repo }): React.JSX.Element | null {
  const binding = repo.claudeAccount
  if (!binding || getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
    return null
  }
  return <ClaudeAccountBadge accountId={binding.kind === 'account' ? binding.accountId : null} />
}

/** Changes when the project's own account does, so a badge asks again. */
function useProjectBindingKey(worktreeId: string | undefined): string | null {
  return useAppStoreKey('repos', (repos) => {
    const repoId = worktreeId && getRepoIdFromWorktreeId(worktreeId)
    const binding = repos.find((repo) => repo.id === repoId)?.claudeAccount
    return binding ? claudeAccountBadgeKey(binding) : null
  })
}

/** The account a Claude tab really runs on: a chat's, or that of a terminal's active pane. */
export function ClaudeTabAccountBadge({
  tabId,
  chatSessionId,
  worktreeId,
  ptyId,
  activity
}: {
  tabId: string
  chatSessionId: string | undefined
  worktreeId: string
  ptyId: string | null | undefined
  /** Claude reports its account with its activity, so a change of it asks again. */
  activity: string
}): React.JSX.Element | null {
  const { badges, activeAccountId } = useClaudeAccountBadges()
  const projectBinding = useProjectBindingKey(worktreeId)
  const shown = badges.size > 0
  const leafId = useAppStoreKey(
    'terminalLayoutsByTabId',
    (layouts) => layouts[tabId]?.activeLeafId ?? undefined
  )
  // A pane's Claude names its session and its account in the same report.
  const reportedSession = useAppStoreKey('agentStatusByPaneKey', (statuses) =>
    leafId ? statuses.get(`${tabId}:${leafId}`)?.providerSession?.id : undefined
  )
  const [binding, setBinding] = useState<ClaudeAccountBinding | null>(null)
  useEffect(() => {
    if (!shown) {
      return
    }
    let closed = false
    void window.api.claudeAccounts
      .sessionAccount?.({ tabId, leafId, chatSessionId, worktreeId })
      .then(
        (next) => !closed && setBinding(next),
        () => undefined
      )
    return () => {
      closed = true
    }
  }, [
    shown,
    tabId,
    chatSessionId,
    worktreeId,
    leafId,
    ptyId,
    activity,
    reportedSession,
    projectBinding,
    activeAccountId
  ])
  const accountKey = binding ? claudeAccountBadgeKey(binding) : undefined
  const entityId = chatSessionId ?? tabId
  useEffect(
    () => (accountKey ? publishClaudeTabAccount(entityId, accountKey) : undefined),
    [entityId, accountKey]
  )
  const badge = accountKey ? badges.get(accountKey) : undefined
  return badge ? <ClaudeAccountBadgeMark badge={badge} className="mr-1" /> : null
}

/** The account a chat's next message runs on, beside its model. */
export function ClaudeComposerAccountBadge({
  agent,
  isWorking
}: {
  agent: string | undefined
  isWorking: boolean
}): React.JSX.Element | null {
  const chat = useContext(ClaudeComposerChatContext)
  const { badges, activeAccountId } = useClaudeAccountBadges()
  const projectBinding = useProjectBindingKey(chat?.worktreeId)
  const [binding, setBinding] = useState<ClaudeAccountBinding | null>(null)
  const shown = agent === 'claude' && chat !== null && badges.size > 0
  useEffect(() => {
    if (!shown || !chat) {
      return
    }
    let closed = false
    void window.api.claudeAccounts
      .sessionAccount?.({
        tabId: '',
        chatSessionId: chat.sessionId,
        worktreeId: chat.worktreeId,
        next: true
      })
      .then(
        (account) => !closed && setBinding(account),
        () => undefined
      )
    return () => {
      closed = true
    }
  }, [shown, chat, activeAccountId, projectBinding, isWorking])
  const badge = shown && binding ? badges.get(claudeAccountBadgeKey(binding)) : undefined
  return badge ? <ClaudeAccountBadgeMark badge={badge} /> : null
}
