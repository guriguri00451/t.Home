import { Inbox, ListChecks, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { IconLabel } from '../../components/IconButton'
import { useState } from 'react'
import { useSnapshot } from '../../hooks'
import { ChoresSection } from './ChoresSection'
import { PaymentsSection } from './PaymentsSection'
import { PendingSection } from './PendingSection'

type SegmentId = 'pending' | 'payments' | 'chores'

const SEGMENTS: { id: SegmentId; label: string; icon: LucideIcon }[] = [
  { id: 'pending', label: '承認待ち', icon: Inbox },
  { id: 'payments', label: '支払い', icon: Wallet },
  { id: 'chores', label: '家事と金額', icon: ListChecks },
]

const SHORT_LABELS: Record<SegmentId, string> = {
  pending: '承認',
  payments: '支払い',
  chores: '家事',
}

export function AdminScreen() {
  const { snapshot, error } = useSnapshot()
  const [segment, setSegment] = useState<SegmentId>('pending')

  if (!snapshot) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="text-sm text-neutral-500">読み込み中…</p>
    )
  }

  const pendingCount = snapshot.logs.filter((log) => log.status === 'pending').length

  return (
    <div className="grid gap-3">
      {/* 親指が届く下側に置く。メインのタブバー（固定）のすぐ上に積む */}
      <div role="group" aria-label="管理メニュー" className="admin-subbar">
        <div className="mx-auto flex max-w-xl gap-1 px-2 py-1">
          {SEGMENTS.map(({ id, label, icon }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-pressed={segment === id}
              onClick={() => setSegment(id)}
              className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded px-1 ${segment === id ? 'bg-[var(--accent)] font-bold text-white' : 'text-neutral-700'}`}
              style={{ minHeight: 'var(--tap-height)' }}
            >
              <IconLabel icon={icon} label={label} size={20} />
              {/* 視覚用の短いラベル。読み上げ名は IconLabel 側の sr-only に任せる */}
              <span aria-hidden className="text-[11px] leading-none">{SHORT_LABELS[id]}</span>
              {id === 'pending' && pendingCount > 0 && (
                <span className="absolute top-0.5 left-1/2 ml-2 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">{pendingCount}</span>
              )}
            </button>
          ))}
        </div>
      </div>
      {segment === 'pending' && <PendingSection snapshot={snapshot} />}
      {segment === 'payments' && <PaymentsSection snapshot={snapshot} />}
      {segment === 'chores' && <ChoresSection snapshot={snapshot} />}
    </div>
  )
}
