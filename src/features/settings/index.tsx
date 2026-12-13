import { Palette } from 'lucide-react'
import { IconHeading } from '../../components/IconButton'
import { useState } from 'react'
import { useRepository, useSnapshot } from '../../hooks'
import type { Snapshot } from '../../repository'
import { PwaGuideSection, AccountSection } from './AccountSection'
import { toMessage } from './errors'
import { MemberForm } from './MemberForm'
import { OwnChoresSection } from './OwnChoresSection'
import { ParentSections } from './ParentSections'

export function SettingsScreen() {
  const { snapshot, error } = useSnapshot()
  if (!snapshot) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="text-sm text-neutral-500">読み込み中…</p>
    )
  }
  return <SettingsBody snapshot={snapshot} />
}

function SettingsBody({ snapshot }: { snapshot: Snapshot }) {
  const repository = useRepository()
  const [isBusy, setIsBusy] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
  if (!actor) return <p role="alert" className="text-sm text-red-700">操作するメンバーが見つかりません</p>
  const isParent = actor.role === 'parent'
  const ownChores = snapshot.chores
    .filter((chore) => chore.owner_member_id === actor.id)
    .sort((a, b) => a.sort_order - b.sort_order)

  async function run(action: () => Promise<unknown>, doneMessage: string) {
    setIsBusy(true)
    setErrorMessage(null)
    try {
      await action()
      setFeedback(doneMessage)
    } catch (cause) {
      setFeedback(null)
      setErrorMessage(toMessage(cause))
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <div className="flex flex-col" style={{ gap: 'var(--page-gap)' }}>
      <div aria-live="polite" role="status">
        {feedback && (
          <p className="rounded-xl px-3 py-2 text-center text-sm font-bold" style={{ background: 'color-mix(in srgb, var(--accent) 15%, white)' }}>
            {feedback}
          </p>
        )}
      </div>
      {errorMessage && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{errorMessage}</p>}

      {isParent ? (
        <ParentSections
          household={snapshot.household}
          members={snapshot.members}
          isBusy={isBusy}
          onSaveMember={(memberId, draft) => void run(() => repository.updateMember(memberId, draft), '保存したよ')}
          onAddMember={(draft) => void run(() => repository.addMember(draft), 'メンバーを追加したよ')}
          onSetRequireApproval={(isRequired) =>
            void run(() => repository.setRequireApproval(isRequired), isRequired ? '承認制をオンにしたよ' : '承認制をオフにしたよ')
          }
        />
      ) : (
        <section aria-label="自分の見た目" className="space-y-2">
          <IconHeading icon={Palette}>自分の色・絵文字</IconHeading>
          <MemberForm
            key={`${actor.color}-${actor.emoji}`}
            member={actor}
            canEditIdentity={false}
            isBusy={isBusy}
            onSave={(draft) => void run(() => repository.updateMember(actor.id, { color: draft.color, emoji: draft.emoji }), '保存したよ')}
          />
        </section>
      )}

      <OwnChoresSection
        chores={ownChores}
        isBusy={isBusy}
        onAdd={({ name, icon }) =>
          void run(
            () => repository.createChore({ name: name.trim(), icon, owner_member_id: actor.id }),
            '家事を追加したよ',
          )
        }
        onEdit={(choreId, patch) => void run(() => repository.updateChore(choreId, patch), '保存したよ')}
        onSetActive={(choreId, isActive) =>
          void run(() => repository.updateChore(choreId, { is_active: isActive }), isActive ? '再開したよ' : 'お休みにしたよ')
        }
      />

      <AccountSection />
      <PwaGuideSection />
    </div>
  )
}
