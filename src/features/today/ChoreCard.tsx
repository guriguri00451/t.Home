import { Undo2 } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import type { Chore, Log } from '../../domain/types'
import { formatYen } from './format'

interface Props {
  chore: Chore
  /** 今日・却下以外の記録。なければ未完了 */
  log: Log | undefined
  /** 今日の最新の却下記録（再記録できる状態で理由を見せる） */
  rejectedLog: Log | undefined
  actorId: string
  actorIsParent: boolean
  recorderName: string | undefined
  isBusy: boolean
  onRecord: (choreId: string) => void
  onCancel: (logId: string) => void
}

export function ChoreCard({ chore, log, rejectedLog, actorId, actorIsParent, recorderName, isBusy, onRecord, onCancel }: Props) {
  if (!log) {
    return (
      <div>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onRecord(chore.id)}
          aria-label={`${chore.name}を記録する（${formatYen(chore.amount_yen)}）`}
          className="flex w-full items-center gap-3 rounded-2xl border-2 bg-white px-4 text-left shadow-sm active:scale-[0.98]"
          style={{ minHeight: 'var(--tap-height)', borderColor: 'var(--accent)' }}
        >
          <span className="text-3xl" aria-hidden>{chore.icon}</span>
          <span className="flex-1 text-lg font-bold">{chore.name}</span>
          <span className="font-bold" style={{ color: 'var(--accent)' }}>{formatYen(chore.amount_yen)}</span>
        </button>
        {rejectedLog && (
          <p className="mt-1 px-2 text-xs text-red-700">
            却下されました{rejectedLog.reject_reason ? `：${rejectedLog.reject_reason}` : ''}。もう一度記録できます
          </p>
        )}
      </div>
    )
  }

  const isMine = log.member_id === actorId
  const isPending = log.status === 'pending'
  return (
    <div
      data-testid={`chore-card-${chore.id}`}
      className="flex items-center gap-3 rounded-2xl bg-neutral-100 px-4 py-3 opacity-90"
      style={{ minHeight: 'var(--tap-height)' }}
    >
      <span className="text-3xl opacity-60" aria-hidden>{chore.icon}</span>
      <div className="flex-1">
        <p className="font-bold text-neutral-700">{chore.name}</p>
        <CardStatus log={log} isMine={isMine} actorIsParent={actorIsParent} recorderName={recorderName} />
      </div>
      {isMine && isPending && (
        <IconButton
          icon={Undo2}
          label="取り消す"
          disabled={isBusy}
          onClick={() => onCancel(log.id)}
          className="rounded-lg border border-neutral-400 bg-white px-3"
          style={{ minHeight: 44, minWidth: 44 }}
        />
      )}
    </div>
  )
}

function CardStatus({ log, isMine, actorIsParent, recorderName }: { log: Log; isMine: boolean; actorIsParent: boolean; recorderName: string | undefined }) {
  const name = recorderName ?? '誰か'
  if (log.status === 'pending') {
    return (
      <p className="text-sm text-amber-800">
        {isMine ? '確認待ち' : `${name}がやったよ ・ 確認待ち`}
        {isMine && <span className="ml-1 text-neutral-500">{formatYen(log.amount_yen)}</span>}
      </p>
    )
  }
  if (isMine && actorIsParent) {
    return (
      <p className="text-sm text-neutral-700">
        {name}がやった ・ {formatYen(log.amount_yen)} <span className="font-bold" style={{ color: 'var(--accent)' }}>+{formatYen(log.amount_yen)}</span>
      </p>
    )
  }
  if (isMine) {
    return (
      <p className="text-sm text-neutral-700">
        承認されたよ <span className="font-bold" style={{ color: 'var(--accent)' }}>+{formatYen(log.amount_yen)}</span>
      </p>
    )
  }
  return <p className="text-sm text-neutral-700">{name}がやったよ ・ {formatYen(log.amount_yen)}</p>
}
