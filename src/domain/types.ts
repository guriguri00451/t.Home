// spec 3章のテーブル定義に対応。日付は 'YYYY-MM-DD'（JST）、時刻は ISO 8601 文字列で持つ。
export type DateString = string
export type IsoTimestamp = string

export type Role = 'parent' | 'child'
export type LogStatus = 'pending' | 'approved' | 'rejected'

export interface Household {
  id: string
  name: string
  require_approval: boolean
  /** 自分が当番の家事の金額（円） */
  own_duty_amount_yen: number
  /** 他の人が当番、または誰の当番でもない家事の金額（円） */
  other_amount_yen: number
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
  sort_order: number
  is_active: boolean
  /** いつやる家事か。予定表示だけに使い、記録のルール・金額には影響しない。未設定・null＝決まっていない */
  schedule?: ChoreSchedule | null
}

export type ChoreSchedule =
  | { kind: 'daily' }
  | { kind: 'weekly'; weekdays: Weekday[] }
  /** 月末を超える日（31日など）はその月の末日に寄せる */
  | { kind: 'monthly'; day: number }
  /** その日だけの家事。誰かが記録したら終わり（重複判定は logRules.findDuplicateLog） */
  | { kind: 'once'; date: DateString }

/**
 * 曜日ごとの当番表。記録のルール・金額には影響しない「予定」だけの情報。
 * 同じ家事・同じ曜日に当番は1人（なしの場合は行を持たない）。
 */
export interface Duty {
  id: string
  household_id: string
  chore_id: string
  /** JST の曜日。0=日 … 6=土 */
  weekday: Weekday
  member_id: string
}

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

export interface Log {
  id: string
  household_id: string
  member_id: string
  chore_id: string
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
