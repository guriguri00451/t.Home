import { WEEKDAY_LABELS, isWeekday, weekdayOf } from './duties'
import type { ChoreSchedule, DateString } from './types'

const MIN_MONTH_DAY = 1
const MAX_MONTH_DAY = 31

export function isValidSchedule(schedule: ChoreSchedule): boolean {
  switch (schedule.kind) {
    case 'daily':
      return true
    case 'weekly':
      return (
        schedule.weekdays.length > 0 &&
        schedule.weekdays.every(isWeekday) &&
        new Set(schedule.weekdays).size === schedule.weekdays.length
      )
    case 'monthly':
      return Number.isInteger(schedule.day) && schedule.day >= MIN_MONTH_DAY && schedule.day <= MAX_MONTH_DAY
    case 'once':
      return isRealDate(schedule.date)
    default:
      return false
  }
}

function isRealDate(date: unknown): boolean {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  // Date は 2月30日を3月2日に繰り上げるので、往復して同じ文字列に戻るかで実在を判定する
  return new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date
}

function lastDayOfMonth(date: DateString): number {
  const [year, month] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** その日にやる予定の家事か。毎月31日の設定は小の月・2月では末日に寄せる（飛ばすと月1回の家事が消えるため）。 */
export function isScheduledOn(schedule: ChoreSchedule | null | undefined, date: DateString): boolean {
  if (!schedule) return false
  switch (schedule.kind) {
    case 'daily':
      return true
    case 'weekly':
      return schedule.weekdays.includes(weekdayOf(date))
    case 'monthly':
      return Math.min(schedule.day, lastDayOfMonth(date)) === Number(date.slice(8, 10))
    case 'once':
      return schedule.date === date
  }
}

export function describeSchedule(schedule: ChoreSchedule | null | undefined): string {
  if (!schedule) return 'いつでも'
  switch (schedule.kind) {
    case 'daily':
      return '毎日'
    case 'weekly':
      return `毎週 ${[...schedule.weekdays].sort((a, b) => a - b).map((weekday) => WEEKDAY_LABELS[weekday]).join('・')}`
    case 'monthly':
      return `毎月 ${schedule.day}日`
    case 'once':
      return `${Number(schedule.date.slice(5, 7))}/${Number(schedule.date.slice(8, 10))} の1回だけ`
  }
}
