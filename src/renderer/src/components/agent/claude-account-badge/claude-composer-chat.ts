import { createContext } from 'react'

/** The local chat a composer writes to; null for remote chats, terminals and launch prompts. */
export const ClaudeComposerChatContext = createContext<{
  sessionId: string
  worktreeId: string
} | null>(null)
