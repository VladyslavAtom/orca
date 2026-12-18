import type { ClaudeAccountBinding } from '../../../shared/agent-accounts/claude/claude-account-binding'
import {
  concreteBinding,
  getClaudeSessionAccountRecords,
  projectClaudeBinding,
  type ResolvedClaudeLaunch
} from './claude-launch-binding'

/** A native chat's account: its record (pin, project or global, all kept on restore), then the
 *  owner of the conversation it continues, then its project, then the global selection. */
export function resolveClaudeChatBinding(
  chatSessionId: string,
  workspaceId: string | undefined,
  providerSessionId?: string
): ResolvedClaudeLaunch {
  const records = getClaudeSessionAccountRecords()
  const record =
    records?.chat(chatSessionId) ??
    (providerSessionId ? records?.conversation(providerSessionId) : undefined)
  if (record) {
    return { binding: record.binding, source: record.source, unrecordedResume: false }
  }
  const project = projectClaudeBinding(workspaceId)
  return project
    ? { binding: project, source: 'project', unrecordedResume: false }
    : { binding: null, source: 'global', unrecordedResume: false }
}

/** First launch of a chat: the chat and its provider conversation keep this account. */
export function recordClaudeChatLaunch(
  chatSessionId: string,
  resolved: ResolvedClaudeLaunch | null,
  recipe: { route: 'managed'; accountId: string } | { route: 'system' },
  providerSessionId?: string
): void {
  const records = getClaudeSessionAccountRecords()
  if (!records || !resolved) {
    return
  }
  const binding = concreteBinding(resolved, recipe.route === 'managed' ? recipe.accountId : null)
  records.recordChatOnce(chatSessionId, binding, resolved.source)
  if (providerSessionId) {
    records.recordConversationOnce(providerSessionId, binding, resolved.source)
  }
}

/** A new chat's owner, before create: the launch pick, else the owner of the conversation it
 *  resumes or the chat it forks. A replayed create never changes an existing entry. */
export function recordClaudeChatOrigin(
  chatSessionId: string,
  origin: {
    pin: ClaudeAccountBinding | null
    resumeProviderSessionId?: string
    forkChatSessionId?: string
  }
): void {
  const records = getClaudeSessionAccountRecords()
  if (!records) {
    return
  }
  const inherited =
    (origin.resumeProviderSessionId
      ? records.conversation(origin.resumeProviderSessionId)
      : undefined) ??
    (origin.forkChatSessionId ? records.chat(origin.forkChatSessionId) : undefined)
  const owner = origin.pin ? { binding: origin.pin, source: 'pin' as const } : inherited
  if (owner) {
    records.recordChatOnce(chatSessionId, owner.binding, owner.source)
  } else if (origin.resumeProviderSessionId && records.lostRecords) {
    console.warn(
      '[claude-accounts] Resumed conversation has no account record; records were unreadable'
    )
  }
}

/** Host chats only: WSL and remote chats keep their host's own selection. */
export function claudeChatAccountBinding(
  record: {
    sessionId: string
    location: { executionHostId: string; wslDistro: string | null; workspaceId: string }
  },
  providerSessionId?: string
): ResolvedClaudeLaunch | null {
  const { location } = record
  return location.executionHostId === 'local' && !location.wslDistro
    ? resolveClaudeChatBinding(record.sessionId, location.workspaceId, providerSessionId)
    : null
}
