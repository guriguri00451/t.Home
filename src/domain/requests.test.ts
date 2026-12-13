import { describe, expect, it } from 'vitest'
import {
  RequestTransitionError,
  buildNewRequest,
  cancelApprovedLog,
  cancelReport,
  canReport,
  report,
  review,
  withdraw,
} from './requests'
import type { Member, Request } from './types'

const NOW = '2026-12-13T03:00:00.000Z'
const TODAY = '2026-12-13'

const member = (id: string, role: Member['role'], overrides: Partial<Member> = {}): Member => ({
  id,
  household_id: 'h1',
  user_id: null,
  role,
  name: id,
  color: '#fff',
  emoji: '🙂',
  sort_order: 0,
  is_active: true,
  ...overrides,
})

const parent = member('p1', 'parent')
const childA = member('cA', 'child')
const childB = member('cB', 'child')

const openRequest = (overrides: Partial<Request> = {}): Request => ({
  id: 'r1',
  household_id: 'h1',
  created_by: 'p1',
  assignee_id: null,
  title: 'お風呂掃除',
  note: null,
  reward_yen: 100,
  due_date: null,
  status: 'open',
  claimed_by: null,
  created_at: NOW,
  ...overrides,
})

const reported = () => report(openRequest(), childA, { logId: 'l1', today: TODAY, now: NOW })

const codeOf = (fn: () => unknown) => {
  try {
    fn()
  } catch (e) {
    if (e instanceof RequestTransitionError) return e.code
    throw e
  }
  return undefined
}

describe('report', () => {
  it('open の依頼を報告すると reported になり、報酬額の pending log ができる', () => {
    const { request, log } = reported()
    expect(request).toMatchObject({ status: 'reported', claimed_by: 'cA' })
    expect(log).toMatchObject({
      id: 'l1', member_id: 'cA', chore_id: null, request_id: 'r1',
      amount_yen: 100, status: 'pending', log_date: TODAY, created_at: NOW,
    })
  })

  it('報酬0円の依頼は金額0の log になる', () => {
    const { log } = report(openRequest({ reward_yen: 0 }), childA, { logId: 'l1', today: TODAY, now: NOW })
    expect(log.amount_yen).toBe(0)
  })

  it('指名された子は報告できる', () => {
    const { request } = report(openRequest({ assignee_id: 'cA' }), childA, { logId: 'l1', today: TODAY, now: NOW })
    expect(request.status).toBe('reported')
  })

  it('指名外の子の報告は not_assignee で拒否される', () => {
    expect(codeOf(() => report(openRequest({ assignee_id: 'cA' }), childB, { logId: 'l1', today: TODAY, now: NOW }))).toBe('not_assignee')
  })

  it('親は報告できない', () => {
    expect(codeOf(() => report(openRequest(), parent, { logId: 'l1', today: TODAY, now: NOW }))).toBe('not_child')
  })

  it('open 以外の依頼は報告できない', () => {
    expect(codeOf(() => report(openRequest({ status: 'reported' }), childA, { logId: 'l1', today: TODAY, now: NOW }))).toBe('invalid_request_status')
  })

  it('別世帯の子は報告できない', () => {
    expect(codeOf(() => report(openRequest(), member('x', 'child', { household_id: 'h2' }), { logId: 'l1', today: TODAY, now: NOW }))).toBe('household_mismatch')
  })

  it('元の request を書き換えない', () => {
    const original = openRequest()
    report(original, childA, { logId: 'l1', today: TODAY, now: NOW })
    expect(original.status).toBe('open')
  })
})

describe('canReport', () => {
  it('誰でも依頼は子なら true、親は false', () => {
    expect([canReport(openRequest(), childA), canReport(openRequest(), parent)]).toEqual([true, false])
  })
  it('指名外の子は false', () => {
    expect(canReport(openRequest({ assignee_id: 'cA' }), childB)).toBe(false)
  })
  it('無効化された子は false', () => {
    expect(canReport(openRequest(), member('cZ', 'child', { is_active: false }))).toBe(false)
  })
})

describe('cancelReport', () => {
  it('報告者本人が取り消すと open に戻り、log の削除 id が返る', () => {
    const { request, log } = reported()
    expect(cancelReport(request, log, childA)).toEqual({
      request: { ...request, status: 'open', claimed_by: null },
      deletedLogId: 'l1',
    })
  })

  it('他の子は取り消せない', () => {
    const { request, log } = reported()
    expect(codeOf(() => cancelReport(request, log, childB))).toBe('not_reporter')
  })

  it('承認済みの報告は子が取り消せない', () => {
    const { request, log } = reported()
    const approved = review(request, log, parent, { type: 'approve' }, NOW)
    expect(codeOf(() => cancelReport(approved.request, approved.log, childA))).toBe('invalid_request_status')
  })

  it('別の依頼の log は拒否される', () => {
    const { request, log } = reported()
    expect(codeOf(() => cancelReport(request, { ...log, request_id: 'other' }, childA))).toBe('log_request_mismatch')
  })
})

describe('review', () => {
  it('承認すると log approved / request done になり、承認者と時刻が入る', () => {
    const { request, log } = reported()
    const result = review(request, log, parent, { type: 'approve' }, NOW)
    expect(result.request.status).toBe('done')
    expect(result.log).toMatchObject({ status: 'approved', reviewed_by: 'p1', reviewed_at: NOW, amount_yen: 100 })
  })

  it('差し戻すと log rejected（理由つき）/ request open になり、報告者が外れる', () => {
    const { request, log } = reported()
    const result = review(request, log, parent, { type: 'reject', reason: 'まだ汚れてた' }, NOW)
    expect(result.request).toMatchObject({ status: 'open', claimed_by: null })
    expect(result.log).toMatchObject({ status: 'rejected', reject_reason: 'まだ汚れてた', reviewed_by: 'p1' })
  })

  it('差し戻し後は別の子が再報告できる（log の重複は rejected なので枠を占有しない）', () => {
    const { request, log } = reported()
    const back = review(request, log, parent, { type: 'reject', reason: null }, NOW)
    expect(report(back.request, childB, { logId: 'l2', today: TODAY, now: NOW }).request.claimed_by).toBe('cB')
  })

  it('子は承認できない', () => {
    const { request, log } = reported()
    expect(codeOf(() => review(request, log, childA, { type: 'approve' }, NOW))).toBe('not_parent')
  })

  it('reported でない依頼は承認できない', () => {
    expect(codeOf(() => review(openRequest(), reported().log, parent, { type: 'approve' }, NOW))).toBe('invalid_request_status')
  })

  it('pending でない log は承認できない', () => {
    const { request, log } = reported()
    expect(codeOf(() => review(request, { ...log, status: 'approved' }, parent, { type: 'approve' }, NOW))).toBe('invalid_log_status')
  })
})

describe('cancelApprovedLog', () => {
  const approved = () => {
    const { request, log } = reported()
    return review(request, log, parent, { type: 'approve' }, NOW)
  }

  it('承認済みを取り消すと log rejected / request cancelled（open には戻らない）', () => {
    const { request, log } = approved()
    const result = cancelApprovedLog(request, log, parent, '間違い', '2026-12-14T00:00:00.000Z')
    expect(result.request.status).toBe('cancelled')
    expect(result.log).toMatchObject({ status: 'rejected', reject_reason: '間違い', reviewed_at: '2026-12-14T00:00:00.000Z' })
  })

  it('子は取り消せない', () => {
    const { request, log } = approved()
    expect(codeOf(() => cancelApprovedLog(request, log, childA, null, NOW))).toBe('not_parent')
  })

  it('done でない依頼は取り消せない', () => {
    const { request, log } = reported()
    expect(codeOf(() => cancelApprovedLog(request, log, parent, null, NOW))).toBe('invalid_request_status')
  })
})

describe('withdraw', () => {
  it('open の依頼を親が取り下げると cancelled になる', () => {
    expect(withdraw(openRequest(), parent).status).toBe('cancelled')
  })

  it('子は取り下げできない', () => {
    expect(codeOf(() => withdraw(openRequest(), childA))).toBe('not_parent')
  })

  it('報告済みの依頼は取り下げできない', () => {
    expect(codeOf(() => withdraw(openRequest({ status: 'reported' }), parent))).toBe('invalid_request_status')
  })
})

describe('buildNewRequest', () => {
  const members = [parent, childA, member('cB', 'child', { is_active: false })]
  const input = { id: 'r-new', title: ' お風呂掃除 ', rewardYen: 100 }

  it('open の依頼を作る（タイトルは trim、担当・期限・補足は省略で null）', () => {
    expect(buildNewRequest(parent, input, members, NOW)).toEqual({
      id: 'r-new', household_id: 'h1', created_by: 'p1', assignee_id: null, title: 'お風呂掃除',
      note: null, reward_yen: 100, due_date: null, status: 'open', claimed_by: null, created_at: NOW,
    })
  })

  it('子は作れない', () => {
    expect(() => buildNewRequest(childA, input, members, NOW)).toThrowError(expect.objectContaining({ code: 'not_parent' }))
  })

  it.each([
    ['空のタイトル', { title: '  ' }],
    ['負の報酬', { rewardYen: -1 }],
    ['小数の報酬', { rewardYen: 10.5 }],
    ['親への指名', { assigneeId: 'p1' }],
    ['無効な子への指名', { assigneeId: 'cB' }],
    ['存在しない担当', { assigneeId: 'nobody' }],
  ])('%s は invalid_input', (_label, override) => {
    expect(() => buildNewRequest(parent, { ...input, ...override }, members, NOW)).toThrowError(
      expect.objectContaining({ code: 'invalid_input' }),
    )
  })

  it('報酬0円と有効な子への指名は許可される', () => {
    expect(buildNewRequest(parent, { ...input, rewardYen: 0, assigneeId: 'cA' }, members, NOW)).toMatchObject({
      reward_yen: 0, assignee_id: 'cA',
    })
  })
})
