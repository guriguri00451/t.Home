import { ListTodo } from 'lucide-react'
import { IconHeading } from '../../components/IconButton'
import { useEffect, useRef, useState } from 'react'
import { amountForLog } from '../../domain/amounts'
import { dutiesOnWeekday, weekdayOf } from '../../domain/duties'
import { prepareLogInsert } from '../../domain/logRules'
import type { Chore, DateString, Log } from '../../domain/types'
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

const OPTIMISTIC_ID_PREFIX = 'optimistic-'
/** 成功したのに実データが現れない場合に、楽観状態を捨てるまでの時間 */
const FALLBACK_DISCARD_MS = 4000

interface OptimisticLog {
  log: Log
  isSending: boolean
}
interface HiddenLog {
  isSettled: boolean
}

function dropWhere<T>(record: Record<string, T>, shouldDrop: (key: string, value: T) => boolean): Record<string, T> {
  const entries = Object.entries(record)
  const kept = entries.filter(([key, value]) => !shouldDrop(key, value))
  return kept.length === entries.length ? record : Object.fromEntries(kept)
}

function TodayBody({ snapshot, today }: { snapshot: Snapshot; today: DateString }) {
  const repository = useRepository()
  // 押した瞬間の見た目。通信が終わり実データが来たら捨てる
  const [optimisticLogs, setOptimisticLogs] = useState<Record<string, OptimisticLog>>({})
  // 取り消し中の log。実データから消えるまで隠す
  const [hiddenLogs, setHiddenLogs] = useState<Record<string, HiddenLog>>({})
  // 通信中の家事（同じ家事の二重タップ判定）。state だけだと同一 tick の連打をすり抜けるので ref でも持つ
  const [sendingKeys, setSendingKeys] = useState<ReadonlySet<string>>(new Set())
  const sendingKeysRef = useRef<Set<string>>(new Set())
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    // 実データに追いついた楽観状態を捨てる（通信中のものは結果が出るまで残す）
    const realLiveChoreIds = new Set(snapshot.logs.filter((log) => log.status !== 'rejected').map((log) => log.chore_id))
    const realLogIds = new Set(snapshot.logs.filter((log) => log.status !== 'rejected').map((log) => log.id))
    setOptimisticLogs((previous) => dropWhere(previous, (choreId, entry) => !entry.isSending && realLiveChoreIds.has(choreId)))
    setHiddenLogs((previous) => dropWhere(previous, (logId, entry) => entry.isSettled && !realLogIds.has(logId)))
  }, [snapshot])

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
  const realLiveLogOf = (choreId: string) =>
    todayLogs.find((log) => log.chore_id === choreId && log.status !== 'rejected' && !hiddenLogs[log.id])
  // 実データがあればそれを優先する。無いあいだは楽観的な log を見せる
  const liveLogOf = (choreId: string) => realLiveLogOf(choreId) ?? optimisticLogs[choreId]?.log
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
    (log) => log.status === 'pending' && log.member_id === actor.id && log.log_date !== today && !hiddenLogs[log.id],
  )
  const choreNamesById = new Map(snapshot.chores.map((chore) => [chore.id, chore.name]))
  const choreIconsById = new Map(snapshot.chores.map((chore) => [chore.id, chore.icon]))

  /** 家事（または log）ごとに通信中を持つ。同じ key の二重実行だけ弾き、別の key は並行して走らせる */
  async function run(key: string, handlers: { begin: () => void; rollback: () => void; commit: () => void }, action: () => Promise<string | null>) {
    if (sendingKeysRef.current.has(key)) return
    sendingKeysRef.current.add(key)
    setSendingKeys(new Set(sendingKeysRef.current))
    setErrorMessage(null)
    handlers.begin()
    try {
      setFeedback(await action())
      handlers.commit()
    } catch (cause) {
      handlers.rollback()
      setFeedback(null)
      if (cause instanceof DuplicateLogError) {
        const name = namesById.get(cause.existing.member_id) ?? '誰か'
        setErrorMessage(`${name}がやったよ`)
      } else {
        setErrorMessage(cause instanceof Error ? cause.message : String(cause))
      }
    } finally {
      sendingKeysRef.current.delete(key)
      setSendingKeys(new Set(sendingKeysRef.current))
    }
  }

  const recordChore = (chore: Chore) => {
    const now = new Date().toISOString()
    // 金額と status はドメインの判定をそのまま借りる（既存 log・支払いは見ないので、重複などは Repository 側に任せる）
    const prepared = prepareLogInsert({
      actor, target: actor, household: snapshot.household, chore, logDate: today, today, now,
      existingLogs: [], payouts: [], duties: snapshot.duties,
    })
    const choreId = chore.id
    const optimistic: Log | null = prepared.ok ? { ...prepared.draft, id: `optimistic-${choreId}`, created_at: now } : null
    return run(
      choreId,
      {
        begin: () => optimistic && setOptimisticLogs((previous) => ({ ...previous, [choreId]: { log: optimistic, isSending: true } })),
        rollback: () => setOptimisticLogs((previous) => dropWhere(previous, (id) => id === choreId)),
        commit: () => {
          setOptimisticLogs((previous) => (previous[choreId] ? { ...previous, [choreId]: { ...previous[choreId], isSending: false } } : previous))
          // 実データが届かなかったときの保険
          setTimeout(() => setOptimisticLogs((previous) => dropWhere(previous, (id) => id === choreId)), FALLBACK_DISCARD_MS)
        },
      },
      async () => {
        const log = await repository.recordLog({ choreId, logDate: today })
        if (log.status === 'pending') return '送信したよ！ 確認されるまで待ってね'
        // 親はカード側の「+50円」で結果が分かるので、バナーは重複になるだけ
        return isParent ? null : `承認されたよ +${formatYen(log.amount_yen)}`
      },
    )
  }
  const cancelLog = (key: string, logId: string) =>
    run(
      key,
      {
        begin: () => setHiddenLogs((previous) => ({ ...previous, [logId]: { isSettled: false } })),
        rollback: () => setHiddenLogs((previous) => dropWhere(previous, (id) => id === logId)),
        commit: () => {
          setHiddenLogs((previous) => (previous[logId] ? { ...previous, [logId]: { isSettled: true } } : previous))
          setTimeout(() => setHiddenLogs((previous) => dropWhere(previous, (id) => id === logId)), FALLBACK_DISCARD_MS)
        },
      },
      async () => {
        await repository.cancelLog(logId)
        // カードが残りに戻るのが結果なので、バナーは出さない（お祝いの🎉が付いてしまうため）
        return null
      },
    )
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
                isSending={log.id.startsWith(OPTIMISTIC_ID_PREFIX)}
                onCancel={(logId) => void cancelLog(chore.id, logId)}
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
              isSending={sendingKeys.has(chore.id)}
              onPress={() => void recordChore(chore)}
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
            onCancel={() => void cancelLog(log.id, log.id)}
          />
        ))}
      </section>
    </div>
  )
}
