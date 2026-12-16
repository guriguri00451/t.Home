import { describe, expect, it } from 'vitest'
import { amountForLog, applyAmountSettings } from './amounts'
import { MemberRuleError } from './memberRules'
import type { Duty, Household, Member } from './types'

const SUNDAY = '2026-12-13'
const MONDAY = '2026-12-14'

const household: Household = {
  id: 'h1', name: '家', require_approval: true, own_duty_amount_yen: 20, other_amount_yen: 50, created_at: '2026-12-01T00:00:00.000Z',
}
const member = (role: Member['role'], householdId = 'h1'): Member => ({
  id: role, household_id: householdId, user_id: null, role, name: role, color: '#000000', emoji: '🙂', sort_order: 0, is_active: true,
})
const parent = member('parent')
const child = member('child')

// 洗濯は月曜が child、日曜が parent の当番
const duties: Duty[] = [
  { id: 'd1', household_id: 'h1', chore_id: 'laundry', weekday: 1, member_id: 'child' },
  { id: 'd2', household_id: 'h1', chore_id: 'laundry', weekday: 0, member_id: 'parent' },
]
const amountOf = (memberId: string, logDate: string, choreId = 'laundry') =>
  amountForLog({ household, duties, choreId, memberId, logDate })

describe('amountForLog', () => {
  it('その日の当番が本人なら自分の当番の額になる', () => {
    expect(amountOf('child', MONDAY)).toBe(20)
  })

  it('その日の当番が他の人なら他の人の額になる', () => {
    expect(amountOf('child', SUNDAY)).toBe(50)
  })

  it('その曜日に誰の当番でもない家事は他の人の額になる', () => {
    expect(amountOf('child', '2026-12-15')).toBe(50)
  })

  it('当番表に載っていない家事は他の人の額になる', () => {
    expect(amountOf('child', MONDAY, 'dishes')).toBe(50)
  })

  it('後付け記録は記録する日付の曜日の当番表で判定する', () => {
    expect(amountOf('parent', SUNDAY)).toBe(20)
    expect(amountOf('parent', MONDAY)).toBe(50)
  })

  it('金額設定が変わればその値になる', () => {
    const changed = { ...household, own_duty_amount_yen: 0, other_amount_yen: 100 }
    expect(amountForLog({ household: changed, duties, choreId: 'laundry', memberId: 'child', logDate: MONDAY })).toBe(0)
  })
})

describe('applyAmountSettings', () => {
  const codeOf = (action: () => unknown) => {
    try {
      action()
    } catch (cause) {
      return cause instanceof MemberRuleError ? cause.code : 'other'
    }
    return 'none'
  }

  it('親は片方だけ変えられる', () => {
    expect(applyAmountSettings(parent, household, { other_amount_yen: 70 })).toMatchObject({ own_duty_amount_yen: 20, other_amount_yen: 70 })
  })

  it('金額 0 は許可される（境界値）', () => {
    expect(applyAmountSettings(parent, household, { own_duty_amount_yen: 0 }).own_duty_amount_yen).toBe(0)
  })

  it('子は not_parent で拒否される', () => {
    expect(codeOf(() => applyAmountSettings(child, household, { other_amount_yen: 70 }))).toBe('not_parent')
  })

  it('負数・小数・NaN は invalid_amount で拒否される', () => {
    expect(codeOf(() => applyAmountSettings(parent, household, { other_amount_yen: -1 }))).toBe('invalid_amount')
    expect(codeOf(() => applyAmountSettings(parent, household, { own_duty_amount_yen: 1.5 }))).toBe('invalid_amount')
    expect(codeOf(() => applyAmountSettings(parent, household, { own_duty_amount_yen: Number.NaN }))).toBe('invalid_amount')
  })

  it('別世帯の親は変えられない', () => {
    expect(codeOf(() => applyAmountSettings(member('parent', 'h2'), household, { other_amount_yen: 70 }))).toBe('household_mismatch')
  })
})
