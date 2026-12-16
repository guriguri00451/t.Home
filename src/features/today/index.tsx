import { ListTodo } from 'lucide-react'
import { IconHeading } from '../../components/IconButton'
import { useState } from 'react'
import { amountForLog } from '../../domain/amounts'
import { dutiesOnWeekday, weekdayOf } from '../../domain/duties'
import type { Chore, DateString } from '../../domain/types'
import { useRepository, useSnapshot } from '../../hooks'
import { DuplicateLogError } from '../../repository'
import type { Snapshot } from '../../repository'
import { toJstDateString } from '../../lib/jst'
import { DoneCard, DoneChoreCard, TaskCard } from './ChoreCard'
import type { DutyLabel } from './ChoreCard'
import { formatDateLabel, formatMonthDay, formatYen } from './format'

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

  // 「1回だけ」の家事は、今日より前に誰かがやっていたら終わったものとして出さない
  const isOnceDoneEarlier = (chore: Chore) =>
    chore.schedule?.kind === 'once' &&
    snapshot.logs.some((log) => log.chore_id === chore.id && log.status !== 'rejected' && log.log_date !== today)
  const activeChores = snapshot.chores.filter((chore) => chore.is_active && !isOnceDoneEarlier(chore))
  const sortedChores = [...activeChores].sort((a, b) => a.sort_order - b.sort_order)

  const todayLogs = snapshot.logs.filter((log) => log.log_date === today)
  const liveLogOf = (choreId: string) => todayLogs.find((log) => log.chore_id === choreId && log.status !== 'rejected')
  const rejectedLogOf = (choreId: string) =>
    todayLogs.filter((log) => log.chore_id === choreId && log.status === 'rejected' && log.member_id === actor.id).at(-1)
  const todayDutyByChoreId = new Map(
    dutiesOnWeekday(snapshot.duties, snapshot.chores, weekdayOf(today)).map((duty) => [duty.chore_id, duty.member_id]),
  )
  const dutyOf = (choreId: string): DutyLabel | undefined => {
    const memberId = todayDutyByChoreId.get(choreId)
    if (!memberId) return undefined
    return { isMine: memberId === actor.id, memberName: namesById.get(memberId) ?? '誰か' }
  }
  const captionOf = (chore: Chore, duty: DutyLabel | undefined) => {
    const dutyText = duty && (duty.isMine ? '今日はあなたの当番' : `当番：${duty.memberName}`)
    const onceText = chore.schedule?.kind === 'once' ? `1回だけ（${formatMonthDay(chore.schedule.date)}）` : undefined
    return [onceText, dutyText].filter(Boolean).join(' ・ ') || undefined
  }
  const amountOf = (choreId: string) =>
    amountForLog({ household: snapshot.household, duties: snapshot.duties, choreId, memberId: actor.id, logDate: today })
  const isComplete = sortedChores.length > 0 && sortedChores.every((chore) => liveLogOf(chore.id))

  const olderPendingLogs = snapshot.logs.filter(
    (log) => log.status === 'pending' && log.member_id === actor.id && log.log_date !== today,
  )
  const choreNamesById = new Map(snapshot.chores.map((chore) => [chore.id, chore.name]))
  const choreIconsById = new Map(snapshot.chores.map((chore) => [chore.id, chore.icon]))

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
      // 親はカード側の「+50円」で結果が分かるので、バナーは重複になるだけ
      return isParent ? null : `承認されたよ +${formatYen(log.amount_yen)}`
    })
  const cancelLog = (logId: string) =>
    run(async () => {
      await repository.cancelLog(logId)
      // カードが残りに戻るのが結果なので、バナーは出さない（お祝いの🎉が付いてしまうため）
      return null
    })
  // 自分の当番を先頭に。それ以外は sort_order の順を保つ（sort は安定）。
  // 済んだかどうかでは並べ替えない：記録した瞬間にカードが動くと、続けてタップしたとき別の家事を押してしまうため
  const orderedChores = [...sortedChores].sort(
    (a, b) => Number(dutyOf(b.id)?.isMine ?? false) - Number(dutyOf(a.id)?.isMine ?? false),
  )
  const remainingCount = orderedChores.filter((chore) => !liveLogOf(chore.id)).length

  return (
    <div className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
      <header className="flex items-center gap-2">
        <span className="text-sm text-neutral-600">{formatDateLabel(today)}</span>
        <span className="ml-auto rounded-full px-2.5 py-0.5 text-xs font-bold text-white" style={{ background: actor.color }}>
          {actor.emoji} {actor.name}
        </span>
      </header>


      <div aria-live="polite" role="status">
        {feedback && (
          <p className="rounded-lg px-3 py-1.5 text-center text-sm font-bold" style={{ background: 'color-mix(in srgb, var(--accent) 15%, white)' }}>
            {!isParent && '🎉 '}
            {feedback}
          </p>
        )}
      </div>
      {errorMessage && <p role="alert" className="rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-800">{errorMessage}</p>}

      <section aria-label="今日の家事" className="flex flex-col gap-2">
        <IconHeading icon={ListTodo}>
          今日の家事 <span className="text-sm font-normal text-neutral-500">残り {remainingCount}</span>
        </IconHeading>
        {isComplete && (
          <p className="rounded-2xl border-2 border-[var(--coin)] bg-[#fff6dc] px-3 py-2 text-center text-sm font-extrabold text-[#5a3c05]">
            {isParent ? '今日の家事コンプリート！' : '🎊 今日の家事コンプリート！'}
          </p>
        )}
        {orderedChores.map((chore) => {
          const log = liveLogOf(chore.id)
          if (log) {
            return (
              <DoneChoreCard
                key={chore.id}
                chore={chore}
                log={log}
                actorId={actor.id}
                actorIsParent={isParent}
                recorderName={namesById.get(log.member_id)}
                isBusy={isBusy}
                onCancel={cancelLog}
              />
            )
          }
          const duty = dutyOf(chore.id)
          const rejectedLog = rejectedLogOf(chore.id)
          return (
            <TaskCard
              key={chore.id}
              icon={chore.icon}
              title={chore.name}
              amountYen={amountOf(chore.id)}
              caption={captionOf(chore, duty)}
              isHighlight={duty?.isMine}
              warning={rejectedLog && `却下されました${rejectedLog.reject_reason ? `：${rejectedLog.reject_reason}` : ''}。もう一度記録できます`}
              ariaLabel={`${chore.name}を記録する（${formatYen(amountOf(chore.id))}）`}
              isBusy={isBusy}
              onPress={() => void recordChore(chore.id)}
            />
          )
        })}
        {olderPendingLogs.map((log) => (
          <DoneCard
            key={log.id}
            icon={choreIconsById.get(log.chore_id) ?? '📝'}
            title={choreNamesById.get(log.chore_id) ?? '家事'}
            status={`${log.log_date.slice(5).replace('-', '/')} ・ 確認待ち`}
            amountYen={log.amount_yen}
            isPending
            onCancel={() => void cancelLog(log.id)}
            isBusy={isBusy}
          />
        ))}
      </section>
    </div>
  )
}
