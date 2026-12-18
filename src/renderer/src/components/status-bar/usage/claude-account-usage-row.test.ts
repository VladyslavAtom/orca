import { expect, it } from 'vitest'
import { createPendingProviderSnapshot } from '../composition/status-bar-provider-visibility'
import { claudeAccountUsageRow } from './claude-account-usage-row'

const badge = (text: string) => ({ text, color: 0, name: text })
const reading = (usedPercent: number) => ({
  ...createPendingProviderSnapshot('claude'),
  status: 'ok' as const,
  session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null }
})
const inactive = (accountId: string, usedPercent: number) => ({
  accountId,
  rateLimits: reading(usedPercent),
  updatedAt: 1,
  isFetching: false
})
const shown = (rows: ReturnType<typeof claudeAccountUsageRow>) =>
  rows.map(({ binding, limits }) => [
    binding.kind === 'account' ? binding.accountId : null,
    limits.session?.usedPercent ?? limits.status
  ])

it('gives every account its own reading, in an order a switch does not change', () => {
  const badges = new Map([
    ['a', badge('aa')],
    ['b', badge('bb')],
    ['system-default', badge('sd')]
  ])
  expect(
    shown(claudeAccountUsageRow(badges, 'a', reading(10), [inactive('claude-system-default', 30)]))
  ).toEqual([
    ['a', 10],
    ['b', 'unavailable'],
    [null, 30]
  ])
  expect(
    shown(claudeAccountUsageRow(badges, null, reading(30), [inactive('a', 10), inactive('b', 20)]))
  ).toEqual([
    ['a', 10],
    ['b', 20],
    [null, 30]
  ])
})

it('lists a login System default shares with a saved account once', () => {
  const shared = badge('aa')
  const badges = new Map([
    ['a', shared],
    ['b', badge('bb')],
    ['system-default', shared]
  ])
  expect(shown(claudeAccountUsageRow(badges, 'a', reading(10), []))).toEqual([
    ['a', 10],
    ['b', 'unavailable']
  ])
  expect(shown(claudeAccountUsageRow(badges, null, reading(10), []))).toEqual([
    ['b', 'unavailable'],
    [null, 10]
  ])
})
