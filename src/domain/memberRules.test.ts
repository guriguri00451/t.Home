import { describe, expect, it } from 'vitest'
import {
  MemberRuleError,
  applyChoreUpdate,
  applyMemberUpdate,
  buildNewChore,
  buildNewMember,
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
  name: '洗濯',
  icon: '🧺',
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
  it('親は頻度を設定できる', () => {
    expect(applyChoreUpdate(parent, chore({}), { schedule: { kind: 'monthly', day: 5 } }).schedule).toEqual({ kind: 'monthly', day: 5 })
  })

  it('親でも曜日が空の毎週は invalid_schedule', () => {
    expect(codeOf(() => applyChoreUpdate(parent, chore({}), { schedule: { kind: 'weekly', weekdays: [] } }))).toBe('invalid_schedule')
  })

  it('子は家事を編集できず not_parent で拒否される', () => {
    expect(codeOf(() => applyChoreUpdate(child, chore({}), { name: 'x' }))).toBe('not_parent')
  })

  it('別世帯の家事は親でも編集できない', () => {
    expect(codeOf(() => applyChoreUpdate(parent, chore({ household_id: 'h2' }), { name: 'x' }))).toBe(
      'household_mismatch',
    )
  })
})

describe('buildNewChore', () => {
  const base = { id: 'new', name: '宿題', icon: '📚', sort_order: 5 }

  it('子が家事を追加すると not_parent で拒否される', () => {
    expect(codeOf(() => buildNewChore(child, base))).toBe('not_parent')
  })

  it('追加された家事は有効状態で、操作者の世帯に属する', () => {
    expect(buildNewChore(parent, base)).toMatchObject({
      is_active: true,
      household_id: 'h1',
    })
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
