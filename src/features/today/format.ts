export const MONTHLY_GOAL_YEN = 2000

/** toLocaleString は実行環境のロケールに依存するため使わない */
export function formatYen(amountYen: number): string {
  return `${String(amountYen).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}円`
}

export function formatDateLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  const weekday = '日月火水木金土'[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${month}月${day}日（${weekday}）`
}

export function formatMonthDay(date: string): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
}
