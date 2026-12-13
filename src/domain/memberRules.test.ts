import { describe, expect, it } from 'vitest'
import {
  MemberRuleError,
  applyChoreUpdate,
  applyMemberUpdate,
  buildNewChore,
  buildNewMember,
  canChangeChoreAmount,
} from './memberRules'
import type { Chore, Member } from './types'

const member = (overrides: Partial<Member>): Member => ({
  id: 'm',
  household_id: 'h1',
  user_id: null,
  role: 'child',
  name: 'name',
  color: '#111111',
  emoji: '🙂',
  sort_order: 0,
  is_active: true,
  ...overrides,
})

const parent = member({ id: 'parent', role: 'parent' })
const child = member({ id: 'child', role: 'child' })
const otherChild = member({ id: 'other', role: 'child' })
const members = [parent, child, otherChild]

const chore = (overrides: Partial<Chore>): Chore => ({
  id: 'c',
  household_id: 'h1',
  name: '自分の家事',
  icon: '✨',
  owner_member_id: 'child',
  amount_yen: 20,
  sort_order: 0,
  is_active: true,
  ...overrides,
})

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    return error instanceof MemberRuleError ? error.code : 'other'
  }
  return undefined
}

describe('applyMemberUpdate', () => {
  it('子は自分の color と emoji を変更できる', () => {
    const next = applyMemberUpdate(child, child, { color: '#ff0000', emoji: '🐱' }, members)
    expect(next).toMatchObject({ color: '#ff0000', emoji: '🐱' })
  })

  it('子が自分の name を変えると forbidden_column で拒否される', () => {
    expect(codeOf(() => applyMemberUpdate(child, child, { name: 'x' }, members))).toBe('forbidden_column')
  })

  it('子が自分の role を parent にしようとすると拒否される', () => {
    expect(codeOf(() => applyMemberUpdate(child, child, { role: 'parent' }, members))).toBe('forbidden_column')
  })

  it('子が自分の is_active を変えると拒否される', () => {
    expect(codeOf(() => applyMemberUpdate(child, child, { is_active: false }, members))).toBe('forbidden_column')
  })

  it('子が変更前と同じ値の name を送っても許可される（OLD/NEW 比較）', () => {
    expect(() => applyMemberUpdate(child, child, { name: child.name }, members)).not.toThrow()
  })

  it('子が他のメンバーの color を変えると not_self で拒否される', () => {
    expect(codeOf(() => applyMemberUpdate(child, otherChild, { color: '#000000' }, members))).toBe('not_self')
  })

  it('親は他のメンバーの名前とロールを変更できる', () => {
    const next = applyMemberUpdate(parent, child, { name: '新', role: 'parent' }, members)
    expect(next).toMatchObject({ name: '新', role: 'parent' })
  })

  it('最後の親を子に変更すると last_parent で拒否される', () => {
    expect(codeOf(() => applyMemberUpdate(parent, parent, { role: 'child' }, members))).toBe('last_parent')
  })

  it('最後の親を無効化すると last_parent で拒否される', () => {
    expect(codeOf(() => applyMemberUpdate(parent, parent, { is_active: false }, members))).toBe('last_parent')
  })

  it('親が2人いれば一方を子に変更できる', () => {
    const second = member({ id: 'parent2', role: 'parent' })
    const next = applyMemberUpdate(parent, second, { role: 'child' }, [...members, second])
    expect(next.role).toBe('child')
  })

  it('もう1人の親が無効化済みなら、残る親を子にできない', () => {
    const inactive = member({ id: 'parent2', role: 'parent', is_active: false })
    expect(codeOf(() => applyMemberUpdate(parent, parent, { role: 'child' }, [...members, inactive]))).toBe(
      'last_parent',
    )
  })

  it('別世帯のメンバーは編集できない', () => {
    const outsider = member({ id: 'x', household_id: 'h2' })
    expect(codeOf(() => applyMemberUpdate(parent, outsider, { color: '#000000' }, members))).toBe(
      'household_mismatch',
    )
  })
})

describe('applyChoreUpdate', () => {
  it('子は自分の家事の name / icon / is_active / sort_order を変更できる', () => {
    const next = applyChoreUpdate(child, chore({}), { name: '宿題', icon: '📚', is_active: false, sort_order: 3 })
    expect(next).toMatchObject({ name: '宿題', icon: '📚', is_active: false, sort_order: 3 })
  })

  it('子が自分の家事の金額を変えると forbidden_column で拒否される', () => {
    expect(codeOf(() => applyChoreUpdate(child, chore({}), { amount_yen: 100 }))).toBe('forbidden_column')
  })

  it('子が自分の家事の owner_member_id を付け替えると拒否される', () => {
    expect(codeOf(() => applyChoreUpdate(child, chore({}), { owner_member_id: null }))).toBe('forbidden_column')
  })

  it('子が家族の家事を編集すると not_own_chore で拒否される', () => {
    expect(codeOf(() => applyChoreUpdate(child, chore({ owner_member_id: null }), { name: 'x' }))).toBe(
      'not_own_chore',
    )
  })

  it('子が他の子の家事を編集すると not_own_chore で拒否される', () => {
    expect(codeOf(() => applyChoreUpdate(child, chore({ owner_member_id: 'other' }), { name: 'x' }))).toBe(
      'not_own_chore',
    )
  })

  it('親は金額を変更できる', () => {
    expect(applyChoreUpdate(parent, chore({}), { amount_yen: 100 }).amount_yen).toBe(100)
  })

  it('親でも金額が負数・小数だと invalid_amount で拒否される', () => {
    expect(codeOf(() => applyChoreUpdate(parent, chore({}), { amount_yen: -1 }))).toBe('invalid_amount')
    expect(codeOf(() => applyChoreUpdate(parent, chore({}), { amount_yen: 1.5 }))).toBe('invalid_amount')
  })

  it('金額 0 は許可される（境界値）', () => {
    expect(applyChoreUpdate(parent, chore({}), { amount_yen: 0 }).amount_yen).toBe(0)
  })

  it('別世帯の家事は親でも編集できない', () => {
    expect(codeOf(() => applyChoreUpdate(parent, chore({ household_id: 'h2' }), { name: 'x' }))).toBe(
      'household_mismatch',
    )
  })
})

describe('buildNewChore', () => {
  const base = { id: 'new', name: '宿題', icon: '📚', sort_order: 5 }

  it('子が追加する自分の家事は 20 円に固定される', () => {
    expect(buildNewChore(child, { ...base, owner_member_id: 'child' }).amount_yen).toBe(20)
  })

  it('子が金額 500 を指定しても 20 円に固定される', () => {
    expect(buildNewChore(child, { ...base, owner_member_id: 'child', amount_yen: 500 }).amount_yen).toBe(20)
  })

  it('子が家族の家事を追加すると not_own_chore で拒否される', () => {
    expect(codeOf(() => buildNewChore(child, { ...base, owner_member_id: null }))).toBe('not_own_chore')
  })

  it('子が他の子の家事を追加すると not_own_chore で拒否される', () => {
    expect(codeOf(() => buildNewChore(child, { ...base, owner_member_id: 'other' }))).toBe('not_own_chore')
  })

  it('親が金額省略で家族の家事を追加すると 50 円になる', () => {
    expect(buildNewChore(parent, { ...base, owner_member_id: null }).amount_yen).toBe(50)
  })

  it('親が金額省略で個人の家事を追加すると 20 円になる', () => {
    expect(buildNewChore(parent, { ...base, owner_member_id: 'child' }).amount_yen).toBe(20)
  })

  it('親は金額を指定して追加できる', () => {
    expect(buildNewChore(parent, { ...base, owner_member_id: null, amount_yen: 80 }).amount_yen).toBe(80)
  })

  it('親でも不正な金額は invalid_amount で拒否される', () => {
    expect(codeOf(() => buildNewChore(parent, { ...base, owner_member_id: null, amount_yen: -5 }))).toBe(
      'invalid_amount',
    )
  })

  it('追加された家事は有効状態で、操作者の世帯に属する', () => {
    expect(buildNewChore(child, { ...base, owner_member_id: 'child' })).toMatchObject({
      is_active: true,
      household_id: 'h1',
    })
  })
})

describe('canChangeChoreAmount', () => {
  it('親は true、子は false', () => {
    expect(canChangeChoreAmount(parent)).toBe(true)
    expect(canChangeChoreAmount(child)).toBe(false)
  })
})

describe('buildNewMember', () => {
  const input = { id: 'new', name: ' ひなた ', color: '#a1b2c3', emoji: '🐰', role: 'child' as const, sort_order: 3 }

  it('親は未招待（user_id null）・有効なメンバーを追加できる', () => {
    expect(buildNewMember(parent, input)).toEqual({
      id: 'new', household_id: 'h1', user_id: null, role: 'child', name: 'ひなた',
      color: '#a1b2c3', emoji: '🐰', sort_order: 3, is_active: true,
    })
  })

  it('子は追加できない', () => {
    expect(() => buildNewMember(child, input)).toThrowError(expect.objectContaining({ code: 'not_parent' }))
  })

  it.each([
    ['空の名前', { name: '  ' }],
    ['不正な色', { color: 'red' }],
    ['空の絵文字', { emoji: '' }],
    ['不正なロール', { role: 'admin' as never }],
  ])('%s は invalid_member', (_label, override) => {
    expect(() => buildNewMember(parent, { ...input, ...override })).toThrowError(
      expect.objectContaining({ code: 'invalid_member' }),
    )
  })
})
