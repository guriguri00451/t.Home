import { summarizeMonth } from '../../domain/summary'
import type { RankedMemberSummary } from '../../domain/summary'
import type { Member } from '../../domain/types'
import { useSnapshot } from '../../hooks'
import { monthOf, toJstDateString } from '../../lib/jst'

const PODIUM_SIZE = 3
/** 台の高さ（px）。1位が一番高い */
const STEP_HEIGHT_BY_RANK: Record<number, number> = { 1: 56, 2: 40, 3: 28 }
const MEDAL_BY_RANK: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' }

/** 今月の上位3人を表彰台で出す。詳しい内訳は RankingDetails 側。 */
export function Podium() {
  const { snapshot } = useSnapshot()
  if (!snapshot) return null

  const month = monthOf(toJstDateString(new Date()))
  const top = summarizeMonth({ ...snapshot, month }).members.slice(0, PODIUM_SIZE)
  const membersById = new Map(snapshot.members.map((member) => [member.id, member]))
  // 表彰台は 2位・1位・3位 の並び。人数が足りないときは台を出さない
  const displayOrder = [top[1], top[0], top[2]].filter((item): item is RankedMemberSummary => item !== undefined)

  return (
    <section aria-label="今月のランキング" className="border-t border-dashed border-[var(--paper-line)] pt-3">
      <ol className="flex items-end justify-center gap-2">
        {displayOrder.map((item) => (
          <PodiumStep key={item.memberId} item={item} member={membersById.get(item.memberId)} />
        ))}
      </ol>
    </section>
  )
}

function PodiumStep({ item, member }: { item: RankedMemberSummary; member: Member | undefined }) {
  // 0円同士の同率は「誰も稼いでいない」なのでメダルは出さない
  const hasEarned = item.approvedTotalYen > 0
  const color = member?.color ?? 'var(--accent)'
  return (
    <li className="flex w-24 flex-col items-center" aria-label={`${item.rank}位 ${member?.name ?? item.memberId} ${item.approvedTotalYen.toLocaleString('en-US')}円`}>
      <span
        aria-hidden
        className="relative grid h-11 w-11 place-items-center rounded-full bg-white text-2xl leading-none"
        style={{ boxShadow: `0 0 0 3px ${color}` }}
      >
        {member?.emoji}
        {hasEarned && item.rank <= PODIUM_SIZE && (
          <span className="absolute -right-2 -bottom-1 text-base">{MEDAL_BY_RANK[item.rank]}</span>
        )}
      </span>
      <span aria-hidden className="mt-1 max-w-full truncate text-xs font-bold">{member?.name ?? item.memberId}</span>
      <span aria-hidden className="text-xs tabular-nums text-[var(--ink-soft)]">{item.approvedTotalYen.toLocaleString('en-US')}円</span>
      <div
        aria-hidden
        className="mt-1 flex w-full items-start justify-center rounded-t-lg pt-1 text-lg font-extrabold text-white"
        style={{
          height: STEP_HEIGHT_BY_RANK[item.rank] ?? STEP_HEIGHT_BY_RANK[PODIUM_SIZE],
          background: `linear-gradient(180deg, ${color}, color-mix(in srgb, ${color} 70%, black))`,
        }}
      >
        {item.rank}
      </div>
    </li>
  )
}
