import { describe, expect, it } from 'vitest'
import { hasPendingInMonth, summarizeMonth } from './summary'
import type { Chore, Log, Member, Payout } from './types'

const makeMember = (id: string, name: string, sortOrder: number): Member => ({
  id,
  household_id: 'h',
  user_id: null,
  role: 'child',
  name,
  color: '#000',
  emoji: '🙂',
  sort_order: sortOrder,
  is_active: true,
})

const makeChore = (id: string): Chore => ({
  id,
  household_id: 'h',
  name: id,
  icon: '🧹',
  sort_order: 0,
  is_active: true,
})

let logSeq = 0
const makeLog = (overrides: Partial<Log>): Log => ({
  id: `log-${(logSeq += 1)}`,
  household_id: 'h',
  member_id: 'm1',
  chore_id: 'family',
  log_date: '2026-12-10',
  amount_yen: 50,
  status: 'approved',
  reviewed_by: null,
  reviewed_at: null,
  reject_reason: null,
  note: null,
  created_at: '2026-12-10T00:00:00Z',
  ...overrides,
})

const makePayout = (memberId: string): Payout => ({
  id: `p-${memberId}`,
  household_id: 'h',
  member_id: memberId,
  month: '2026-12-01',
  amount_yen: 0,
  paid_at: '2026-12-31T00:00:00Z',
  paid_by: 'parent',
})

const members = [makeMember('m1', 'メンバー1', 1), makeMember('m2', 'メンバー2', 2), makeMember('m3', 'メンバー3', 3)]
const chores = [makeChore('family')]

describe('summarizeMonth', () => {
  it('pending と rejected を承認済み合計に入れない', () => {
    const logs = [
      makeLog({ amount_yen: 50 }),
      makeLog({ amount_yen: 30, status: 'pending' }),
      makeLog({ amount_yen: 20, status: 'rejected' }),
    ]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    const m1 = summary.members.find((item) => item.memberId === 'm1')
    expect(m1?.approvedTotalYen).toBe(50)
  })

  it('pending は確認待ち額と件数に分けて数える', () => {
    const logs = [makeLog({ amount_yen: 30, status: 'pending' }), makeLog({ amount_yen: 20, status: 'pending' })]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    const m1 = summary.members.find((item) => item.memberId === 'm1')
    expect([m1?.pendingYen, m1?.pendingCount]).toEqual([50, 2])
  })

  it('家事の回数は承認済みだけを数える', () => {
    const logs = [makeLog({}), makeLog({}), makeLog({ status: 'pending' }), makeLog({ status: 'rejected' })]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    const m1 = summary.members.find((item) => item.memberId === 'm1')
    expect(m1?.choreCount).toBe(2)
  })

  it('対象月以外の記録を除外する（月境界）', () => {
    const logs = [makeLog({ log_date: '2026-11-30' }), makeLog({ log_date: '2026-12-01' }), makeLog({ log_date: '2026-12-31' }), makeLog({ log_date: '2027-01-01' })]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    expect(summary.householdTotalYen).toBe(100)
  })

  it('金額順に並べ、同額は同順位で sort_order 順にする', () => {
    const logs = [
      makeLog({ member_id: 'm1', amount_yen: 100 }),
      makeLog({ member_id: 'm2', amount_yen: 300 }),
      makeLog({ member_id: 'm3', amount_yen: 100 }),
    ]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    expect(summary.members.map((item) => [item.memberId, item.rank])).toEqual([
      ['m2', 1],
      ['m1', 2],
      ['m3', 2],
    ])
  })

  it('家全体の合計は承認済みのみ', () => {
    const logs = [makeLog({ member_id: 'm1', amount_yen: 100 }), makeLog({ member_id: 'm2', amount_yen: 200 }), makeLog({ member_id: 'm2', amount_yen: 999, status: 'pending' })]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    expect(summary.householdTotalYen).toBe(300)
  })

  it('稼いだ全員に payout があれば支払い済み、一人でも欠ければ未払い', () => {
    const logs = [makeLog({ member_id: 'm1' }), makeLog({ member_id: 'm2' })]
    const base = { members, chores, logs, month: '2026-12-01' }
    expect(summarizeMonth({ ...base, payouts: [makePayout('m1'), makePayout('m2')] }).isPaid).toBe(true)
    expect(summarizeMonth({ ...base, payouts: [makePayout('m1')] }).isPaid).toBe(false)
  })

  it('記録のない月は未払い扱い', () => {
    const summary = summarizeMonth({ members, chores, logs: [], payouts: [], month: '2026-12-01' })
    expect(summary.isPaid).toBe(false)
  })
})

describe('hasPendingInMonth', () => {
  const logs = [makeLog({ status: 'pending', log_date: '2026-12-05', member_id: 'm2' })]

  it('対象月に pending があれば true', () => {
    expect(hasPendingInMonth(logs, '2026-12-01')).toBe(true)
  })

  it('別の月の pending は無視する', () => {
    expect(hasPendingInMonth(logs, '2026-11-01')).toBe(false)
  })

  it('メンバー指定ではそのメンバーの pending だけ見る', () => {
    expect(hasPendingInMonth(logs, '2026-12-01', 'm1')).toBe(false)
  })

  it('approved / rejected だけなら false', () => {
    const settled = [makeLog({ status: 'approved' }), makeLog({ status: 'rejected' })]
    expect(hasPendingInMonth(settled, '2026-12-01')).toBe(false)
  })
})
