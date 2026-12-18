import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Repo } from '../../../shared/repository/repo-types'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectHostSetup } from '../../../shared/project/project-types'
import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import { CLAUDE_ACCOUNT_PIN_ENV } from '../../../shared/agent-accounts/claude/claude-account-binding'
import { publishSpawnAccount } from '../../ipc/pty/spawn/spawn-account'
import {
  getClaudeSessionAccountRecords,
  installClaudeLaunchBindingSource,
  recordClaudeLaunch,
  resolveClaudeLaunchBinding,
  stageClaudeGlobalMove
} from './claude-launch-binding'
import {
  isClaudeChatBound,
  noteClaudeGlobalSwitch,
  recordClaudeChatLaunch,
  resolveClaudeChatBinding,
  stageClaudeChatOrigin
} from './claude-chat-account-binding'
import { recordClaudeSpawn, resolveClaudeSpawnBinding } from './claude-spawn-binding'
import { ClaudeSessionAccountRecords } from './claude-session-account-records'
import { claudePaneAccount, linkClaudeConversations } from './claude-pane-account'
import { clearClaudePaneObservations } from './claude-running-account'
import { claudeLoginIdentity } from './claude-login-identity'
import {
  claudeBoundConversationOwnersFile,
  claudeConversationOwnersFile
} from '../profiles/routing/claude-route-paths'

const TAB = 'tab-1'
const LEAF = '11111111-1111-4111-8111-111111111111'
const PANE_KEY = `${TAB}:${LEAF}`
const A = { kind: 'account', accountId: 'acct-a' } as const
const B = { kind: 'account', accountId: 'acct-b' } as const
const PROJECT_B = 'repo-1::/work/repo-1'

let dataRoot: string
let repos: Repo[]
let folders: Pick<FolderWorkspace, 'id' | 'projectId' | 'connectionId'>[]
let setups: Pick<ProjectHostSetup, 'projectId' | 'repoId' | 'hostId' | 'memberId'>[]
let active: string | null

// Production Store keeps its methods on the prototype (B1).
class FakeStore {
  getRepos(): Repo[] {
    return repos
  }
  getFolderWorkspace(id: string) {
    return folders.find((folder) => folder.id === id)
  }
  getProjectHostSetups() {
    return setups
  }
  getSettings() {
    const accounts: ClaudeManagedAccount[] = ['acct-a', 'acct-b'].map((id) => ({
      id,
      email: `${id}@example.test`,
      managedAuthPath: join(dataRoot, 'claude-profiles', id, 'home'),
      authMethod: 'subscription-oauth',
      createdAt: 1,
      updatedAt: 1,
      lastAuthenticatedAt: 1
    }))
    return { claudeManagedAccounts: accounts, activeClaudeManagedAccountId: active }
  }
}

const recordsFile = () => join(dataRoot, 'claude-session-accounts.json')
const reread = () => new ClaudeSessionAccountRecords(recordsFile())

beforeEach(() => {
  dataRoot = mkdtempSync(join(tmpdir(), 'orca-claude-binding-'))
  active = 'acct-a'
  folders = []
  setups = []
  repos = [
    {
      id: 'repo-1',
      path: '/work/repo-1',
      displayName: 'repo-1',
      badgeColor: 'gray',
      addedAt: 1,
      claudeAccount: B
    }
  ]
  installClaudeLaunchBindingSource(new FakeStore(), dataRoot)
})

afterEach(() => {
  clearClaudePaneObservations()
  noteClaudeGlobalSwitch(0)
  rmSync(dataRoot, { recursive: true, force: true })
})

/** A hook report of a Claude that writes to the account's folder. */
const session = (sessionId: string, accountId: string) => ({
  paneKey: PANE_KEY,
  sessionId,
  agentType: 'claude',
  transcriptPath: join(
    dataRoot,
    'claude-profiles',
    accountId,
    'home',
    'projects',
    'p',
    `${sessionId}.jsonl`
  )
})

const nextMillisecond = () => new Promise((resolve) => setTimeout(resolve, 2))

const global = { binding: null, source: 'global', unrecordedResume: false } as const

describe('terminal launches', () => {
  it('reads a prototype-method store and orders pick over project over global', () => {
    expect(resolveClaudeLaunchBinding({ worktreeId: PROJECT_B }).binding).toEqual(B)
    expect(resolveClaudeLaunchBinding({ worktreeId: PROJECT_B, pin: A }).binding).toEqual(A)
    expect(resolveClaudeLaunchBinding({ worktreeId: 'other::/x' }).binding).toBeNull()
  })

  it("resolves a folder workspace through its project's anchor repo, else global", () => {
    folders = [{ id: 'f1', projectId: 'p1' }, { id: 'f2' }, { id: 'f3', projectId: 'p2' }]
    setups = [
      { projectId: 'p1', repoId: 'repo-1', hostId: 'local' },
      { projectId: 'p1', repoId: 'repo-2', hostId: 'local', memberId: 'm2' },
      { projectId: 'p2', repoId: 'repo-1', hostId: 'local', memberId: 'm1' },
      { projectId: 'p2', repoId: 'repo-2', hostId: 'local', memberId: 'm2' }
    ]
    repos.push({ ...repos[0], id: 'repo-2', path: '/work/repo-2', claudeAccount: A })
    expect(resolveClaudeLaunchBinding({ worktreeId: 'folder:f1' }).binding).toEqual(B)
    expect(resolveClaudeLaunchBinding({ worktreeId: 'folder:f2' }).binding).toBeNull()
    // No single anchor: never an arbitrary member's account.
    expect(resolveClaudeLaunchBinding({ worktreeId: 'folder:f3' }).binding).toBeNull()
  })

  it('records only a spawn that really started, never a reattach or a failed one', () => {
    const spawn = resolveClaudeSpawnBinding(
      {
        worktreeId: PROJECT_B,
        tabId: TAB,
        leafId: LEAF,
        env: { [CLAUDE_ACCOUNT_PIN_ENV]: 'acct-a' }
      },
      { runtime: 'host' }
    )
    expect(spawn.resolved.binding).toEqual(A)
    const state: Parameters<typeof publishSpawnAccount>[0] = {
      args: { cols: 80, rows: 24 },
      result: { id: 'pty-1', isReattach: true },
      stablePaneOwner: null,
      launchCommand: undefined,
      deps: { sendPtySpawnedToRenderer: () => {} },
      commitClaudeSpawn: (ptyId) => recordClaudeSpawn(spawn, null, { runtime: 'host' }, ptyId)
    }
    publishSpawnAccount(state, null, false, null)
    expect(reread().pane(PANE_KEY)).toBeUndefined()

    publishSpawnAccount(
      { ...state, result: { ...state.result, isReattach: false } },
      null,
      false,
      null
    )
    expect(reread().pane(PANE_KEY)).toMatchObject({ binding: A, source: 'pin', ptyId: 'pty-1' })
  })

  it('keeps a pane pin for every later spawn, with or without a resume id', () => {
    recordClaudeLaunch(
      { paneKey: PANE_KEY, pin: A },
      { ...global, binding: A, source: 'pin' },
      null,
      'pty-1'
    )
    expect(resolveClaudeLaunchBinding({ worktreeId: PROJECT_B, paneKey: PANE_KEY })).toMatchObject({
      binding: A,
      source: 'pin'
    })
    expect(
      resolveClaudeLaunchBinding({
        worktreeId: PROJECT_B,
        paneKey: PANE_KEY,
        resume: { id: 'conv-x' }
      })
    ).toEqual({ binding: A, source: 'pin', unrecordedResume: true })
  })

  it('never lets a pane observation overwrite a conversation owner', () => {
    recordClaudeLaunch({ paneKey: PANE_KEY, resume: { id: 'conv-1' } }, global, 'acct-a', 'pty-1')
    recordClaudeLaunch(
      { worktreeId: PROJECT_B, paneKey: PANE_KEY },
      { ...global, binding: B, source: 'project' },
      null,
      'pty-2'
    )
    const ptyOf = () => 'pty-2'
    linkClaudeConversations(
      [
        session('conv-1', 'acct-b'),
        session('conv-2', 'acct-b'),
        { ...session('codex-1', 'acct-b'), agentType: 'codex' }
      ],
      ptyOf
    )
    linkClaudeConversations([session('conv-3', 'acct-b')], () => 'pty-old')
    const records = reread()
    expect(records.conversation('conv-1')?.binding).toEqual(A)
    expect(records.conversation('conv-2')?.binding).toEqual(B)
    expect(records.conversation('codex-1')).toBeUndefined()
    expect(records.conversation('conv-3')).toBeUndefined()
  })

  it('gives a conversation the account whose folder its Claude writes to', () => {
    const scope = { worktreeId: PROJECT_B, paneKey: PANE_KEY }
    const bind = (claudeAccount: Repo['claudeAccount']) => {
      repos = repos.map((repo) => ({ ...repo, claudeAccount }))
    }
    recordClaudeLaunch(scope, resolveClaudeLaunchBinding(scope), 'acct-b', 'pty-1')
    expect(claudePaneAccount(PANE_KEY, PROJECT_B, () => 'pty-1')).toEqual(B)
    bind(A)
    // Nothing reported yet: the old account and the project's are both guesses.
    expect(claudePaneAccount(PANE_KEY, PROJECT_B, () => 'pty-1')).toBeNull()
    linkClaudeConversations([session('typed', 'acct-a')], () => 'pty-1')
    bind(B)
    linkClaudeConversations([session('typed', 'acct-a')], () => 'pty-1')
    expect(reread().conversation('typed')).toMatchObject({ binding: A, source: 'project' })
    expect(claudePaneAccount(PANE_KEY, PROJECT_B, () => 'pty-1')).toEqual(A)
    // App restart: no report yet, and the pane is not attached again.
    clearClaudePaneObservations()
    installClaudeLaunchBindingSource(new FakeStore(), dataRoot)
    expect(claudePaneAccount(PANE_KEY, PROJECT_B, () => undefined)).toEqual(A)
    expect(claudePaneAccount(PANE_KEY, PROJECT_B, () => 'pty-1')).toEqual(A)
    linkClaudeConversations([session('typed', 'acct-a')], () => 'pty-1')
    // The old process's report says nothing about the pane's next PTY.
    linkClaudeConversations([session('typed', 'acct-a')], () => 'pty-2')
    expect(claudePaneAccount(PANE_KEY, PROJECT_B, () => 'pty-2')).toBeNull()
  })

  it("shows a resumed conversation's account in a project on another one, never a remote folder's", () => {
    getClaudeSessionAccountRecords()?.recordConversationOnce('conv-a', A, 'project')
    const scope = { worktreeId: PROJECT_B, paneKey: PANE_KEY, resume: { id: 'conv-a' } }
    recordClaudeLaunch(scope, resolveClaudeLaunchBinding(scope), 'acct-a', 'pty-1')
    expect(claudePaneAccount(PANE_KEY, PROJECT_B, () => 'pty-1')).toEqual(A)
    folders = [{ id: 'ssh', connectionId: 'host-1' }, { id: 'local' }]
    expect(claudePaneAccount(PANE_KEY, 'folder:ssh', () => 'pty-1')).toBeNull()
    expect(claudePaneAccount(PANE_KEY, 'folder:local', () => 'pty-1')).toEqual(A)
  })

  it('lists global conversations only for routes bound to an account', () => {
    const records = getClaudeSessionAccountRecords()
    records?.recordConversationOnce('conv-global', A, 'global')
    records?.recordConversationOnce('conv-project', B, 'project')
    const owners = (file: string) => readFileSync(file, 'utf8')
    expect(owners(claudeConversationOwnersFile(dataRoot))).toContain('conv-global acct-a ')
    expect(owners(claudeBoundConversationOwnersFile(dataRoot))).toBe(
      'conv-project acct-b acct-b@example.test\n'
    )
    records?.forgetAccount('acct-a', claudeLoginIdentity({ email: 'a@example.test' }))
    expect(owners(claudeBoundConversationOwnersFile(dataRoot))).toContain('conv-global acct-a ')
  })

  it('takes over records of a removed account only for a fully known login', () => {
    const records = getClaudeSessionAccountRecords()
    const login = (organizationUuid: string | null) =>
      claudeLoginIdentity({ email: 'x@example.test', organizationUuid })
    records?.recordConversationOnce('conv-a', A, 'project')
    records?.forgetAccount('acct-a', login('org-1'))
    records?.remapAccount(login(null), 'acct-new')
    expect(records?.conversation('conv-a')?.binding).toEqual(A)
    records?.remapAccount(login('org-1'), 'acct-new')
    expect(records?.conversation('conv-a')?.binding).toEqual({
      kind: 'account',
      accountId: 'acct-new'
    })
  })

  it('rewrites the owner only when the move restart spawned', () => {
    recordClaudeLaunch({ paneKey: PANE_KEY, resume: { id: 'conv-1' } }, global, 'acct-a', 'pty-1')
    const args = {
      tabId: TAB,
      leafId: LEAF,
      resumeProviderSession: { key: 'session_id' as const, id: 'conv-1' }
    }
    // Busy or declined: staged, then released with no spawn.
    stageClaudeGlobalMove('conv-1')()
    expect(
      resolveClaudeLaunchBinding({ paneKey: PANE_KEY, resume: { id: 'conv-1' } }).binding
    ).toEqual(A)

    const release = stageClaudeGlobalMove('conv-1')
    const spawn = resolveClaudeSpawnBinding(args, { runtime: 'host' })
    release()
    expect(spawn.resolved.binding).toBeNull()
    expect(reread().conversation('conv-1')?.binding).toEqual(A)
    recordClaudeLaunch(spawn.scope, spawn.resolved, 'acct-b', 'pty-2')
    expect(reread().conversation('conv-1')?.binding).toEqual(B)
  })
})

describe('chats', () => {
  it('keeps a chat on its recorded global account and shares its conversation with terminals', () => {
    recordClaudeChatLaunch(
      'chat-1',
      { ...global },
      { route: 'managed', accountId: 'acct-a' },
      'prov-1'
    )
    expect(resolveClaudeChatBinding('chat-1', PROJECT_B)).toMatchObject({
      binding: A,
      source: 'global'
    })
    expect(
      resolveClaudeLaunchBinding({ worktreeId: PROJECT_B, resume: { id: 'prov-1' } }).binding
    ).toEqual(A)
  })

  it('copies the resumed or forked owner at create; a replay changes nothing', () => {
    recordClaudeLaunch({ paneKey: PANE_KEY, resume: { id: 'conv-t' } }, global, 'acct-a', 'pty-1')
    stageClaudeChatOrigin('chat-2', { pin: null, resumeProviderSessionId: 'conv-t' })(true)
    stageClaudeChatOrigin('chat-2', { pin: B })(true)
    stageClaudeChatOrigin('chat-3', { pin: null, forkChatSessionId: 'chat-2' })(true)
    expect(resolveClaudeChatBinding('chat-2', PROJECT_B).binding).toEqual(A)
    expect(resolveClaudeChatBinding('chat-3', PROJECT_B).binding).toEqual(A)
  })

  it('lets the first launch of a pending create use its pick, and a refused create keep none', () => {
    const settle = stageClaudeChatOrigin('chat-4', { pin: A })
    expect(resolveClaudeChatBinding('chat-4', PROJECT_B)).toMatchObject({
      binding: A,
      source: 'pin'
    })
    settle(false)
    expect(resolveClaudeChatBinding('chat-4', PROJECT_B).binding).toEqual(B)
    expect(reread().chat('chat-4')).toBeUndefined()
  })

  it('keeps a bound chat on its account across a global switch; a global chat moves only by its launch', async () => {
    const chat = (sessionId: string) => ({
      sessionId,
      location: { executionHostId: 'local', wslDistro: null, workspaceId: PROJECT_B }
    })
    stageClaudeChatOrigin('pinned', { pin: A })(true)
    recordClaudeChatLaunch(
      'on-global',
      { ...global },
      { route: 'managed', accountId: 'acct-a' },
      'p-g'
    )
    await nextMillisecond()
    noteClaudeGlobalSwitch()
    active = 'acct-b'
    expect(resolveClaudeChatBinding('pinned', PROJECT_B).binding).toEqual(A)
    expect(isClaudeChatBound(chat('pinned'))).toBe(true)
    expect(isClaudeChatBound(chat('on-global'))).toBe(false)
    const next = resolveClaudeChatBinding('on-global', PROJECT_B)
    expect(next).toEqual(global)
    // No launch yet (busy, declined or failed): the record still names the old account.
    expect(reread().chat('on-global')?.binding).toEqual(A)
    await nextMillisecond()
    recordClaudeChatLaunch('on-global', next, { route: 'managed', accountId: 'acct-b' }, 'p-g')
    expect(reread().chat('on-global')?.binding).toEqual(B)
    expect(reread().conversation('p-g')?.binding).toEqual(B)
    expect(resolveClaudeChatBinding('on-global', PROJECT_B).binding).toEqual(B)
  })
})

describe('records file', () => {
  it('keeps a corrupt file aside, never overwrites it, and remembers the loss', () => {
    writeFileSync(recordsFile(), '{"conversations": {"conv-1": ')
    const records = reread()
    expect(records.conversation('conv-1')).toBeUndefined()
    expect(records.lostRecords).toBe(true)
    const aside = readdirSync(dataRoot).filter((name) => name.includes('.corrupt-'))
    expect(aside).toHaveLength(1)
    expect(readFileSync(join(dataRoot, aside[0]), 'utf8')).toBe('{"conversations": {"conv-1": ')
    records.recordConversationOnce('conv-2', A, 'global')
    expect(reread().lostRecords).toBe(true)
    expect(reread().conversation('conv-2')?.binding).toEqual(A)
  })

  it('loads a version 1 file written before pane PTY ids', () => {
    const old = { binding: A, source: 'pin', at: 5 }
    writeFileSync(
      recordsFile(),
      JSON.stringify({ version: 1, panes: { [PANE_KEY]: old }, conversations: {} })
    )
    expect(reread().pane(PANE_KEY)).toEqual(old)
  })
})
