import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { IconButton } from '../../components/IconButton'
import { buildMonthGrid, dutiesOnWeekday, WEEKDAY_LABELS, weekdayOf } from '../../domain/duties'
import type { DateString, Duty, Log, Member } from '../../domain/types'
import { monthOf, toJstDateString } from '../../lib/jst'
import type { Snapshot } from '../../repository'
import { formatMonthLabel, shiftMonth } from '../month/months'
import { formatDateRangeLabel } from './dates'
import { DayDetail, WeekDetail } from './SelectionDetail'

export type Selection = { kind: 'day'; date: DateString } | { kind: 'week'; dates: DateString[] }

/** マスに並べる記録の点の上限。超えた分は「+n」にまとめる */
const MAX_LOG_DOTS = 3

export function HistoryCalendar({ snapshot, actor }: { snapshot: Snapshot; actor: Member }) {
  const today = toJstDateString(new Date())
  const currentMonth = monthOf(today)
  const [month, setMonth] = useState(currentMonth)
  const [selection, setSelection] = useState<Selection>({ kind: 'day', date: today })

  const membersById = new Map(snapshot.members.map((member) => [member.id, member]))
  const weeks = buildMonthGrid(month)
  // 却下は「やらなかった」扱いなので、マスの点には出さない（詳細では薄く出す）
  const activeLogsByDate = useMemo(() => groupActiveLogsByDate(snapshot.logs), [snapshot.logs])

  const changeMonth = (delta: number) => {
    const next = shiftMonth(month, delta)
    setMonth(next)
    // 表示月の外が選ばれたままだと、詳細だけ別の月を指してしまう
    setSelection({ kind: 'day', date: next === currentMonth ? today : next })
  }

  const selectedWeekKey = selection.kind === 'week' ? selection.dates[0] : null

  return (
    <div className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
      <nav className="flex items-center justify-between" aria-label="カレンダーの月の切り替え">
        <IconButton icon={ChevronLeft} label="前月" className="btn-glass px-3" style={{ minHeight: 'var(--tap-height)' }} onClick={() => changeMonth(-1)} />
        <h2 className="text-lg font-bold">{formatMonthLabel(month)}</h2>
        <IconButton icon={ChevronRight} label="翌月" className="btn-glass px-3" style={{ minHeight: 'var(--tap-height)' }} onClick={() => changeMonth(1)} />
      </nav>

      {/* body の通帳罫線がセル枠と同じ色で透けて読みにくいので、表は不透明な紙に載せる */}
      <div className="rounded-xl border border-[var(--paper-line)] bg-[var(--card)] p-1.5 shadow-sm">
        <table className="w-full table-fixed border-collapse text-center" aria-label="カレンダー">
          <thead>
            <tr>
              <th scope="col" className="w-6">
                <span className="sr-only">週</span>
              </th>
              {WEEKDAY_LABELS.map((label) => (
                <th key={label} scope="col" className="pb-1 text-xs font-normal text-neutral-500">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => {
              const weekDates = week.filter((date): date is DateString => date !== null)
              const isWeekSelected = selectedWeekKey === weekDates[0]
              return (
                <tr key={weekDates[0]}>
                  {/* カレンダーの左端から生えたタブに見せたいので、右側の角と枠線は持たせない */}
                  <td className="py-0.5 pl-0 pr-0">
                    <button
                      type="button"
                      aria-label={`${formatDateRangeLabel(weekDates[0], weekDates[weekDates.length - 1])}の週を見る`}
                      aria-pressed={isWeekSelected}
                      className="h-full min-h-13 w-full rounded-l-md bg-neutral-100 text-lg leading-none text-neutral-400 aria-pressed:bg-[var(--accent)] aria-pressed:font-bold aria-pressed:text-white"
                      onClick={() => setSelection({ kind: 'week', dates: weekDates })}
                    >
                      ・
                    </button>
                  </td>
                  {week.map((date, dayIndex) => (
                    <td key={dayIndex} className={`border border-neutral-200 p-0 align-top ${isWeekSelected ? 'bg-neutral-100' : ''}`}>
                      {date && (
                        <DayCell
                          date={date}
                          isToday={date === today}
                          isSelected={selection.kind === 'day' && selection.date === date}
                          duties={dutiesOnWeekday(snapshot.duties, snapshot.chores, weekdayOf(date))}
                          logs={activeLogsByDate.get(date) ?? []}
                          actorMemberId={snapshot.actorMemberId}
                          membersById={membersById}
                          onSelect={() => setSelection({ kind: 'day', date })}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {selection.kind === 'day' ? (
        <DayDetail key={selection.date} date={selection.date} today={today} snapshot={snapshot} actor={actor} />
      ) : (
        <WeekDetail dates={selection.dates} snapshot={snapshot} actor={actor} />
      )}

    </div>
  )
}

function groupActiveLogsByDate(logs: readonly Log[]): Map<DateString, Log[]> {
  const byDate = new Map<DateString, Log[]>()
  for (const log of logs) {
    if (log.status === 'rejected') continue
    byDate.set(log.log_date, [...(byDate.get(log.log_date) ?? []), log])
  }
  return byDate
}

interface DayCellProps {
  date: DateString
  isToday: boolean
  isSelected: boolean
  duties: Duty[]
  logs: Log[]
  actorMemberId: string
  membersById: Map<string, Member>
  onSelect: () => void
}

function DayCell({ date, isToday, isSelected, duties, logs, actorMemberId, membersById, onSelect }: DayCellProps) {
  const day = Number(date.slice(8, 10))
  const hiddenLogCount = logs.length - MAX_LOG_DOTS
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={`${day}日を見る`}
      aria-pressed={isSelected}
      className={`flex h-full min-h-14 w-full flex-col items-center gap-0.5 p-0.5 ${isSelected ? 'bg-neutral-200' : ''}`}
    >
      <span className={`text-xs ${isToday ? 'rounded-full bg-[var(--accent)] px-1.5 font-bold text-white' : ''}`}>{day}</span>
      {/* 狭い画面では家事名を出せないので、当番は担当メンバーの絵文字だけ。自分の分は枠で目立たせる */}
      <span className="flex flex-wrap justify-center gap-px text-xs leading-none">
        {duties.map((duty) => (
          <span key={duty.id} className={duty.member_id === actorMemberId ? 'rounded ring-1 ring-[var(--accent)]' : ''}>
            {membersById.get(duty.member_id)?.emoji}
          </span>
        ))}
      </span>
      {/* やった記録はメンバー色の点。確認待ちは中抜きにして承認済みと見分ける */}
      {logs.length > 0 && (
        <span className="flex items-center gap-px text-[9px] leading-none text-neutral-500">
          {logs.slice(0, MAX_LOG_DOTS).map((log) => {
            const color = membersById.get(log.member_id)?.color ?? '#999'
            return (
              <span
                key={log.id}
                className="inline-block h-1.5 w-1.5 rounded-full border"
                style={{ borderColor: color, background: log.status === 'approved' ? color : 'transparent' }}
              />
            )
          })}
          {hiddenLogCount > 0 && `+${hiddenLogCount}`}
        </span>
      )}
    </button>
  )
}
