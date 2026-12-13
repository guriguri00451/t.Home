import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Pencil, Plus, X } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useState } from 'react'
import { useRepository } from '../../hooks'
import type { Snapshot } from '../../repository'
import type { Chore } from '../../domain/types'
import { errorMessage, formatYen } from './format'

const BUTTON_HEIGHT = { minHeight: 'var(--tap-height)' }
const SMALL_BUTTON = 'rounded border border-neutral-300 px-3 disabled:opacity-40'
const FAMILY_GROUP = 'family'

interface Draft {
  name: string
  icon: string
  amount: string
}

function parseAmount(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text)
}

export function ChoresSection({ snapshot }: { snapshot: Snapshot }) {
  const repository = useRepository()
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>({ name: '', icon: '', amount: '' })
  const [newDraft, setNewDraft] = useState<Draft>({ name: '', icon: '', amount: '' })
  const [newOwnerId, setNewOwnerId] = useState(FAMILY_GROUP)

  const groups = [
    { key: FAMILY_GROUP, label: '家族の家事', ownerId: null as string | null },
    ...snapshot.members.map((member) => ({
      key: member.id,
      label: `${member.emoji} ${member.name}の家事`,
      ownerId: member.id as string | null,
    })),
  ]
  const choresOf = (ownerId: string | null) =>
    snapshot.chores.filter((chore) => chore.owner_member_id === ownerId).sort((a, b) => a.sort_order - b.sort_order)

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setIsBusy(true)
    setError(null)
    try {
      await action()
      return true
    } catch (cause) {
      setError(errorMessage(cause))
      return false
    } finally {
      setIsBusy(false)
    }
  }

  function startEdit(chore: Chore) {
    setEditingId(chore.id)
    setDraft({ name: chore.name, icon: chore.icon, amount: String(chore.amount_yen) })
  }

  async function saveEdit(chore: Chore) {
    // 金額の下限・整数チェックは domain（applyChoreUpdate）が行い、エラーとして表示する
    const isSaved = await run(() =>
      repository.updateChore(chore.id, { name: draft.name.trim(), icon: draft.icon.trim(), amount_yen: parseAmount(draft.amount) }),
    )
    if (isSaved) setEditingId(null)
  }

  // 並び替えは隣と sort_order を入れ替えるだけ。1操作ずつ保存する
  async function move(siblings: Chore[], index: number, direction: -1 | 1) {
    const current = siblings[index]
    const neighbor = siblings[index + direction]
    await run(async () => {
      await repository.updateChore(current.id, { sort_order: neighbor.sort_order })
      await repository.updateChore(neighbor.id, { sort_order: current.sort_order })
    })
  }

  async function addChore() {
    const isAdded = await run(() =>
      repository.createChore({
        name: newDraft.name.trim(),
        icon: newDraft.icon.trim(),
        owner_member_id: newOwnerId === FAMILY_GROUP ? null : newOwnerId,
        // 空欄なら domain の既定額（家族50円・個人20円）に任せる
        ...(newDraft.amount.trim() === '' ? {} : { amount_yen: parseAmount(newDraft.amount) }),
      }),
    )
    if (isAdded) setNewDraft({ name: '', icon: '', amount: '' })
  }

  const inputClass = 'min-w-0 rounded border border-neutral-300 px-2'

  return (
    <div className="grid gap-4">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <p className="text-xs text-neutral-500">金額を変えても、すでに記録した分の金額は変わりません。家事は削除せず無効にします。</p>

      <div className="grid gap-4 lg:grid-cols-2">
        {groups.map((group) => {
          const siblings = choresOf(group.ownerId)
          return (
            <section key={group.key} aria-label={group.label} className="grid content-start gap-2">
              <h3 className="text-sm font-bold">{group.label}</h3>
              {siblings.length === 0 && <p className="text-sm text-neutral-500">家事はありません</p>}
              <ul className="grid gap-2">
                {siblings.map((chore, index) => (
                  <li key={chore.id} className={`rounded border border-neutral-200 p-2 ${chore.is_active ? '' : 'opacity-60'}`}>
                    {editingId === chore.id ? (
                      <div className="grid gap-2">
                        <div className="flex gap-2">
                          <input aria-label="絵文字" value={draft.icon} onChange={(e) => setDraft({ ...draft, icon: e.target.value })} className={`${inputClass} w-16`} style={BUTTON_HEIGHT} />
                          <input aria-label="名前" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={`${inputClass} flex-1`} style={BUTTON_HEIGHT} />
                        </div>
                        <label className="flex items-center gap-2 text-sm">
                          金額（円）
                          <input aria-label="金額（円）" type="number" inputMode="numeric" min={0} value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} className={`${inputClass} w-28`} style={BUTTON_HEIGHT} />
                        </label>
                        <div className="flex gap-2">
                          <IconButton icon={Check} label="保存" disabled={isBusy} onClick={() => void saveEdit(chore)} className="rounded bg-[var(--accent)] px-4 font-bold text-white disabled:opacity-50" style={BUTTON_HEIGHT} />
                          <IconButton icon={X} label="やめる" onClick={() => setEditingId(null)} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                        </div>
                      </div>
                    ) : (
                      <div className="grid gap-2">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-bold">{chore.icon} {chore.name}{!chore.is_active && '（無効）'}</span>
                          <span>{formatYen(chore.amount_yen)}</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <IconButton icon={Pencil} label="編集" onClick={() => startEdit(chore)} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                          <IconButton icon={chore.is_active ? EyeOff : Eye} label={chore.is_active ? '無効にする' : '有効にする'} disabled={isBusy} onClick={() => void run(() => repository.updateChore(chore.id, { is_active: !chore.is_active }))} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                          <IconButton icon={ArrowUp} label={`${chore.name}を上へ`} disabled={isBusy || index === 0} onClick={() => void move(siblings, index, -1)} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                          <IconButton icon={ArrowDown} label={`${chore.name}を下へ`} disabled={isBusy || index === siblings.length - 1} onClick={() => void move(siblings, index, 1)} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>

      <section aria-label="家事を追加" className="grid gap-2 rounded border border-neutral-200 p-3">
        <h3 className="text-sm font-bold">家事を追加</h3>
        <div className="flex gap-2">
          <input aria-label="新しい家事の絵文字" value={newDraft.icon} onChange={(e) => setNewDraft({ ...newDraft, icon: e.target.value })} className={`${inputClass} w-16`} style={BUTTON_HEIGHT} />
          <input aria-label="新しい家事の名前" value={newDraft.name} onChange={(e) => setNewDraft({ ...newDraft, name: e.target.value })} className={`${inputClass} flex-1`} style={BUTTON_HEIGHT} />
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="持ち主" value={newOwnerId} onChange={(e) => setNewOwnerId(e.target.value)} className={inputClass} style={BUTTON_HEIGHT}>
            {groups.map((group) => (
              <option key={group.key} value={group.key}>{group.key === FAMILY_GROUP ? '家族' : group.label.replace('の家事', '')}</option>
            ))}
          </select>
          <input aria-label="新しい家事の金額（円）" type="number" inputMode="numeric" min={0} placeholder="金額（空欄で標準）" value={newDraft.amount} onChange={(e) => setNewDraft({ ...newDraft, amount: e.target.value })} className={`${inputClass} w-40`} style={BUTTON_HEIGHT} />
        </div>
        <IconButton icon={Plus} label="追加" disabled={isBusy || newDraft.name.trim() === ''} onClick={() => void addChore()} className="rounded bg-[var(--accent)] font-bold text-white disabled:opacity-40" style={BUTTON_HEIGHT} />
      </section>
    </div>
  )
}
