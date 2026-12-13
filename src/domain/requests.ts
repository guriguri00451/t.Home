// 依頼（requests）の状態遷移。spec 3章「requests」の状態遷移図を写した純粋関数。
// 1操作で request と log を同時に更新するため、必ず「更新後の両方」を返す
// （Repository / Supabase RPC が1トランザクションで書く単位と一致させる）。
// 時刻・ID は呼び出し側が渡す。ここでは Date.now() も乱数も使わない。
import type { DateString, IsoTimestamp, Log, Member, Request } from './types'

export type RequestErrorCode =
  | 'not_child'
  | 'not_parent'
  | 'not_assignee'
  | 'not_reporter'
  | 'household_mismatch'
  | 'invalid_request_status'
  | 'invalid_log_status'
  | 'log_request_mismatch'
  | 'invalid_input'

export class RequestTransitionError extends Error {
  constructor(
    public readonly code: RequestErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'RequestTransitionError'
  }
}

export interface RequestLogResult {
  request: Request
  log: Log
}

function assertRole(actor: Member, role: Member['role'], request: Request): void {
  if (actor.household_id !== request.household_id) {
    throw new RequestTransitionError('household_mismatch', '別の世帯の依頼は操作できません')
  }
  if (actor.role !== role) {
    throw new RequestTransitionError(
      role === 'parent' ? 'not_parent' : 'not_child',
      role === 'parent' ? '親だけが操作できます' : '子だけが完了報告できます',
    )
  }
}

function assertStatus(request: Request, expected: Request['status'], action: string): void {
  if (request.status !== expected) {
    throw new RequestTransitionError(
      'invalid_request_status',
      `${action}できるのは ${expected} の依頼だけです（現在: ${request.status}）`,
    )
  }
}

function assertLogOf(request: Request, log: Log, expected: Log['status'], action: string): void {
  if (log.request_id !== request.id) {
    throw new RequestTransitionError('log_request_mismatch', '依頼と記録が対応していません')
  }
  if (log.status !== expected) {
    throw new RequestTransitionError(
      'invalid_log_status',
      `${action}できるのは ${expected} の記録だけです（現在: ${log.status}）`,
    )
  }
}

/** 指名なしなら誰でも（子であれば）、指名ありなら指名された子だけが報告できる。UI の事前判定にも使う。 */
export function canReport(request: Request, member: Member): boolean {
  return (
    member.role === 'child' &&
    member.is_active &&
    member.household_id === request.household_id &&
    request.status === 'open' &&
    (request.assignee_id === null || request.assignee_id === member.id)
  )
}

/** 子の完了報告：open → reported。金額は依頼時点の reward_yen を log にスナップショットする。 */
export function report(
  request: Request,
  reporter: Member,
  params: { logId: string; today: DateString; now: IsoTimestamp },
): RequestLogResult {
  assertRole(reporter, 'child', request)
  assertStatus(request, 'open', '報告')
  if (request.assignee_id !== null && request.assignee_id !== reporter.id) {
    throw new RequestTransitionError('not_assignee', '指名された子だけが報告できます')
  }
  return {
    request: { ...request, status: 'reported', claimed_by: reporter.id },
    log: {
      id: params.logId,
      household_id: request.household_id,
      member_id: reporter.id,
      chore_id: null,
      request_id: request.id,
      log_date: params.today,
      amount_yen: request.reward_yen,
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
      reject_reason: null,
      note: null,
      created_at: params.now,
    },
  }
}

/**
 * 子が自分の報告を取り消す：reported → open。pending の log は「消す」仕様なので、
 * log は更新後の値ではなく削除対象の id で返す。
 */
export function cancelReport(
  request: Request,
  log: Log,
  actor: Member,
): { request: Request; deletedLogId: string } {
  assertRole(actor, 'child', request)
  assertStatus(request, 'reported', '報告の取り消し')
  assertLogOf(request, log, 'pending', '報告の取り消し')
  if (log.member_id !== actor.id || request.claimed_by !== actor.id) {
    throw new RequestTransitionError('not_reporter', '自分が報告したものだけ取り消せます')
  }
  return { request: { ...request, status: 'open', claimed_by: null }, deletedLogId: log.id }
}

export type ReviewDecision = { type: 'approve' } | { type: 'reject'; reason: string | null }

/**
 * 親の承認・差し戻し。承認：log approved / request done。
 * 差し戻し：log rejected / request open（再募集のため claimed_by も空に戻す）。
 */
export function review(
  request: Request,
  log: Log,
  reviewer: Member,
  decision: ReviewDecision,
  now: IsoTimestamp,
): RequestLogResult {
  assertRole(reviewer, 'parent', request)
  assertStatus(request, 'reported', '承認・差し戻し')
  assertLogOf(request, log, 'pending', '承認・差し戻し')
  const reviewed = { reviewed_by: reviewer.id, reviewed_at: now }
  if (decision.type === 'approve') {
    return {
      request: { ...request, status: 'done' },
      log: { ...log, ...reviewed, status: 'approved' },
    }
  }
  return {
    request: { ...request, status: 'open', claimed_by: null },
    log: { ...log, ...reviewed, status: 'rejected', reject_reason: decision.reason },
  }
}

/**
 * 親が履歴から承認済みの依頼記録を取り消す：log rejected / request cancelled。
 * 終わった依頼を再募集に戻すのは不自然なので open ではなく cancelled。
 * 支払い済みの月のロックは payouts を知る呼び出し側の責務（ここでは判定しない）。
 */
export function cancelApprovedLog(
  request: Request,
  log: Log,
  reviewer: Member,
  reason: string | null,
  now: IsoTimestamp,
): RequestLogResult {
  assertRole(reviewer, 'parent', request)
  assertStatus(request, 'done', '承認済みの取り消し')
  assertLogOf(request, log, 'approved', '承認済みの取り消し')
  return {
    request: { ...request, status: 'cancelled' },
    log: { ...log, status: 'rejected', reviewed_by: reviewer.id, reviewed_at: now, reject_reason: reason },
  }
}

/** 親の取り下げ：open → cancelled。報告済みの依頼は先に差し戻してから取り下げる。 */
export function withdraw(request: Request, actor: Member): Request {
  assertRole(actor, 'parent', request)
  assertStatus(request, 'open', '取り下げ')
  return { ...request, status: 'cancelled' }
}

export interface NewRequestInput {
  id: string
  title: string
  note?: string | null
  rewardYen: number
  /** null / 省略で「誰でも」 */
  assigneeId?: string | null
  dueDate?: DateString | null
}

/** 親による依頼の作成。担当は同じ世帯の有効な子だけ。members は担当の検証用。 */
export function buildNewRequest(
  actor: Member,
  input: NewRequestInput,
  members: readonly Member[],
  now: IsoTimestamp,
): Request {
  if (actor.role !== 'parent') {
    throw new RequestTransitionError('not_parent', '親だけが依頼を作成できます')
  }
  const title = input.title.trim()
  if (title === '') throw new RequestTransitionError('invalid_input', '依頼のタイトルを入力してください')
  if (!Number.isInteger(input.rewardYen) || input.rewardYen < 0) {
    throw new RequestTransitionError('invalid_input', '報酬は0以上の整数で指定してください')
  }
  const assigneeId = input.assigneeId ?? null
  if (assigneeId !== null) {
    const assignee = members.find((member) => member.id === assigneeId)
    if (
      !assignee ||
      assignee.role !== 'child' ||
      !assignee.is_active ||
      assignee.household_id !== actor.household_id
    ) {
      throw new RequestTransitionError('invalid_input', '担当に指定できるのは有効な子だけです')
    }
  }
  return {
    id: input.id,
    household_id: actor.household_id,
    created_by: actor.id,
    assignee_id: assigneeId,
    title,
    note: input.note ?? null,
    reward_yen: input.rewardYen,
    due_date: input.dueDate ?? null,
    status: 'open',
    claimed_by: null,
    created_at: now,
  }
}
