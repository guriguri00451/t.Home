import type { DateString } from '../../domain/types'
import { BACKFILL_DAYS } from '../../lib/jst'

const DAY_MS = 24 * 60 * 60 * 1000

export function shiftDate(dateString: DateString, deltaDays: number): DateString {
  return new Date(Date.parse(`${dateString}T00:00:00Z`) + deltaDays * DAY_MS).toISOString().slice(0, 10)
}

/** 今日から7日前まで（新しい順）。 */
export function backfillDates(today: DateString): DateString[] {
  return Array.from({ length: BACKFILL_DAYS + 1 }, (_, daysAgo) => shiftDate(today, -daysAgo))
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

/** 「12月13日(日)」。曜日は UTC 基準で読む（日付文字列は JST の暦日そのもの）。 */
export function formatDateLabel(dateString: DateString): string {
  const date = new Date(`${dateString}T00:00:00Z`)
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日(${WEEKDAYS[date.getUTCDay()]})`
}
