import type { DateString } from '../domain/types'

const JST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
export const BACKFILL_DAYS = 7

/** 端末のタイムゾーンに依存させないため、UTC に +9h した値の UTC 成分を読む。 */
export function toJstDateString(date: Date): DateString {
  return new Date(date.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10)
}

/** payouts.month と同じ「月の1日」形式で返す。 */
export function monthOf(dateString: DateString): DateString {
  return `${dateString.slice(0, 7)}-01`
}

function dayNumber(dateString: DateString): number {
  return Date.parse(`${dateString}T00:00:00Z`) / DAY_MS
}

/** 今日〜7日前のみ true。未来日と8日以上前は false。日付文字列は辞書順でなく日数差で比較する。 */
export function isWithinBackfillRange(logDate: DateString, today: DateString): boolean {
  const daysAgo = dayNumber(today) - dayNumber(logDate)
  return daysAgo >= 0 && daysAgo <= BACKFILL_DAYS
}
