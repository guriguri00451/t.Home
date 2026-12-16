import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Pencil, Plus, X } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useState } from 'react'
import { useRepository } from '../../hooks'
import type { Snapshot } from '../../repository'
import type { Chore } from '../../domain/types'
import { describeSchedule } from '../../domain/schedule'
import { errorMessage } from './format'
import { AmountSettingsForm } from './AmountSettingsForm'
import { DutyEditor } from './DutyEditor'
import { ScheduleFields, toSchedule, toScheduleDraft } from './ScheduleFields'
import type { ScheduleDraft } from './ScheduleFields'

const BUTTON_HEIGHT = { minHeight: 'var(--tap-height)' }
const SMALL_BUTTON = 'btn-glass px-3 disabled:opacity-40'

interface Draft {
  name: string
  icon: string
  schedule: ScheduleDraft
}

const EMPTY_DRAFT: Draft = { name: '', icon: '', schedule: toScheduleDraft(null) }

export function ChoresSection({ snapshot }: { snapshot: Snapshot }) {
  const repository = useRepository()
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [newDraft, setNewDraft] = useState<Draft>(EMPTY_DRAFT)

  const chores = [...snapshot.chores].sort((a, b) => a.sort_order - b.sort_order)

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
    setDraft({ name: chore.name, icon: chore.icon, schedule: toScheduleDraft(chore.schedule) })
  }

  async function saveEdit(chore: Chore) {
    const isSaved = await run(() =>
      repository.updateChore(chore.id, { name: draft.name.trim(), icon: draft.icon.trim(), schedule: toSchedule(draft.schedule) }),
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
        schedule: toSchedule(newDraft.schedule),
      }),
    )
    if (isAdded) setNewDraft(EMPTY_DRAFT)
  }

  const inputClass = 'min-w-0 rounded border border-neutral-300 px-2'
  // WebKit は flex-1 の input でも既定幅（size=20 相当）を最小幅に数え、スマホ幅で横にはみ出す。
  // はみ出すとレイアウト viewport が広がり、固定のタブバーが画面外に押し出される。w-0 から伸ばして防ぐ
  const growingInputClass = `${inputClass} w-0 flex-1`

  return (
    <div className="grid gap-4">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <p className="text-xs text-neutral-500">家事は削除せず無効にします。</p>

      <AmountSettingsForm
        key={`${snapshot.household.own_duty_amount_yen}-${snapshot.household.other_amount_yen}`}
        settings={snapshot.household}
        isBusy={isBusy}
        onSave={(settings) => void run(() => repository.setAmountSettings(settings))}
      />

      <DutyEditor snapshot={snapshot} />

      <section aria-label="家事" className="grid content-start gap-2">
        {chores.length === 0 && <p className="text-sm text-neutral-500">家事はありません</p>}
        <ul className="grid gap-2">
          {chores.map((chore, index) => (
            <li key={chore.id} className={`panel p-2 ${chore.is_active ? '' : 'opacity-60'}`}>
              {editingId === chore.id ? (
                <div className="grid gap-2">
                  <div className="flex gap-2">
                    <input aria-label="絵文字" value={draft.icon} onChange={(e) => setDraft({ ...draft, icon: e.target.value })} className={`${inputClass} w-16`} style={BUTTON_HEIGHT} />
                    <input aria-label="名前" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={growingInputClass} style={BUTTON_HEIGHT} />
                  </div>
                  <ScheduleFields draft={draft.schedule} onChange={(schedule) => setDraft({ ...draft, schedule })} />
                  <div className="flex gap-2">
                    <IconButton icon={Check} label="保存" disabled={isBusy} onClick={() => void saveEdit(chore)} className="btn-primary px-4 font-bold text-white disabled:opacity-50" style={BUTTON_HEIGHT} />
                    <IconButton icon={X} label="やめる" onClick={() => setEditingId(null)} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                  </div>
                </div>
              ) : (
                <div className="grid gap-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold">{chore.icon} {chore.name}{!chore.is_active && '（無効）'}</span>
                    </div>
                  {chore.schedule && <p className="text-xs text-neutral-500">{describeSchedule(chore.schedule)}</p>}
                  <div className="flex flex-wrap gap-2">
                    <IconButton icon={Pencil} label="編集" onClick={() => startEdit(chore)} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                    <IconButton icon={chore.is_active ? EyeOff : Eye} label={chore.is_active ? '無効にする' : '有効にする'} disabled={isBusy} onClick={() => void run(() => repository.updateChore(chore.id, { is_active: !chore.is_active }))} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                    <IconButton icon={ArrowUp} label={`${chore.name}を上へ`} disabled={isBusy || index === 0} onClick={() => void move(chores, index, -1)} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                    <IconButton icon={ArrowDown} label={`${chore.name}を下へ`} disabled={isBusy || index === chores.length - 1} onClick={() => void move(chores, index, 1)} className={SMALL_BUTTON} style={BUTTON_HEIGHT} />
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="家事を追加" className="grid gap-2 panel p-3">
        <h3 className="text-sm font-bold">家事を追加</h3>
        <div className="flex gap-2">
          <input aria-label="新しい家事の絵文字" value={newDraft.icon} onChange={(e) => setNewDraft({ ...newDraft, icon: e.target.value })} className={`${inputClass} w-16`} style={BUTTON_HEIGHT} />
          <input aria-label="新しい家事の名前" value={newDraft.name} onChange={(e) => setNewDraft({ ...newDraft, name: e.target.value })} className={growingInputClass} style={BUTTON_HEIGHT} />
        </div>
        <div className="flex flex-wrap gap-2">
        </div>
        <ScheduleFields draft={newDraft.schedule} onChange={(schedule) => setNewDraft({ ...newDraft, schedule })} />
        <IconButton icon={Plus} label="追加" disabled={isBusy || newDraft.name.trim() === ''} onClick={() => void addChore()} className="btn-primary font-bold text-white disabled:opacity-40" style={BUTTON_HEIGHT} />
      </section>
    </div>
  )
}
