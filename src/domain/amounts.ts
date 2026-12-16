import { weekdayOf } from './duties'
import { MemberRuleError, stripUndefined } from './memberRules'
import type { DateString, Duty, Household, Member } from './types'

export const DEFAULT_OWN_DUTY_AMOUNT_YEN = 20
export const DEFAULT_OTHER_AMOUNT_YEN = 50

export interface AmountSettings {
  own_duty_amount_yen: number
  other_amount_yen: number
}

interface AmountForLogInput {
  household: AmountSettings
  duties: readonly Duty[]
  choreId: string
  /** 「やった人」。代理記録でも操作者ではなくこちらで判定する */
  memberId: string
  /** 記録する日付。後付けでも、その日の曜日の当番表で判定する */
  logDate: DateString
}

/**
 * 記録の金額。その日の当番が本人なら「自分の当番の額」、
 * 他の人が当番・誰の当番でもない場合は「他の人の額」。
 * 家事ごとの金額は持たない（記録時の金額は log にスナップショットされる）。
 */
export function amountForLog({ household, duties, choreId, memberId, logDate }: AmountForLogInput): number {
  const weekday = weekdayOf(logDate)
  const duty = duties.find((item) => item.chore_id === choreId && item.weekday === weekday)
  return duty?.member_id === memberId ? household.own_duty_amount_yen : household.other_amount_yen
}

function isValidAmount(amountYen: number): boolean {
  return Number.isInteger(amountYen) && amountYen >= 0
}

/** 金額設定の変更。親のみ。変えても記録済みの log の金額は変わらない。 */
export function applyAmountSettings(actor: Member, household: Household, patch: Partial<AmountSettings>): Household {
  if (actor.household_id !== household.id) {
    throw new MemberRuleError('household_mismatch', '別の世帯のデータは編集できません')
  }
  if (actor.role !== 'parent') {
    throw new MemberRuleError('not_parent', '金額を変えられるのは親だけです')
  }
  const next = { ...household, ...stripUndefined(patch) }
  if (!isValidAmount(next.own_duty_amount_yen) || !isValidAmount(next.other_amount_yen)) {
    throw new MemberRuleError('invalid_amount', '金額は0以上の整数で指定してください')
  }
  return next
}
