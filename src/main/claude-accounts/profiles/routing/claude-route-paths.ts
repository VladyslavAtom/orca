import { join } from 'node:path'
import type { ClaudeAccountBinding } from '../../../../shared/agent-accounts/claude/claude-account-binding'
import { CLAUDE_ROUTE_SUFFIX } from '../../../../shared/agent-accounts/claude/claude-profile-routing'

export function claudeRoutesDir(dataRoot: string): string {
  return join(dataRoot, 'claude-profiles', 'routes')
}

/** `<conversation id> <account id|system-default> <label>` per line, for typed `claude --resume`. */
export function claudeConversationOwnersFile(dataRoot: string): string {
  return join(claudeRoutesDir(dataRoot), 'conversation-owners')
}

/** Only pinned and project-bound conversations: a route that follows the global account lets the
 *  user continue global conversations on the account they switched to. */
export function claudeBoundConversationOwnersFile(dataRoot: string): string {
  return join(claudeRoutesDir(dataRoot), 'conversation-owners-bound')
}

export function claudeRouteFile(dataRoot: string, name: string): string {
  return join(claudeRoutesDir(dataRoot), `${name}${CLAUDE_ROUTE_SUFFIX}`)
}

let projectBindingOf: (repoId: string) => ClaudeAccountBinding | null = () => null

/** Installed with the project store, so route refreshes see binding changes. */
export function installClaudeProjectBindingLookup(
  lookup: (repoId: string) => ClaudeAccountBinding | null
): void {
  projectBindingOf = lookup
}

export function claudeProjectBindingOf(repoId: string): ClaudeAccountBinding | null {
  return projectBindingOf(repoId)
}
