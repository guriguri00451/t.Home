import type { Member } from '../domain/types'

interface Props {
  members: Member[]
  actorMemberId: string
  onSelect: (memberId: string) => void
}

export function DemoBar({ members, actorMemberId, onSelect }: Props) {
  return (
    <div className="demo-bar flex items-center gap-2 px-3 py-2 text-xs">
      <span className="rounded bg-amber-200 px-1.5 py-0.5 font-bold text-amber-900">デモモード</span>
      <label className="ml-auto flex items-center gap-1">
        操作するメンバー
        <select
          aria-label="操作するメンバー"
          className="rounded border border-neutral-300 bg-white px-1 py-1"
          value={actorMemberId}
          onChange={(event) => onSelect(event.target.value)}
        >
          {members.filter((member) => member.is_active).map((member) => (
            <option key={member.id} value={member.id}>
              {member.emoji} {member.name}（{member.role === 'parent' ? '親' : '子'}）
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
