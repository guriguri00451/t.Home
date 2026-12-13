import type { Log, Request } from '../../domain/types'
import { formatYen } from './format'

interface Props {
  openRequests: Request[]
  /** 自分が報告した確認待ちの依頼 */
  reportedRequests: Request[]
  /** 今日承認された自分の依頼ログ */
  approvedLogs: Array<{ log: Log; title: string }>
  /** 依頼 id → 直近の却下ログ（再募集された依頼に理由を出す） */
  rejectedByRequestId: Map<string, Log>
  isBusy: boolean
  onReport: (requestId: string) => void
  onCancelReport: (requestId: string) => void
}

export function RequestSection({ openRequests, reportedRequests, approvedLogs, rejectedByRequestId, isBusy, onReport, onCancelReport }: Props) {
  if (openRequests.length + reportedRequests.length + approvedLogs.length === 0) return null
  return (
    <section aria-label="お願い" className="space-y-2">
      <h2 className="text-base font-bold">お願い</h2>
      {openRequests.map((request) => {
        const rejected = rejectedByRequestId.get(request.id)
        return (
          <div key={request.id} className="rounded-2xl border border-neutral-200 bg-white p-3">
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <p className="font-bold">{request.title}</p>
                <p className="text-sm text-neutral-600">
                  {formatYen(request.reward_yen)}
                  {request.due_date && <span className="ml-2">期限 {request.due_date.slice(5).replace('-', '/')}</span>}
                </p>
                {request.note && <p className="text-xs text-neutral-500">{request.note}</p>}
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onReport(request.id)}
                aria-label={`${request.title}をやった！`}
                className="rounded-xl px-4 font-bold text-white"
                style={{ minHeight: 'var(--tap-height)', background: 'var(--accent)' }}
              >
                やった！
              </button>
            </div>
            {rejected && (
              <p className="mt-1 text-xs text-red-700">
                差し戻されました{rejected.reject_reason ? `：${rejected.reject_reason}` : ''}
              </p>
            )}
          </div>
        )
      })}
      {reportedRequests.map((request) => (
        <div key={request.id} className="flex items-center gap-3 rounded-2xl bg-neutral-100 p-3">
          <div className="flex-1">
            <p className="font-bold text-neutral-700">{request.title}</p>
            <p className="text-sm text-amber-800">確認待ち <span className="text-neutral-500">{formatYen(request.reward_yen)}</span></p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onCancelReport(request.id)}
            aria-label={`${request.title}の報告を取り消す`}
            className="rounded-lg border border-neutral-400 bg-white px-3 text-sm"
            style={{ minHeight: 44 }}
          >
            取り消す
          </button>
        </div>
      ))}
      {approvedLogs.map(({ log, title }) => (
        <div key={log.id} className="rounded-2xl bg-neutral-100 p-3">
          <p className="font-bold text-neutral-700">{title}</p>
          <p className="text-sm text-neutral-700">
            承認されたよ <span className="font-bold" style={{ color: 'var(--accent)' }}>+{formatYen(log.amount_yen)}</span>
          </p>
        </div>
      ))}
    </section>
  )
}
