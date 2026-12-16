import { describe, expect, it } from 'vitest'
import type { ChoreSchedule } from './types'
import { describeSchedule, isScheduledOn, isValidSchedule } from './schedule'

describe('isScheduledOn', () => {
  it('毎日はどの日でも true', () => {
    expect(isScheduledOn({ kind: 'daily' }, '2026-12-13')).toBe(true)
  })
  it('毎週は指定した曜日だけ true（2026-12-13 は日曜）', () => {
    const schedule: ChoreSchedule = { kind: 'weekly', weekdays: [0, 3] }
    expect([isScheduledOn(schedule, '2026-12-13'), isScheduledOn(schedule, '2026-12-16'), isScheduledOn(schedule, '2026-12-14')]).toEqual([true, true, false])
  })
  it('毎月は指定した日だけ true', () => {
    expect([isScheduledOn({ kind: 'monthly', day: 15 }, '2026-12-15'), isScheduledOn({ kind: 'monthly', day: 15 }, '2026-12-14')]).toEqual([true, false])
  })
  it('毎月31日は2月の末日に寄る', () => {
    expect([isScheduledOn({ kind: 'monthly', day: 31 }, '2027-02-28'), isScheduledOn({ kind: 'monthly', day: 31 }, '2027-02-27')]).toEqual([true, false])
  })
  it('うるう年の2月は29日に寄る', () => {
    expect(isScheduledOn({ kind: 'monthly', day: 30 }, '2028-02-29')).toBe(true)
  })
  it('1回だけは指定した日だけ true', () => {
    expect([isScheduledOn({ kind: 'once', date: '2026-12-20' }, '2026-12-20'), isScheduledOn({ kind: 'once', date: '2026-12-20' }, '2026-12-21')]).toEqual([true, false])
  })
  it('未設定は false', () => {
    expect(isScheduledOn(undefined, '2026-12-13')).toBe(false)
  })
})

describe('isValidSchedule', () => {
  it.each([
    [{ kind: 'weekly', weekdays: [] }, false],
    [{ kind: 'weekly', weekdays: [1, 1] }, false],
    [{ kind: 'weekly', weekdays: [7] }, false],
    [{ kind: 'monthly', day: 0 }, false],
    [{ kind: 'monthly', day: 32 }, false],
    [{ kind: 'monthly', day: 1.5 }, false],
    [{ kind: 'once', date: '2026-02-30' }, false],
    [{ kind: 'once', date: '' }, false],
    [{ kind: 'once', date: '2028-02-29' }, true],
    [{ kind: 'monthly', day: 31 }, true],
    [{ kind: 'weekly', weekdays: [0, 6] }, true],
  ])('%j → %s', (schedule, expected) => {
    expect(isValidSchedule(schedule as never)).toBe(expected)
  })
})

describe('describeSchedule', () => {
  it('未設定は「いつでも」', () => {
    expect(describeSchedule(null)).toBe('いつでも')
  })
  it('1回だけは日付つき', () => {
    expect(describeSchedule({ kind: 'once', date: '2026-12-20' })).toBe('12/20 の1回だけ')
  })
  it('曜日は日曜始まりの順に並べる', () => {
    expect(describeSchedule({ kind: 'weekly', weekdays: [3, 0] })).toBe('毎週 日・水')
  })
})
