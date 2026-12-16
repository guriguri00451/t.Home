import { summarizeMonth } from '../../domain/summary'
import { useSnapshot } from '../../hooks'
import { monthOf, toJstDateString } from '../../lib/jst'
import { formatYen, MONTHLY_GOAL_YEN } from '../today/format'
import { CoinJar } from './CoinJar'

/** 操作中のメンバーの今月の承認済み合計。確認待ちは入れない（確定した額だけを見せる） */
export function MonthTotal() {
  const { snapshot } = useSnapshot()
  if (!snapshot) return null

  const today = toJstDateString(new Date())
  const approvedYen =
    summarizeMonth({ ...snapshot, month: monthOf(today) }).members.find((item) => item.memberId === snapshot.actorMemberId)?.approvedTotalYen ?? 0
  const month = Number(today.slice(5, 7))
  const ratio = Math.min(approvedYen / MONTHLY_GOAL_YEN, 1)
  const remainingYen = Math.max(MONTHLY_GOAL_YEN - approvedYen, 0)
  return (
    <section aria-label="今月の合計" className="flex items-center gap-4">
      <div
        role="progressbar"
        aria-label={`${formatYen(MONTHLY_GOAL_YEN)}までの進み具合`}
        aria-valuemin={0}
        aria-valuemax={MONTHLY_GOAL_YEN}
        aria-valuenow={Math.min(approvedYen, MONTHLY_GOAL_YEN)}
      >
        <CoinJar ratio={ratio} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="text-4xl leading-tight font-extrabold tabular-nums" style={{ color: 'var(--accent)' }}>{formatYen(approvedYen)}</p>
        <p className="-mt-0.5 text-xs font-bold text-[var(--ink-soft)]">{month}月にたまったお金</p>
        <p className="text-xs text-[var(--ink-soft)]">
          {remainingYen > 0 ? `目標 ${formatYen(MONTHLY_GOAL_YEN)} まで あと ${formatYen(remainingYen)}` : `目標 ${formatYen(MONTHLY_GOAL_YEN)} 達成！`}
        </p>
      </div>
    </section>
  )
}
