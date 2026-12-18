import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Repo } from '../../../shared/repository/repo-types'
import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import {
  installClaudeLaunchBindingSource,
  recordClaudeChatPin,
  recordClaudeLaunch,
  resolveClaudeChatBinding,
  resolveClaudeLaunchBinding
} from './claude-launch-binding'
import { ClaudeSessionAccountRecords } from './claude-session-account-records'

const PANE = '11111111-1111-4111-8111-111111111111'
const PANE_KEY = `tab-1:${PANE}`

let dataRoot: string
let repos: Repo[]
let accounts: ClaudeManagedAccount[]

function account(id: string): ClaudeManagedAccount {
  return {
    id,
    email: `${id}@example.test`,
    managedAuthPath: join(dataRoot, 'claude-profiles', id, 'home'),
    authMethod: 'subscription-oauth',
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1
  }
}

beforeEach(() => {
  dataRoot = mkdtempSync(join(tmpdir(), 'orca-claude-binding-'))
  accounts = [account('acct-a'), account('acct-b')]
  const repo: Repo = {
    id: 'repo-1',
    path: '/work/repo-1',
    displayName: 'repo-1',
    badgeColor: 'gray',
    addedAt: 1,
    claudeAccount: { kind: 'account', accountId: 'acct-b' }
  }
  repos = [repo]
  installClaudeLaunchBindingSource(
    { getRepos: () => repos, getSettings: () => ({ claudeManagedAccounts: accounts }) },
    dataRoot
  )
})

afterEach(() => {
  rmSync(dataRoot, { recursive: true, force: true })
})

describe('resolveClaudeLaunchBinding', () => {
  it('resumes a conversation on its recorded account after the project and global change', () => {
    const scope = { worktreeId: 'repo-2::/work/repo-2', paneKey: PANE_KEY }
    const launched = resolveClaudeLaunchBinding(scope)
    expect(launched.binding).toBeNull()
    recordClaudeLaunch({ ...scope, resume: { id: 'conv-1' } }, launched, 'acct-a')

    // A fresh records reader stands in for an app relaunch.
    const reread = new ClaudeSessionAccountRecords(join(dataRoot, 'claude-session-accounts.json'))
    expect(reread.conversation('conv-1')?.binding).toEqual({ kind: 'account', accountId: 'acct-a' })

    repos[0] = { ...repos[0], id: 'repo-2' }
    const resumed = resolveClaudeLaunchBinding({
      worktreeId: 'repo-2::/work/repo-2',
      paneKey: 'tab-9:22222222-2222-4222-8222-222222222222',
      resume: { id: 'conv-1' }
    })
    expect(resumed).toEqual({
      binding: { kind: 'account', accountId: 'acct-a' },
      source: 'global',
      unrecordedResume: false
    })
  })

  it('orders session pin over project over global for new launches', () => {
    const worktreeId = 'repo-1::/work/repo-1-feature'
    expect(resolveClaudeLaunchBinding({ worktreeId }).binding).toEqual({
      kind: 'account',
      accountId: 'acct-b'
    })
    expect(
      resolveClaudeLaunchBinding({ worktreeId, pin: { kind: 'system-default' } }).binding
    ).toEqual({ kind: 'system-default' })
    expect(resolveClaudeLaunchBinding({ worktreeId: 'other::/x' }).binding).toBeNull()
  })

  it('keeps a legacy conversation in a removed account folder on that account, never another', () => {
    const resolved = resolveClaudeLaunchBinding({
      worktreeId: 'repo-1::/work/repo-1',
      resume: {
        id: 'conv-old',
        transcriptPath: join(
          dataRoot,
          'claude-profiles',
          'acct-gone',
          'home',
          'projects',
          'p',
          'x.jsonl'
        )
      }
    })
    expect(resolved.binding).toEqual({ kind: 'account', accountId: 'acct-gone' })
  })

  it('marks a resume with no record and no account folder as unrecorded', () => {
    const resolved = resolveClaudeLaunchBinding({
      worktreeId: 'repo-1::/work/repo-1',
      resume: { id: 'conv-unknown' }
    })
    expect(resolved).toEqual({
      binding: { kind: 'account', accountId: 'acct-b' },
      source: 'project',
      unrecordedResume: true
    })
  })

  it('lets a global switch move a global session but not a pinned one', () => {
    const scope = { paneKey: PANE_KEY, resume: { id: 'conv-2' } }
    recordClaudeLaunch(
      scope,
      { binding: null, source: 'global', unrecordedResume: false },
      'acct-a'
    )
    expect(resolveClaudeLaunchBinding({ ...scope, globalMove: true }).binding).toBeNull()

    recordClaudeLaunch(
      scope,
      { binding: { kind: 'system-default' }, source: 'pin', unrecordedResume: false },
      null
    )
    expect(resolveClaudeLaunchBinding({ ...scope, globalMove: true }).binding).toEqual({
      kind: 'system-default'
    })
  })
})

describe('resolveClaudeChatBinding', () => {
  it('keeps a launch-time chat pin over the project after a restart', () => {
    recordClaudeChatPin('chat-1', { kind: 'account', accountId: 'acct-a' })
    installClaudeLaunchBindingSource(
      { getRepos: () => repos, getSettings: () => ({ claudeManagedAccounts: accounts }) },
      dataRoot
    )
    expect(resolveClaudeChatBinding('chat-1', 'repo-1::/work/repo-1')).toEqual({
      binding: { kind: 'account', accountId: 'acct-a' },
      source: 'pin',
      unrecordedResume: false
    })
    expect(resolveClaudeChatBinding('chat-2', 'repo-1::/work/repo-1').binding).toEqual({
      kind: 'account',
      accountId: 'acct-b'
    })
  })
})
