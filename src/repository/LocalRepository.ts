import { applyAmountSettings, DEFAULT_OTHER_AMOUNT_YEN, DEFAULT_OWN_DUTY_AMOUNT_YEN } from '../domain/amounts'
import type { AmountSettings } from '../domain/amounts'
import { applyDutyChange, DutyRuleError } from '../domain/duties'
import { applyChoreUpdate, applyMemberUpdate, buildNewChore, buildNewMember } from '../domain/memberRules'
import type { ChorePatch, MemberPatch } from '../domain/memberRules'
import {
  isMemberMonthPaid,
  prepareLogInsert,
  reviewChoreLog,
} from '../domain/logRules'
import type { ReviewDecision } from '../domain/logRules'
import { assertNotYetPaid, planPendingResolution } from '../domain/payouts'
import { summarizeMonth } from '../domain/summary'
import type { Chore, DateString, Household, Log, Member, Payout } from '../domain/types'
import { monthOf, toJstDateString } from '../lib/jst'
import { buildSeedState } from './seed'
import type { LocalState } from './seed'
import { DuplicateLogError, RepositoryError } from './types'
import type {
  AddMemberInput,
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
        chore,
        logDate: input.logDate ?? context.today,
        note: input.note,
        today: context.today,
        now: context.now,
        existingLogs: state.logs,
        payouts: state.payouts,
        duties: state.duties,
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
      if (actor.role === 'child') {
        // 子が取り消せるのは自分の確認待ちだけ。承認済みは親が履歴から取り消す
        if (log.member_id !== actor.id || log.status !== 'pending') {
          throw new RepositoryError('forbidden', '取り消せるのは自分の確認待ちの記録だけです')
        }
        removeById(state.logs, log.id)
        return
      }

      if (log.status === 'rejected') {
        throw new RepositoryError('invalid_status', 'すでに却下・取り消し済みの記録です')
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
      assertNotYetPaid(state.payouts, memberId, targetMonth)

      const { pendingLogs, decision } = planPendingResolution(state.logs, memberId, targetMonth, resolution)
      if (decision) for (const log of pendingLogs) reviewLog(context, log, decision)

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

  async addMember(input: AddMemberInput): Promise<Member> {
    return this.transact((context) => {
      const { state, actor } = context
      const nextSortOrder = Math.max(-1, ...state.members.map((member) => member.sort_order)) + 1
      const member = buildNewMember(actor, {
        ...input,
        id: context.generateId(),
        sort_order: nextSortOrder,
      })
      state.members.push(member)
      return member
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

  async setAmountSettings(patch: Partial<AmountSettings>): Promise<Household> {
    return this.transact(({ state, actor }) => {
      state.household = applyAmountSettings(actor, state.household, patch)
      return state.household
    })
  }

  async setDuty(choreId: string, weekday: number, memberId: string | null): Promise<void> {
    this.transact((context) => {
      const { state, actor } = context
      try {
        state.duties = applyDutyChange(actor, state.duties, state.chores, state.members, { choreId, weekday, memberId }, context.generateId)
      } catch (cause) {
        if (cause instanceof DutyRuleError) {
          throw new RepositoryError(cause.code === 'forbidden' ? 'forbidden' : 'invalid_input', cause.message)
        }
        throw cause
      }
    })
  }

  // ---- storage ----

  /**
   * 1操作＝読み込み→変更→1回の setItem。複数配列の更新も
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
      const state = JSON.parse(raw) as Omit<LocalState, 'duties' | 'household'> & {
        duties?: LocalState['duties']
        household: Omit<Household, keyof AmountSettings> & Partial<AmountSettings>
      }
      // 当番表の追加前に保存されたデータには duties が無い。空として読む（既存の記録は消さない）
      // 廃止した requests は読み捨てる。その記録（chore_id 無しの log）は履歴・集計にそのまま残す
      delete (state as { requests?: unknown }).requests
      return {
        ...state,
        // 金額設定の追加前に保存されたデータには無い。標準額で読む
        household: {
          own_duty_amount_yen: DEFAULT_OWN_DUTY_AMOUNT_YEN,
          other_amount_yen: DEFAULT_OTHER_AMOUNT_YEN,
          ...state.household,
        },
        chores: dropLegacyPersonalChores(state),
        duties: state.duties ?? [],
      }
    } catch (cause) {
      // 黙って初期化するとデモの記録が消えるので、壊れていることを明示して止める
      throw new RepositoryError('corrupt_storage', `localStorage の保存データを読み込めません: ${String(cause)}`)
    }
  }
}

/**
 * 廃止した「自分の家事」（owner_member_id ありの chore）を読み捨てる。
 * 記録（log）が残っているものは履歴・集計の表示に名前と金額が要るので、無効にして残す。
 */
function dropLegacyPersonalChores(state: { chores: Chore[]; logs: Log[] }): Chore[] {
  const loggedChoreIds = new Set(state.logs.map((log) => log.chore_id))
  return state.chores.flatMap((stored) => {
    // 家事ごとの金額（amount_yen）も廃止した。記録済みの log には金額が残っている
    const { owner_member_id: ownerMemberId, amount_yen: _amountYen, ...chore } = stored as Chore & {
      owner_member_id?: string | null
      amount_yen?: number
    }
    if (ownerMemberId == null) return [chore]
    return loggedChoreIds.has(chore.id) ? [{ ...chore, is_active: false }] : []
  })
}

const REJECTION_MESSAGES = {
  out_of_range: '記録できるのは今日から7日前までです',
  forbidden: 'この記録は操作できません',
  paid_locked: '支払い済みの月は変更できません',
} as const

function assertParent(actor: Member): void {
  if (actor.role !== 'parent') throw new RepositoryError('forbidden', '親だけが操作できます')
}

/** 支払い済みロックは Repository で logRules 経由で止める */
function assertNotPaidLocked(state: LocalState, log: Log): void {
  if (isMemberMonthPaid(state.payouts, log.member_id, log.log_date)) {
    throw new RepositoryError('paid_locked', REJECTION_MESSAGES.paid_locked)
  }
}

/** 承認・却下 */
function reviewLog(context: Context, log: Log, decision: ReviewDecision): void {
  const { state, actor } = context
  assertParent(actor)
  assertNotPaidLocked(state, log)
  replaceById(state.logs, reviewChoreLog(log, actor, decision, context.now))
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
