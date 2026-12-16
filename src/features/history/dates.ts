import type { DateString } from '../../domain/types'

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

/** 「12月13日(日)」。曜日は UTC 基準で読む（日付文字列は JST の暦日そのもの）。 */
export function formatDateLabel(dateString: DateString): string {
  const date = new Date(`${dateString}T00:00:00Z`)
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日(${WEEKDAYS[date.getUTCDay()]})`
}

/** 「12月13日〜19日」。同じ月の中の範囲だけを想定する（週はカレンダーの表示月で切っている）。 */
export function formatDateRangeLabel(first: DateString, last: DateString): string {
  return `${Number(first.slice(5, 7))}月${Number(first.slice(8, 10))}日〜${Number(last.slice(8, 10))}日`
}
