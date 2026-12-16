import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { dutiesOnWeekday, weekdayOf } from '../../domain/duties'
import { isScheduledOn } from '../../domain/schedule'
import type { DateString, Member } from '../../domain/types'
import { isWithinBackfillRange } from '../../lib/jst'
import type { Snapshot } from '../../repository'
import { BackfillForm } from './BackfillForm'
import { formatDateLabel, formatDateRangeLabel } from './dates'
import { LogGroups } from './LogGroups'

interface DayDetailProps {
  date: DateString
  today: DateString
  snapshot: Snapshot
  actor: Member
}

export function DayDetail({ date, today, snapshot, actor }: DayDetailProps) {
  const [isBackfilling, setIsBackfilling] = useState(false)
  const membersById = new Map(snapshot.members.map((member) => [member.id, member]))
  const choresById = new Map(snapshot.chores.map((chore) => [chore.id, chore]))
  const duties = dutiesOnWeekday(snapshot.duties, snapshot.chores, weekdayOf(date))
  const scheduledChores = snapshot.chores
    .filter((chore) => chore.is_active && isScheduledOn(chore.schedule, date))
    .sort((a, b) => a.sort_order - b.sort_order)
  const logs = snapshot.logs.filter((log) => log.log_date === date)

  return (
    <div className="flex flex-col gap-3 panel p-3">
      <h3 className="font-bold">{formatDateLabel(date)}</h3>

      <section aria-label="選んだ日の記録">
        <h4 className="text-xs font-bold text-neutral-500">やった記録</h4>
        <LogGroups logs={logs} snapshot={snapshot} actor={actor} showDateHeadings={false} />
        {isWithinBackfillRange(date, today) && (
          <div className="mt-2 flex flex-col gap-2">
            <button
              type="button"
              aria-expanded={isBackfilling}
              onClick={() => setIsBackfilling(!isBackfilling)}
              className="inline-flex items-center justify-center gap-1 btn-glass px-3 text-sm"
              style={{ minHeight: 'var(--tap-height)' }}
            >
              {isBackfilling ? <X aria-hidden size={16} /> : <Plus aria-hidden size={16} />}
              {isBackfilling ? '押し忘れの記録を閉じる' : '押し忘れを記録'}
            </button>
            {isBackfilling && <BackfillForm snapshot={snapshot} logDate={date} />}
          </div>
        )}
      </section>

      <section aria-label="選んだ日の当番">
        <h4 className="text-xs font-bold text-neutral-500">当番</h4>
        {duties.length === 0 ? (
          <p className="text-sm text-neutral-500">当番は決まっていません</p>
        ) : (
          <ul className="grid gap-0.5 text-sm">
            {duties.map((duty) => {
              const member = membersById.get(duty.member_id)
              const chore = choresById.get(duty.chore_id)
              const isMine = duty.member_id === snapshot.actorMemberId
              return (
                <li key={duty.id} className={isMine ? 'font-bold' : ''}>
                  {chore?.icon} {chore?.name}：{member?.emoji} {member?.name}
                  {isMine && '（自分）'}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-label="選んだ日の予定の家事">
        <h4 className="text-xs font-bold text-neutral-500">予定の家事</h4>
        {scheduledChores.length === 0 ? (
          <p className="text-sm text-neutral-500">この日の予定はありません</p>
        ) : (
          <ul className="grid gap-0.5 text-sm">
            {scheduledChores.map((chore) => (
              <li key={chore.id}>{chore.icon} {chore.name}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

interface WeekDetailProps {
  dates: DateString[]
  snapshot: Snapshot
  actor: Member
}

export function WeekDetail({ dates, snapshot, actor }: WeekDetailProps) {
  const dateSet = new Set(dates)
  const logs = snapshot.logs.filter((log) => dateSet.has(log.log_date))
  const approvedYen = logs.filter((log) => log.status === 'approved').reduce((total, log) => total + log.amount_yen, 0)

  return (
    <section aria-label="選んだ週の記録" className="flex flex-col gap-2 panel p-3">
      <div className="flex items-baseline justify-between">
        <h3 className="font-bold">{formatDateRangeLabel(dates[0], dates[dates.length - 1])}</h3>
        <p className="text-sm text-neutral-600">承認済み {approvedYen.toLocaleString('en-US')}円</p>
      </div>
      <LogGroups logs={logs} snapshot={snapshot} actor={actor} showDateHeadings />
    </section>
  )
}
