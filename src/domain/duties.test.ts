import { describe, expect, it } from 'vitest'
import { applyDutyChange, buildMonthGrid, DutyRuleError, dutiesOnWeekday, dutyOwnerOf, weekdayOf } from './duties'
import type { Chore, Duty, Member } from './types'

const member = (id: string, role: Member['role'], isActive = true): Member => ({
  id, household_id: 'h', user_id: null, role, name: id, color: '#000', emoji: '🙂', sort_order: 0, is_active: isActive,
})
const chore = (id: string, sortOrder: number, isActive = true): Chore => ({
  id, household_id: 'h', name: id, icon: '🧹', sort_order: sortOrder, is_active: isActive,
})
const duty = (id: string, choreId: string, weekday: Duty['weekday'], memberId: string): Duty => ({
  id, household_id: 'h', chore_id: choreId, weekday, member_id: memberId,
})

const parent = member('p', 'parent')
const child = member('c', 'child')
const members = [parent, child, member('gone', 'child', false)]
const chores = [chore('a', 0), chore('b', 1)]
const newId = () => 'new'

describe('weekdayOf', () => {
  it('returns 0 for Sunday and 6 for Saturday', () => {
    expect(weekdayOf('2026-12-13')).toBe(0)
    expect(weekdayOf('2026-12-12')).toBe(6)
  })
})

describe('buildMonthGrid', () => {
  it('pads the first week so the 1st lands on its weekday (2026-12-01 is Tuesday)', () => {
    const weeks = buildMonthGrid('2026-12-01')
    expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
  })

  it('ends on the last day of the month and every week has 7 cells', () => {
    const weeks = buildMonthGrid('2026-02-01')
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(weeks.flat().filter((cell) => cell !== null).at(-1)).toBe('2026-02-28')
  })

  it('uses 29 days for a leap-year February', () => {
    expect(buildMonthGrid('2028-02-01').flat().filter(Boolean)).toHaveLength(29)
  })
})

describe('applyDutyChange', () => {
  it('rejects a child', () => {
    expect(() => applyDutyChange(child, [], chores, members, { choreId: 'a', weekday: 1, memberId: 'c' }, newId)).toThrow(DutyRuleError)
  })

  it('adds a duty', () => {
    const result = applyDutyChange(parent, [], chores, members, { choreId: 'a', weekday: 1, memberId: 'c' }, newId)
    expect(result).toEqual([duty('new', 'a', 1, 'c')])
  })

  it('replaces the existing duty for the same chore and weekday', () => {
    const result = applyDutyChange(parent, [duty('d1', 'a', 1, 'p')], chores, members, { choreId: 'a', weekday: 1, memberId: 'c' }, newId)
    expect(result.map((item) => item.member_id)).toEqual(['c'])
  })

  it('clears a duty with null and leaves other weekdays', () => {
    const existing = [duty('d1', 'a', 1, 'p'), duty('d2', 'a', 2, 'p')]
    const result = applyDutyChange(parent, existing, chores, members, { choreId: 'a', weekday: 1, memberId: null }, newId)
    expect(result).toEqual([existing[1]])
  })

  it.each([-1, 7, 1.5])('rejects weekday %s', (weekday) => {
    expect(() => applyDutyChange(parent, [], chores, members, { choreId: 'a', weekday, memberId: 'c' }, newId)).toThrow(/曜日/)
  })

  it('rejects an unknown chore', () => {
    expect(() => applyDutyChange(parent, [], chores, members, { choreId: 'x', weekday: 1, memberId: 'c' }, newId)).toThrow(/家事/)
  })

  it('rejects an inactive member', () => {
    expect(() => applyDutyChange(parent, [], chores, members, { choreId: 'a', weekday: 1, memberId: 'gone' }, newId)).toThrow(/メンバー/)
  })

  it('does not mutate the input array', () => {
    const existing = [duty('d1', 'a', 1, 'p')]
    applyDutyChange(parent, existing, chores, members, { choreId: 'a', weekday: 1, memberId: null }, newId)
    expect(existing).toHaveLength(1)
  })
})

describe('dutiesOnWeekday', () => {
  it('orders by chore sort_order and hides inactive chores', () => {
    const all = [duty('d1', 'b', 1, 'p'), duty('d2', 'a', 1, 'c'), duty('d3', 'z', 1, 'c'), duty('d4', 'a', 2, 'c')]
    const result = dutiesOnWeekday(all, [chore('a', 0), chore('b', 1), chore('z', 2, false)], 1)
    expect(result.map((item) => item.id)).toEqual(['d2', 'd1'])
  })
})

describe('dutyOwnerOf', () => {
  const all = [duty('d1', 'a', 1, 'c'), duty('d2', 'a', 2, 'p')]

  it('returns the member on duty for the chore and weekday', () => {
    expect(dutyOwnerOf(all, 'a', 2)).toBe('p')
  })

  it('returns null when nobody is on duty', () => {
    expect(dutyOwnerOf(all, 'b', 1)).toBeNull()
  })
})
