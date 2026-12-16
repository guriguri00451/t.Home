import { formatYen, MONTHLY_GOAL_YEN } from './format'

interface Props {
  approvedYen: number
  pendingYen: number
  month: number
  showPending: boolean
}

export function MonthTotal({ approvedYen, pendingYen, month, showPending }: Props) {
  const ratio = Math.min(approvedYen / MONTHLY_GOAL_YEN, 1)
  return (
    <section aria-label="今月の合計" className="rounded-2xl p-4" style={{ background: 'color-mix(in srgb, var(--accent) 12%, white)' }}>
      <p className="text-sm text-neutral-600">{month}月の合計</p>
      <p className="text-3xl font-bold" style={{ color: 'var(--accent)' }}>
        今月 {formatYen(approvedYen)}
      </p>
      <div
        role="progressbar"
        aria-label={`${formatYen(MONTHLY_GOAL_YEN)}までの進み具合`}
        aria-valuemin={0}
        aria-valuemax={MONTHLY_GOAL_YEN}
        aria-valuenow={Math.min(approvedYen, MONTHLY_GOAL_YEN)}
        className="mt-2 h-3 overflow-hidden rounded-full bg-white"
      >
        <div className="h-full rounded-full" style={{ width: `${ratio * 100}%`, background: 'var(--accent)' }} />
      </div>
      <p className="mt-1 text-xs text-neutral-500">目標 {formatYen(MONTHLY_GOAL_YEN)}</p>
      {showPending && pendingYen > 0 && <p className="mt-1 text-xs text-neutral-600">確認待ち +{formatYen(pendingYen)}</p>}
    </section>
  )
}
