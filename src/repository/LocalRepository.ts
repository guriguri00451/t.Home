import { applyChoreUpdate, applyMemberUpdate, buildNewChore } from '../domain/memberRules'
import type { ChorePatch, MemberPatch } from '../domain/memberRules'
import {
  findDuplicateLog,
  isMemberMonthPaid,
  prepareLogInsert,
} from '../domain/logRules'
import { cancelApprovedLog, cancelReport, report, review, withdraw } from '../domain/requests'
import type { ReviewDecision } from '../domain/requests'
import { summarizeMonth } from '../domain/summary'
import type { Chore, DateString, Household, Log, Member, Payout, Request } from '../domain/types'
import { monthOf, toJstDateString } from '../lib/jst'
import { buildSeedState } from './seed'
import type { LocalState } from './seed'
import { DuplicateLogError, RepositoryError } from './types'
import type {
  CreateRequestInput,
  PendingResolution,
  RecordLogInput,
  Repository,
  Snapshot,
} from './types'

export const LOCAL_STORAGE_KEY = 'kaji-bank.demo.v1'

/** localStorage のうち使う部分だけ。テストではメモリ実装を差し込む */
export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface Clock {
  now(): Date
}

export interface LocalRepositoryOptions {
  /** 「操作するメンバー」。デモの切替は withActor() で別メンバーの Repository を作る */
  actorMemberId: string
  storage?: KeyValueStorage
  clock?: Clock
  generateId?: () => string
}

// 同じ storage を共有する Repository 同士で通知を届けるため、購読は storage 単位で持つ。
// （メンバー切替で Repository を作り直しても、画面側の購読が切れないようにする）
const listenersByStorage = new WeakMap<KeyValueStorage, Set<() => void>>()

function listenersOf(storage: KeyValueStorage): Set<() => void> {
  let listeners = listenersByStorage.get(storage)
  if (!listeners) {
    listeners = new Set()
    listenersByStorage.set(storage, listeners)
  }
  return listeners
}

interface Context {
  state: LocalState
  actor: Member
  today: DateString
  now: string
  generateId: () => string
}

export class LocalRepository implements Repository {
  private readonly storage: KeyValueStorage
  private readonly clock: Clock
  private readonly generateId: () => string
  private readonly actorMemberId: string

  constructor(options: LocalRepositoryOptions) {
    this.actorMemberId = options.actorMemberId
    this.storage = options.storage ?? globalThis.localStorage
    this.clock = options.clock ?? { now: () => new Date() }
    this.generateId = options.generateId ?? (() => crypto.randomUUID())
  }

  /** 同じデータ・同じ clock のまま操作メンバーだけ切り替えた Repository を返す。 */
  withActor(actorMemberId: string): LocalRepository {
    return new LocalRepository({
      actorMemberId,
      storage: this.storage,
      clock: this.clock,
      generateId: this.generateId,
    })
  }

  subscribe(listener: () => void): () => void {
    const listeners = listenersOf(this.storage)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  async getSnapshot(): Promise<Snapshot> {
    const state = this.load()
    return { actorMemberId: this.actorMemberId, ...state }
  }

  // ---- logs ----

  async recordLog(input: RecordLogInput): Promise<Log> {
    return this.transact((context) => {
      const { state, actor } = context
      const target = findOrThrow(state.members, input.memberId ?? actor.id, 'メンバー')
      const chore = findOrThrow(state.chores, input.choreId, '家事')
      if (chore.household_id !== state.household.id) {
        throw new RepositoryError('not_found', '家事が見つかりません')
      }
      if (!chore.is_active) throw new RepositoryError('inactive', '無効化された家事は記録できません')
      if (!target.is_active) throw new RepositoryError('inactive', '無効化されたメンバーの記録はできません')

      const result = prepareLogInsert({
        actor,
        target,
        household: state.household,
        source: { kind: 'chore', chore },
        logDate: input.logDate ?? context.today,
        note: input.note,
        today: context.today,
        now: context.now,
        existingLogs: state.logs,
        payouts: state.payouts,
      })
      if (!result.ok) {
        if (result.reason === 'duplicate') throw new DuplicateLogError(result.existing)
        throw new RepositoryError(result.reason, REJECTION_MESSAGES[result.reason])
      }

      const log: Log = { ...result.draft, id: context.generateId(), created_at: context.now }
      state.logs.push(log)
      return log
    })
  }

  async cancelLog(logId: string, reason: string | null = null): Promise<void> {
    return this.transact((context) => {
      const { state, actor } = context
      const log = findOrThrow(state.logs, logId, '記録')
      assertNotPaidLocked(state, log)
      const request = log.request_id ? findOrThrow(state.requests, log.request_id, '依頼') : null

      if (actor.role === 'child') {
        // 子が取り消せるのは自分の確認待ちだけ。承認済みは親が履歴から取り消す
        if (log.member_id !== actor.id || log.status !== 'pending') {
          throw new RepositoryError('forbidden', '取り消せるのは自分の確認待ちの記録だけです')
        }
        if (request) {
          const result = cancelReport(request, log, actor)
          replaceById(state.requests, result.request)
          removeById(state.logs, result.deletedLogId)
        } else {
          removeById(state.logs, log.id)
        }
        return
      }

      if (log.status === 'rejected') {
        throw new RepositoryError('invalid_status', 'すでに却下・取り消し済みの記録です')
      }
      if (request && log.status === 'approved') {
        const result = cancelApprovedLog(request, log, actor, reason, context.now)
        replaceById(state.requests, result.request)
        replaceById(state.logs, result.log)
        return
      }
      if (request) {
        // 確認待ちの依頼経由の取り消しは却下と同じ（request は open に戻る）
        reviewLog(context, log, { type: 'reject', reason })
        return
      }
      // 家事の記録は承認済み・確認待ちどちらも rejected にして残す（削除しない）
      replaceById(state.logs, {
        ...log,
        status: 'rejected',
        reviewed_by: actor.id,
        reviewed_at: context.now,
        reject_reason: reason,
      })
    })
  }

  async approveLog(logId: string): Promise<void> {
    return this.transact((context) => {
      reviewLog(context, findOrThrow(context.state.logs, logId, '記録'), { type: 'approve' })
    })
  }

  async rejectLog(logId: string, reason: string | null = null): Promise<void> {
    return this.transact((context) => {
      reviewLog(context, findOrThrow(context.state.logs, logId, '記録'), { type: 'reject', reason })
    })
  }

  async approveLogs(logIds: readonly string[]): Promise<void> {
    return this.transact((context) => {
      for (const logId of logIds) {
        // 途中で拒否されたら例外で抜け、transact は保存しない（全件成功か全件失敗）
        reviewLog(context, findOrThrow(context.state.logs, logId, '記録'), { type: 'approve' })
      }
    })
  }

  // ---- requests ----

  async createRequest(input: CreateRequestInput): Promise<Request> {
    return this.transact((context) => buildRequest(context, input))
  }

  async duplicateRequest(
    requestId: string,
    overrides: Partial<CreateRequestInput> = {},
  ): Promise<Request> {
    return this.transact((context) => {
      const source = findOrThrow(context.state.requests, requestId, '依頼')
      return buildRequest(context, {
        title: source.title,
        note: source.note,
        rewardYen: source.reward_yen,
        assigneeId: source.assignee_id,
        // 期限は過去の日付のまま複製しても意味がないので引き継がない
        dueDate: null,
        ...overrides,
      })
    })
  }

  async reportRequest(requestId: string): Promise<Log> {
    return this.transact((context) => {
      const { state, actor } = context
      const request = findOrThrow(state.requests, requestId, '依頼')
      if (isMemberMonthPaid(state.payouts, actor.id, context.today)) {
        throw new RepositoryError('paid_locked', REJECTION_MESSAGES.paid_locked)
      }
      const duplicate = findDuplicateLog(state.logs, { kind: 'request', request }, state.household.id, context.today)
      if (duplicate) throw new DuplicateLogError(duplicate)

      const result = report(request, actor, {
        logId: context.generateId(),
        today: context.today,
        now: context.now,
      })
      replaceById(state.requests, result.request)
      state.logs.push(result.log)
      return result.log
    })
  }

  async cancelReport(requestId: string): Promise<void> {
    return this.transact((context) => {
      const { state, actor } = context
      const request = findOrThrow(state.requests, requestId, '依頼')
      const log = state.logs.find((item) => item.request_id === request.id && item.status === 'pending')
      if (!log) throw new RepositoryError('not_found', '取り消せる報告が見つかりません')
      assertNotPaidLocked(state, log)

      const result = cancelReport(request, log, actor)
      replaceById(state.requests, result.request)
      removeById(state.logs, result.deletedLogId)
    })
  }

  async withdrawRequest(requestId: string): Promise<void> {
    return this.transact((context) => {
      const request = findOrThrow(context.state.requests, requestId, '依頼')
      replaceById(context.state.requests, withdraw(request, context.actor))
    })
  }

  // ---- payouts ----

  async markPaid(
    memberId: string,
    month: DateString,
    resolution?: PendingResolution,
  ): Promise<Payout> {
    return this.transact((context) => {
      const { state, actor } = context
      assertParent(actor)
      const targetMonth = monthOf(month)
      findOrThrow(state.members, memberId, 'メンバー')
      if (state.payouts.some((payout) => payout.member_id === memberId && payout.month === targetMonth)) {
        throw new RepositoryError('already_paid', 'この月はすでに支払い済みです')
      }

      const pendingLogs = state.logs.filter(
        (log) => log.status === 'pending' && log.member_id === memberId && monthOf(log.log_date) === targetMonth,
      )
      if (pendingLogs.length > 0) {
        // ロック後は残った pending を承認も却下もできなくなるので、残したまま確定させない
        if (!resolution) {
          throw new RepositoryError(
            'pending_logs_remain',
            `確認待ちが${pendingLogs.length}件残っています。承認するか却下してから支払い済みにしてください`,
          )
        }
        const decision: ReviewDecision =
          resolution === 'approve_pending' ? { type: 'approve' } : { type: 'reject', reason: null }
        for (const log of pendingLogs) reviewLog(context, log, decision)
      }

      const summary = summarizeMonth({
        members: state.members,
        chores: state.chores,
        logs: state.logs,
        payouts: state.payouts,
        month: targetMonth,
      })
      const payout: Payout = {
        id: context.generateId(),
        household_id: state.household.id,
        member_id: memberId,
        month: targetMonth,
        amount_yen: summary.members.find((item) => item.memberId === memberId)?.approvedTotalYen ?? 0,
        paid_at: context.now,
        paid_by: actor.id,
      }
      state.payouts.push(payout)
      return payout
    })
  }

  async cancelPayout(memberId: string, month: DateString): Promise<void> {
    return this.transact(({ state, actor }) => {
      assertParent(actor)
      const targetMonth = monthOf(month)
      const payout = state.payouts.find((item) => item.member_id === memberId && item.month === targetMonth)
      if (!payout) throw new RepositoryError('not_paid', 'この月は支払い済みではありません')
      removeById(state.payouts, payout.id)
    })
  }

  // ---- members / chores / household ----

  async updateMember(memberId: string, patch: MemberPatch): Promise<Member> {
    return this.transact(({ state, actor }) => {
      const target = findOrThrow(state.members, memberId, 'メンバー')
      const next = applyMemberUpdate(actor, target, patch, state.members)
      replaceById(state.members, next)
      return next
    })
  }

  async createChore(
    input: Parameters<Repository['createChore']>[0],
  ): Promise<Chore> {
    return this.transact((context) => {
      const { state, actor } = context
      const nextSortOrder = Math.max(-1, ...state.chores.map((chore) => chore.sort_order)) + 1
      const chore = buildNewChore(actor, {
        ...input,
        id: context.generateId(),
        sort_order: input.sort_order ?? nextSortOrder,
      })
      state.chores.push(chore)
      return chore
    })
  }

  async updateChore(choreId: string, patch: ChorePatch): Promise<Chore> {
    return this.transact(({ state, actor }) => {
      const chore = findOrThrow(state.chores, choreId, '家事')
      const next = applyChoreUpdate(actor, chore, patch)
      replaceById(state.chores, next)
      return next
    })
  }

  async setRequireApproval(isRequired: boolean): Promise<Household> {
    return this.transact(({ state, actor }) => {
      assertParent(actor)
      state.household = { ...state.household, require_approval: isRequired }
      return state.household
    })
  }

  // ---- storage ----

  /**
   * 1操作＝読み込み→変更→1回の setItem。logs と requests など複数配列の更新も
   * 1つの JSON として書くので、片方だけ保存された状態は残らない。
   * fn が例外を投げたら保存も通知もしない。
   */
  private transact<T>(fn: (context: Context) => T): T {
    const state = this.load()
    const actor = state.members.find((member) => member.id === this.actorMemberId)
    if (!actor) throw new RepositoryError('not_found', '操作するメンバーが見つかりません')
    if (!actor.is_active) throw new RepositoryError('inactive', '無効化されたメンバーは操作できません')

    const date = this.clock.now()
    const result = fn({
      state,
      actor,
      today: toJstDateString(date),
      now: date.toISOString(),
      generateId: this.generateId,
    })
    this.storage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state))
    for (const listener of [...listenersOf(this.storage)]) listener()
    return result
  }

  private load(): LocalState {
    const raw = this.storage.getItem(LOCAL_STORAGE_KEY)
    if (raw === null) {
      const seed = buildSeedState(this.clock.now().toISOString())
      this.storage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seed))
      return seed
    }
    try {
      return JSON.parse(raw) as LocalState
    } catch (cause) {
      // 黙って初期化するとデモの記録が消えるので、壊れていることを明示して止める
      throw new RepositoryError('corrupt_storage', `localStorage の保存データを読み込めません: ${String(cause)}`)
    }
  }
}

const REJECTION_MESSAGES = {
  out_of_range: '記録できるのは今日から7日前までです',
  forbidden: 'この記録は操作できません',
  paid_locked: '支払い済みの月は変更できません',
} as const

function assertParent(actor: Member): void {
  if (actor.role !== 'parent') throw new RepositoryError('forbidden', '親だけが操作できます')
}

/** 支払い済みロックは requests の遷移関数が判定しないので、Repository で logRules 経由で止める */
function assertNotPaidLocked(state: LocalState, log: Log): void {
  if (isMemberMonthPaid(state.payouts, log.member_id, log.log_date)) {
    throw new RepositoryError('paid_locked', REJECTION_MESSAGES.paid_locked)
  }
}

/** 承認・却下。依頼経由なら request も同時に更新する（requests.review）。 */
function reviewLog(context: Context, log: Log, decision: ReviewDecision): void {
  const { state, actor } = context
  assertParent(actor)
  assertNotPaidLocked(state, log)

  if (log.request_id) {
    const request = findOrThrow(state.requests, log.request_id, '依頼')
    const result = review(request, log, actor, decision, context.now)
    replaceById(state.requests, result.request)
    replaceById(state.logs, result.log)
    return
  }
  if (log.status !== 'pending') {
    throw new RepositoryError('invalid_status', '確認待ちの記録だけ承認・却下できます')
  }
  const reviewed = { reviewed_by: actor.id, reviewed_at: context.now }
  replaceById(
    state.logs,
    decision.type === 'approve'
      ? { ...log, ...reviewed, status: 'approved' }
      : { ...log, ...reviewed, status: 'rejected', reject_reason: decision.reason },
  )
}

function buildRequest(context: Context, input: CreateRequestInput): Request {
  const { state, actor } = context
  assertParent(actor)
  const title = input.title.trim()
  if (title === '') throw new RepositoryError('invalid_input', '依頼のタイトルを入力してください')
  if (!Number.isInteger(input.rewardYen) || input.rewardYen < 0) {
    throw new RepositoryError('invalid_input', '報酬は0以上の整数で指定してください')
  }
  const assigneeId = input.assigneeId ?? null
  if (assigneeId !== null) {
    const assignee = state.members.find((member) => member.id === assigneeId)
    if (!assignee || assignee.role !== 'child' || !assignee.is_active) {
      throw new RepositoryError('invalid_input', '担当に指定できるのは有効な子だけです')
    }
  }

  const request: Request = {
    id: context.generateId(),
    household_id: state.household.id,
    created_by: actor.id,
    assignee_id: assigneeId,
    title,
    note: input.note ?? null,
    reward_yen: input.rewardYen,
    due_date: input.dueDate ?? null,
    status: 'open',
    claimed_by: null,
    created_at: context.now,
  }
  state.requests.push(request)
  return request
}

function findOrThrow<T extends { id: string }>(items: readonly T[], id: string, label: string): T {
  const found = items.find((item) => item.id === id)
  if (!found) throw new RepositoryError('not_found', `${label}が見つかりません`)
  return found
}

function replaceById<T extends { id: string }>(items: T[], next: T): void {
  const index = items.findIndex((item) => item.id === next.id)
  if (index === -1) throw new RepositoryError('not_found', '更新対象が見つかりません')
  items[index] = next
}

function removeById<T extends { id: string }>(items: T[], id: string): void {
  const index = items.findIndex((item) => item.id === id)
  if (index !== -1) items.splice(index, 1)
}
