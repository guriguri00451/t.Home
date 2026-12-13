import { isWithinBackfillRange, monthOf } from '../lib/jst'
import type { Chore, DateString, Household, IsoTimestamp, Log, Member, Payout, Request } from './types'
import type { ReviewDecision } from './requests'

/** insert する前の log。id / created_at は Repository が採番する。 */
export type LogDraft = Omit<Log, 'id' | 'created_at'>

export type LogRejection =
  | { reason: 'out_of_range' }
  | { reason: 'forbidden' }
  | { reason: 'paid_locked' }
  /** 重複は「弾く」のでなく既存 log を見せるため、既存 log を載せて返す（architecture.md 3） */
  | { reason: 'duplicate'; existing: Log }

export type PrepareLogResult = { ok: true; draft: LogDraft } | ({ ok: false } & LogRejection)

export type LogSource = { kind: 'chore'; chore: Chore } | { kind: 'request'; request: Request }

export interface PrepareLogInput {
  /** 実際に操作している人。親の代理記録では target と異なる */
  actor: Member
  /** 「やった人」 */
  target: Member
  household: Household
  source: LogSource
  logDate: DateString
  note?: string | null
  /** JST の今日。Date.now を直接読まないため呼び出し側から渡す */
  today: DateString
  now: IsoTimestamp
  existingLogs: readonly Log[]
  payouts: readonly Payout[]
}

/** 同じ日に同じ家事（依頼なら同じ request_id）で、rejected 以外の既存 log を探す。 */
export function findDuplicateLog(
  logs: readonly Log[],
  source: LogSource,
  householdId: string,
  logDate: DateString,
): Log | undefined {
  return logs.find((log) => {
    if (log.status === 'rejected' || log.household_id !== householdId) return false
    if (source.kind === 'request') return log.request_id === source.request.id
    return log.chore_id === source.chore.id && log.log_date === logDate
  })
}

/** 支払い済みなら、そのメンバーのその月の logs は追加・変更できない（他メンバーの同月は影響なし）。 */
export function isMemberMonthPaid(
  payouts: readonly Payout[],
  memberId: string,
  logDate: DateString,
): boolean {
  const month = monthOf(logDate)
  return payouts.some((payout) => payout.member_id === memberId && payout.month === month)
}

function canRecord({ actor, target, source }: PrepareLogInput): boolean {
  // 子は自分の分しか記録できない（RLS: member_id = my_member_id()）。親は代理記録できる
  if (actor.role === 'child' && actor.id !== target.id) return false
  // 個人の家事は持ち主のみ。代理記録でも「やった人」が持ち主でなければ不可。依頼経由は検査しない
  if (source.kind === 'chore') {
    const ownerId = source.chore.owner_member_id
    if (ownerId !== null && ownerId !== target.id) return false
  }
  return true
}

function resolveApproval(
  actor: Member,
  household: Household,
  now: IsoTimestamp,
): Pick<LogDraft, 'status' | 'reviewed_by' | 'reviewed_at'> {
  if (actor.role === 'parent') return { status: 'approved', reviewed_by: actor.id, reviewed_at: now }
  // 承認制OFFの子は自動承認。承認者はいないので reviewed_* は null のまま
  if (!household.require_approval) return { status: 'approved', reviewed_by: null, reviewed_at: null }
  return { status: 'pending', reviewed_by: null, reviewed_at: null }
}

/**
 * log の insert 前検証と正規化。クライアント送信値（金額・status）は信用せず、
 * chores / requests の値と actor のロールから決め直す（spec 3章「triggerで保証すること」）。
 */
export function prepareLogInsert(input: PrepareLogInput): PrepareLogResult {
  const { actor, target, household, source, logDate, today, now } = input

  if (!isWithinBackfillRange(logDate, today)) return { ok: false, reason: 'out_of_range' }
  if (!canRecord(input)) return { ok: false, reason: 'forbidden' }
  if (isMemberMonthPaid(input.payouts, target.id, logDate)) return { ok: false, reason: 'paid_locked' }

  const existing = findDuplicateLog(input.existingLogs, source, household.id, logDate)
  if (existing) return { ok: false, reason: 'duplicate', existing }

  const isChore = source.kind === 'chore'
  return {
    ok: true,
    draft: {
      household_id: household.id,
      member_id: target.id,
      chore_id: isChore ? source.chore.id : null,
      request_id: isChore ? null : source.request.id,
      log_date: logDate,
      amount_yen: isChore ? source.chore.amount_yen : source.request.reward_yen,
      ...resolveApproval(actor, household, now),
      reject_reason: null,
      note: input.note ?? null,
    },
  }
}

export class LogRuleError extends Error {
  constructor(
    public readonly code: 'forbidden' | 'invalid_status',
    message: string,
  ) {
    super(message)
    this.name = 'LogRuleError'
  }
}

/**
 * 依頼経由でない（家事の）log の承認・却下。親だけが、確認待ちの log に対して行える。
 * 依頼経由の log は request も同時に動かす必要があるので requests.review を使う。
 * 支払い済みロックは payouts を知る呼び出し側の責務（isMemberMonthPaid）。
 */
export function reviewChoreLog(
  log: Log,
  reviewer: Member,
  decision: ReviewDecision,
  now: IsoTimestamp,
): Log {
  if (reviewer.role !== 'parent') throw new LogRuleError('forbidden', '親だけが操作できます')
  if (log.status !== 'pending') {
    throw new LogRuleError('invalid_status', '確認待ちの記録だけ承認・却下できます')
  }
  const reviewed = { reviewed_by: reviewer.id, reviewed_at: now }
  return decision.type === 'approve'
    ? { ...log, ...reviewed, status: 'approved' }
    : { ...log, ...reviewed, status: 'rejected', reject_reason: decision.reason }
}
