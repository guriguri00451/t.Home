import { useState } from 'react'
import { dutiesOnWeekday, dutyOwnerOf, WEEKDAYS, WEEKDAY_LABELS } from '../../domain/duties'
import type { Chore, Member, Weekday } from '../../domain/types'
import { useRepository } from '../../hooks'
import type { Snapshot } from '../../repository'

interface SelectedCell {
  memberId: string
  weekday: Weekday
}

/**
 * メンバー×曜日のマトリクス。マスには担当する家事の絵文字を並べ、マスを選ぶと下に家事チップが出る。
 * データは「家事×曜日に当番1人」なので、他の人の当番の家事を選ぶと、その人から付け替えになる。
 */
export function DutyEditor({ snapshot }: { snapshot: Snapshot }) {
  const repository = useRepository()
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<SelectedCell | null>(null)

  const activeChores = snapshot.chores.filter((chore) => chore.is_active).sort((a, b) => a.sort_order - b.sort_order)
  const activeMembers = snapshot.members.filter((member) => member.is_active)
  const choresById = new Map(activeChores.map((chore) => [chore.id, chore]))
  const selectedMember = selected && activeMembers.find((member) => member.id === selected.memberId)

  const choresOf = (memberId: string, weekday: Weekday) =>
    dutiesOnWeekday(snapshot.duties, snapshot.chores, weekday)
      .filter((duty) => duty.member_id === memberId)
      .map((duty) => choresById.get(duty.chore_id))
      .filter((chore): chore is Chore => chore !== undefined)

  async function toggle(choreId: string, cell: SelectedCell) {
    setError(null)
    const isOwn = dutyOwnerOf(snapshot.duties, choreId, cell.weekday) === cell.memberId
    try {
      await repository.setDuty(choreId, cell.weekday, isOwn ? null : cell.memberId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '当番を保存できませんでした')
    }
  }

  return (
    <section aria-label="当番表" className="grid gap-2 panel p-3">
      <h3 className="text-sm font-bold">当番表</h3>
      <p className="text-xs text-neutral-500">マスを押して、その日に担当する家事を選んでね。当番は予定で、誰がどの家事を記録してもいいよ。</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      <table className="w-full table-fixed border-collapse text-center">
        <thead>
          <tr>
            <th scope="col" className="w-9"><span className="sr-only">メンバー</span></th>
            {WEEKDAYS.map((weekday) => (
              <th key={weekday} scope="col" className="pb-1 text-xs font-normal text-neutral-500">{WEEKDAY_LABELS[weekday]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {activeMembers.map((member) => (
            <tr key={member.id}>
              <th scope="row" className="text-lg font-normal" title={member.name}>
                <span aria-hidden>{member.emoji}</span>
                <span className="sr-only">{member.name}</span>
              </th>
              {WEEKDAYS.map((weekday) => (
                <td key={weekday} className="border border-neutral-200 p-0">
                  <DutyCell
                    member={member}
                    weekday={weekday}
                    chores={choresOf(member.id, weekday)}
                    isSelected={selected?.memberId === member.id && selected.weekday === weekday}
                    onSelect={() => setSelected({ memberId: member.id, weekday })}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {selected && selectedMember && (
        <ChorePicker
          member={selectedMember}
          weekday={selected.weekday}
          chores={activeChores}
          ownerOf={(choreId) => activeMembers.find((member) => member.id === dutyOwnerOf(snapshot.duties, choreId, selected.weekday))}
          onToggle={(choreId) => void toggle(choreId, selected)}
        />
      )}
    </section>
  )
}

interface DutyCellProps {
  member: Member
  weekday: Weekday
  chores: Chore[]
  isSelected: boolean
  onSelect: () => void
}

function DutyCell({ member, weekday, chores, isSelected, onSelect }: DutyCellProps) {
  const choreNames = chores.length > 0 ? chores.map((chore) => chore.name).join('・') : 'なし'
  return (
    <button
      type="button"
      aria-label={`${member.name} ${WEEKDAY_LABELS[weekday]}曜日の当番：${choreNames}`}
      aria-pressed={isSelected}
      onClick={onSelect}
      className={`flex h-full w-full flex-wrap content-center items-center justify-center gap-px p-0.5 text-sm leading-none ${isSelected ? 'bg-[var(--accent)]/15 ring-2 ring-[var(--accent)] ring-inset' : ''}`}
      style={{ minHeight: 'var(--tap-height)' }}
    >
      {chores.map((chore) => (
        <span key={chore.id} aria-hidden>{chore.icon}</span>
      ))}
    </button>
  )
}

interface ChorePickerProps {
  member: Member
  weekday: Weekday
  chores: Chore[]
  ownerOf: (choreId: string) => Member | undefined
  onToggle: (choreId: string) => void
}

function ChorePicker({ member, weekday, chores, ownerOf, onToggle }: ChorePickerProps) {
  return (
    <div role="group" aria-label={`${member.name}の${WEEKDAY_LABELS[weekday]}曜日の家事`} className="grid gap-2 rounded bg-neutral-50 p-2">
      <p className="text-sm font-bold">{member.emoji} {member.name}・{WEEKDAY_LABELS[weekday]}曜日</p>
      <div className="flex flex-wrap gap-2">
        {chores.map((chore) => {
          const owner = ownerOf(chore.id)
          const isOwn = owner?.id === member.id
          // 他の人の当番は、押すと付け替えになることが分かるように元の担当を添える
          const otherOwner = owner && !isOwn ? owner : null
          return (
            <button
              key={chore.id}
              type="button"
              aria-pressed={isOwn}
              onClick={() => onToggle(chore.id)}
              className="btn-glass flex items-center gap-1 px-3 text-sm"
              style={{ minHeight: 'var(--tap-height)' }}
            >
              {chore.icon} {chore.name}
              {otherOwner && <span className="text-xs text-neutral-500">（{otherOwner.emoji}{otherOwner.name}から）</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
