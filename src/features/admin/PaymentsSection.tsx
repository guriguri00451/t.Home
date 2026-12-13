import { HandCoins, Undo2 } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useState } from 'react'
import { useRepository } from '../../hooks'
import type { PendingResolution, Snapshot } from '../../repository'
import { monthOf, toJstDateString } from '../../lib/jst'
import { summarizeMonth } from '../../domain/summary'
import { ConfirmDialog } from './ConfirmDialog'
import { errorMessage, formatYen } from './format'

const BUTTON_HEIGHT = { minHeight: 'var(--tap-height)' }

function formatMonth(month: string): string {
  return `${month.slice(0, 4)}年${Number(month.slice(5, 7))}月`
}

function formatPaidAt(isoTimestamp: string): string {
  return new Date(isoTimestamp).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** 記録か支払いのある月＋今月。画面側に「今」の時計を持ち込まず、データから選べる月を決める */
function selectableMonths(snapshot: Snapshot): string[] {
  const months = new Set<string>([monthOf(toJstDateString(new Date()))])
  for (const log of snapshot.logs) months.add(monthOf(log.log_date))
  for (const payout of snapshot.payouts) months.add(monthOf(payout.month))
  return [...months].sort().reverse()
}

type Dialog = { type: 'pending'; memberId: string } | { type: 'cancel'; memberId: string }

export function PaymentsSection({ snapshot }: { snapshot: Snapshot }) {
  const repository = useRepository()
  const months = selectableMonths(snapshot)
  // 既定は記録がある最新の月。記録がなければ今月
  const latestLogMonth = snapshot.logs.map((log) => monthOf(log.log_date)).sort().at(-1)
  const [selectedMonth, setSelectedMonth] = useState(latestLogMonth ?? months[0])
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  const summary = summarizeMonth({ ...snapshot, month: selectedMonth })
  const memberOf = (memberId: string) => snapshot.members.find((member) => member.id === memberId)
  const payoutOf = (memberId: string) =>
    snapshot.payouts.find((payout) => payout.member_id === memberId && monthOf(payout.month) === selectedMonth)
  const totalPendingCount = summary.members.reduce((sum, item) => sum + item.pendingCount, 0)

  async function run(action: () => Promise<unknown>) {
    setIsBusy(true)
    setError(null)
    try {
      await action()
      setDialog(null)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setIsBusy(false)
    }
  }

  const markPaid = (memberId: string, resolution?: PendingResolution) =>
    run(() => repository.markPaid(memberId, selectedMonth, resolution))

  const dialogMember = dialog ? memberOf(dialog.memberId) : undefined
  const dialogSummary = dialog ? summary.members.find((item) => item.memberId === dialog.memberId) : undefined

  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm">
        月
        <select
          value={selectedMonth}
          onChange={(event) => setSelectedMonth(event.target.value)}
          className="rounded border border-neutral-300 px-2"
          style={BUTTON_HEIGHT}
        >
          {months.map((month) => (
            <option key={month} value={month}>{formatMonth(month)}</option>
          ))}
        </select>
      </label>

      {totalPendingCount > 0 && (
        <p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-900">
          確認待ちが{totalPendingCount}件残っています。支払う前に承認か却下を選んでください
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      <ul className="grid gap-2 lg:grid-cols-2">
        {summary.members.map((item) => {
          const member = memberOf(item.memberId)
          const payout = payoutOf(item.memberId)
          return (
            <li key={item.memberId} aria-label={member?.name} className="rounded border border-neutral-200 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-bold">{member?.emoji} {member?.name}</span>
                <span className="text-lg font-bold">{formatYen(payout ? payout.amount_yen : item.approvedTotalYen)}</span>
              </div>
              {item.pendingCount > 0 && (
                <p className="text-xs text-amber-800">確認待ち {item.pendingCount}件（{formatYen(item.pendingYen)}）</p>
              )}
              {payout ? (
                <div className="mt-2 grid gap-2">
                  <p className="text-sm">
                    支払い済み ・ {formatPaidAt(payout.paid_at)} ・ {memberOf(payout.paid_by)?.name ?? '（不明）'}
                  </p>
                  <IconButton
                    icon={Undo2}
                    label="支払いを取り消す"
                    onClick={() => setDialog({ type: 'cancel', memberId: item.memberId })}
                    className="rounded border border-neutral-300 px-3"
                    style={BUTTON_HEIGHT}
                  />
                </div>
              ) : (
                <IconButton
                  icon={HandCoins}
                  label="支払い済みにする"
                  disabled={isBusy}
                  onClick={() => (item.pendingCount > 0 ? setDialog({ type: 'pending', memberId: item.memberId }) : void markPaid(item.memberId))}
                  className="mt-2 w-full rounded bg-[var(--accent)] font-bold text-white disabled:opacity-50"
                  style={BUTTON_HEIGHT}
                />
              )}
            </li>
          )
        })}
      </ul>

      {dialog?.type === 'cancel' && (
        <ConfirmDialog
          title="支払いを取り消す"
          confirmLabel="取り消す"
          onConfirm={() => void run(() => repository.cancelPayout(dialog.memberId, selectedMonth))}
          onCancel={() => setDialog(null)}
          isBusy={isBusy}
        >
          <p>{dialogMember?.name}さんの{formatMonth(selectedMonth)}分の支払い済みを取り消します。</p>
        </ConfirmDialog>
      )}

      {dialog?.type === 'pending' && dialogSummary && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
          <div role="dialog" aria-modal="true" aria-label="確認待ちが残っています" className="w-full max-w-sm rounded-lg bg-white p-4 shadow-lg">
            <h2 className="text-base font-bold">確認待ちが残っています</h2>
            <p className="mt-2 text-sm">
              {dialogMember?.name}さんの{formatMonth(selectedMonth)}に確認待ちが{dialogSummary.pendingCount}件（{formatYen(dialogSummary.pendingYen)}）あります。
            </p>
            <div className="mt-4 grid gap-2">
              <button type="button" disabled={isBusy} onClick={() => void markPaid(dialog.memberId, 'approve_pending')} className="rounded bg-[var(--accent)] px-3 font-bold text-white disabled:opacity-50" style={BUTTON_HEIGHT}>
                まとめて承認して支払い
              </button>
              <button type="button" disabled={isBusy} onClick={() => void markPaid(dialog.memberId, 'reject_pending')} className="rounded bg-red-700 px-3 font-bold text-white disabled:opacity-50" style={BUTTON_HEIGHT}>
                却下して支払い
              </button>
              <button type="button" onClick={() => setDialog(null)} className="rounded border border-neutral-300 px-3" style={BUTTON_HEIGHT}>
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
