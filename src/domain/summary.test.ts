import { describe, expect, it } from 'vitest'
import { buildSummaryText, hasPendingInMonth, summarizeMonth } from './summary'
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

const makeChore = (id: string, ownerMemberId: string | null): Chore => ({
  id,
  household_id: 'h',
  name: id,
  icon: '🧹',
  owner_member_id: ownerMemberId,
  amount_yen: 50,
  sort_order: 0,
  is_active: true,
})

let logSeq = 0
const makeLog = (overrides: Partial<Log>): Log => ({
  id: `log-${(logSeq += 1)}`,
  household_id: 'h',
  member_id: 'm1',
  chore_id: 'family',
  request_id: null,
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
const chores = [makeChore('family', null), makeChore('own1', 'm1')]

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

  it('家族家事と自分の家事の回数を承認済みだけで分けて数える', () => {
    const logs = [
      makeLog({}),
      makeLog({}),
      makeLog({ chore_id: 'own1' }),
      makeLog({ chore_id: 'own1', status: 'pending' }),
    ]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    const m1 = summary.members.find((item) => item.memberId === 'm1')
    expect([m1?.familyChoreCount, m1?.ownChoreCount]).toEqual([2, 1])
  })

  it('依頼経由の記録は金額に入り、回数には入らない', () => {
    const logs = [makeLog({ chore_id: null, request_id: 'r1', amount_yen: 100 })]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    const m1 = summary.members.find((item) => item.memberId === 'm1')
    expect([m1?.approvedTotalYen, m1?.familyChoreCount, m1?.ownChoreCount]).toEqual([100, 0, 0])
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

describe('buildSummaryText', () => {
  const buildLogs = (): Log[] => Array.from({ length: 38 }, () => makeLog({ member_id: 'm1', amount_yen: 50 }))

  // spec 4.2 の例（2,050 / 1,500 / 950 / 4,500）を再現する記録セット。
  // m1 は家族家事38回=1,900円 + 自分の家事8回=150円（20円×7 + 10円）
  const specLogs = (): Log[] => {
    const logs = buildLogs()
    for (let i = 0; i < 8; i += 1) logs.push(makeLog({ member_id: 'm1', chore_id: 'own1', amount_yen: i < 7 ? 20 : 10 }))
    for (let i = 0; i < 30; i += 1) logs.push(makeLog({ member_id: 'm2', amount_yen: 50 }))
    for (let i = 0; i < 19; i += 1) logs.push(makeLog({ member_id: 'm3', amount_yen: 50 }))
    return logs
  }

  const expectedText = [
    '🏠 12月の家事まとめ',
    'メンバー1：2,050円（家族家事38回・自分の家事8回）',
    'メンバー2：1,500円（家族家事30回・自分の家事0回）',
    'メンバー3：950円（家族家事19回・自分の家事0回）',
    '合計：4,500円',
  ].join('\n')

  it('spec 4.2 の例文と完全一致する', () => {
    const logs = specLogs()
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    expect(buildSummaryText(summary, members)).toBe(expectedText)
  })

  it('支払い済みなら末尾に「（支払い済み）」を付ける', () => {
    const logs = buildLogs()
    const summary = summarizeMonth({
      members: [members[0]],
      chores,
      logs,
      payouts: [makePayout('m1')],
      month: '2026-12-01',
    })
    expect(buildSummaryText(summary, members).endsWith('合計：1,900円（支払い済み）')).toBe(true)
  })

  it('未払いなら「（支払い済み）」を付けない', () => {
    const summary = summarizeMonth({ members, chores, logs: buildLogs(), payouts: [], month: '2026-12-01' })
    expect(buildSummaryText(summary, members)).not.toContain('支払い済み')
  })

  it('pending / rejected はサマリーテキストに入らない', () => {
    const logs = [makeLog({ amount_yen: 50 }), makeLog({ amount_yen: 70, status: 'pending' }), makeLog({ amount_yen: 90, status: 'rejected' })]
    const summary = summarizeMonth({ members, chores, logs, payouts: [], month: '2026-12-01' })
    expect(buildSummaryText(summary, members)).toContain('合計：50円')
  })
})
