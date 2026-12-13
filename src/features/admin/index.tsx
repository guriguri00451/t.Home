import { useState } from 'react'
import { useSnapshot } from '../../hooks'
import { ChoresSection } from './ChoresSection'
import { PaymentsSection } from './PaymentsSection'
import { PendingSection } from './PendingSection'
import { RequestsSection } from './RequestsSection'

type SegmentId = 'pending' | 'requests' | 'payments' | 'chores'

const SEGMENTS: { id: SegmentId; label: string }[] = [
  { id: 'pending', label: '承認待ち' },
  { id: 'requests', label: 'お願い' },
  { id: 'payments', label: '支払い' },
  { id: 'chores', label: '家事と金額' },
]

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
    <div className="admin-wide grid gap-3">
      <div role="group" aria-label="管理メニュー" className="flex gap-1">
        {SEGMENTS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={segment === id}
            onClick={() => setSegment(id)}
            className={`flex-1 rounded px-1 text-sm ${segment === id ? 'bg-[var(--accent)] font-bold text-white' : 'border border-neutral-300'}`}
            style={{ minHeight: 'var(--tap-height)' }}
          >
            {label}
            {id === 'pending' && pendingCount > 0 && ` (${pendingCount})`}
          </button>
        ))}
      </div>
      {segment === 'pending' && <PendingSection snapshot={snapshot} />}
      {segment === 'requests' && <RequestsSection snapshot={snapshot} />}
      {segment === 'payments' && <PaymentsSection snapshot={snapshot} />}
      {segment === 'chores' && <ChoresSection snapshot={snapshot} />}
    </div>
  )
}
