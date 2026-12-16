import type { Chore, DateString, Duty, Member, Weekday } from './types'

export const WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6]
export const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'] as const

export type DutyRuleErrorCode = 'forbidden' | 'invalid_weekday' | 'unknown_chore' | 'unknown_member'

export class DutyRuleError extends Error {
  constructor(
    public readonly code: DutyRuleErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'DutyRuleError'
  }
}

export function isWeekday(value: unknown): value is Weekday {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 6
}

/** 端末のタイムゾーンに依存しないよう、'YYYY-MM-DD' を UTC 0:00 として曜日を求める。 */
export function weekdayOf(dateString: DateString): Weekday {
  return new Date(`${dateString}T00:00:00Z`).getUTCDay() as Weekday
}

export interface SetDutyInput {
  choreId: string
  weekday: number
  /** null で当番を外す */
  memberId: string | null
}

/**
 * 当番を1つ設定／解除した後の duties を返す（引数は変更しない）。
 * 当番表は親だけが編集できる。無効化済みの家事・メンバーは「過去の当番表を残す」ため既存行は触らないが、
 * 新たに割り当てるのは有効なものに限る。
 */
export function applyDutyChange(
  actor: Member,
  duties: readonly Duty[],
  chores: readonly Chore[],
  members: readonly Member[],
  input: SetDutyInput,
  newId: () => string,
): Duty[] {
  if (actor.role !== 'parent') throw new DutyRuleError('forbidden', '当番表を変えられるのは親だけです')
  if (!isWeekday(input.weekday)) throw new DutyRuleError('invalid_weekday', '曜日が正しくありません')
  const chore = chores.find((item) => item.id === input.choreId)
  if (!chore) throw new DutyRuleError('unknown_chore', '家事が見つかりません')

  const others = duties.filter((duty) => !(duty.chore_id === input.choreId && duty.weekday === input.weekday))
  if (input.memberId === null) return others

  const member = members.find((item) => item.id === input.memberId)
  if (!member || !member.is_active) throw new DutyRuleError('unknown_member', '当番にできるメンバーが見つかりません')
  return [
    ...others,
    { id: newId(), household_id: chore.household_id, chore_id: chore.id, weekday: input.weekday, member_id: member.id },
  ]
}

/** その曜日の当番を、家事の並び順で返す。無効な家事は出さない。 */
export function dutiesOnWeekday(duties: readonly Duty[], chores: readonly Chore[], weekday: Weekday): Duty[] {
  const activeChoreOrder = new Map(chores.filter((chore) => chore.is_active).map((chore) => [chore.id, chore.sort_order]))
  return duties
    .filter((duty) => duty.weekday === weekday && activeChoreOrder.has(duty.chore_id))
    .sort((a, b) => activeChoreOrder.get(a.chore_id)! - activeChoreOrder.get(b.chore_id)!)
}

/** 月カレンダーの1マス。日付のない（前後の月の）マスは null。週は日曜始まり。 */
export function buildMonthGrid(month: DateString): (DateString | null)[][] {
  const [year, monthNumber] = month.split('-').map(Number)
  const firstWeekday = weekdayOf(`${month.slice(0, 7)}-01`)
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()

  const cells: (DateString | null)[] = [
    ...Array<null>(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => `${month.slice(0, 7)}-${String(index + 1).padStart(2, '0')}`),
  ]
  while (cells.length % WEEKDAYS.length !== 0) cells.push(null)

  const weeks: (DateString | null)[][] = []
  for (let start = 0; start < cells.length; start += WEEKDAYS.length) weeks.push(cells.slice(start, start + WEEKDAYS.length))
  return weeks
}

/** 家事×曜日の当番のメンバー id。当番がいなければ null。 */
export function dutyOwnerOf(duties: readonly Duty[], choreId: string, weekday: Weekday): string | null {
  return duties.find((duty) => duty.chore_id === choreId && duty.weekday === weekday)?.member_id ?? null
}
