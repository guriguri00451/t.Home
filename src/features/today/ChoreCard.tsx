import { Undo2 } from 'lucide-react'
import { useId } from 'react'
import { IconButton } from '../../components/IconButton'
import type { Chore, Log } from '../../domain/types'
import { formatYen } from './format'

/** 今日の当番の表示用。当番がいない家事は undefined */
export interface DutyLabel {
  isMine: boolean
  memberName: string
}

interface TaskCardProps {
  icon: string
  title: string
  amountYen: number
  /** タイトル下の小さな補足（当番・期限など）。強調したいときは isHighlight */
  caption?: string
  isHighlight?: boolean
  /** 却下・差し戻しの理由など、カードの下に出す注意書き */
  warning?: string
  ariaLabel: string
  /** 取り消しなどの通信中。押せなくはせず、小さな表示だけ出す（二重タップは呼び出し側で無視する） */
  isSending?: boolean
  onPress: () => void
}

/** 家事もお願いも、まだ誰もやっていないものはこの1種類のカードで見せる */
export function TaskCard({ icon, title, amountYen, caption, isHighlight, warning, ariaLabel, isSending, onPress }: TaskCardProps) {
  // 注意書きはボタンの中にあるが aria-label が読み上げ名を上書きするので、説明として別に結び付ける
  const warningId = useId()
  return (
    <div>
      <button
        type="button"
        onClick={onPress}
        aria-label={ariaLabel}
        aria-describedby={warning ? warningId : undefined}
        className="glass-card flex w-full items-center gap-3 rounded-full py-1.5 pr-2 pl-1.5 text-left transition-transform duration-100 ease-out active:scale-[0.98]"
        style={{ minHeight: 'var(--tap-height)' }}
      >
        <span
          aria-hidden
          className="glass-bubble grid h-11 w-11 shrink-0 place-items-center rounded-full text-2xl"
          style={{ background: 'color-mix(in srgb, var(--accent) 14%, white)' }}
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-bold">{title}</span>
          {caption && (
            <span className={`text-xs ${isHighlight ? 'font-bold text-[var(--accent)]' : 'text-[var(--ink-soft)]'}`}>{caption}</span>
          )}
          {warning && <span id={warningId} className="text-xs font-bold text-red-700">{warning}</span>}
        </span>
        {isSending && <SendingLabel />}
        <span className="coin-chip text-sm">{formatYen(amountYen)}</span>
      </button>
    </div>
  )
}

function SendingLabel() {
  return <span className="text-xs text-[var(--ink-soft)]">送信中…</span>
}

interface DoneCardProps {
  icon: string
  title: string
  /** タイトル下の状態表示（確認待ち・誰がやったか） */
  status: string
  amountYen: number
  /** 自分の承認済みの分だけ「+50円」と強調する */
  isGain?: boolean
  /** 確認待ちなら点線の「待」はんこ、それ以外は「済」 */
  isPending: boolean
  testId?: string
  onCancel?: () => void
  cancelLabel?: string
  /** 送信中の楽観表示。取り消しは実データが来るまで押せない（まだ id が仮のため） */
  isSending?: boolean
}

/**
 * 記録済み。未完了の TaskCard と同じ形のまま、暗い色にして「もう済んだ」と分かるようにする。
 * 並びが変わっても形が揃っていれば、目が迷わない。
 */
export function DoneCard({ icon, title, status, amountYen, isGain, isPending, testId, onCancel, cancelLabel, isSending }: DoneCardProps) {
  return (
    <div
      data-testid={testId}
      className="glass-card glass-card-done flex items-center gap-3 rounded-full py-1.5 pr-1.5 pl-1.5 text-[var(--ink-soft)]"
      style={{ minHeight: 'var(--tap-height)' }}
    >
      <span aria-hidden className="glass-bubble grid h-11 w-11 shrink-0 place-items-center rounded-full text-2xl">
        <span className="opacity-50 grayscale">{icon}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-bold">{title}</span>
        <span className="text-xs">{status}</span>
      </span>
      {isSending && <SendingLabel />}
      <span className="text-sm font-bold tabular-nums" style={isGain ? { color: 'var(--accent)' } : undefined}>
        {isGain ? '+' : ''}{formatYen(amountYen)}
      </span>
      {/* 承認済みは「済」、確認待ちは点線の「待」。通帳に押すはんこに見立てている */}
      <span aria-hidden className="hanko" data-pending={isPending}>{isPending ? '待' : '済'}</span>
      {onCancel && (
        <IconButton
          icon={Undo2}
          label={cancelLabel ?? '取り消す'}
          iconSize={18}
          disabled={isSending}
          onClick={onCancel}
          className="glass-bubble rounded-full text-[var(--ink)]"
          style={{ minHeight: 40, minWidth: 40 }}
        />
      )}
    </div>
  )
}

interface DoneChoreProps {
  chore: Chore
  log: Log
  actorId: string
  actorIsParent: boolean
  recorderName: string | undefined
  isSending?: boolean
  onCancel: (logId: string) => void
}

export function DoneChoreCard({ chore, log, actorId, actorIsParent, recorderName, isSending, onCancel }: DoneChoreProps) {
  const isMine = log.member_id === actorId
  const isPending = log.status === 'pending'
  // 子が戻せるのは自分の確認待ちだけ。親は自分の記録なら承認済みでも戻せる（Repository 側のルールと揃えている）
  const canUndo = isMine && (isPending || actorIsParent)
  return (
    <DoneCard
      icon={chore.icon}
      title={chore.name}
      testId={`chore-card-${chore.id}`}
      status={choreStatus({ isPending, isMine, actorIsParent, name: recorderName ?? '誰か' })}
      amountYen={log.amount_yen}
      isGain={isMine && !isPending}
      isPending={isPending}
      onCancel={canUndo ? () => onCancel(log.id) : undefined}
      isSending={isSending}
    />
  )
}

function choreStatus({ isPending, isMine, actorIsParent, name }: { isPending: boolean; isMine: boolean; actorIsParent: boolean; name: string }): string {
  if (isPending) return isMine ? '確認待ち' : `${name}がやったよ ・ 確認待ち`
  if (isMine) return actorIsParent ? '記録したよ' : '承認されたよ'
  return `${name}がやったよ`
}
