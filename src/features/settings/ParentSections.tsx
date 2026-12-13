import { ListChecks, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { IconButton, IconHeading } from '../../components/IconButton'
import { useState } from 'react'
import type { Household, Member } from '../../domain/types'
import { MemberForm } from './MemberForm'
import type { MemberDraft } from './MemberForm'

const NEW_MEMBER_DEFAULT_COLOR = '#805ad5'
const NEW_MEMBER_DEFAULT_EMOJI = '🐰'

interface Props {
  household: Household
  members: Member[]
  isBusy: boolean
  onSaveMember: (memberId: string, draft: MemberDraft) => void
  onAddMember: (draft: MemberDraft) => void
  onSetRequireApproval: (isRequired: boolean) => void
}

export function ParentSections({ household, members, isBusy, onSaveMember, onAddMember, onSetRequireApproval }: Props) {
  const [draft, setDraft] = useState<MemberDraft>({
    name: '',
    color: NEW_MEMBER_DEFAULT_COLOR,
    emoji: NEW_MEMBER_DEFAULT_EMOJI,
    role: 'child',
  })

  return (
    <>
      <section aria-label="承認制" className="space-y-2">
        <IconHeading icon={ShieldCheck}>承認制</IconHeading>
        <label className="flex items-center gap-3 rounded-2xl bg-white p-3">
          <input
            type="checkbox"
            checked={household.require_approval}
            disabled={isBusy}
            onChange={(event) => onSetRequireApproval(event.target.checked)}
            style={{ width: 24, height: 24 }}
          />
          <span>子の記録を親が承認してから反映する</span>
        </label>
      </section>

      <section aria-label="家事の管理" className="space-y-1">
        <IconHeading icon={ListChecks}>家事の管理</IconHeading>
        <p className="rounded-2xl bg-white p-3 text-sm">
          家族の家事の追加・金額の変更は、下の「管理」タブの「家事・金額」でやってね。
        </p>
      </section>

      <section aria-label="メンバー" className="space-y-2">
        <IconHeading icon={Users}>メンバー</IconHeading>
        {members.map((member) => (
          <MemberForm
            key={member.id}
            member={member}
            canEditIdentity
            isBusy={isBusy}
            onSave={(next) => onSaveMember(member.id, next)}
          />
        ))}
        <form
          aria-label="メンバーを追加"
          className="space-y-2 rounded-2xl bg-white p-3"
          onSubmit={(event) => {
            event.preventDefault()
            onAddMember(draft)
            setDraft({ ...draft, name: '' })
          }}
        >
          <h3 className="text-sm font-bold">メンバーを追加</h3>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="新しいメンバーの名前"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-2"
              style={{ minHeight: 44 }}
            />
            <input
              aria-label="新しいメンバーの絵文字"
              value={draft.emoji}
              onChange={(event) => setDraft({ ...draft, emoji: event.target.value })}
              className="w-16 rounded-lg border border-neutral-300 px-2 text-center"
              style={{ minHeight: 44 }}
            />
            <input
              type="color"
              aria-label="新しいメンバーの色"
              value={draft.color}
              onChange={(event) => setDraft({ ...draft, color: event.target.value })}
              style={{ minHeight: 44, width: 56 }}
            />
            <select
              aria-label="新しいメンバーのロール"
              value={draft.role}
              onChange={(event) => setDraft({ ...draft, role: event.target.value as Member['role'] })}
              className="rounded-lg border border-neutral-300 px-2"
              style={{ minHeight: 44 }}
            >
              <option value="child">子</option>
              <option value="parent">親</option>
            </select>
          </div>
          <IconButton
            type="submit"
            icon={UserPlus}
            label="メンバーを追加"
            disabled={isBusy}
            className="rounded-lg px-4 font-bold text-white disabled:opacity-50"
            style={{ minHeight: 44, minWidth: 56, background: 'var(--accent)' }}
          />
        </form>
        <div className="rounded-2xl bg-white p-3">
          <button type="button" disabled className="rounded-lg border border-neutral-300 px-3 text-neutral-500" style={{ minHeight: 44 }}>
            アカウントを発行
          </button>
          <p className="mt-1 text-xs text-neutral-600">Supabase モードでのみ利用できます</p>
        </div>
      </section>
    </>
  )
}
