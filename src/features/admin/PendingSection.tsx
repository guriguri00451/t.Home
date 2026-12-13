import { useState } from 'react'
import { useRepository } from '../../hooks'
import type { Snapshot } from '../../repository'
import { ConfirmDialog } from './ConfirmDialog'
import { errorMessage, formatYen } from './format'

export function PendingSection({ snapshot }: { snapshot: Snapshot }) {
  const repository = useRepository()
  const [error, setError] = useState<string | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [isBulkOpen, setIsBulkOpen] = useState(false)
  const [isBusy, setIsBusy] = useState(false)

  const pendingLogs = snapshot.logs
    .filter((log) => log.status === 'pending')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const totalYen = pendingLogs.reduce((sum, log) => sum + log.amount_yen, 0)

  const titleOf = (log: Snapshot['logs'][number]) =>
    snapshot.requests.find((request) => request.id === log.request_id)?.title ??
    snapshot.chores.find((chore) => chore.id === log.chore_id)?.name ??
    '（不明な家事）'

  // 通知で再取得されるので、成功時に画面側で一覧を更新する必要はない
  async function run(action: () => Promise<void>) {
    setIsBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setIsBusy(false)
    }
  }

  const reject = (logId: string) =>
    run(async () => {
      await repository.rejectLog(logId, reason.trim() === '' ? null : reason.trim())
      setRejectingId(null)
      setReason('')
    })

  const approveAll = () =>
    run(async () => {
      await repository.approveLogs(pendingLogs.map((log) => log.id))
      setIsBulkOpen(false)
    })

  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <section aria-label="承認待ちの記録">
        {error && <p role="alert" className="mb-2 text-sm text-red-700">{error}</p>}
        {pendingLogs.length === 0 ? (
          <p className="text-sm text-neutral-500">承認待ちはありません</p>
        ) : (
          <ul className="grid gap-2">
            {pendingLogs.map((log) => {
              const member = snapshot.members.find((m) => m.id === log.member_id)
              return (
                <li key={log.id} className="rounded border border-neutral-200 p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold">{member?.emoji} {member?.name} ・ {titleOf(log)}</span>
                    <span>{formatYen(log.amount_yen)}</span>
                  </div>
                  <div className="text-xs text-neutral-500">{log.log_date}</div>
                  {rejectingId === log.id ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input
                        aria-label="却下の理由（任意）"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        className="min-w-0 flex-1 rounded border border-neutral-300 px-2"
                        style={{ minHeight: 'var(--tap-height)' }}
                      />
                      <button type="button" disabled={isBusy} onClick={() => void reject(log.id)} className="rounded bg-red-700 px-3 text-white" style={{ minHeight: 'var(--tap-height)' }}>
                        却下する
                      </button>
                      <button type="button" onClick={() => setRejectingId(null)} className="rounded border border-neutral-300 px-3" style={{ minHeight: 'var(--tap-height)' }}>
                        やめる
                      </button>
                    </div>
                  ) : (
                    <div className="mt-2 flex gap-2">
                      <button type="button" disabled={isBusy} onClick={() => void run(() => repository.approveLog(log.id))} className="rounded bg-[var(--accent)] px-3 font-bold text-white" style={{ minHeight: 'var(--tap-height)' }}>
                        承認
                      </button>
                      <button type="button" onClick={() => { setRejectingId(log.id); setReason('') }} className="rounded border border-neutral-300 px-3" style={{ minHeight: 'var(--tap-height)' }}>
                        却下
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <aside className="h-fit rounded border border-neutral-200 p-3">
        <p className="text-sm">承認待ち {pendingLogs.length}件 ・ 合計 {formatYen(totalYen)}</p>
        <button
          type="button"
          disabled={pendingLogs.length === 0}
          onClick={() => setIsBulkOpen(true)}
          className="mt-2 w-full rounded bg-[var(--accent)] font-bold text-white disabled:opacity-40"
          style={{ minHeight: 'var(--tap-height)' }}
        >
          まとめて承認
        </button>
      </aside>

      {isBulkOpen && (
        <ConfirmDialog title="まとめて承認" confirmLabel="承認する" onConfirm={() => void approveAll()} onCancel={() => setIsBulkOpen(false)} isBusy={isBusy}>
          <p>{pendingLogs.length}件、合計{formatYen(totalYen)}を承認します。</p>
        </ConfirmDialog>
      )}
    </div>
  )
}
