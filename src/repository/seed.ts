import type { Chore, Household, IsoTimestamp, Log, Member, Payout, Request } from '../domain/types'
import { FAMILY_CHORE_DEFAULT_AMOUNT_YEN, PERSONAL_CHORE_AMOUNT_YEN } from '../domain/memberRules'

export interface LocalState {
  household: Household
  members: Member[]
  chores: Chore[]
  requests: Request[]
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

const FAMILY_CHORES = [
  { name: '洗濯', icon: '🧺' },
  { name: '食器洗い', icon: '🍽️' },
  { name: '掃除', icon: '🧹' },
]

export function buildSeedState(now: IsoTimestamp): LocalState {
  const members: Member[] = SEED_MEMBERS.map((member, index) => ({
    ...member,
    household_id: SEED_HOUSEHOLD_ID,
    user_id: null,
    sort_order: index,
    is_active: true,
  }))

  const familyChores: Chore[] = FAMILY_CHORES.map((chore, index) => ({
    id: `chore-family-${index + 1}`,
    household_id: SEED_HOUSEHOLD_ID,
    ...chore,
    owner_member_id: null,
    amount_yen: FAMILY_CHORE_DEFAULT_AMOUNT_YEN,
    sort_order: index,
    is_active: true,
  }))
  const personalChores: Chore[] = members.map((member, index) => ({
    id: `chore-personal-${index + 1}`,
    household_id: SEED_HOUSEHOLD_ID,
    name: '自分の家事',
    icon: '✨',
    owner_member_id: member.id,
    amount_yen: PERSONAL_CHORE_AMOUNT_YEN,
    sort_order: familyChores.length + index,
    is_active: true,
  }))

  return {
    household: { id: SEED_HOUSEHOLD_ID, name: 'わが家', require_approval: true, created_at: now },
    members,
    chores: [...familyChores, ...personalChores],
    requests: [],
    logs: [],
    payouts: [],
  }
}
