import { join, sep } from 'node:path'
import type { Repo } from '../../../shared/repository/repo-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  claudeAccountBindingsEqual,
  normalizeClaudeAccountBinding,
  type ClaudeAccountBinding
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import {
  claudeConfigFolderKey,
  claudeTranscriptConfigDir
} from '../../../shared/agent-accounts/claude/claude-pane-account-folder'
import {
  claudeAccountWorkspaceOwner,
  type ClaudeWorkspaceCatalog
} from '../../../shared/agent-accounts/claude/claude-account-workspace-repo'
import { makePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { getPtyIdForPaneKey } from '../../ipc/pty/pane/key-state'
import { getStoredRepoExecutionHostId } from '../../workspaces/execution-host/repo-execution-host'
import { installClaudeProjectBindingLookup } from '../profiles/routing/claude-route-paths'
import { claudeAccountLabel, writeClaudeConversationOwners } from './claude-conversation-owners'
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
  getFolderWorkspace: ClaudeWorkspaceCatalog<Repo>['folderWorkspace']
  getProjectHostSetups: () => ClaudeWorkspaceCatalog<Repo>['projectHostSetups']
  getSettings: () => Pick<
    GlobalSettings,
    'claudeManagedAccounts' | 'activeClaudeManagedAccountId' | 'managedAccountDisplayNames'
  >
  records: ClaudeSessionAccountRecords
  dataRoot: string
}

let source: Source | null = null

/** Desktop and serve hosts install the project store and the records file once at startup. */
export function installClaudeLaunchBindingSource(
  store: Pick<Source, 'getRepos' | 'getSettings' | 'getFolderWorkspace' | 'getProjectHostSetups'>,
  dataRoot: string
): ClaudeSessionAccountRecords {
  const records = new ClaudeSessionAccountRecords(
    join(dataRoot, 'claude-session-accounts.json'),
    Date.now,
    (conversations) => writeClaudeConversationOwners(dataRoot, conversations, store.getSettings())
  )
  // Store's methods live on its prototype, so spreading it would drop them.
  source = {
    getRepos: () => store.getRepos(),
    getFolderWorkspace: (id) => store.getFolderWorkspace(id),
    getProjectHostSetups: () => store.getProjectHostSetups(),
    getSettings: () => store.getSettings(),
    records,
    dataRoot
  }
  installClaudeProjectBindingLookup((repoId) => projectClaudeBinding(repoId))
  records.publishOwners()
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

function workspaceOwner(worktreeId: string | undefined): Repo | 'ambiguous' | undefined {
  const current = source
  if (!current) {
    return undefined
  }
  return claudeAccountWorkspaceOwner(worktreeId, {
    repos: current.getRepos(),
    folderWorkspace: (id) => current.getFolderWorkspace(id),
    projectHostSetups: current.getProjectHostSetups(),
    isLocal: (repo) => getStoredRepoExecutionHostId(repo) === 'local'
  })
}

function localProjectRepo(worktreeId: string | undefined): Repo | undefined {
  const owner = workspaceOwner(worktreeId)
  return owner === 'ambiguous' ? undefined : owner
}

/** Background work for a workspace: its project's binding (null: global); 'ambiguous' when a
 *  project folder has no single anchor repo; undefined when the id names no local project. */
export function claudeWorkspaceProjectBinding(
  workspaceId: string | undefined
): ClaudeAccountBinding | null | 'ambiguous' | undefined {
  const owner = workspaceOwner(workspaceId)
  return owner === 'ambiguous' || owner === undefined
    ? owner
    : normalizeClaudeAccountBinding(owner.claudeAccount)
}

/** The project binding of a worktree, folder workspace or task folder (anchor repo's setting). */
export function projectClaudeBinding(worktreeId: string | undefined): ClaudeAccountBinding | null {
  return normalizeClaudeAccountBinding(localProjectRepo(worktreeId)?.claudeAccount)
}

/** A local project whose id can name its route file. */
export function claudeRouteProjectId(worktreeId: string | undefined): string | null {
  const id = localProjectRepo(worktreeId)?.id
  return id && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null
}

/** Label of the account a launch runs on (null binding: the global selection). */
export function claudeLaunchAccountLabel(binding: ClaudeAccountBinding | null): string {
  const settings = source?.getSettings()
  const accountId =
    binding?.kind === 'account'
      ? binding.accountId
      : binding
        ? null
        : (settings?.activeClaudeManagedAccountId ?? null)
  return claudeAccountLabel(settings, accountId)
}

/** Notices only matter when there is a choice: a bound project or several accounts. */
export function claudeAccountNoticeWanted(worktreeId: string | undefined): boolean {
  return (
    projectClaudeBinding(worktreeId) !== null ||
    (source?.getSettings().claudeManagedAccounts.length ?? 0) > 1
  )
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

/** Conversations a global switch is restarting right now: their resume takes the new selection. */
const stagedMoves = new Set<string>()

/** Held while a mover restarts the conversation; the spawn that succeeds rewrites its owner. */
export function stageClaudeGlobalMove(sessionId: string): () => void {
  stagedMoves.add(sessionId)
  return () => {
    stagedMoves.delete(sessionId)
  }
}

export function isClaudeGlobalMoveStaged(sessionId: string | undefined): boolean {
  return sessionId !== undefined && stagedMoves.has(sessionId)
}

/** Which account a Claude launch uses: its conversation's recorded account on resume, then the
 *  session pick, then the pane's pin, then the project, then the global selection. Never picks a
 *  substitute. */
export function resolveClaudeLaunchBinding(scope: ClaudeLaunchScope): ResolvedClaudeLaunch {
  const globalMove = scope.globalMove === true
  const resumeId = scope.resume?.id
  if (resumeId) {
    const record = fromRecord(source?.records.conversation(resumeId), globalMove)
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
  const pane = scope.paneKey ? source?.records.pane(scope.paneKey) : undefined
  if (pane?.source === 'pin') {
    return { binding: pane.binding, source: 'pin', unrecordedResume }
  }
  const project = projectClaudeBinding(scope.worktreeId)
  if (project) {
    return { binding: project, source: 'project', unrecordedResume }
  }
  return { binding: null, source: 'global', unrecordedResume }
}

export function concreteBinding(
  resolved: ResolvedClaudeLaunch,
  accountId: string | null
): ClaudeAccountBinding {
  return (
    resolved.binding ?? (accountId ? { kind: 'account', accountId } : { kind: 'system-default' })
  )
}

/** A spawn that really started (not a reattach) in `ptyId`: remember what it runs on.
 *  `accountId` null is System default. */
export function recordClaudeLaunch(
  scope: ClaudeLaunchScope,
  resolved: ResolvedClaudeLaunch,
  accountId: string | null,
  ptyId: string
): void {
  if (!source || !scope.paneKey) {
    return
  }
  const binding = concreteBinding(resolved, accountId)
  const resumeId = scope.resume?.id
  if (resumeId && scope.globalMove && resolved.source === 'global') {
    source.records.moveConversation(resumeId, binding)
  }
  source.records.recordPane(
    scope.paneKey,
    {
      binding,
      source: resolved.source,
      ptyId,
      ...(scope.worktreeId ? { worktreeId: scope.worktreeId } : {}),
      ...(resolved.source === 'global' ? { selection: getClaudeGlobalSelection() } : {})
    },
    resumeId
  )
}

export function getClaudeGlobalSelection(): string | null {
  return source?.getSettings().activeClaudeManagedAccountId ?? null
}

function paneRouteUnchanged(pane: ClaudeSessionAccountRecord): boolean {
  if (pane.source === 'pin') {
    return true
  }
  const project = projectClaudeBinding(pane.worktreeId)
  return pane.source === 'project'
    ? claudeAccountBindingsEqual(pane.binding, project)
    : project === null && pane.selection === getClaudeGlobalSelection()
}

/** Hook links: conversations seen in a pane get its launch account, never a new one. */
export function linkClaudeConversations(
  links: readonly { paneKey: string; sessionId: string; agentType?: string }[],
  ptyIdForPane: (paneKey: string) => string | undefined = getPtyIdForPaneKey
): void {
  source?.records.linkConversations(
    links
      .filter((link) => link.agentType === undefined || link.agentType === 'claude')
      .map((link) => ({ ...link, ptyId: ptyIdForPane(link.paneKey) })),
    paneRouteUnchanged
  )
}

/** The account a local terminal tab's Claude runs on, for display; null: not a local workspace. */
export function claudeTabAccount(tabId: string, worktreeId: string): ClaudeAccountBinding | null {
  const local = worktreeId.startsWith('folder:') || localProjectRepo(worktreeId) !== undefined
  if (!source || !local) {
    return null
  }
  const pane = source.records.latestPaneOfTab(tabId)
  if (pane && paneRouteUnchanged(pane)) {
    return pane.binding
  }
  // A typed `claude`: the route its shell reads now.
  const accountId = getClaudeGlobalSelection()
  return (
    projectClaudeBinding(worktreeId) ??
    (accountId ? { kind: 'account', accountId } : { kind: 'system-default' })
  )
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

function statusPaneKey(paneKey: string): string {
  return paneKey.slice(paneKey.indexOf('\0') + 1)
}

/** Whether a resume without a record may have lost it to an unreadable records file. */
export function claudeSessionRecordsLost(): boolean {
  return source?.records.lostRecords === true
}
