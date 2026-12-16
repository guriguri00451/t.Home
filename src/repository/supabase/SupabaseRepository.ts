import type { SupabaseClient } from '@supabase/supabase-js'
import { applyAmountSettings } from '../../domain/amounts'
import type { AmountSettings } from '../../domain/amounts'
import { applyDutyChange, DutyRuleError } from '../../domain/duties'
import { isMemberMonthPaid, LogRuleError, prepareLogInsert, reviewChoreLog } from '../../domain/logRules'
import type { ReviewDecision } from '../../domain/logRules'
import {
  applyChoreUpdate,
  applyMemberUpdate,
  buildNewChore,
  buildNewMember,
  stripUndefined,
} from '../../domain/memberRules'
import type { ChorePatch, MemberPatch, NewChoreInput } from '../../domain/memberRules'
import { assertNotYetPaid, PayoutError, planPendingResolution } from '../../domain/payouts'
import type { Chore, DateString, Household, Log, Member, Payout } from '../../domain/types'
import { monthOf, toJstDateString } from '../../lib/jst'
import { DuplicateLogError, RepositoryError } from '../types'
import type { AddMemberInput, PendingResolution, RecordLogInput, Repository, Snapshot } from '../types'
import { toRepositoryError } from './errors'
import type { DbErrorLike } from './errors'
import { toChore, toHousehold, toLog, toMember, toPayout, toSnapshot } from './rows'
import type { SnapshotRows } from './rows'

/** spec 3章：購読対象は6テーブル全部（親が当番表や金額を変えたときも子の画面に反映するため） */
export const SUBSCRIBED_TABLES = ['households', 'members', 'chores', 'duties', 'logs', 'payouts'] as const

const CHANNEL_NAME_PREFIX = 'kaji-changes'

// 同名チャンネルは Supabase が再利用し、subscribe() 後の .on() で例外になる。
// 全購読者が外れて張り直すたびに一意な名前にする
let channelSequence = 0

/** 自分の書き込みの後に Realtime が戻ってくる分や、複数テーブルの連続変更を1回の再取得にまとめる待ち時間 */
const REALTIME_DEBOUNCE_MS = 150

/** PostgREST が .single() で 0 行だったときのコード。RLS で見えない／存在しない更新対象がここに来る */
const NO_ROWS_CODE = 'PGRST116'

interface WriteContext {
  snapshot: Snapshot
  actor: Member
  now: string
  today: DateString
}

type QueryResult = { data: unknown; error: DbErrorLike | null }

const REJECTION_MESSAGES = {
  out_of_range: '記録できるのは今日から7日前までです',
  forbidden: 'この記録は操作できません',
  paid_locked: '支払い済みの月は変更できません',
} as const

export class SupabaseRepository implements Repository {
  private readonly listeners = new Set<() => void>()
  private channel: ReturnType<SupabaseClient['channel']> | null = null
  private realtimeTimer: ReturnType<typeof setTimeout> | null = null
  private removeVisibilityListener: (() => void) | null = null
  /**
   * 書き込み・変更通知のたびに進める世代。実行中の取得を共有してよいのは同じ世代のときだけで、
   * 通知より前に始まった取得の結果が、通知後の呼び出しに返らないようにする
   */
  private generation = 0
  private inflight: { generation: number; promise: Promise<Snapshot> } | null = null

  constructor(private readonly client: SupabaseClient) {}

  getSnapshot(): Promise<Snapshot> {
    if (this.inflight && this.inflight.generation === this.generation) return this.inflight.promise
    const entry = { generation: this.generation, promise: this.fetchSnapshot() }
    this.inflight = entry
    const clear = () => {
      if (this.inflight === entry) this.inflight = null
    }
    entry.promise.then(clear, clear)
    return entry.promise
  }

  private async fetchSnapshot(): Promise<Snapshot> {
    // getUser はサーバー問い合わせになり重い。権限の最終判断は RLS なので、ローカルのセッションで十分
    const { data, error } = await this.client.auth.getSession()
    const userId = data?.session?.user.id
    if (error || !userId) {
      throw new Error(`ログイン情報を取得できません: ${error?.message ?? 'セッションなし'}`)
    }
    const [households, members, chores, duties, logs, payouts] = await Promise.all(
      SUBSCRIBED_TABLES.map((table) => this.selectAll(table)),
    )
    const rows: SnapshotRows = { households, members, chores, duties, logs, payouts }
    return toSnapshot(rows, userId)
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    this.openChannelIfNeeded()
    return () => {
      // 同じ listener を2回登録・解除しても Set なので壊れないが、購読者数は Set の大きさで数える
      if (!this.listeners.delete(listener)) return
      if (this.listeners.size === 0) this.closeChannel()
    }
  }

  /** 書き込み成功直後の合図。デバウンスせず即座に出し、以降の getSnapshot は取り直させる */
  private invalidate(): void {
    this.generation++
    for (const listener of [...this.listeners]) {
      if (this.listeners.has(listener)) listener()
    }
  }

  private openChannelIfNeeded(): void {
    if (this.channel) return
    let channel = this.client.channel(`${CHANNEL_NAME_PREFIX}-${++channelSequence}`)
    for (const table of SUBSCRIBED_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => this.onRealtimeEvent())
    }
    channel.subscribe()
    this.channel = channel

    // バックグラウンド中は Realtime が切れて取りこぼすので、表示に戻ったら取り直させる
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') this.invalidate()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    this.removeVisibilityListener = () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }

  private closeChannel(): void {
    if (this.realtimeTimer) clearTimeout(this.realtimeTimer)
    this.realtimeTimer = null
    this.removeVisibilityListener?.()
    this.removeVisibilityListener = null
    if (this.channel) void this.client.removeChannel(this.channel)
    this.channel = null
  }

  private onRealtimeEvent(): void {
    // 他端末の変更を見逃さないよう、取得中のものを共有させない印は即座に付ける。合図だけをデバウンスする
    this.generation++
    if (this.realtimeTimer) clearTimeout(this.realtimeTimer)
    this.realtimeTimer = setTimeout(() => {
      this.realtimeTimer = null
      this.invalidate()
    }, REALTIME_DEBOUNCE_MS)
  }

  private async selectAll(table: (typeof SUBSCRIBED_TABLES)[number]): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.client.from(table).select('*')
    if (error) throw await this.translateError(error)
    return (data ?? []) as Record<string, unknown>[]
  }

  /**
   * duplicateOf を渡したとき（recordLog だけ）に限り、重複を DuplicateLogError にする。
   * それ以外の書き込みで 23505 が出ても、既存 log と無関係なので素通しの Error にする。
   */
  protected translateError(error: DbErrorLike, duplicateOf?: { choreId: string; logDate?: DateString }) {
    if (!duplicateOf) return toRepositoryError(error, null)
    return toRepositoryError(error, async () => {
      let query = this.client.from('logs').select('*').eq('chore_id', duplicateOf.choreId).neq('status', 'rejected')
      if (duplicateOf.logDate) query = query.eq('log_date', duplicateOf.logDate)
      const { data, error: fetchError } = await query.order('created_at', { ascending: true }).limit(1)
      if (fetchError || !data || data.length === 0) return null
      return toLog(data[0] as Record<string, unknown>)
    })
  }

  // --- 書き込み ---
  // 公開メソッドは write() で包み、成功した直後にだけ購読者へ合図する（失敗時は何も変わっていないので出さない）。
  // 本体は do〜 に置く。

  recordLog(input: RecordLogInput): Promise<Log> {
    return this.write(() => this.doRecordLog(input))
  }

  cancelLog(logId: string, reason: string | null = null): Promise<void> {
    return this.write(() => this.doCancelLog(logId, reason))
  }

  approveLog(logId: string): Promise<void> {
    return this.write(() => this.doApproveLog(logId))
  }

  rejectLog(logId: string, reason: string | null = null): Promise<void> {
    return this.write(() => this.doRejectLog(logId, reason))
  }

  approveLogs(logIds: readonly string[]): Promise<void> {
    return this.write(() => this.doApproveLogs(logIds))
  }

  markPaid(memberId: string, month: DateString, resolution?: PendingResolution): Promise<Payout> {
    return this.write(() => this.doMarkPaid(memberId, month, resolution))
  }

  cancelPayout(memberId: string, month: DateString): Promise<void> {
    return this.write(() => this.doCancelPayout(memberId, month))
  }

  addMember(input: AddMemberInput): Promise<Member> {
    return this.write(() => this.doAddMember(input))
  }

  updateMember(memberId: string, patch: MemberPatch): Promise<Member> {
    return this.write(() => this.doUpdateMember(memberId, patch))
  }

  createChore(input: Omit<NewChoreInput, 'id' | 'sort_order'> & { sort_order?: number }): Promise<Chore> {
    return this.write(() => this.doCreateChore(input))
  }

  updateChore(choreId: string, patch: ChorePatch): Promise<Chore> {
    return this.write(() => this.doUpdateChore(choreId, patch))
  }

  setRequireApproval(isRequired: boolean): Promise<Household> {
    return this.write(() => this.doSetRequireApproval(isRequired))
  }

  setAmountSettings(patch: Partial<AmountSettings>): Promise<Household> {
    return this.write(() => this.doSetAmountSettings(patch))
  }

  setDuty(choreId: string, weekday: number, memberId: string | null): Promise<void> {
    return this.write(() => this.doSetDuty(choreId, weekday, memberId))
  }

  private async write<T>(operation: () => Promise<T>): Promise<T> {
    const result = await operation()
    this.invalidate()
    return result
  }

  // 先に domain の関数で事前判定する（UI に分かりやすいエラーを返すため）。最終防衛線は DB の RLS / trigger。
  // 金額・status・日付範囲の最終決定は trigger なので、insert には上書きされてよい値を送る。
  // 戻り値は DB が返した行から作り、自分の getSnapshot は呼び直さない。

  private async doRecordLog(input: RecordLogInput): Promise<Log> {
    const { snapshot, actor, now, today } = await this.prepare()
    const target = findOrThrow(snapshot.members, input.memberId ?? actor.id, 'メンバー')
    const chore = findOrThrow(snapshot.chores, input.choreId, '家事')
    if (!chore.is_active) throw new RepositoryError('inactive', '無効化された家事は記録できません')
    if (!target.is_active) throw new RepositoryError('inactive', '無効化されたメンバーの記録はできません')

    const logDate = input.logDate ?? today
    const result = prepareLogInsert({
      actor,
      target,
      household: snapshot.household,
      chore,
      logDate,
      note: input.note,
      today,
      now,
      existingLogs: snapshot.logs,
      payouts: snapshot.payouts,
      duties: snapshot.duties,
    })
    if (!result.ok) {
      if (result.reason === 'duplicate') throw new DuplicateLogError(result.existing)
      throw new RepositoryError(result.reason, REJECTION_MESSAGES[result.reason])
    }

    // 「1回だけ」の家事は日付を問わず重複なので、既存 log の取り直しも日付で絞らない
    const duplicateOf = { choreId: chore.id, logDate: chore.schedule?.kind === 'once' ? undefined : logDate }
    const row = await this.execute(this.client.from('logs').insert(result.draft).select().single(), duplicateOf)
    return toLog(row as Record<string, unknown>)
  }

  private async doCancelLog(logId: string, reason: string | null = null): Promise<void> {
    const { snapshot, actor, now } = await this.prepare()
    const log = findOrThrow(snapshot.logs, logId, '記録')
    assertNotPaidLocked(snapshot, log)

    if (actor.role === 'child') {
      // 子が取り消せるのは自分の確認待ちだけ（RLS も同じ条件）。承認済みは親が履歴から取り消す
      if (log.member_id !== actor.id || log.status !== 'pending') {
        throw new RepositoryError('forbidden', '取り消せるのは自分の確認待ちの記録だけです')
      }
      // RLS で弾かれた delete はエラーでなく 0 行になるので、行を返させて確かめる
      const deleted = await this.execute(this.client.from('logs').delete().eq('id', logId).select('id'))
      if (Array.isArray(deleted) && deleted.length === 0) {
        throw new RepositoryError('forbidden', '取り消せるのは自分の確認待ちの記録だけです')
      }
      return
    }

    if (log.status === 'rejected') {
      throw new RepositoryError('invalid_status', 'すでに却下・取り消し済みの記録です')
    }
    // 家事の記録は承認済み・確認待ちどちらも rejected にして残す（削除しない）
    await this.execute(
      this.client
        .from('logs')
        .update({ status: 'rejected', reviewed_by: actor.id, reviewed_at: now, reject_reason: reason })
        .eq('id', logId)
        .select()
        .single(),
    )
  }

  private async doApproveLog(logId: string): Promise<void> {
    const context = await this.prepare()
    await this.reviewOne(context, logId, { type: 'approve' })
  }

  private async doRejectLog(logId: string, reason: string | null = null): Promise<void> {
    const context = await this.prepare()
    await this.reviewOne(context, logId, { type: 'reject', reason })
  }

  private async doApproveLogs(logIds: readonly string[]): Promise<void> {
    const { snapshot, actor, now } = await this.prepare()
    for (const logId of logIds) {
      const log = findOrThrow(snapshot.logs, logId, '記録')
      assertNotPaidLocked(snapshot, log)
      reviewOrThrow(log, actor, { type: 'approve' }, now)
    }
    // 全件成功か全件失敗かは RPC（1トランザクション）が保証する
    await this.execute(this.client.rpc('approve_logs', { ids: [...logIds] }))
  }

  private async doMarkPaid(memberId: string, month: DateString, resolution?: PendingResolution): Promise<Payout> {
    const { snapshot, actor } = await this.prepare()
    if (actor.role !== 'parent') throw new RepositoryError('forbidden', '親だけが操作できます')
    const targetMonth = monthOf(month)
    findOrThrow(snapshot.members, memberId, 'メンバー')
    try {
      assertNotYetPaid(snapshot.payouts, memberId, targetMonth)
      planPendingResolution(snapshot.logs, memberId, targetMonth, resolution)
    } catch (cause) {
      throw toPayoutRepositoryError(cause)
    }
    // resolution は加工せず渡す。確認待ちの処理・合計計算・insert は RPC が1トランザクションで行う
    const data = await this.execute(
      this.client.rpc('mark_paid', { member_id: memberId, month: targetMonth, resolution: resolution ?? null }),
    )
    const row = Array.isArray(data) ? data[0] : data
    if (!row) throw new Error('mark_paid が支払いの行を返しませんでした')
    return toPayout(row as Record<string, unknown>)
  }

  private async doCancelPayout(memberId: string, month: DateString): Promise<void> {
    const { snapshot, actor } = await this.prepare()
    if (actor.role !== 'parent') throw new RepositoryError('forbidden', '親だけが操作できます')
    const targetMonth = monthOf(month)
    const payout = snapshot.payouts.find((item) => item.member_id === memberId && item.month === targetMonth)
    if (!payout) throw new RepositoryError('not_paid', 'この月は支払い済みではありません')
    await this.execute(this.client.from('payouts').delete().eq('id', payout.id))
  }

  private async doAddMember(input: AddMemberInput): Promise<Member> {
    const { snapshot, actor } = await this.prepare()
    const nextSortOrder = Math.max(-1, ...snapshot.members.map((member) => member.sort_order)) + 1
    const member = buildNewMember(actor, { ...input, id: crypto.randomUUID(), sort_order: nextSortOrder })
    // user_id は null のまま（アカウント発行は Edge Function の責務）
    const row = await this.execute(this.client.from('members').insert(member).select().single())
    return toMember(row as Record<string, unknown>)
  }

  private async doUpdateMember(memberId: string, patch: MemberPatch): Promise<Member> {
    const { snapshot, actor } = await this.prepare()
    const target = findOrThrow(snapshot.members, memberId, 'メンバー')
    applyMemberUpdate(actor, target, patch, snapshot.members)
    const row = await this.execute(
      this.client.from('members').update(stripUndefined(patch)).eq('id', memberId).select().single(),
    )
    return toMember(row as Record<string, unknown>)
  }

  private async doCreateChore(input: Omit<NewChoreInput, 'id' | 'sort_order'> & { sort_order?: number }): Promise<Chore> {
    const { snapshot, actor } = await this.prepare()
    const nextSortOrder = Math.max(-1, ...snapshot.chores.map((chore) => chore.sort_order)) + 1
    const chore = buildNewChore(actor, {
      ...input,
      id: crypto.randomUUID(),
      sort_order: input.sort_order ?? nextSortOrder,
    })
    const row = await this.execute(this.client.from('chores').insert(chore).select().single())
    return toChore(row as Record<string, unknown>)
  }

  private async doUpdateChore(choreId: string, patch: ChorePatch): Promise<Chore> {
    const { snapshot, actor } = await this.prepare()
    const chore = findOrThrow(snapshot.chores, choreId, '家事')
    applyChoreUpdate(actor, chore, patch)
    const row = await this.execute(
      this.client.from('chores').update(stripUndefined(patch)).eq('id', choreId).select().single(),
    )
    return toChore(row as Record<string, unknown>)
  }

  private async doSetRequireApproval(isRequired: boolean): Promise<Household> {
    const { snapshot, actor } = await this.prepare()
    if (actor.role !== 'parent') throw new RepositoryError('forbidden', '親だけが操作できます')
    return this.updateHousehold(snapshot.household.id, { require_approval: isRequired })
  }

  private async doSetAmountSettings(patch: Partial<AmountSettings>): Promise<Household> {
    const { snapshot, actor } = await this.prepare()
    applyAmountSettings(actor, snapshot.household, patch)
    return this.updateHousehold(snapshot.household.id, stripUndefined(patch))
  }

  private async doSetDuty(choreId: string, weekday: number, memberId: string | null): Promise<void> {
    const { snapshot, actor } = await this.prepare()
    try {
      applyDutyChange(actor, snapshot.duties, snapshot.chores, snapshot.members, { choreId, weekday, memberId }, () =>
        crypto.randomUUID(),
      )
    } catch (cause) {
      if (cause instanceof DutyRuleError) {
        throw new RepositoryError(cause.code === 'forbidden' ? 'forbidden' : 'invalid_input', cause.message)
      }
      throw cause
    }
    if (memberId === null) {
      await this.execute(this.client.from('duties').delete().eq('chore_id', choreId).eq('weekday', weekday))
      return
    }
    // applyDutyChange が家事の存在を確かめているので find は必ず当たる
    const chore = findOrThrow(snapshot.chores, choreId, '家事')
    await this.execute(
      this.client
        .from('duties')
        .upsert(
          { household_id: chore.household_id, chore_id: choreId, weekday, member_id: memberId },
          { onConflict: 'chore_id,weekday' },
        ),
    )
  }

  // --- 書き込みの共通部品 ---

  private async prepare(): Promise<WriteContext> {
    const snapshot = await this.getSnapshot()
    const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
    if (!actor) throw new RepositoryError('not_found', '操作するメンバーが見つかりません')
    if (!actor.is_active) throw new RepositoryError('inactive', '無効化されたメンバーは操作できません')
    const date = new Date()
    return { snapshot, actor, now: date.toISOString(), today: toJstDateString(date) }
  }

  private async reviewOne({ snapshot, actor, now }: WriteContext, logId: string, decision: ReviewDecision) {
    const log = findOrThrow(snapshot.logs, logId, '記録')
    assertNotPaidLocked(snapshot, log)
    const next = reviewOrThrow(log, actor, decision, now)
    const patch: Record<string, unknown> = {
      status: next.status,
      reviewed_by: next.reviewed_by,
      reviewed_at: next.reviewed_at,
    }
    if (decision.type === 'reject') patch.reject_reason = decision.reason
    await this.execute(this.client.from('logs').update(patch).eq('id', logId).select().single())
  }

  private async updateHousehold(householdId: string, patch: Record<string, unknown>): Promise<Household> {
    const row = await this.execute(
      this.client.from('households').update(patch).eq('id', householdId).select().single(),
    )
    return toHousehold(row as Record<string, unknown>)
  }

  /** クエリを実行して data を返す。エラーは Repository の契約のエラーに変換する */
  private async execute(
    query: PromiseLike<QueryResult>,
    duplicateOf?: { choreId: string; logDate?: DateString },
  ): Promise<unknown> {
    const { data, error } = await query
    if (!error) return data
    if (error.code === NO_ROWS_CODE) throw new RepositoryError('not_found', '対象が見つからないか、操作する権限がありません')
    throw await this.translateError(error, duplicateOf)
  }
}

function findOrThrow<T extends { id: string }>(items: readonly T[], id: string, label: string): T {
  const found = items.find((item) => item.id === id)
  if (!found) throw new RepositoryError('not_found', `${label}が見つかりません`)
  return found
}

/** 支払い済みロックは DB の trigger が最終防衛線。UI 向けに先に弾く */
function assertNotPaidLocked(snapshot: Snapshot, log: Log): void {
  if (isMemberMonthPaid(snapshot.payouts, log.member_id, log.log_date)) {
    throw new RepositoryError('paid_locked', REJECTION_MESSAGES.paid_locked)
  }
}

function reviewOrThrow(log: Log, actor: Member, decision: ReviewDecision, now: string): Log {
  try {
    return reviewChoreLog(log, actor, decision, now)
  } catch (cause) {
    if (cause instanceof LogRuleError) throw new RepositoryError(cause.code, cause.message)
    throw cause
  }
}

function toPayoutRepositoryError(cause: unknown): unknown {
  return cause instanceof PayoutError ? new RepositoryError(cause.code, cause.message) : cause
}
