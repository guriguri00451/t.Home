import { ChevronLeft, ChevronRight, ClipboardCopy } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useMemo, useState } from 'react'
import { buildSummaryText, summarizeMonth } from '../../domain/summary'
import type { RankedMemberSummary } from '../../domain/summary'
import type { Member } from '../../domain/types'
import { useSnapshot } from '../../hooks'
import { monthOf, toJstDateString } from '../../lib/jst'
import { formatMonthLabel, shiftMonth } from './months'

const formatYen = (amountYen: number) => `${amountYen.toLocaleString('en-US')}円`

type CopyState = 'idle' | 'copied' | 'failed'

export function MonthScreen() {
  const { snapshot, error } = useSnapshot()
  const currentMonth = monthOf(toJstDateString(new Date()))
  const [month, setMonth] = useState(currentMonth)
  const [copyState, setCopyState] = useState<CopyState>('idle')

  const summary = useMemo(
    () => (snapshot ? summarizeMonth({ ...snapshot, month }) : null),
    [snapshot, month],
  )

  if (!snapshot || !summary) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="text-sm text-neutral-500">読み込み中…</p>
    )
  }

  const membersById = new Map(snapshot.members.map((member) => [member.id, member]))

  const changeMonth = (delta: number) => {
    setMonth(shiftMonth(month, delta))
    setCopyState('idle')
  }

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(buildSummaryText(summary, snapshot.members))
      setCopyState('copied')
    } catch {
      // 権限なし・非 HTTPS などで失敗しうる。黙って成功扱いにしない
      setCopyState('failed')
    }
  }

  return (
    <div className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
      <nav className="flex items-center justify-between" aria-label="月の切り替え">
        <IconButton icon={ChevronLeft} label="前月" className="rounded border px-3" style={{ minHeight: 'var(--tap-height)' }} onClick={() => changeMonth(-1)} />
        <h2 className="text-lg font-bold">{formatMonthLabel(month)}</h2>
        <IconButton
          icon={ChevronRight}
          label="翌月"
          className="rounded border px-3 disabled:opacity-40"
          style={{ minHeight: 'var(--tap-height)' }}
          disabled={month >= currentMonth}
          onClick={() => changeMonth(1)}
        />
      </nav>

      <section aria-label="家全体の合計" className="rounded-lg p-3" style={{ background: 'color-mix(in srgb, var(--accent) 12%, white)' }}>
        <p className="text-sm text-neutral-600">家全体の合計{summary.isPaid && '（支払い済み）'}</p>
        <p className="text-2xl font-bold">{formatYen(summary.householdTotalYen)}</p>
        {summary.householdPendingYen > 0 && (
          <p className="text-xs text-neutral-500">確認待ち {formatYen(summary.householdPendingYen)}（合計には含まれません）</p>
        )}
      </section>

      <ol className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
        {summary.members.map((item) => (
          <MemberCard key={item.memberId} item={item} member={membersById.get(item.memberId)} />
        ))}
      </ol>

      <div>
        <IconButton
          icon={ClipboardCopy}
          label="月末サマリーをコピー"
          className="w-full rounded-lg font-bold text-white"
          style={{ minHeight: 'var(--tap-height)', background: 'var(--accent)' }}
          onClick={() => void copySummary()}
        />
        <p role="status" className="mt-1 text-center text-sm text-neutral-600">
          {copyState === 'copied' && 'コピーしたよ'}
          {copyState === 'failed' && 'コピーできませんでした。ブラウザの権限を確認してください'}
        </p>
      </div>
    </div>
  )
}

function MemberCard({ item, member }: { item: RankedMemberSummary; member: Member | undefined }) {
  // 1位の演出は「稼いだ人」だけ。0円同士で全員👑にならないようにする
  const isTop = item.rank === 1 && item.approvedTotalYen > 0
  const hasEarned = item.approvedTotalYen > 0
  return (
    <li className="rounded-lg border p-3" style={{ borderColor: member?.color }}>
      <div className="flex items-center justify-between">
        <p className="font-bold">
          {item.rank}位{' '}
          {isTop && (
            // 演出の強さはロール別テーマ変数に任せる（親は控えめ）
            <span aria-hidden="true" style={{ opacity: 'calc(0.5 + var(--effect-strength) * 0.5)' }}>
              👑
            </span>
          )}
          {member?.emoji} {member?.name ?? item.memberId}
        </p>
        {hasEarned && (
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${item.isPaid ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}
          >
            {item.isPaid ? '支払い済み' : '未払い'}
          </span>
        )}
      </div>
      <p className="text-xl font-bold">{formatYen(item.approvedTotalYen)}</p>
      <p className="text-sm text-neutral-600">
        家族家事 {item.familyChoreCount}回・自分の家事 {item.ownChoreCount}回
      </p>
      {item.pendingCount > 0 && (
        <p className="text-xs text-neutral-500">
          確認待ち {item.pendingCount}件（{formatYen(item.pendingYen)}）
        </p>
      )}
    </li>
  )
}
