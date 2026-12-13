// spec 3章のテーブル定義に対応。日付は 'YYYY-MM-DD'（JST）、時刻は ISO 8601 文字列で持つ。
export type DateString = string
export type IsoTimestamp = string

export type Role = 'parent' | 'child'
export type RequestStatus = 'open' | 'reported' | 'done' | 'cancelled'
export type LogStatus = 'pending' | 'approved' | 'rejected'

export interface Household {
  id: string
  name: string
  require_approval: boolean
  created_at: IsoTimestamp
}

export interface Member {
  id: string
  household_id: string
  user_id: string | null
  role: Role
  name: string
  color: string
  emoji: string
  sort_order: number
  is_active: boolean
}

export interface Chore {
  id: string
  household_id: string
  name: string
  icon: string
  /** null＝家族の家事。値あり＝そのメンバーだけが記録できる個人の家事 */
  owner_member_id: string | null
  amount_yen: number
  sort_order: number
  is_active: boolean
}

export interface Request {
  id: string
  household_id: string
  created_by: string
  /** null なら「誰でも」（早い者勝ち） */
  assignee_id: string | null
  title: string
  note: string | null
  reward_yen: number
  due_date: DateString | null
  status: RequestStatus
  claimed_by: string | null
  created_at: IsoTimestamp
}

export interface Log {
  id: string
  household_id: string
  member_id: string
  /** 依頼経由の記録は null */
  chore_id: string | null
  /** 依頼経由の記録のみ */
  request_id: string | null
  log_date: DateString
  amount_yen: number
  status: LogStatus
  reviewed_by: string | null
  reviewed_at: IsoTimestamp | null
  reject_reason: string | null
  note: string | null
  created_at: IsoTimestamp
}

export interface Payout {
  id: string
  household_id: string
  member_id: string
  /** 対象月の1日（'YYYY-MM-01'） */
  month: DateString
  amount_yen: number
  paid_at: IsoTimestamp
  paid_by: string
}
