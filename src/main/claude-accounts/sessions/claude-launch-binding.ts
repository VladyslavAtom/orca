import { join, sep } from 'node:path'
import type { Repo } from '../../../shared/repository/repo-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  normalizeClaudeAccountBinding,
  type ClaudeAccountBinding
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import {
  claudeConfigFolderKey,
  claudeTranscriptConfigDir
} from '../../../shared/agent-accounts/claude/claude-pane-account-folder'
import { getRepoIdFromWorktreeId } from '../../../shared/worktree/id'
import { makePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { getStoredRepoExecutionHostId } from '../../workspaces/execution-host/repo-execution-host'
import {
  ClaudeSessionAccountRecords,
  type ClaudeSessionAccountRecord,
  type ClaudeSessionAccountSource
} from './claude-session-account-records'

export type ClaudeLaunchScope = {
  worktreeId?: string
  paneKey?: string
  /** The session's own choice (launch UI); wins over the project. */
  pin?: ClaudeAccountBinding | null
  /** The Claude conversation this launch resumes. */
  resume?: { id?: string; transcriptPath?: string }
  /** A global account switch moves this pane: its global record must not hold it back. */
  globalMove?: boolean
}

export type ResolvedClaudeLaunch = {
  /** null: the global selection. */
  binding: ClaudeAccountBinding | null
  source: ClaudeSessionAccountSource
  /** A resume whose launch account was never recorded: the user is told which account runs it. */
  unrecordedResume: boolean
}

type Source = {
  getRepos: () => readonly Repo[]
  getSettings: () => Pick<GlobalSettings, 'claudeManagedAccounts'>
  records: ClaudeSessionAccountRecords
  dataRoot: string
}

let source: Source | null = null

/** Desktop and serve hosts install the project store and the records file once at startup. */
export function installClaudeLaunchBindingSource(
  store: Pick<Source, 'getRepos' | 'getSettings'>,
  dataRoot: string
): ClaudeSessionAccountRecords {
  const records = new ClaudeSessionAccountRecords(join(dataRoot, 'claude-session-accounts.json'))
  // Store's methods live on its prototype, so spreading it would drop them.
  source = {
    getRepos: () => store.getRepos(),
    getSettings: () => store.getSettings(),
    records,
    dataRoot
  }
  return records
}

export function getClaudeSessionAccountRecords(): ClaudeSessionAccountRecords | null {
  return source?.records ?? null
}

export function claudePaneKey(tabId: unknown, leafId: unknown): string | undefined {
  if (typeof tabId !== 'string' || typeof leafId !== 'string') {
    return undefined
  }
  try {
    return makePaneKey(tabId, leafId)
  } catch {
    return undefined
  }
}

/** The project binding of a worktree, folder workspace or task folder: its own repo's setting. */
export function projectClaudeBinding(worktreeId: string | undefined): ClaudeAccountBinding | null {
  if (!source || !worktreeId) {
    return null
  }
  const repoId = getRepoIdFromWorktreeId(worktreeId)
  const repo = source
    .getRepos()
    .find((entry) => entry.id === repoId && getStoredRepoExecutionHostId(entry) === 'local')
  return normalizeClaudeAccountBinding(repo?.claudeAccount)
}

/** Legacy sessions only: transcript folders are shared between accounts, so this is a hint. */
function transcriptBinding(transcriptPath: string | undefined): ClaudeAccountBinding | null {
  const configDir = claudeTranscriptConfigDir(transcriptPath)
  if (!configDir || !source) {
    return null
  }
  const key = claudeConfigFolderKey(configDir)
  const saved = source
    .getSettings()
    .claudeManagedAccounts.find((account) => claudeConfigFolderKey(account.managedAuthPath) === key)
  if (saved) {
    return { kind: 'account', accountId: saved.id }
  }
  // A managed folder whose account was removed: resuming it elsewhere would switch accounts.
  const profiles = claudeConfigFolderKey(join(source.dataRoot, 'claude-profiles')) + sep
  if (key.startsWith(profiles)) {
    const [accountId, home] = key.slice(profiles.length).split(sep)
    if (accountId && home === 'home') {
      return { kind: 'account', accountId }
    }
  }
  return null
}

function fromRecord(record: ClaudeSessionAccountRecord | undefined, globalMove: boolean) {
  return record && !(globalMove && record.source === 'global') ? record : undefined
}

/** Which account a Claude launch uses: its conversation's recorded account on resume, then the
 *  session pin, then the project, then the global selection. Never picks a substitute. */
export function resolveClaudeLaunchBinding(scope: ClaudeLaunchScope): ResolvedClaudeLaunch {
  const globalMove = scope.globalMove === true
  const resumeId = scope.resume?.id
  if (resumeId) {
    const record =
      fromRecord(source?.records.conversation(resumeId), globalMove) ??
      fromRecord(scope.paneKey ? source?.records.pane(scope.paneKey) : undefined, globalMove)
    if (record) {
      return { binding: record.binding, source: record.source, unrecordedResume: false }
    }
    const legacy = globalMove ? null : transcriptBinding(scope.resume?.transcriptPath)
    if (legacy) {
      return { binding: legacy, source: 'global', unrecordedResume: false }
    }
  }
  const unrecordedResume = Boolean(resumeId) && !globalMove
  if (scope.pin) {
    return { binding: scope.pin, source: 'pin', unrecordedResume }
  }
  const project = projectClaudeBinding(scope.worktreeId)
  if (project) {
    return { binding: project, source: 'project', unrecordedResume }
  }
  return { binding: null, source: 'global', unrecordedResume }
}

/** Remember what a launch ran on; `accountId` null is System default. */
export function recordClaudeLaunch(
  scope: ClaudeLaunchScope,
  resolved: ResolvedClaudeLaunch,
  accountId: string | null
): void {
  if (!source || !scope.paneKey) {
    return
  }
  const binding: ClaudeAccountBinding =
    resolved.binding ?? (accountId ? { kind: 'account', accountId } : { kind: 'system-default' })
  source.records.recordPane(scope.paneKey, binding, resolved.source, scope.resume?.id)
}

/** Panes the global switcher must leave on their account. */
/** Runtime pane keys (`worktreeId\0paneKey`) are accepted as well. */
export function isClaudePanePinned(paneKey: string | undefined, worktreeId?: string): boolean {
  if (projectClaudeBinding(worktreeId)) {
    return true
  }
  const record = paneKey ? source?.records.pane(statusPaneKey(paneKey)) : undefined
  return record !== undefined && record.source !== 'global'
}

/** A native chat's account: its recorded binding (bound chats only; chats on the global account
 *  follow switches, which release them), then its project, then the global selection. */
export function resolveClaudeChatBinding(
  chatSessionId: string,
  workspaceId: string | undefined
): ResolvedClaudeLaunch {
  const record = source?.records.chat(chatSessionId)
  if (record && record.source !== 'global') {
    return { binding: record.binding, source: record.source, unrecordedResume: false }
  }
  const project = projectClaudeBinding(workspaceId)
  return project
    ? { binding: project, source: 'project', unrecordedResume: false }
    : { binding: null, source: 'global', unrecordedResume: false }
}

export function recordClaudeChatLaunch(
  chatSessionId: string,
  resolved: ResolvedClaudeLaunch | null,
  recipe: { route: 'managed'; accountId: string } | { route: 'system' }
): void {
  if (!source || !resolved) {
    return
  }
  const accountId = recipe.route === 'managed' ? recipe.accountId : null
  const binding: ClaudeAccountBinding =
    resolved.binding ?? (accountId ? { kind: 'account', accountId } : { kind: 'system-default' })
  source.records.recordChat(chatSessionId, binding, resolved.source)
}

/** A launch-time pick for a new chat; recorded before create so its first spawn and every resume use it. */
export function recordClaudeChatPin(chatSessionId: string, pin: ClaudeAccountBinding): void {
  source?.records.recordChat(chatSessionId, pin, 'pin')
}

/** Host chats only: WSL and remote chats keep their host's own selection. */
export function claudeChatAccountBinding(record: {
  sessionId: string
  location: { executionHostId: string; wslDistro: string | null; workspaceId: string }
}): ResolvedClaudeLaunch | null {
  const { location } = record
  return location.executionHostId === 'local' && !location.wslDistro
    ? resolveClaudeChatBinding(record.sessionId, location.workspaceId)
    : null
}

function statusPaneKey(paneKey: string): string {
  return paneKey.slice(paneKey.indexOf('\0') + 1)
}

/** A global switch moves this session to `accountId` (null: System default): its record follows. */
export function recordClaudeGlobalMove(
  paneKey: string,
  sessionId: string,
  accountId: string | null
): void {
  source?.records.moveGlobal(
    statusPaneKey(paneKey),
    sessionId,
    accountId ? { kind: 'account', accountId } : { kind: 'system-default' }
  )
}
