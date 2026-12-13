import type { DateString } from '../../domain/types'

/** 'YYYY-MM-01' を n か月ずらす。Date の月またぎ計算に頼らず年月の数値だけで求める。 */
export function shiftMonth(month: DateString, delta: number): DateString {
  const index = Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1) + delta
  const year = Math.floor(index / 12)
  const monthNumber = (index % 12) + 1
  return `${String(year).padStart(4, '0')}-${String(monthNumber).padStart(2, '0')}-01`
}

export function formatMonthLabel(month: DateString): string {
  return `${month.slice(0, 4)}年${Number(month.slice(5, 7))}月`
}
