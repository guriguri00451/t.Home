import { Check } from 'lucide-react'
import { IconButton } from '../../components/IconButton'
import { useState } from 'react'
import type { Member } from '../../domain/types'

export interface MemberDraft {
  name: string
  color: string
  emoji: string
  role: Member['role']
}

interface Props {
  member: Member
  /** 名前・ロールを編集できるのは親だけ（子は色と絵文字のみ。強制は Repository 側） */
  canEditIdentity: boolean
  isBusy: boolean
  onSave: (draft: MemberDraft) => void
}

export function MemberForm({ member, canEditIdentity, isBusy, onSave }: Props) {
  const [draft, setDraft] = useState<MemberDraft>({
    name: member.name,
    color: member.color,
    emoji: member.emoji,
    role: member.role,
  })
  const label = (text: string) => `${member.name}の${text}`

  return (
    <form
      className="space-y-2 rounded-2xl bg-white p-3"
      aria-label={`${member.name}の設定`}
      onSubmit={(event) => {
        event.preventDefault()
        onSave(draft)
      }}
    >
      <div className="flex items-center gap-2">
        <span className="rounded-full px-3 py-1 text-sm font-bold text-white" style={{ background: draft.color }}>
          {draft.emoji} {draft.name}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canEditIdentity && (
          <input
            aria-label={label('名前')}
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-2"
            style={{ minHeight: 44 }}
          />
        )}
        <input
          aria-label={label('絵文字')}
          value={draft.emoji}
          onChange={(event) => setDraft({ ...draft, emoji: event.target.value })}
          className="w-16 rounded-lg border border-neutral-300 px-2 text-center"
          style={{ minHeight: 44 }}
        />
        <input
          type="color"
          aria-label={label('色')}
          value={draft.color}
          onChange={(event) => setDraft({ ...draft, color: event.target.value })}
          className="rounded-lg border border-neutral-300"
          style={{ minHeight: 44, width: 56 }}
        />
      </div>
      {canEditIdentity && (
        <label className="flex items-center gap-2 text-sm">
          ロール
          <select
            aria-label={label('ロール')}
            value={draft.role}
            onChange={(event) => setDraft({ ...draft, role: event.target.value as Member['role'] })}
            className="rounded-lg border border-neutral-300 px-2"
            style={{ minHeight: 44 }}
          >
            <option value="parent">親</option>
            <option value="child">子</option>
          </select>
        </label>
      )}
      <IconButton
        type="submit"
        icon={Check}
        label={label('設定を保存')}
        disabled={isBusy}
        className="rounded-lg px-4 font-bold text-white disabled:opacity-50"
        style={{ minHeight: 44, minWidth: 56, background: 'var(--accent)' }}
      />
    </form>
  )
}
