import { describe, expect, it } from 'vitest'
import { isWithinBackfillRange, monthOf, toJstDateString } from './jst'

describe('toJstDateString', () => {
  it('UTC 14:59 はまだ JST の同日', () => {
    expect(toJstDateString(new Date('2026-03-10T14:59:59.999Z'))).toBe('2026-03-10')
  })
  it('UTC 15:00 は JST の翌日 0:00', () => {
    expect(toJstDateString(new Date('2026-03-10T15:00:00.000Z'))).toBe('2026-03-11')
  })
  it('月末の UTC 15:00 は翌月1日になる', () => {
    expect(toJstDateString(new Date('2026-01-31T15:00:00Z'))).toBe('2026-02-01')
  })
  it('年末の UTC 15:00 は翌年1月1日になる', () => {
    expect(toJstDateString(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01')
  })
})

describe('monthOf', () => {
  it('月の1日を返す', () => {
    expect(monthOf('2026-03-25')).toBe('2026-03-01')
  })
  it('1日はそのまま', () => {
    expect(monthOf('2026-12-01')).toBe('2026-12-01')
  })
})

describe('isWithinBackfillRange', () => {
  const today = '2026-03-10'
  it('今日は true', () => {
    expect(isWithinBackfillRange('2026-03-10', today)).toBe(true)
  })
  it('7日前は true', () => {
    expect(isWithinBackfillRange('2026-03-03', today)).toBe(true)
  })
  it('8日前は false', () => {
    expect(isWithinBackfillRange('2026-03-02', today)).toBe(false)
  })
  it('未来日は false', () => {
    expect(isWithinBackfillRange('2026-03-11', today)).toBe(false)
  })
  it('月をまたぐ7日前は true、8日前は false', () => {
    expect(isWithinBackfillRange('2026-02-24', '2026-03-03')).toBe(true)
    expect(isWithinBackfillRange('2026-02-23', '2026-03-03')).toBe(false)
  })
})
