import { Plus } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useState } from 'react'
import type { Snapshot } from '../../repository'
import { DuplicateLogError, RepositoryError } from '../../repository'
import { useRepository } from '../../hooks'
import type { DateString } from '../../domain/types'
import { backfillDates, formatDateLabel } from './dates'

interface Props {
  snapshot: Snapshot
  today: DateString
}

const fieldClass = 'w-full rounded border px-2 bg-white'

export function BackfillForm({ snapshot, today }: Props) {
  const repository = useRepository()
  const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
  const isParent = actor?.role === 'parent'
  const [logDate, setLogDate] = useState(today)
  const [targetMemberId, setTargetMemberId] = useState(snapshot.actorMemberId)
  const [choreId, setChoreId] = useState('')
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // 子は自分固定。個人の家事は持ち主の分だけ出す（サーバー側でも弾かれるが、選べない方が親切）
  const targetId = isParent ? targetMemberId : snapshot.actorMemberId
  const chores = snapshot.chores.filter(
    (chore) => chore.is_active && (chore.owner_member_id === null || chore.owner_member_id === targetId),
  )
  const selectedChoreId = chores.some((chore) => chore.id === choreId) ? choreId : ''
  const activeMembers = snapshot.members.filter((member) => member.is_active)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedChoreId) return
    setIsSubmitting(true)
    setMessage(null)
    try {
      await repository.recordLog({
        choreId: selectedChoreId,
        logDate,
        ...(isParent ? { memberId: targetId } : {}),
      })
      setMessage({ kind: 'ok', text: '記録したよ' })
      setChoreId('')
    } catch (cause) {
      setMessage({ kind: 'error', text: describeError(cause, snapshot) })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-bold" style={{ minHeight: 'var(--tap-height)' }}>
        押し忘れを後から記録する
      </summary>
      <form className="mt-2 flex flex-col gap-2" onSubmit={(event) => void submit(event)}>
        <label className="text-sm">
          日付
          <select className={fieldClass} style={{ minHeight: 'var(--tap-height)' }} value={logDate} onChange={(event) => setLogDate(event.target.value)}>
            {backfillDates(today).map((date) => (
              <option key={date} value={date}>
                {formatDateLabel(date)}
              </option>
            ))}
          </select>
        </label>
        {isParent && (
          <label className="text-sm">
            やった人
            <select className={fieldClass} style={{ minHeight: 'var(--tap-height)' }} value={targetMemberId} onChange={(event) => setTargetMemberId(event.target.value)}>
              {activeMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.emoji} {member.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-sm">
          家事
          <select className={fieldClass} style={{ minHeight: 'var(--tap-height)' }} value={selectedChoreId} onChange={(event) => setChoreId(event.target.value)}>
            <option value="">選んでね</option>
            {chores.map((chore) => (
              <option key={chore.id} value={chore.id}>
                {chore.icon} {chore.name}（{chore.amount_yen.toLocaleString('en-US')}円）
              </option>
            ))}
          </select>
        </label>
        <IconButton
          type="submit"
          icon={Plus}
          label="記録する"
          className="rounded-lg font-bold text-white disabled:opacity-40"
          style={{ minHeight: 'var(--tap-height)', background: 'var(--accent)' }}
          disabled={!selectedChoreId || isSubmitting}
        />
        {message && (
          <p role="status" className={`text-sm ${message.kind === 'error' ? 'text-red-700' : 'text-green-800'}`}>
            {message.text}
          </p>
        )}
      </form>
    </details>
  )
}

function describeError(cause: unknown, snapshot: Snapshot): string {
  if (cause instanceof DuplicateLogError) {
    const who = snapshot.members.find((member) => member.id === cause.existing.member_id)?.name ?? '誰か'
    return `${who}がもう記録しているよ`
  }
  if (cause instanceof RepositoryError) {
    if (cause.code === 'paid_locked') return 'その月は支払い済みなので記録できません'
    if (cause.code === 'out_of_range') return '記録できるのは今日から7日前までです'
    return cause.message
  }
  return `記録できませんでした：${cause instanceof Error ? cause.message : String(cause)}`
}
