import { Hourglass, Undo2, User, Users } from 'lucide-react'
import { IconButton, IconHeading } from '../../components/IconButton'
import { useState } from 'react'
import { canReport } from '../../domain/requests'
import { summarizeMonth } from '../../domain/summary'
import type { DateString, Log } from '../../domain/types'
import { useRepository, useSnapshot } from '../../hooks'
import { DuplicateLogError } from '../../repository'
import type { Snapshot } from '../../repository'
import { monthOf, toJstDateString } from '../../lib/jst'
import { ChoreCard } from './ChoreCard'
import { formatDateLabel, formatYen } from './format'
import { MonthTotal } from './MonthTotal'
import { RequestSection } from './RequestSection'

interface Props {
  /** テストで Repository の clock と揃えるための上書き。通常は端末の JST の今日 */
  today?: DateString
}

export function TodayScreen({ today }: Props = {}) {
  const { snapshot, error } = useSnapshot()
  if (!snapshot) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="text-sm text-neutral-500">読み込み中…</p>
    )
  }
  return <TodayBody snapshot={snapshot} today={today ?? toJstDateString(new Date())} />
}

function TodayBody({ snapshot, today }: { snapshot: Snapshot; today: DateString }) {
  const repository = useRepository()
  const [isBusy, setIsBusy] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
  if (!actor) return <p role="alert" className="text-sm text-red-700">操作するメンバーが見つかりません</p>

  const isParent = actor.role === 'parent'
  const namesById = new Map(snapshot.members.map((member) => [member.id, member.name]))
  const summary = summarizeMonth({ ...snapshot, month: monthOf(today) }).members.find((item) => item.memberId === actor.id)

  const activeChores = snapshot.chores.filter((chore) => chore.is_active)
  const familyChores = activeChores.filter((chore) => chore.owner_member_id === null).sort((a, b) => a.sort_order - b.sort_order)
  const ownChores = activeChores.filter((chore) => chore.owner_member_id === actor.id).sort((a, b) => a.sort_order - b.sort_order)

  const todayLogs = snapshot.logs.filter((log) => log.log_date === today && log.chore_id !== null)
  const liveLogOf = (choreId: string) => todayLogs.find((log) => log.chore_id === choreId && log.status !== 'rejected')
  const rejectedLogOf = (choreId: string) =>
    todayLogs.filter((log) => log.chore_id === choreId && log.status === 'rejected' && log.member_id === actor.id).at(-1)
  const isComplete = familyChores.length > 0 && familyChores.every((chore) => liveLogOf(chore.id))

  const olderPendingLogs = snapshot.logs.filter(
    (log) => log.status === 'pending' && log.member_id === actor.id && log.chore_id !== null && log.log_date !== today,
  )
  const choreNamesById = new Map(snapshot.chores.map((chore) => [chore.id, chore.name]))

  const openRequests = snapshot.requests.filter((request) => canReport(request, actor))
  const reportedRequests = snapshot.requests.filter((request) => request.status === 'reported' && request.claimed_by === actor.id)
  const requestTitlesById = new Map(snapshot.requests.map((request) => [request.id, request.title]))
  const approvedRequestLogs = snapshot.logs
    .filter((log) => log.request_id !== null && log.member_id === actor.id && log.status === 'approved' && log.log_date === today)
    .map((log) => ({ log, title: requestTitlesById.get(log.request_id ?? '') ?? 'お願い' }))
  const rejectedByRequestId = new Map<string, Log>()
  for (const log of snapshot.logs) {
    if (log.request_id !== null && log.status === 'rejected' && log.member_id === actor.id) {
      rejectedByRequestId.set(log.request_id, log)
    }
  }

  async function run(action: () => Promise<string | null>) {
    setIsBusy(true)
    setErrorMessage(null)
    try {
      setFeedback(await action())
    } catch (cause) {
      if (cause instanceof DuplicateLogError) {
        const name = namesById.get(cause.existing.member_id) ?? '誰か'
        setFeedback(null)
        setErrorMessage(`${name}がやったよ`)
      } else {
        setFeedback(null)
        setErrorMessage(cause instanceof Error ? cause.message : String(cause))
      }
    } finally {
      setIsBusy(false)
    }
  }

  const recordChore = (choreId: string) =>
    run(async () => {
      const log = await repository.recordLog({ choreId, logDate: today })
      if (log.status === 'pending') return '送信したよ！ 確認されるまで待ってね'
      return isParent ? `+${formatYen(log.amount_yen)}` : `承認されたよ +${formatYen(log.amount_yen)}`
    })
  const cancelLog = (logId: string) =>
    run(async () => {
      await repository.cancelLog(logId)
      return '取り消したよ'
    })
  const reportRequest = (requestId: string) =>
    run(async () => {
      await repository.reportRequest(requestId)
      return '報告したよ！ 確認されるまで待ってね'
    })
  const cancelReport = (requestId: string) =>
    run(async () => {
      await repository.cancelReport(requestId)
      return '報告を取り消したよ'
    })

  const renderCard = (chore: (typeof familyChores)[number]) => {
    const log = liveLogOf(chore.id)
    return (
      <ChoreCard
        key={chore.id}
        chore={chore}
        log={log}
        rejectedLog={rejectedLogOf(chore.id)}
        actorId={actor.id}
        actorIsParent={isParent}
        recorderName={log ? namesById.get(log.member_id) : undefined}
        isBusy={isBusy}
        onRecord={recordChore}
        onCancel={cancelLog}
      />
    )
  }

  return (
    <div className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
      <header className="flex items-center gap-2">
        <span className="text-sm text-neutral-600">{formatDateLabel(today)}</span>
        <span className="ml-auto rounded-full px-3 py-1 text-sm font-bold text-white" style={{ background: actor.color }}>
          {actor.emoji} {actor.name}
        </span>
      </header>

      <MonthTotal
        approvedYen={summary?.approvedTotalYen ?? 0}
        pendingYen={summary?.pendingYen ?? 0}
        month={Number(today.slice(5, 7))}
        showPending={!isParent}
      />

      <div aria-live="polite" role="status">
        {feedback && (
          <p className="rounded-xl px-3 py-2 text-center font-bold" style={{ background: 'color-mix(in srgb, var(--accent) 15%, white)', fontSize: isParent ? '0.875rem' : '1.125rem' }}>
            {!isParent && '🎉 '}
            {feedback}
          </p>
        )}
      </div>
      {errorMessage && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{errorMessage}</p>}

      {isComplete && (
        <p className="rounded-xl bg-yellow-100 px-3 py-2 text-center font-bold text-yellow-900">
          {isParent ? '今日の家事コンプリート！' : '🎊 今日の家事コンプリート！'}
        </p>
      )}

      <section aria-label="家族の家事" className="space-y-2" style={{ gap: 'var(--page-gap)' }}>
        <IconHeading icon={Users}>家族の家事</IconHeading>
        {familyChores.map(renderCard)}
      </section>

      {ownChores.length > 0 && (
        <section aria-label="自分の家事" className="space-y-2">
          <IconHeading icon={User}>自分の家事</IconHeading>
          {ownChores.map(renderCard)}
        </section>
      )}

      {olderPendingLogs.length > 0 && (
        <section aria-label="前の日の確認待ち" className="space-y-2">
          <IconHeading icon={Hourglass}>前の日の確認待ち</IconHeading>
          {olderPendingLogs.map((log) => (
            <div key={log.id} className="flex items-center gap-3 rounded-2xl bg-neutral-100 p-3">
              <div className="flex-1">
                <p className="font-bold text-neutral-700">{choreNamesById.get(log.chore_id ?? '') ?? '家事'}</p>
                <p className="text-sm text-amber-800">{log.log_date.slice(5).replace('-', '/')} ・ 確認待ち {formatYen(log.amount_yen)}</p>
              </div>
              <IconButton
                icon={Undo2}
                label="取り消す"
                disabled={isBusy}
                onClick={() => void cancelLog(log.id)}
                className="rounded-lg border border-neutral-400 bg-white px-3"
                style={{ minHeight: 44, minWidth: 44 }}
              />
            </div>
          ))}
        </section>
      )}

      <RequestSection
        openRequests={openRequests}
        reportedRequests={reportedRequests}
        approvedLogs={approvedRequestLogs}
        rejectedByRequestId={rejectedByRequestId}
        isBusy={isBusy}
        onReport={reportRequest}
        onCancelReport={cancelReport}
      />
    </div>
  )
}
