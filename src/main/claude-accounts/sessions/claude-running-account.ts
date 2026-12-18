import { join, sep } from 'node:path'
import {
  claudeAccountBindingsEqual,
  type ClaudeAccountBinding
} from '../../../shared/agent-accounts/claude/claude-account-binding'
import {
  claudeConfigFolderKey,
  claudeTranscriptConfigDir
} from '../../../shared/agent-accounts/claude/claude-pane-account-folder'
import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import { getClaudeProfileRouter } from '../profiles/routing/claude-profile-installed-router'

/** The saved or removed account whose folder a transcript path names; null: another folder. */
export function claudeTranscriptAccount(
  transcriptPath: string | undefined,
  dataRoot: string,
  accounts: readonly ClaudeManagedAccount[]
): ClaudeAccountBinding | null {
  const configDir = claudeTranscriptConfigDir(transcriptPath)
  if (!configDir) {
    return null
  }
  const key = claudeConfigFolderKey(configDir)
  const saved = accounts.find((account) => claudeConfigFolderKey(account.managedAuthPath) === key)
  if (saved) {
    return { kind: 'account', accountId: saved.id }
  }
  // A managed folder whose account was removed: resuming it elsewhere would switch accounts.
  const profiles = claudeConfigFolderKey(join(dataRoot, 'claude-profiles')) + sep
  if (key.startsWith(profiles)) {
    const [accountId, home] = key.slice(profiles.length).split(sep)
    if (accountId && home === 'home') {
      return { kind: 'account', accountId }
    }
  }
  return null
}

function inSystemDefaultFolder(transcriptPath: string | undefined): boolean {
  const configDir = claudeTranscriptConfigDir(transcriptPath)
  const home = getClaudeProfileRouter()?.systemDefaultHome()
  return Boolean(
    configDir && home && claudeConfigFolderKey(configDir) === claudeConfigFolderKey(home)
  )
}

/** The account a running Claude uses, read from the transcript path its hooks report. `expected`
 *  names accounts that may run in the System default folder under their own id. null: no evidence,
 *  or a folder that is not ours (the user's own, or a WSL guest's). */
export function claudeRunningAccount(
  transcriptPath: string | undefined,
  dataRoot: string,
  accounts: readonly ClaudeManagedAccount[],
  expected: readonly (ClaudeAccountBinding | null)[] = []
): ClaudeAccountBinding | null {
  const account = claudeTranscriptAccount(transcriptPath, dataRoot, accounts)
  if (account || !inSystemDefaultFolder(transcriptPath)) {
    return account
  }
  const covered = expected.find(
    (binding) =>
      binding?.kind === 'system-default' ||
      (binding?.kind === 'account' &&
        getClaudeProfileRouter()?.coveredBySystemDefault(binding.accountId))
  )
  return covered ?? { kind: 'system-default' }
}

type Observation = {
  sessionId: string
  transcriptPath: string
  ptyId: string
  binding: ClaudeAccountBinding | null
}

/** What each pane's Claude last reported in this run. */
const observations = new Map<string, Observation>()

export function observeClaudePane(paneKey: string, next: Observation): void {
  const last = observations.get(paneKey)
  // The same report under a new PTY is the old process's: the new one has not reported yet.
  if (last?.sessionId !== next.sessionId || last.transcriptPath !== next.transcriptPath) {
    observations.set(paneKey, next)
  } else if (!claudeAccountBindingsEqual(last.binding, next.binding)) {
    last.binding = next.binding
  }
}

/** undefined: the PTY's Claude has not reported; null: it runs in a folder that is not ours. */
export function observedClaudePaneAccount(
  paneKey: string,
  ptyId: string
): ClaudeAccountBinding | null | undefined {
  const seen = observations.get(paneKey)
  return seen?.ptyId === ptyId ? seen.binding : undefined
}

export function clearClaudePaneObservations(): void {
  observations.clear()
}
