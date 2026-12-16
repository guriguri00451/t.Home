import type { Log, Member } from '../../domain/types'
import type { Snapshot } from '../../repository'
import { formatDateLabel } from './dates'
import { LogRow } from './LogRow'

/** 新しい日付が上。同日内は作成が新しい順。 */
function groupByDate(logs: readonly Log[]): [string, Log[]][] {
  const groups = new Map<string, Log[]>()
  const sorted = [...logs].sort((a, b) => b.log_date.localeCompare(a.log_date) || b.created_at.localeCompare(a.created_at))
  for (const log of sorted) {
    groups.set(log.log_date, [...(groups.get(log.log_date) ?? []), log])
  }
  return [...groups]
}

interface Props {
  logs: readonly Log[]
  snapshot: Snapshot
  actor: Member
  /** 1日だけ表示するときは日付見出しが冗長なので消す */
  showDateHeadings: boolean
}

export function LogGroups({ logs, snapshot, actor, showDateHeadings }: Props) {
  if (logs.length === 0) return <p className="text-sm text-neutral-500">記録はないよ</p>

  const membersById = new Map(snapshot.members.map((member) => [member.id, member]))
  const choresById = new Map(snapshot.chores.map((chore) => [chore.id, chore]))

  return (
    <div className="flex flex-col gap-2">
      {groupByDate(logs).map(([date, dayLogs]) => (
        <section key={date} aria-label={formatDateLabel(date)}>
          {showDateHeadings && <h4 className="text-xs font-bold text-neutral-500">{formatDateLabel(date)}</h4>}
          <ul className="flex flex-col divide-y divide-neutral-200">
            {dayLogs.map((log) => (
              <LogRow
                key={log.id}
                log={log}
                actor={actor}
                member={membersById.get(log.member_id)}
                chore={choresById.get(log.chore_id)}
                payouts={snapshot.payouts}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
