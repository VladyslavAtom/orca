import type { ClaudeAccountBinding } from '../../../shared/agent-accounts/claude/claude-account-binding'
import { getClaudeProfileRouter } from '../profiles/routing/claude-profile-installed-router'
import { boundClaudeHome } from '../profiles/routing/claude-profile-bound-routing'
import {
  concreteBinding,
  getClaudeGlobalSelection,
  getClaudeSessionAccountRecords,
  projectClaudeBinding,
  type ResolvedClaudeLaunch
} from './claude-launch-binding'
import { isLocalClaudeWorkspace } from './claude-pane-account'
import type {
  ClaudeSessionAccountRecord,
  ClaudeSessionAccountSource
} from './claude-session-account-records'

type ChatOwner = { binding: ClaudeAccountBinding; source: ClaudeSessionAccountSource }
type ChatRecordView = {
  sessionId: string
  location: { executionHostId: string; wslDistro: string | null; workspaceId: string }
}

/** Last global switch in this run: global chats recorded before it follow the new selection. */
let globalSwitchedAt = 0

export function noteClaudeGlobalSwitch(now = Date.now()): void {
  globalSwitchedAt = now
}

function followsGlobalSwitch(record: ClaudeSessionAccountRecord | undefined): boolean {
  return record?.source === 'global' && record.at < globalSwitchedAt
}

/** Owners of creates not yet accepted: the first launch reads them, only an accepted create keeps them. */
const pendingOrigins = new Map<string, { owner: ChatOwner; token: object }>()

/** A native chat's account: its record (pin, project or global, all kept on restore; a global one
 *  follows a later global switch), then the owner of the conversation it continues, then its
 *  project, then the global selection. */
export function resolveClaudeChatBinding(
  chatSessionId: string,
  workspaceId: string | undefined,
  providerSessionId?: string
): ResolvedClaudeLaunch {
  const records = getClaudeSessionAccountRecords()
  const chat = records?.chat(chatSessionId)
  if (followsGlobalSwitch(chat)) {
    return { binding: null, source: 'global', unrecordedResume: false }
  }
  const record =
    chat ??
    pendingOrigins.get(chatSessionId)?.owner ??
    (providerSessionId ? records?.conversation(providerSessionId) : undefined)
  if (record) {
    return { binding: record.binding, source: record.source, unrecordedResume: false }
  }
  const project = projectClaudeBinding(workspaceId)
  return project
    ? { binding: project, source: 'project', unrecordedResume: false }
    : { binding: null, source: 'global', unrecordedResume: false }
}

/** A spawn that started: the chat and its conversation keep this account; a global chat that
 *  followed a global switch moves to it. */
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
  if (resolved.binding === null && followsGlobalSwitch(records.chat(chatSessionId))) {
    records.moveChat(chatSessionId, binding)
    if (providerSessionId) {
      records.moveConversation(providerSessionId, binding)
    }
    return
  }
  records.recordChatOnce(chatSessionId, binding, resolved.source)
  if (providerSessionId) {
    records.recordConversationOnce(providerSessionId, binding, resolved.source)
  }
}

/** A new chat's owner: the launch pick, else the owner of the conversation it resumes or the chat
 *  it forks. Held until `settle`: only an accepted create records it, and never over an entry. */
export function stageClaudeChatOrigin(
  chatSessionId: string,
  origin: {
    pin: ClaudeAccountBinding | null
    resumeProviderSessionId?: string
    forkChatSessionId?: string
  }
): (accepted: boolean) => void {
  const records = getClaudeSessionAccountRecords()
  const inherited =
    (origin.resumeProviderSessionId
      ? records?.conversation(origin.resumeProviderSessionId)
      : undefined) ??
    (origin.forkChatSessionId ? records?.chat(origin.forkChatSessionId) : undefined)
  const owner = origin.pin ? { binding: origin.pin, source: 'pin' as const } : inherited
  if (!records || !owner) {
    if (origin.resumeProviderSessionId && records?.lostRecords) {
      console.warn(
        '[claude-accounts] Resumed conversation has no account record; records were unreadable'
      )
    }
    return () => {}
  }
  const token = {}
  if (!pendingOrigins.has(chatSessionId)) {
    pendingOrigins.set(chatSessionId, { owner, token })
  }
  return (accepted) => {
    if (pendingOrigins.get(chatSessionId)?.token !== token) {
      return
    }
    pendingOrigins.delete(chatSessionId)
    if (accepted) {
      records.recordChatOnce(chatSessionId, owner.binding, owner.source)
    }
  }
}

/** Host chats only: WSL and remote chats keep their host's own selection. */
export function claudeChatAccountBinding(
  record: ChatRecordView,
  providerSessionId?: string
): ResolvedClaudeLaunch | null {
  const { location } = record
  return location.executionHostId === 'local' && !location.wslDistro
    ? resolveClaudeChatBinding(record.sessionId, location.workspaceId, providerSessionId)
    : null
}

/** The folder this chat's next start runs in when it has its own account; null follows the global
 *  selection. Lifecycle checks compare a running agent with it, never with the global account. */
export function claudeChatOwnAccountHome(
  record: ChatRecordView,
  purpose: 'read' | 'identity'
): string | null {
  const router = getClaudeProfileRouter()
  const binding = router ? claudeChatAccountBinding(record)?.binding : null
  return router && binding ? boundClaudeHome(router, binding, purpose) : null
}

/** A local chat's account, for display: `next` is the one its next message starts on, which a global
 *  switch can change; otherwise the one it last launched on, or will first launch on. null: unknown. */
export function claudeChatAccount(
  chatSessionId: string,
  worktreeId: string,
  next: boolean
): ClaudeAccountBinding | null {
  const record = getClaudeSessionAccountRecords()?.chat(chatSessionId)
  if (record && !next) {
    return record.binding
  }
  // A chat in WSL never gets a record, and only Windows has those.
  if (!record && (process.platform === 'win32' || !isLocalClaudeWorkspace(worktreeId))) {
    return null
  }
  return concreteBinding(
    resolveClaudeChatBinding(chatSessionId, worktreeId),
    getClaudeGlobalSelection()
  )
}

/** A chat on a pin or its project neither follows nor triggers an automatic global switch. */
export function isClaudeChatBound(record: ChatRecordView): boolean {
  const source = claudeChatAccountBinding(record)?.source
  return source === 'pin' || source === 'project'
}
