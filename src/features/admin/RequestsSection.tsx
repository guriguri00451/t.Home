import { Copy, Plus, CircleX } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useRepository } from '../../hooks'
import type { Snapshot } from '../../repository'
import type { RequestStatus } from '../../domain/types'
import { errorMessage, formatYen } from './format'

type StatusFilter = RequestStatus | 'all'

const STATUS_LABELS: Record<RequestStatus, string> = {
  open: '受付中',
  reported: '報告済み',
  done: '完了',
  cancelled: '取り下げ',
}

const FILTER_OPTIONS: StatusFilter[] = ['all', 'open', 'reported', 'done', 'cancelled']

export function RequestsSection({ snapshot }: { snapshot: Snapshot }) {
  const repository = useRepository()
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [rewardText, setRewardText] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [error, setError] = useState<string | null>(null)

  const children = snapshot.members.filter((member) => member.role === 'child' && member.is_active)
  const requests = snapshot.requests
    .filter((request) => filter === 'all' || request.status === filter)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(null)
    try {
      await action()
      return true
    } catch (cause) {
      setError(errorMessage(cause))
      return false
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const isCreated = await run(() =>
      repository.createRequest({
        title,
        note: note.trim() === '' ? null : note.trim(),
        // 空欄を 0 円にしない。数値でなければ NaN を渡して domain 側の検証に弾かせる
        rewardYen: rewardText.trim() === '' ? Number.NaN : Number(rewardText),
        assigneeId: assigneeId === '' ? null : assigneeId,
        dueDate: dueDate === '' ? null : dueDate,
      }),
    )
    if (isCreated) {
      setTitle('')
      setNote('')
      setRewardText('')
      setAssigneeId('')
      setDueDate('')
    }
  }

  const nameOf = (memberId: string | null) =>
    memberId === null ? '誰でも' : (snapshot.members.find((m) => m.id === memberId)?.name ?? '（不明）')

  const fieldClass = 'w-full rounded border border-neutral-300 px-2'
  const fieldStyle = { minHeight: 'var(--tap-height)' }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <form onSubmit={(event) => void submit(event)} className="grid h-fit gap-2 rounded border border-neutral-200 p-3" aria-label="お願いを作る">
        <label className="grid gap-1 text-sm">タイトル
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} style={fieldStyle} />
        </label>
        <label className="grid gap-1 text-sm">補足
          <input value={note} onChange={(e) => setNote(e.target.value)} className={fieldClass} style={fieldStyle} />
        </label>
        <label className="grid gap-1 text-sm">報酬（円）
          <input type="number" inputMode="numeric" min={0} value={rewardText} onChange={(e) => setRewardText(e.target.value)} className={fieldClass} style={fieldStyle} />
        </label>
        <label className="grid gap-1 text-sm">担当
          <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className={fieldClass} style={fieldStyle}>
            <option value="">誰でも</option>
            {children.map((child) => <option key={child.id} value={child.id}>{child.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">期限（任意）
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={fieldClass} style={fieldStyle} />
        </label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <IconButton type="submit" icon={Plus} label="お願いを作成" className="rounded bg-[var(--accent)] font-bold text-white" style={fieldStyle} />
      </form>

      <section aria-label="お願い一覧">
        <label className="mb-2 flex items-center gap-2 text-sm">絞り込み
          <select value={filter} onChange={(e) => setFilter(e.target.value as StatusFilter)} className="rounded border border-neutral-300 px-2" style={fieldStyle}>
            {FILTER_OPTIONS.map((option) => (
              <option key={option} value={option}>{option === 'all' ? 'すべて' : STATUS_LABELS[option]}</option>
            ))}
          </select>
        </label>
        {requests.length === 0 ? (
          <p className="text-sm text-neutral-500">お願いはありません</p>
        ) : (
          <ul className="grid gap-2">
            {requests.map((request) => (
              <li key={request.id} className="rounded border border-neutral-200 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-bold">{request.title}</span>
                  <span>{formatYen(request.reward_yen)}</span>
                </div>
                <div className="text-xs text-neutral-500">
                  {STATUS_LABELS[request.status]} ・ 担当：{nameOf(request.assignee_id)}
                  {request.due_date && ` ・ 期限：${request.due_date}`}
                </div>
                <div className="mt-2 flex gap-2">
                  {request.status === 'open' && (
                    <IconButton icon={CircleX} label="取り下げ" onClick={() => void run(() => repository.withdrawRequest(request.id))} className="rounded border border-neutral-300 px-3" style={fieldStyle} />
                  )}
                  <IconButton icon={Copy} label="複製" onClick={() => void run(() => repository.duplicateRequest(request.id))} className="rounded border border-neutral-300 px-3" style={fieldStyle} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
