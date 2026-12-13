// メンバー・家事の編集ルール。spec 3章「triggerで保証すること」「RLS」と 4.4 を写した純粋関数。
// DB 側は trigger（OLD/NEW 比較）で守るが、ローカルのデモでも同じ拒否が起きるようにここに置く。
// 副作用・Date.now・乱数は使わない。ID は呼び出し側が渡す。
import type { Chore, Member } from './types'

export const FAMILY_CHORE_DEFAULT_AMOUNT_YEN = 50
/** 個人の家事の初期金額。子が追加する家事はこの額に固定される */
export const PERSONAL_CHORE_AMOUNT_YEN = 20

export type MemberRuleErrorCode =
  | 'household_mismatch'
  | 'not_parent'
  | 'not_self'
  | 'forbidden_column'
  | 'last_parent'
  | 'not_own_chore'
  | 'invalid_amount'
  | 'invalid_member'

export class MemberRuleError extends Error {
  constructor(
    public readonly code: MemberRuleErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'MemberRuleError'
  }
}

/** 子が変えてよい列。RLS は行単位なので列の制限は trigger 相当のここで行う */
const CHILD_MEMBER_COLUMNS = ['color', 'emoji'] as const
const CHILD_CHORE_COLUMNS = ['name', 'icon', 'is_active', 'sort_order'] as const

/** 親でも書き換えない列（行の同一性・所属世帯） */
type ImmutableColumn = 'id' | 'household_id'

export type MemberPatch = Partial<Omit<Member, ImmutableColumn>>
export type ChorePatch = Partial<Omit<Chore, ImmutableColumn>>

export interface NewChoreInput {
  id: string
  name: string
  icon: string
  /** null＝家族の家事 */
  owner_member_id: string | null
  /** 親のみ指定できる。省略時は家族=50 / 個人=20。子の指定は無視して20円に固定する */
  amount_yen?: number
  sort_order: number
}

function assertSameHousehold(actor: Member, householdId: string): void {
  if (actor.household_id !== householdId) {
    throw new MemberRuleError('household_mismatch', '別の世帯のデータは編集できません')
  }
}

function isValidAmount(amountYen: number): boolean {
  return Number.isInteger(amountYen) && amountYen >= 0
}

/**
 * patch のうち OLD と値が変わる列だけを取り出す。
 * trigger は OLD/NEW の比較なので、同じ値を送り直すだけなら許可する。
 */
function changedKeys<T extends object>(current: T, patch: Partial<T>): (keyof T)[] {
  return (Object.keys(patch) as (keyof T)[]).filter(
    (key) => patch[key] !== undefined && patch[key] !== current[key],
  )
}

function assertOnlyColumns<T extends object>(
  current: T,
  patch: Partial<T>,
  allowed: readonly string[],
): void {
  const forbidden = changedKeys(current, patch).filter((key) => !allowed.includes(String(key)))
  if (forbidden.length > 0) {
    throw new MemberRuleError(
      'forbidden_column',
      `子が変更できない項目です: ${forbidden.map(String).join(', ')}`,
    )
  }
}

/**
 * target を更新したとき、世帯の有効な親が 0 人になるか。
 * 無効化された親は操作できないので「親」に数えない。
 */
function wouldRemoveLastParent(target: Member, next: Member, members: readonly Member[]): boolean {
  const isActiveParent = (member: Member) => member.role === 'parent' && member.is_active
  if (!isActiveParent(target) || isActiveParent(next)) return false
  return !members.some(
    (member) =>
      member.id !== target.id &&
      member.household_id === target.household_id &&
      isActiveParent(member),
  )
}

/**
 * メンバーの編集。更新後の Member を返す。
 * - 子：自分の行の color / emoji のみ
 * - 親：全列。ただし最後の親を子にする・無効化する更新は拒否
 * members は同じ世帯の全メンバー（最後の親の判定用）。
 */
export function applyMemberUpdate(
  actor: Member,
  target: Member,
  patch: MemberPatch,
  members: readonly Member[],
): Member {
  assertSameHousehold(actor, target.household_id)

  if (actor.role === 'child') {
    if (actor.id !== target.id) {
      throw new MemberRuleError('not_self', '自分以外のメンバーは編集できません')
    }
    assertOnlyColumns(target, patch, CHILD_MEMBER_COLUMNS)
  }

  const next: Member = { ...target, ...stripUndefined(patch) }
  if (wouldRemoveLastParent(target, next, members)) {
    throw new MemberRuleError('last_parent', '最後の親は子に変更・無効化できません')
  }
  return next
}

/**
 * 家事の編集。更新後の Chore を返す。
 * - 子：自分の家事（owner_member_id が自分）の name / icon / is_active / sort_order のみ。金額は変更不可
 * - 親：全列（金額変更は親のみ）
 */
export function applyChoreUpdate(actor: Member, chore: Chore, patch: ChorePatch): Chore {
  assertSameHousehold(actor, chore.household_id)

  if (actor.role === 'child') {
    if (chore.owner_member_id !== actor.id) {
      throw new MemberRuleError('not_own_chore', '自分の家事だけ編集できます')
    }
    assertOnlyColumns(chore, patch, CHILD_CHORE_COLUMNS)
  }

  const next: Chore = { ...chore, ...stripUndefined(patch) }
  if (!isValidAmount(next.amount_yen)) {
    throw new MemberRuleError('invalid_amount', '金額は0以上の整数で指定してください')
  }
  return next
}

/**
 * 家事の新規作成。
 * - 子：自分の個人の家事だけ。金額は 20 円に固定（入力値は無視）
 * - 親：家族の家事も全員の個人の家事も。金額は省略時に家族=50 / 個人=20
 */
export function buildNewChore(actor: Member, input: NewChoreInput): Chore {
  const isPersonal = input.owner_member_id !== null

  if (actor.role === 'child') {
    if (input.owner_member_id !== actor.id) {
      throw new MemberRuleError('not_own_chore', '子は自分の家事だけ追加できます')
    }
  }

  const defaultAmountYen = isPersonal ? PERSONAL_CHORE_AMOUNT_YEN : FAMILY_CHORE_DEFAULT_AMOUNT_YEN
  const amountYen =
    actor.role === 'child' ? PERSONAL_CHORE_AMOUNT_YEN : (input.amount_yen ?? defaultAmountYen)
  if (!isValidAmount(amountYen)) {
    throw new MemberRuleError('invalid_amount', '金額は0以上の整数で指定してください')
  }

  return {
    id: input.id,
    household_id: actor.household_id,
    name: input.name,
    icon: input.icon,
    owner_member_id: input.owner_member_id,
    amount_yen: amountYen,
    sort_order: input.sort_order,
    is_active: true,
  }
}

/** 金額変更は親のみ。画面が「変更できるか」を判定するのにも使う */
export function canChangeChoreAmount(actor: Member): boolean {
  return actor.role === 'parent'
}

export interface NewMemberInput {
  id: string
  name: string
  color: string
  emoji: string
  role: Member['role']
  sort_order: number
}

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/

/**
 * メンバーの追加（親のみ）。user_id は null＝未招待。認証情報の発行は Repository の外
 * （Supabase では Edge Function）の責務で、ここでは扱わない。
 */
export function buildNewMember(actor: Member, input: NewMemberInput): Member {
  if (actor.role !== 'parent') {
    throw new MemberRuleError('not_parent', '親だけがメンバーを追加できます')
  }
  const name = input.name.trim()
  if (name === '') throw new MemberRuleError('invalid_member', 'メンバー名を入力してください')
  if (!HEX_COLOR_PATTERN.test(input.color)) {
    throw new MemberRuleError('invalid_member', '色は #rrggbb 形式で指定してください')
  }
  if (input.emoji.trim() === '') throw new MemberRuleError('invalid_member', '絵文字を指定してください')
  if (input.role !== 'parent' && input.role !== 'child') {
    throw new MemberRuleError('invalid_member', 'ロールは parent / child のどちらかです')
  }
  return {
    id: input.id,
    household_id: actor.household_id,
    user_id: null,
    role: input.role,
    name,
    color: input.color,
    emoji: input.emoji,
    sort_order: input.sort_order,
    is_active: true,
  }
}

function stripUndefined<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<T>
}
