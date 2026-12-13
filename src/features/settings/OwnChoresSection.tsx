import { Check, Pause, Play, Plus, User } from 'lucide-react'
import { IconButton, IconHeading } from '../../components/IconButton'
import { useState } from 'react'
import { PERSONAL_CHORE_AMOUNT_YEN } from '../../domain/memberRules'
import type { Chore } from '../../domain/types'

interface Props {
  chores: Chore[]
  isBusy: boolean
  onAdd: (input: { name: string; icon: string }) => void
  onEdit: (choreId: string, patch: { name: string; icon: string }) => void
  onSetActive: (choreId: string, isActive: boolean) => void
}

export function OwnChoresSection({ chores, isBusy, onAdd, onEdit, onSetActive }: Props) {
  const [newName, setNewName] = useState('')
  const [newIcon, setNewIcon] = useState('✨')

  return (
    <section aria-label="自分の家事" className="space-y-2">
      <IconHeading icon={User}>自分の家事</IconHeading>
      <p className="text-xs text-neutral-600">金額は変えられないよ。変えたいときは親に頼んでね。</p>
      <ul className="space-y-2">
        {chores.map((chore) => (
          <OwnChoreRow key={chore.id} chore={chore} isBusy={isBusy} onEdit={onEdit} onSetActive={onSetActive} />
        ))}
      </ul>
      <form
        aria-label="自分の家事を追加"
        className="space-y-2 rounded-2xl bg-white p-3"
        onSubmit={(event) => {
          event.preventDefault()
          onAdd({ name: newName, icon: newIcon })
          setNewName('')
        }}
      >
        <div className="flex gap-2">
          <input
            aria-label="新しい家事の絵文字"
            value={newIcon}
            onChange={(event) => setNewIcon(event.target.value)}
            className="w-16 rounded-lg border border-neutral-300 px-2 text-center"
            style={{ minHeight: 44 }}
          />
          <input
            aria-label="新しい家事の名前"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-2"
            style={{ minHeight: 44 }}
          />
        </div>
        <p className="text-xs text-neutral-600">追加した家事は {PERSONAL_CHORE_AMOUNT_YEN}円 になるよ</p>
        <IconButton
          type="submit"
          icon={Plus}
          label="家事を追加"
          disabled={isBusy || newName.trim() === ''}
          className="rounded-lg px-4 font-bold text-white disabled:opacity-50"
          style={{ minHeight: 44, minWidth: 56, background: 'var(--accent)' }}
        />
      </form>
    </section>
  )
}

function OwnChoreRow({
  chore,
  isBusy,
  onEdit,
  onSetActive,
}: {
  chore: Chore
  isBusy: boolean
  onEdit: Props['onEdit']
  onSetActive: Props['onSetActive']
}) {
  const [name, setName] = useState(chore.name)
  const [icon, setIcon] = useState(chore.icon)
  return (
    <li className={`space-y-2 rounded-2xl bg-white p-3 ${chore.is_active ? '' : 'opacity-60'}`}>
      <div className="flex gap-2">
        <input
          aria-label={`${chore.name}の絵文字`}
          value={icon}
          onChange={(event) => setIcon(event.target.value)}
          className="w-16 rounded-lg border border-neutral-300 px-2 text-center"
          style={{ minHeight: 44 }}
        />
        <input
          aria-label={`${chore.name}の名前`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-2"
          style={{ minHeight: 44 }}
        />
      </div>
      {/* 金額は表示のみ。入力欄は置かない（変更は親だけ） */}
      <p data-testid={`chore-amount-${chore.id}`} className="text-sm text-neutral-700">
        金額 {chore.amount_yen}円
        {!chore.is_active && '（お休み中）'}
      </p>
      <div className="flex gap-2">
        <IconButton
          icon={Check}
          label={`${chore.name}を保存`}
          disabled={isBusy}
          onClick={() => onEdit(chore.id, { name, icon })}
          className="rounded-lg px-4 font-bold text-white disabled:opacity-50"
          style={{ minHeight: 44, background: 'var(--accent)' }}
        />
        <IconButton
          icon={chore.is_active ? Pause : Play}
          label={chore.is_active ? `${chore.name}をお休みにする` : `${chore.name}を再開する`}
          disabled={isBusy}
          onClick={() => onSetActive(chore.id, !chore.is_active)}
          className="rounded-lg border border-neutral-400 bg-white px-4"
          style={{ minHeight: 44 }}
        />
      </div>
    </li>
  )
}
