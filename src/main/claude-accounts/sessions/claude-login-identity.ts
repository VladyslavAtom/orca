import { createHash } from 'node:crypto'

/** Email kept as a hash: the file only needs to recognise the login again. */
export type ClaudeLoginIdentity = { email: string; org: string | null }

export function claudeLoginIdentity(login: {
  email: string
  organizationUuid?: string | null
}): ClaudeLoginIdentity {
  const email = createHash('sha256').update(login.email.trim().toLowerCase()).digest('hex')
  return { email, org: login.organizationUuid ?? null }
}

export function parseClaudeLoginIdentities(value: unknown): Record<string, ClaudeLoginIdentity> {
  const table: Record<string, ClaudeLoginIdentity> = {}
  for (const [id, entry] of Object.entries(value && typeof value === 'object' ? value : {})) {
    const email: unknown = entry && typeof entry === 'object' ? Reflect.get(entry, 'email') : null
    const org: unknown = entry && typeof entry === 'object' ? Reflect.get(entry, 'org') : null
    if (typeof email === 'string') {
      table[id] = { email, org: typeof org === 'string' ? org : null }
    }
  }
  return table
}

export function sameClaudeLoginIdentity(
  left: ClaudeLoginIdentity,
  right: ClaudeLoginIdentity | undefined
): boolean {
  // One email can hold several organizations: an unknown one on either side proves nothing.
  return right?.email === left.email && left.org !== null && right.org === left.org
}
