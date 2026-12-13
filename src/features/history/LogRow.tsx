import { Check, Undo2, X } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useState } from 'react'
import { isMemberMonthPaid } from '../../domain/logRules'
import type { Chore, Log, Member, Payout, Request } from '../../domain/types'
import { useRepository } from '../../hooks'

const STATUS_LABEL: Record<Log['status'], { text: string; className: string }> = {
  pending: { text: '確認待ち', className: 'bg-amber-100 text-amber-800' },
  approved: { text: '承認済み', className: 'bg-green-100 text-green-800' },
  rejected: { text: '却下', className: 'bg-neutral-200 text-neutral-600' },
}

export const PAID_LOCK_REASON = '支払い済みの月なので変更できません'

interface Props {
  log: Log
  actor: Member
  member: Member | undefined
  chore: Chore | undefined
  request: Request | undefined
  payouts: readonly Payout[]
}

export function LogRow({ log, actor, member, chore, request, payouts }: Props) {
  const repository = useRepository()
  const [isAskingReason, setIsAskingReason] = useState(false)
  const [reason, setReason] = useState('')
  const [errorText, setErrorText] = useState<string | null>(null)

  const title = request ? request.title : `${chore?.icon ?? ''} ${chore?.name ?? '（削除された家事）'}`
  const status = STATUS_LABEL[log.status]
  const isParent = actor.role === 'parent'
  const isPaidLocked = isMemberMonthPaid(payouts, log.member_id, log.log_date)
  // 子は自分の確認待ちだけ、親は却下済み以外すべて
  const canCancel = isParent ? log.status !== 'rejected' : log.member_id === actor.id && log.status === 'pending'

  const cancel = async () => {
    setErrorText(null)
    try {
      await repository.cancelLog(log.id, isParent && reason.trim() ? reason.trim() : null)
      setIsAskingReason(false)
      setReason('')
    } catch (cause) {
      setErrorText(`取り消せませんでした：${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }

  const onCancelClick = () => {
    if (isParent) setIsAskingReason(true)
    else void cancel()
  }

  return (
    <li className={`rounded-lg border p-3 ${log.status === 'rejected' ? 'opacity-50' : ''}`} style={{ borderColor: member?.color }}>
      <div className="flex items-start justify-between gap-2">
        <p className={`font-bold ${log.status === 'rejected' ? 'line-through' : ''}`}>{title}</p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${status.className}`}>{status.text}</span>
      </div>
      <p className="text-sm text-neutral-600">
        {member?.emoji} {member?.name ?? log.member_id}・{log.amount_yen.toLocaleString('en-US')}円
      </p>
      {log.status === 'rejected' && log.reject_reason && (
        <p className="text-xs text-neutral-600">理由：{log.reject_reason}</p>
      )}

      {canCancel && !isAskingReason && (
        <div className="mt-2">
          <IconButton
            icon={Undo2}
            label="取り消す"
            className="rounded border px-3 disabled:opacity-40"
            style={{ minHeight: 'var(--tap-height)' }}
            disabled={isPaidLocked}
            onClick={onCancelClick}
          />
          {isPaidLocked && <p className="mt-1 text-xs text-neutral-600">{PAID_LOCK_REASON}</p>}
        </div>
      )}

      {isAskingReason && (
        <div className="mt-2 flex flex-col gap-2">
          <label className="text-sm">
            理由（任意）
            <input className="w-full rounded border px-2" style={{ minHeight: 'var(--tap-height)' }} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <div className="flex gap-2">
            <IconButton icon={X} label="やめる" className="flex-1 rounded border" style={{ minHeight: 'var(--tap-height)' }} onClick={() => setIsAskingReason(false)} />
            <IconButton icon={Check} label="取り消しを確定" className="flex-1 rounded font-bold text-white" style={{ minHeight: 'var(--tap-height)', background: 'var(--accent)' }} onClick={() => void cancel()} />
          </div>
        </div>
      )}
      {errorText && <p role="alert" className="mt-1 text-xs text-red-700">{errorText}</p>}
    </li>
  )
}
