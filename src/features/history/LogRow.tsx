import { Check, Undo2, X } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useId, useState } from 'react'
import { isMemberMonthPaid } from '../../domain/logRules'
import type { Chore, Log, Member, Payout } from '../../domain/types'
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
  payouts: readonly Payout[]
}

export function LogRow({ log, actor, member, chore, payouts }: Props) {
  const repository = useRepository()
  const [isAskingReason, setIsAskingReason] = useState(false)
  const [reason, setReason] = useState('')
  const [errorText, setErrorText] = useState<string | null>(null)
  const lockReasonId = useId()

  const title = `${chore?.icon ?? ''} ${chore?.name ?? '（削除された家事）'}`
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

  const isRejected = log.status === 'rejected'

  return (
    <li className={`border-l-4 py-1.5 pl-2 text-sm ${isRejected ? 'opacity-50' : ''}`} style={{ borderColor: member?.color }}>
      <div className="flex items-center gap-2">
        <span className={`min-w-0 flex-1 truncate font-bold ${isRejected ? 'line-through' : ''}`}>{title}</span>
        {/* 名前は出さず絵文字＋左線の色だけで誰かを示す。読み上げ・ホバー用に名前は残す */}
        <span className="shrink-0 text-base" role="img" aria-label={member?.name ?? log.member_id} title={member?.name ?? log.member_id}>{member?.emoji}</span>
        <span className="shrink-0 tabular-nums">{log.amount_yen.toLocaleString('en-US')}円</span>
        <span className={`shrink-0 rounded-full px-1.5 text-[11px] leading-5 ${status.className}`}>{status.text}</span>
        {canCancel && !isAskingReason && (
          // disabled なボタンはホバーイベントを出さないので、ロック理由のツールチップは外側の span に持たせる。
          // 行を1行に保つため理由は画面には出さず、読み上げ用に sr-only で残す
          <span className="shrink-0" title={isPaidLocked ? PAID_LOCK_REASON : undefined}>
            <IconButton icon={Undo2} label="取り消す" iconSize={16} className="h-7 w-7 btn-glass disabled:opacity-40" disabled={isPaidLocked} aria-describedby={isPaidLocked ? lockReasonId : undefined} onClick={onCancelClick} />
            {isPaidLocked && <span id={lockReasonId} className="sr-only">{PAID_LOCK_REASON}</span>}
          </span>
        )}
      </div>
      {isRejected && log.reject_reason && (
        <p className="text-xs text-neutral-600">理由：{log.reject_reason}</p>
      )}

      {isAskingReason && (
        <div className="mt-2 flex flex-col gap-2">
          <label className="text-sm">
            理由（任意）
            <input className="w-full rounded border px-2" style={{ minHeight: 'var(--tap-height)' }} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <div className="flex gap-2">
            <IconButton icon={X} label="やめる" className="flex-1 btn-glass" style={{ minHeight: 'var(--tap-height)' }} onClick={() => setIsAskingReason(false)} />
            <IconButton icon={Check} label="取り消しを確定" className="flex-1 btn-primary" style={{ minHeight: 'var(--tap-height)' }} onClick={() => void cancel()} />
          </div>
        </div>
      )}
      {errorText && <p role="alert" className="mt-1 text-xs text-red-700">{errorText}</p>}
    </li>
  )
}
