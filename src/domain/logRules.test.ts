import { describe, expect, it } from 'vitest'
import { LogRuleError, findDuplicateLog, isMemberMonthPaid, prepareLogInsert, reviewChoreLog, type PrepareLogInput } from './logRules'
import type { Chore, Household, Log, Member, Payout, Request } from './types'

const TODAY = '2026-12-13'
const NOW = '2026-12-13T03:00:00.000Z'

const household: Household = { id: 'h1', name: '家', require_approval: true, created_at: NOW }
const member = (id: string, role: Member['role']): Member => ({
  id, household_id: 'h1', user_id: null, role, name: id, color: '#000', emoji: '🙂', sort_order: 0, is_active: true,
})
const parent = member('p1', 'parent')
const child1 = member('c1', 'child')
const child2 = member('c2', 'child')

const familyChore: Chore = {
  id: 'ch-laundry', household_id: 'h1', name: '洗濯', icon: '🧺', owner_member_id: null, amount_yen: 50, sort_order: 0, is_active: true,
}
const c1Personal: Chore = { ...familyChore, id: 'ch-c1', name: '自分の家事', owner_member_id: 'c1', amount_yen: 20 }
const request: Request = {
  id: 'r1', household_id: 'h1', created_by: 'p1', assignee_id: null, title: 'お風呂掃除', note: null,
  reward_yen: 300, due_date: null, status: 'open', claimed_by: null, created_at: NOW,
}

const existingLog = (overrides: Partial<Log> = {}): Log => ({
  id: 'l1', household_id: 'h1', member_id: 'c2', chore_id: 'ch-laundry', request_id: null, log_date: TODAY,
  amount_yen: 50, status: 'approved', reviewed_by: 'p1', reviewed_at: NOW, reject_reason: null, note: null, created_at: NOW,
  ...overrides,
})

const input = (overrides: Partial<PrepareLogInput> = {}): PrepareLogInput => ({
  actor: child1, target: child1, household,
  source: { kind: 'chore', chore: familyChore },
  logDate: TODAY, today: TODAY, now: NOW, existingLogs: [], payouts: [],
  ...overrides,
})

describe('重複判定', () => {
  it('同日同家事の approved があると別メンバーでも duplicate で既存 log を返す', () => {
    const existing = existingLog({ status: 'approved' })
    expect(prepareLogInsert(input({ existingLogs: [existing] }))).toEqual({ ok: false, reason: 'duplicate', existing })
  })

  it('pending 中は他メンバーも記録できない', () => {
    const existing = existingLog({ status: 'pending', reviewed_by: null, reviewed_at: null })
    expect(prepareLogInsert(input({ existingLogs: [existing] }))).toMatchObject({ ok: false, reason: 'duplicate' })
  })

  it('rejected の後は同じ家事・同じ日を再記録できる', () => {
    expect(prepareLogInsert(input({ existingLogs: [existingLog({ status: 'rejected' })] })).ok).toBe(true)
  })

  it('同じ家事でも別の日なら記録できる', () => {
    expect(prepareLogInsert(input({ existingLogs: [existingLog({ log_date: '2026-12-12' })] })).ok).toBe(true)
  })

  it('別の家事なら同じ日でも記録できる', () => {
    expect(prepareLogInsert(input({ existingLogs: [existingLog({ chore_id: 'ch-dish' })] })).ok).toBe(true)
  })

  it('依頼は request_id で1件までで、日付が違っても重複になる', () => {
    const existing = existingLog({ chore_id: null, request_id: 'r1', log_date: '2026-12-10', status: 'pending' })
    const result = prepareLogInsert(input({ source: { kind: 'request', request }, existingLogs: [existing] }))
    expect(result).toMatchObject({ ok: false, reason: 'duplicate' })
  })

  it('却下された依頼の記録は枠を占有しない', () => {
    const rejected = existingLog({ chore_id: null, request_id: 'r1', status: 'rejected' })
    expect(prepareLogInsert(input({ source: { kind: 'request', request }, existingLogs: [rejected] })).ok).toBe(true)
  })

  it('findDuplicateLog は別世帯の log を無視する', () => {
    const otherHousehold = existingLog({ household_id: 'h2' })
    expect(findDuplicateLog([otherHousehold], { kind: 'chore', chore: familyChore }, 'h1', TODAY)).toBeUndefined()
  })
})

describe('権限（ロジック層）', () => {
  it('個人の家事は持ち主が記録できる', () => {
    expect(prepareLogInsert(input({ source: { kind: 'chore', chore: c1Personal } })).ok).toBe(true)
  })

  it('個人の家事は持ち主以外の子が記録できない', () => {
    const result = prepareLogInsert(input({ actor: child2, target: child2, source: { kind: 'chore', chore: c1Personal } }))
    expect(result).toEqual({ ok: false, reason: 'forbidden' })
  })

  it('個人の家事は親でも持ち主以外の分は記録できない', () => {
    const result = prepareLogInsert(input({ actor: parent, target: parent, source: { kind: 'chore', chore: c1Personal } }))
    expect(result).toEqual({ ok: false, reason: 'forbidden' })
  })

  it('親は持ち主を「やった人」にして個人の家事を代理記録できる', () => {
    const result = prepareLogInsert(input({ actor: parent, target: child1, source: { kind: 'chore', chore: c1Personal } }))
    expect(result).toMatchObject({ ok: true, draft: { member_id: 'c1', status: 'approved', reviewed_by: 'p1' } })
  })

  it('子は他のメンバーの分を記録できない', () => {
    expect(prepareLogInsert(input({ actor: child1, target: child2 }))).toEqual({ ok: false, reason: 'forbidden' })
  })

  it('依頼経由の記録は個人の家事の持ち主検査をしない', () => {
    expect(prepareLogInsert(input({ actor: child2, target: child2, source: { kind: 'request', request } })).ok).toBe(true)
  })

  it('子の記録は approved にならず pending になる', () => {
    expect(prepareLogInsert(input())).toMatchObject({ ok: true, draft: { status: 'pending', reviewed_by: null } })
  })

  it('親の記録は approved で reviewed_by は本人になる', () => {
    const result = prepareLogInsert(input({ actor: parent, target: parent }))
    expect(result).toMatchObject({ ok: true, draft: { status: 'approved', reviewed_by: 'p1', reviewed_at: NOW } })
  })

  it('承認制OFFの世帯では子の記録も approved になる', () => {
    const result = prepareLogInsert(input({ household: { ...household, require_approval: false } }))
    expect(result).toMatchObject({ ok: true, draft: { status: 'approved', reviewed_by: null } })
  })
})

describe('金額の上書き', () => {
  it('家事経由は chores.amount_yen になる', () => {
    expect(prepareLogInsert(input())).toMatchObject({ ok: true, draft: { amount_yen: 50, chore_id: 'ch-laundry', request_id: null } })
  })

  it('個人の家事は個人の家事の金額になる', () => {
    const result = prepareLogInsert(input({ source: { kind: 'chore', chore: c1Personal } }))
    expect(result).toMatchObject({ ok: true, draft: { amount_yen: 20 } })
  })

  it('依頼経由は requests.reward_yen になり chore_id は null', () => {
    const result = prepareLogInsert(input({ source: { kind: 'request', request } }))
    expect(result).toMatchObject({ ok: true, draft: { amount_yen: 300, chore_id: null, request_id: 'r1' } })
  })

  it('親の記録でも家事の金額になる（任意額は指定できない）', () => {
    expect(prepareLogInsert(input({ actor: parent, target: parent }))).toMatchObject({ ok: true, draft: { amount_yen: 50 } })
  })
})

describe('記録日の範囲', () => {
  it.each([
    ['今日', '2026-12-13'],
    ['7日前', '2026-12-06'],
  ])('%s は記録できる', (_label, logDate) => {
    expect(prepareLogInsert(input({ logDate })).ok).toBe(true)
  })

  it.each([
    ['8日前', '2026-12-05'],
    ['未来日', '2026-12-14'],
  ])('%s は out_of_range で拒否される', (_label, logDate) => {
    expect(prepareLogInsert(input({ logDate }))).toEqual({ ok: false, reason: 'out_of_range' })
  })

  it('年をまたぐ7日前は記録でき、8日前は拒否される', () => {
    expect(prepareLogInsert(input({ today: '2027-01-01', logDate: '2026-12-25' })).ok).toBe(true)
    expect(prepareLogInsert(input({ today: '2027-01-01', logDate: '2026-12-24' }))).toMatchObject({ reason: 'out_of_range' })
  })
})

describe('支払い済みロック', () => {
  const payout = (memberId: string, month: string): Payout => ({
    id: 'pay1', household_id: 'h1', member_id: memberId, month, amount_yen: 100, paid_at: NOW, paid_by: 'p1',
  })

  it('支払い済みのメンバー・月への記録は拒否される', () => {
    expect(prepareLogInsert(input({ payouts: [payout('c1', '2026-12-01')] }))).toEqual({ ok: false, reason: 'paid_locked' })
  })

  it('同じ月でも未払いの別メンバーは記録できる', () => {
    expect(prepareLogInsert(input({ payouts: [payout('c2', '2026-12-01')] })).ok).toBe(true)
  })

  it('別の月の支払いは影響しない', () => {
    expect(prepareLogInsert(input({ payouts: [payout('c1', '2026-11-01')] })).ok).toBe(true)
  })

  it('支払い取り消し後（payout が無い）は記録できる', () => {
    expect(prepareLogInsert(input({ payouts: [] })).ok).toBe(true)
  })

  it('後付けの記録日が支払い済みの前月なら、今日の月が未払いでも拒否される', () => {
    const result = prepareLogInsert(input({ today: '2026-12-03', logDate: '2026-11-30', payouts: [payout('c1', '2026-11-01')] }))
    expect(result).toEqual({ ok: false, reason: 'paid_locked' })
  })

  it('isMemberMonthPaid は渡した member の月で判定する', () => {
    expect(isMemberMonthPaid([payout('c1', '2026-12-01')], 'c1', TODAY)).toBe(true)
  })
})

describe('reviewChoreLog', () => {
  const pending = existingLog({ status: 'pending', reviewed_by: null, reviewed_at: null })

  it('親が承認すると approved になり reviewed_by / reviewed_at が入る', () => {
    expect(reviewChoreLog(pending, parent, { type: 'approve' }, NOW)).toMatchObject({
      status: 'approved', reviewed_by: 'p1', reviewed_at: NOW,
    })
  })

  it('親が却下すると rejected になり理由が入る', () => {
    expect(reviewChoreLog(pending, parent, { type: 'reject', reason: 'やってない' }, NOW)).toMatchObject({
      status: 'rejected', reject_reason: 'やってない',
    })
  })

  it('子は承認も却下もできない（forbidden）', () => {
    expect(() => reviewChoreLog(pending, child1, { type: 'approve' }, NOW)).toThrow(LogRuleError)
    expect(() => reviewChoreLog(pending, child1, { type: 'approve' }, NOW)).toThrowError(expect.objectContaining({ code: 'forbidden' }))
  })

  it('確認待ち以外は invalid_status', () => {
    const approved = existingLog({ status: 'approved' })
    expect(() => reviewChoreLog(approved, parent, { type: 'approve' }, NOW)).toThrowError(
      expect.objectContaining({ code: 'invalid_status' }),
    )
  })

  it('元の log を書き換えない', () => {
    reviewChoreLog(pending, parent, { type: 'approve' }, NOW)
    expect(pending.status).toBe('pending')
  })
})
