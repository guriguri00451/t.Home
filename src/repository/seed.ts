import type { Chore, Duty, Household, IsoTimestamp, Log, Member, Payout } from '../domain/types'
import { DEFAULT_OTHER_AMOUNT_YEN, DEFAULT_OWN_DUTY_AMOUNT_YEN } from '../domain/amounts'

export interface LocalState {
  household: Household
  members: Member[]
  chores: Chore[]
  duties: Duty[]
  logs: Log[]
  payouts: Payout[]
}

export const SEED_HOUSEHOLD_ID = 'household-1'
export const SEED_PARENT_ID = 'member-1'
export const SEED_CHILD_IDS = ['member-2', 'member-3'] as const

const SEED_MEMBERS: Pick<Member, 'id' | 'role' | 'name' | 'color' | 'emoji'>[] = [
  { id: SEED_PARENT_ID, role: 'parent', name: 'メンバー1', color: '#2f855a', emoji: '🦊' },
  { id: SEED_CHILD_IDS[0], role: 'child', name: 'メンバー2', color: '#dd6b20', emoji: '🐼' },
  { id: SEED_CHILD_IDS[1], role: 'child', name: 'メンバー3', color: '#3182ce', emoji: '🐸' },
]

const SEED_CHORES = [
  { name: '洗濯', icon: '🧺' },
  { name: '食器洗い', icon: '🍽️' },
  { name: '掃除', icon: '🧹' },
]

// デモ用の当番表の例（曜日は 0=日 … 6=土）。親が管理タブの「家事と金額」の当番表から変えられる
const SEED_DUTIES: { choreId: string; weekday: Duty['weekday']; memberId: string }[] = [
  { choreId: 'chore-family-1', weekday: 1, memberId: SEED_CHILD_IDS[0] },
  { choreId: 'chore-family-1', weekday: 4, memberId: SEED_CHILD_IDS[1] },
  { choreId: 'chore-family-2', weekday: 2, memberId: SEED_CHILD_IDS[1] },
  { choreId: 'chore-family-2', weekday: 5, memberId: SEED_PARENT_ID },
  { choreId: 'chore-family-3', weekday: 6, memberId: SEED_PARENT_ID },
  { choreId: 'chore-family-3', weekday: 0, memberId: SEED_CHILD_IDS[0] },
]

export function buildSeedState(now: IsoTimestamp): LocalState {
  const members: Member[] = SEED_MEMBERS.map((member, index) => ({
    ...member,
    household_id: SEED_HOUSEHOLD_ID,
    user_id: null,
    sort_order: index,
    is_active: true,
  }))

  const chores: Chore[] = SEED_CHORES.map((chore, index) => ({
    id: `chore-family-${index + 1}`,
    household_id: SEED_HOUSEHOLD_ID,
    ...chore,
    sort_order: index,
    is_active: true,
  }))
  return {
    household: { id: SEED_HOUSEHOLD_ID, name: 'わが家', require_approval: true, own_duty_amount_yen: DEFAULT_OWN_DUTY_AMOUNT_YEN, other_amount_yen: DEFAULT_OTHER_AMOUNT_YEN, created_at: now },
    members,
    chores,
    duties: SEED_DUTIES.map((duty, index) => ({
      id: `duty-seed-${index + 1}`,
      household_id: SEED_HOUSEHOLD_ID,
      chore_id: duty.choreId,
      weekday: duty.weekday,
      member_id: duty.memberId,
    })),
    logs: [],
    payouts: [],
  }
}
