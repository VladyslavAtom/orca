import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import {
  claudeRouteTerminalEnv,
  refreshClaudeRoutes,
  type ClaudeBoundRoutingDeps
} from './claude-profile-bound-routing'

vi.mock('./claude-profile-launch-errors', () => ({
  claudeAccountBindingGone: () => new Error('Account removed.'),
  claudeProfileMissing: () => new Error('Folder missing.')
}))

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

function fakeDeps(accounts: Set<string>, envResolved = true): ClaudeBoundRoutingDeps {
  const dataRoot = mkdtempSync(join(tmpdir(), 'orca-claude-routes-'))
  roots.push(dataRoot)
  const account = (id: string): ClaudeManagedAccount => ({
    id,
    email: `${id}@example.test`,
    managedAuthPath: join(dataRoot, id),
    authMethod: 'subscription-oauth',
    createdAt: 0,
    updatedAt: 0,
    lastAuthenticatedAt: 0
  })
  return {
    args: { dataRoot },
    env: {},
    envReady: Promise.resolve(),
    envResolved,
    savedAccount: (id) => (accounts.has(id) ? account(id) : undefined),
    coveredBySystemDefault: () => false,
    describe: (accountId) => ({
      version: 1,
      accountId,
      target: { executionHostId: 'local', runtime: 'host' },
      home: join(dataRoot, accountId, 'home')
    }),
    setUp: () => Promise.reject(new Error('not used')),
    setUpInBackground: () => {},
    systemDefaultHome: () => join(dataRoot, 'system'),
    selectedProfile: () => null,
    routedHome: () => null
  }
}

function routeOf(env: Record<string, string>): string {
  return readFileSync(env.ORCA_CLAUDE_PROFILE_POINTER, 'utf8')
}

describe('Claude route files', () => {
  it('names the account and its folder, then refuses once the account is removed', () => {
    const accounts = new Set(['acc-1'])
    const deps = fakeDeps(accounts)
    mkdirSync(join(deps.args.dataRoot, 'acc-1', 'home'), { recursive: true })
    const env = claudeRouteTerminalEnv(deps, {
      kind: 'binding',
      binding: { kind: 'account', accountId: 'acc-1' }
    })
    expect(routeOf(env).split('\n').slice(0, 2)).toEqual([
      'acc-1',
      join(deps.args.dataRoot, 'acc-1', 'home')
    ])
    accounts.delete('acc-1')
    refreshClaudeRoutes(deps)
    expect(routeOf(env)).toBe('Orca: Account removed.\n\n\n')
  })

  it('refuses a missing account folder instead of naming it', () => {
    const deps = fakeDeps(new Set(['acc-1']))
    const env = claudeRouteTerminalEnv(deps, {
      kind: 'binding',
      binding: { kind: 'account', accountId: 'acc-1' }
    })
    expect(routeOf(env)).toBe('Orca: Folder missing.\n\n\n')
  })

  it('refuses until the login shell env resolves rather than guessing System default', () => {
    const deps = fakeDeps(new Set(), false)
    const env = claudeRouteTerminalEnv(deps, {
      kind: 'binding',
      binding: { kind: 'system-default' }
    })
    expect(routeOf(env)).toMatch(/^Orca: /)
  })
})
