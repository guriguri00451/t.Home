// 支払い（payouts）まわりの判定。spec 3章 payouts の「確認待ちを残したまま確定させない」を写した純粋関数。
import { monthOf } from '../lib/jst'
import type { ReviewDecision } from './logRules'
import type { DateString, Log, Payout } from './types'

/** 支払い時に確認待ちが残っていた場合の扱い（確認ダイアログ3択のうちキャンセル以外） */
export type PendingResolution = 'approve_pending' | 'reject_pending'

export type PayoutErrorCode = 'pending_logs_remain' | 'already_paid'

export class PayoutError extends Error {
  constructor(
    public readonly code: PayoutErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'PayoutError'
  }
}

export function assertNotYetPaid(
  payouts: readonly Payout[],
  memberId: string,
  month: DateString,
): void {
  const target = monthOf(month)
  if (payouts.some((payout) => payout.member_id === memberId && monthOf(payout.month) === target)) {
    throw new PayoutError('already_paid', 'この月はすでに支払い済みです')
  }
}

export interface PendingPlan {
  /** 支払い確定の前に承認・却下する log（なければ空） */
  pendingLogs: Log[]
  /** pendingLogs に適用する判定。pendingLogs が空なら null */
  decision: ReviewDecision | null
}

/**
 * そのメンバー・月の確認待ちの扱いを決める。確認待ちがあるのに resolution が無ければ拒否する
 * （ロック後は残った pending を承認も却下もできなくなるため）。
 */
export function planPendingResolution(
  logs: readonly Log[],
  memberId: string,
  month: DateString,
  resolution?: PendingResolution,
): PendingPlan {
  const target = monthOf(month)
  const pendingLogs = logs.filter(
    (log) => log.status === 'pending' && log.member_id === memberId && monthOf(log.log_date) === target,
  )
  if (pendingLogs.length === 0) return { pendingLogs, decision: null }
  if (!resolution) {
    throw new PayoutError(
      'pending_logs_remain',
      `確認待ちが${pendingLogs.length}件残っています。承認するか却下してから支払い済みにしてください`,
    )
  }
  return {
    pendingLogs,
    decision: resolution === 'approve_pending' ? { type: 'approve' } : { type: 'reject', reason: null },
  }
}
