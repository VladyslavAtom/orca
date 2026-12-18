import { useMemo, type ReactNode } from 'react'
import { ClaudeComposerChatContext } from './claude-composer-chat'

export function ClaudeComposerChatProvider({
  transport,
  children
}: {
  transport:
    | { sessionId: string; worktreeId?: string; runtimeEnvironmentId: string | null }
    | undefined
  children: ReactNode
}): React.JSX.Element {
  const sessionId = transport?.runtimeEnvironmentId === null ? transport.sessionId : undefined
  const worktreeId = transport?.worktreeId
  const chat = useMemo(
    () => (sessionId && worktreeId ? { sessionId, worktreeId } : null),
    [sessionId, worktreeId]
  )
  return (
    <ClaudeComposerChatContext.Provider value={chat}>{children}</ClaudeComposerChatContext.Provider>
  )
}
