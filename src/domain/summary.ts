import { monthOf } from '../lib/jst'
import type { Chore, DateString, Log, Member, Payout } from './types'

export interface MemberMonthSummary {
  memberId: string
  /** 承認済みのみの合計。pending / rejected は含めない */
  approvedTotalYen: number
  /** 承認済みの家事の回数 */
  choreCount: number
  pendingYen: number
  pendingCount: number
  isPaid: boolean
}

export interface RankedMemberSummary extends MemberMonthSummary {
  /** 同額は同順位（1,1,3 の形式） */
  rank: number
}

export interface MonthSummary {
  /** 'YYYY-MM-01' */
  month: DateString
  /** 金額の多い順。同額は sort_order 順 */
  members: RankedMemberSummary[]
  householdTotalYen: number
  householdPendingYen: number
  isPaid: boolean
}

interface SummaryInput {
  members: Member[]
  chores: Chore[]
  logs: Log[]
  payouts: Payout[]
  /** 'YYYY-MM-01' 形式。それ以外の日付が来ても monthOf で正規化する */
  month: DateString
}

export function summarizeMonth(input: SummaryInput): MonthSummary {
  const month = monthOf(input.month)
  const monthLogs = input.logs.filter((log) => monthOf(log.log_date) === month)
  const choreIds = new Set(input.chores.map((chore) => chore.id))
  const paidMemberIds = new Set(
    input.payouts.filter((payout) => monthOf(payout.month) === month).map((payout) => payout.member_id),
  )

  // 退職・無効化したメンバーでも、その月に記録があれば集計から落とさない
  const memberIdsWithLogs = new Set(monthLogs.map((log) => log.member_id))
  const targetMembers = input.members.filter((member) => member.is_active || memberIdsWithLogs.has(member.id))

  const summaries = targetMembers.map((member): MemberMonthSummary => {
    let approvedTotalYen = 0
    let choreCount = 0
    let pendingYen = 0
    let pendingCount = 0

    for (const log of monthLogs) {
      if (log.member_id !== member.id) continue
      if (log.status === 'pending') {
        pendingYen += log.amount_yen
        pendingCount += 1
      } else if (log.status === 'approved') {
        approvedTotalYen += log.amount_yen
        // 廃止した依頼経由の記録（chore_id なし）は金額には入るが、回数には数えない
        if (choreIds.has(log.chore_id)) choreCount += 1
      }
    }

    return {
      memberId: member.id,
      approvedTotalYen,
      choreCount,
      pendingYen,
      pendingCount,
      isPaid: paidMemberIds.has(member.id),
    }
  })

  const sortOrderById = new Map(input.members.map((member) => [member.id, member.sort_order]))
  const sorted = [...summaries].sort(
    (a, b) =>
      b.approvedTotalYen - a.approvedTotalYen ||
      (sortOrderById.get(a.memberId) ?? 0) - (sortOrderById.get(b.memberId) ?? 0),
  )
  const ranked = sorted.map((summary, index): RankedMemberSummary => {
    const previous = sorted[index - 1]
    const isTie = previous !== undefined && previous.approvedTotalYen === summary.approvedTotalYen
    return { ...summary, rank: isTie ? 0 : index + 1 }
  })
  // 同額は直前の順位を引き継ぐ（上のループでは前要素の rank が未確定のため後から埋める）
  for (let index = 0; index < ranked.length; index += 1) {
    if (ranked[index].rank === 0) ranked[index].rank = ranked[index - 1].rank
  }

  const earners = summaries.filter((summary) => summary.approvedTotalYen > 0)
  return {
    month,
    members: ranked,
    householdTotalYen: summaries.reduce((sum, summary) => sum + summary.approvedTotalYen, 0),
    householdPendingYen: summaries.reduce((sum, summary) => sum + summary.pendingYen, 0),
    // 稼ぎのある全員に payout があるときだけ「支払い済み」。誰も稼いでいない月は未払い扱い
    isPaid: earners.length > 0 && earners.every((summary) => summary.isPaid),
  }
}

/** 支払い前に確認待ちが残っていないかの判定。memberId を渡すとそのメンバーだけ見る。 */
export function hasPendingInMonth(logs: Log[], month: DateString, memberId?: string): boolean {
  const target = monthOf(month)
  return logs.some(
    (log) =>
      log.status === 'pending' &&
      monthOf(log.log_date) === target &&
      (memberId === undefined || log.member_id === memberId),
  )
}
