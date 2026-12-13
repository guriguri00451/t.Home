import { describe, expect, it } from 'vitest'
import { PayoutError, assertNotYetPaid, planPendingResolution } from './payouts'
import type { Log, Payout } from './types'

const log = (overrides: Partial<Log>): Log => ({
  id: 'l', household_id: 'h1', member_id: 'c1', chore_id: 'ch', request_id: null, log_date: '2026-12-10',
  amount_yen: 50, status: 'pending', reviewed_by: null, reviewed_at: null, reject_reason: null, note: null,
  created_at: '2026-12-10T00:00:00.000Z', ...overrides,
})

describe('planPendingResolution', () => {
  it('確認待ちが無ければ resolution 不要で何もしない', () => {
    const logs = [log({ id: 'a', status: 'approved' })]
    expect(planPendingResolution(logs, 'c1', '2026-12-01')).toEqual({ pendingLogs: [], decision: null })
  })

  it('確認待ちが残っていて resolution が無ければ pending_logs_remain', () => {
    expect(() => planPendingResolution([log({})], 'c1', '2026-12-01')).toThrowError(
      expect.objectContaining({ code: 'pending_logs_remain', name: 'PayoutError' }),
    )
  })

  it('approve_pending は承認、reject_pending は理由なしの却下', () => {
    const logs = [log({})]
    expect(planPendingResolution(logs, 'c1', '2026-12-01', 'approve_pending').decision).toEqual({ type: 'approve' })
    expect(planPendingResolution(logs, 'c1', '2026-12-01', 'reject_pending').decision).toEqual({ type: 'reject', reason: null })
  })

  it('対象は指定メンバー・指定月の確認待ちだけ', () => {
    const target = log({ id: 'target' })
    const logs = [
      target,
      log({ id: 'other-member', member_id: 'c2' }),
      log({ id: 'other-month', log_date: '2026-11-30' }),
      log({ id: 'rejected', status: 'rejected' }),
    ]
    expect(planPendingResolution(logs, 'c1', '2026-12-15', 'approve_pending').pendingLogs).toEqual([target])
  })

  it('他メンバーの確認待ちだけが残る月は resolution なしで通る', () => {
    expect(planPendingResolution([log({ member_id: 'c2' })], 'c1', '2026-12-01').decision).toBeNull()
  })
})

describe('assertNotYetPaid', () => {
  const payout: Payout = {
    id: 'p', household_id: 'h1', member_id: 'c1', month: '2026-12-01', amount_yen: 0,
    paid_at: '2026-12-13T00:00:00.000Z', paid_by: 'p1',
  }

  it('同じメンバー・月に payout があれば already_paid', () => {
    expect(() => assertNotYetPaid([payout], 'c1', '2026-12-20')).toThrow(PayoutError)
  })

  it('別メンバー・別月なら通る', () => {
    expect(() => assertNotYetPaid([payout], 'c2', '2026-12-01')).not.toThrow()
    expect(() => assertNotYetPaid([payout], 'c1', '2027-01-01')).not.toThrow()
  })
})
