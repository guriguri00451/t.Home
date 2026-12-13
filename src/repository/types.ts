import type { ChorePatch, MemberPatch, NewChoreInput } from '../domain/memberRules'
import type { PendingResolution } from '../domain/payouts'
import type { Chore, DateString, Household, Log, Member, Payout, Request } from '../domain/types'

/** 画面が1回の取得で受け取る全データ。変更通知のたびに丸ごと取り直す前提（architecture.md 1）。 */
export interface Snapshot {
  /** 「操作するメンバー」。デモの切替で変わる */
  actorMemberId: string
  household: Household
  members: Member[]
  chores: Chore[]
  requests: Request[]
  logs: Log[]
  payouts: Payout[]
}

export interface RecordLogInput {
  choreId: string
  /** 省略時は JST の今日 */
  logDate?: DateString
  /** 親の代理記録で「やった人」を指定する。省略時は操作メンバー本人 */
  memberId?: string
  note?: string | null
}

export interface AddMemberInput {
  name: string
  color: string
  emoji: string
  role: Member['role']
}

export interface CreateRequestInput {
  title: string
  note?: string | null
  rewardYen: number
  /** null / 省略で「誰でも」 */
  assigneeId?: string | null
  dueDate?: DateString | null
}

export type { PendingResolution } from '../domain/payouts'

export type RepositoryErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'out_of_range'
  | 'paid_locked'
  | 'invalid_input'
  | 'invalid_status'
  | 'inactive'
  | 'already_paid'
  | 'not_paid'
  | 'pending_logs_remain'
  | 'corrupt_storage'

export class RepositoryError extends Error {
  constructor(
    public readonly code: RepositoryErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'RepositoryError'
  }
}

/** 重複は「弾く」のでなく既存 log を見せる（architecture.md 3）。UI は existing から「○○がやったよ」を作る。 */
export class DuplicateLogError extends Error {
  constructor(public readonly existing: Log) {
    super('同じ日に同じ家事の記録がすでにあります')
    this.name = 'DuplicateLogError'
  }
}

/**
 * 画面が触る唯一のデータ層。
 * 複数テーブルにまたがる操作は1メソッド＝1トランザクション（Supabase では RPC 1回）。
 * 失敗したメソッドは何も保存しない。
 */
export interface Repository {
  getSnapshot(): Promise<Snapshot>
  /** 変更通知。「再取得してね」の合図だけで、ペイロードは持たない。戻り値で解除する */
  subscribe(listener: () => void): () => void

  recordLog(input: RecordLogInput): Promise<Log>
  /** 子は自分の確認待ちの削除、親は承認済み・確認待ちの却下扱い（依頼経由なら request も更新） */
  cancelLog(logId: string, reason?: string | null): Promise<void>
  approveLog(logId: string): Promise<void>
  rejectLog(logId: string, reason?: string | null): Promise<void>
  /** 全件成功か全件失敗か。1件でも拒否されたら何も変えない */
  approveLogs(logIds: readonly string[]): Promise<void>

  createRequest(input: CreateRequestInput): Promise<Request>
  duplicateRequest(requestId: string, overrides?: Partial<CreateRequestInput>): Promise<Request>
  reportRequest(requestId: string): Promise<Log>
  cancelReport(requestId: string): Promise<void>
  withdrawRequest(requestId: string): Promise<void>

  /** month は 'YYYY-MM-01'（日付が来ても月初に正規化する） */
  markPaid(memberId: string, month: DateString, resolution?: PendingResolution): Promise<Payout>
  cancelPayout(memberId: string, month: DateString): Promise<void>

  /** 認証情報の発行は扱わない（user_id は null＝未招待のまま） */
  addMember(input: AddMemberInput): Promise<Member>
  updateMember(memberId: string, patch: MemberPatch): Promise<Member>
  createChore(input: Omit<NewChoreInput, 'id' | 'sort_order'> & { sort_order?: number }): Promise<Chore>
  updateChore(choreId: string, patch: ChorePatch): Promise<Chore>
  setRequireApproval(isRequired: boolean): Promise<Household>
}
