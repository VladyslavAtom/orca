/** A Claude account a project or session is bound to; absent means it follows the global selection. */
export type ClaudeAccountBinding =
  | { kind: 'system-default' }
  | { kind: 'account'; accountId: string }

/** Pane env carrying a session's own account choice, so respawns of that pane keep it. */
export const CLAUDE_ACCOUNT_PIN_ENV = 'ORCA_CLAUDE_ACCOUNT_PIN'

/** Spawn-only marker: a global account switch restarts this pane on the newly selected account. */
export const CLAUDE_ACCOUNT_MOVE_ENV = 'ORCA_CLAUDE_ACCOUNT_MOVE'

/** One line the `claude` shell function prints before starting, then forgets. */
export const CLAUDE_ACCOUNT_NOTICE_ENV = 'ORCA_CLAUDE_ACCOUNT_NOTICE'

const SYSTEM_DEFAULT_PIN = 'system-default'
const ACCOUNT_ID_RE = /^[a-zA-Z0-9_-]{1,512}$/

export function normalizeClaudeAccountBinding(value: unknown): ClaudeAccountBinding | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const kind = 'kind' in value ? value.kind : undefined
  if (kind === 'system-default') {
    return { kind: 'system-default' }
  }
  const accountId = 'accountId' in value ? value.accountId : undefined
  return kind === 'account' && typeof accountId === 'string' && ACCOUNT_ID_RE.test(accountId)
    ? { kind: 'account', accountId }
    : null
}

export function claudeAccountBindingsEqual(
  a: ClaudeAccountBinding | null | undefined,
  b: ClaudeAccountBinding | null | undefined
): boolean {
  if (!a || !b) {
    return !a && !b
  }
  if (a.kind === 'account' || b.kind === 'account') {
    return a.kind === 'account' && b.kind === 'account' && a.accountId === b.accountId
  }
  return true
}

export function claudeAccountPinValue(binding: ClaudeAccountBinding): string {
  return binding.kind === 'account' ? binding.accountId : SYSTEM_DEFAULT_PIN
}

export function parseClaudeAccountPin(value: string | undefined): ClaudeAccountBinding | null {
  if (!value) {
    return null
  }
  if (value === SYSTEM_DEFAULT_PIN) {
    return { kind: 'system-default' }
  }
  return ACCOUNT_ID_RE.test(value) ? { kind: 'account', accountId: value } : null
}

/** A tab whose Claude account is shown: a terminal's active pane, or a chat by its Orca session id. */
export type ClaudeTabAccountQuery = {
  tabId: string
  leafId?: string
  worktreeId: string
  chatSessionId?: string
  /** The account a chat's next message starts on, not the one it last ran on. */
  next?: boolean
}
