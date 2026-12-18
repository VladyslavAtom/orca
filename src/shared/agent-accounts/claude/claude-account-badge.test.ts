import { describe, expect, it } from 'vitest'
import { claudeAccountBadges } from './claude-account-badge'

const account = (id: string, email: string, createdAt: number, displayName?: string) => ({
  id,
  email,
  createdAt,
  updatedAt: createdAt,
  lastAuthenticatedAt: createdAt,
  authMethod: 'subscription-oauth' as const,
  ...(displayName ? { displayName } : {})
})
const texts = (state: Parameters<typeof claudeAccountBadges>[0]) =>
  Object.fromEntries([...claudeAccountBadges(state)].map(([id, badge]) => [id, badge.text]))

describe('claudeAccountBadges', () => {
  it('shows short names as they are and abbreviates the rest without repeats', () => {
    expect(
      texts({
        accounts: [
          account('a', 'x@example.test', 1, 'ac'),
          account('b', 'acme@example.test', 2),
          account('c', 'jane.doe@example.test', 3)
        ],
        systemDefaultEmail: 'home@example.test'
      })
    ).toEqual({ a: 'ac', b: 'ac2', c: 'jd', 'system-default': 'ho' })
  })

  it('gives System default the badge of the saved account it is signed in to', () => {
    const badges = claudeAccountBadges({
      accounts: [account('a', 'x@example.test', 1, 'up')],
      systemDefaultEmail: 'x@example.test'
    })
    expect(badges.get('system-default')).toBe(badges.get('a'))
  })

  it('marks nothing when System default is the only login', () => {
    expect(texts({ accounts: [], systemDefaultEmail: 'x@example.test' })).toEqual({})
  })
})
