import type { ClaudeAccountBinding } from './claude-account-binding'
import type { ClaudeRateLimitAccountsState } from '../managed-account-types'

/** One account's mark, the same wherever the app names it: short text, color slot, full name. */
export type ClaudeAccountBadgeSpec = { text: string; color: number; name: string }

export const CLAUDE_ACCOUNT_BADGE_COLORS = 6

const SYSTEM_DEFAULT = 'system-default'

type BadgeAccounts = Pick<
  ClaudeRateLimitAccountsState,
  'accounts' | 'systemDefaultEmail' | 'systemDefaultOrganizationUuid'
>

/** A name of up to three characters is shown as it is, so renaming an account sets its badge. */
function shortText(name: string): string {
  const base = name.includes('@') ? name.slice(0, name.indexOf('@')) : name.trim()
  if ([...base].length <= 3) {
    return base
  }
  const words = base.split(/[\s._-]+/).filter(Boolean)
  const letters =
    words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...base].slice(0, 2)
  return letters.join('').toLowerCase()
}

/** Badges by account id (System default under its own key). Empty with no saved account: a single
 *  login needs no mark. Accounts keep their color while older ones stay saved. */
export function claudeAccountBadges(state: BadgeAccounts): Map<string, ClaudeAccountBadgeSpec> {
  const badges = new Map<string, ClaudeAccountBadgeSpec>()
  const accounts = state.accounts
    .filter((account) => account.managedAuthRuntime !== 'wsl')
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
  if (accounts.length === 0) {
    return badges
  }
  const used = new Set<string>()
  const add = (id: string, short: string, name: string, color: number): void => {
    let text = short
    for (let n = 2; used.has(text); n += 1) {
      text = `${short}${n}`
    }
    used.add(text)
    badges.set(id, { text, color: color % CLAUDE_ACCOUNT_BADGE_COLORS, name })
  }
  accounts.forEach((account, index) => {
    const name = account.displayName || account.email
    add(account.id, shortText(name), name, index)
  })
  // System default signed in to a saved account is that account.
  const same = accounts.find(
    (account) =>
      account.email === state.systemDefaultEmail &&
      (account.organizationUuid ?? undefined) === state.systemDefaultOrganizationUuid
  )
  const shared = same && badges.get(same.id)
  if (shared) {
    badges.set(SYSTEM_DEFAULT, shared)
  } else {
    const email = state.systemDefaultEmail
    const name = email ? `System default (${email})` : 'System default'
    add(SYSTEM_DEFAULT, email ? shortText(email) : 'sd', name, accounts.length)
  }
  return badges
}

export function claudeAccountBadgeKey(binding: ClaudeAccountBinding | null): string {
  return binding?.kind === 'account' ? binding.accountId : SYSTEM_DEFAULT
}
