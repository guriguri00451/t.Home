import type { Chore, ChoreSchedule, Duty, Household, Log, Member, Payout, Weekday } from '../../domain/types'
import { RepositoryError } from '../types'
import type { Snapshot } from '../types'

// DB の行 → ドメイン型。列名はドメイン型と同じ snake_case なので、
// 変換の目的は「形の検証」と数値・null の正規化（DB の壊れた行を画面に流さない）。
type Row = Record<string, unknown>

function corrupt(table: string, column: string): never {
  throw new RepositoryError('corrupt_storage', `${table}.${column} の値が不正です`)
}

function str(row: Row, table: string, column: string): string {
  const value = row[column]
  return typeof value === 'string' ? value : corrupt(table, column)
}

function nullableStr(row: Row, table: string, column: string): string | null {
  const value = row[column]
  if (value === null || value === undefined) return null
  return typeof value === 'string' ? value : corrupt(table, column)
}

// bigint 列は文字列で返ることがあるため数値文字列も受ける
function int(row: Row, table: string, column: string): number {
  const value = row[column]
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof parsed === 'number' && Number.isInteger(parsed) ? parsed : corrupt(table, column)
}

function bool(row: Row, table: string, column: string): boolean {
  const value = row[column]
  return typeof value === 'boolean' ? value : corrupt(table, column)
}

export function toHousehold(row: Row): Household {
  return {
    id: str(row, 'households', 'id'),
    name: str(row, 'households', 'name'),
    require_approval: bool(row, 'households', 'require_approval'),
    own_duty_amount_yen: int(row, 'households', 'own_duty_amount_yen'),
    other_amount_yen: int(row, 'households', 'other_amount_yen'),
    created_at: str(row, 'households', 'created_at'),
  }
}

export function toMember(row: Row): Member {
  const role = row.role
  if (role !== 'parent' && role !== 'child') corrupt('members', 'role')
  return {
    id: str(row, 'members', 'id'),
    household_id: str(row, 'members', 'household_id'),
    user_id: nullableStr(row, 'members', 'user_id'),
    role: role as Member['role'],
    name: str(row, 'members', 'name'),
    color: str(row, 'members', 'color'),
    emoji: str(row, 'members', 'emoji'),
    sort_order: int(row, 'members', 'sort_order'),
    is_active: bool(row, 'members', 'is_active'),
  }
}

function toSchedule(value: unknown): ChoreSchedule | null {
  if (value === null || value === undefined) return null
  // 形の詳細検査は DB（check 制約か trigger）が持つ。ここでは kind の有無だけ見る
  if (typeof value === 'object' && typeof (value as { kind?: unknown }).kind === 'string') {
    return value as ChoreSchedule
  }
  return corrupt('chores', 'schedule')
}

export function toChore(row: Row): Chore {
  return {
    id: str(row, 'chores', 'id'),
    household_id: str(row, 'chores', 'household_id'),
    name: str(row, 'chores', 'name'),
    icon: str(row, 'chores', 'icon'),
    sort_order: int(row, 'chores', 'sort_order'),
    is_active: bool(row, 'chores', 'is_active'),
    schedule: toSchedule(row.schedule),
  }
}

export function toDuty(row: Row): Duty {
  const weekday = int(row, 'duties', 'weekday')
  if (weekday < 0 || weekday > 6) corrupt('duties', 'weekday')
  return {
    id: str(row, 'duties', 'id'),
    household_id: str(row, 'duties', 'household_id'),
    chore_id: str(row, 'duties', 'chore_id'),
    weekday: weekday as Weekday,
    member_id: str(row, 'duties', 'member_id'),
  }
}

export function toLog(row: Row): Log {
  const status = row.status
  if (status !== 'pending' && status !== 'approved' && status !== 'rejected') corrupt('logs', 'status')
  return {
    id: str(row, 'logs', 'id'),
    household_id: str(row, 'logs', 'household_id'),
    member_id: str(row, 'logs', 'member_id'),
    chore_id: str(row, 'logs', 'chore_id'),
    log_date: str(row, 'logs', 'log_date'),
    amount_yen: int(row, 'logs', 'amount_yen'),
    status: status as Log['status'],
    reviewed_by: nullableStr(row, 'logs', 'reviewed_by'),
    reviewed_at: nullableStr(row, 'logs', 'reviewed_at'),
    reject_reason: nullableStr(row, 'logs', 'reject_reason'),
    note: nullableStr(row, 'logs', 'note'),
    created_at: str(row, 'logs', 'created_at'),
  }
}

export function toPayout(row: Row): Payout {
  return {
    id: str(row, 'payouts', 'id'),
    household_id: str(row, 'payouts', 'household_id'),
    member_id: str(row, 'payouts', 'member_id'),
    month: str(row, 'payouts', 'month'),
    amount_yen: int(row, 'payouts', 'amount_yen'),
    paid_at: str(row, 'payouts', 'paid_at'),
    paid_by: str(row, 'payouts', 'paid_by'),
  }
}

export interface SnapshotRows {
  households: Row[]
  members: Row[]
  chores: Row[]
  duties: Row[]
  logs: Row[]
  payouts: Row[]
}

/** 6テーブルの行と認証ユーザーIDから Snapshot を作る。自分の member が見つからなければ forbidden。 */
export function toSnapshot(rows: SnapshotRows, authUserId: string): Snapshot {
  const members = rows.members.map(toMember)
  const me = members.find((member) => member.user_id === authUserId)
  if (!me) throw new RepositoryError('forbidden', 'このアカウントに対応するメンバーが見つかりません')
  // RLS で自世帯の1行だけが見える前提。0行ならメンバーがいても世帯を読めていない
  const householdRow = rows.households.find((row) => row.id === me.household_id)
  if (!householdRow) throw new RepositoryError('not_found', '世帯が見つかりません')
  return {
    actorMemberId: me.id,
    household: toHousehold(householdRow),
    members,
    chores: rows.chores.map(toChore),
    duties: rows.duties.map(toDuty),
    logs: rows.logs.map(toLog),
    payouts: rows.payouts.map(toPayout),
  }
}
