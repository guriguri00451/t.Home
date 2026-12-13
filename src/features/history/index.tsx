import { useMemo } from 'react'
import type { Log } from '../../domain/types'
import { useSnapshot } from '../../hooks'
import { toJstDateString } from '../../lib/jst'
import { BackfillForm } from './BackfillForm'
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

export function HistoryScreen() {
  const { snapshot, error } = useSnapshot()
  const groups = useMemo(() => (snapshot ? groupByDate(snapshot.logs) : []), [snapshot])

  if (!snapshot) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="text-sm text-neutral-500">読み込み中…</p>
    )
  }

  const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
  if (!actor) return <p role="alert" className="text-sm text-red-700">操作メンバーが見つかりません</p>
  const today = toJstDateString(new Date())
  const membersById = new Map(snapshot.members.map((member) => [member.id, member]))
  const choresById = new Map(snapshot.chores.map((chore) => [chore.id, chore]))
  const requestsById = new Map(snapshot.requests.map((request) => [request.id, request]))

  return (
    <div className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
      <BackfillForm snapshot={snapshot} today={today} />
      {groups.length === 0 && <p className="text-sm text-neutral-500">まだ記録がないよ</p>}
      {groups.map(([date, logs]) => (
        <section key={date} aria-label={formatDateLabel(date)}>
          <h2 className="mb-1 text-sm font-bold text-neutral-600">{formatDateLabel(date)}</h2>
          <ul className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
            {logs.map((log) => (
              <LogRow
                key={log.id}
                log={log}
                actor={actor}
                member={membersById.get(log.member_id)}
                chore={log.chore_id ? choresById.get(log.chore_id) : undefined}
                request={log.request_id ? requestsById.get(log.request_id) : undefined}
                payouts={snapshot.payouts}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
