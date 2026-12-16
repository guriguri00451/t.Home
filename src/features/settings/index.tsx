import { Palette } from 'lucide-react'
import { IconHeading } from '../../components/IconButton'
import { useState } from 'react'
import { useRepository, useSnapshot } from '../../hooks'
import type { Snapshot } from '../../repository'
import { PwaGuideSection, AccountSection } from './AccountSection'
import { toMessage } from './errors'
import { MemberForm } from './MemberForm'
import { ParentSections } from './ParentSections'

export function SettingsScreen() {
  // useSnapshot は Repository の通知でしか再取得しないが、アカウント発行は Edge Function 経由で
  // Repository を通らない。key を変えて取り直させる（成功メッセージは親に持って残す）
  const [reloadKey, setReloadKey] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  return (
    <SettingsLoader
      key={reloadKey}
      initialFeedback={notice}
      onAccountChanged={(message) => {
        setNotice(message)
        setReloadKey((key) => key + 1)
      }}
    />
  )
}

interface LoaderProps {
  initialFeedback: string | null
  onAccountChanged: (message: string) => void
}

function SettingsLoader({ initialFeedback, onAccountChanged }: LoaderProps) {
  const { snapshot, error } = useSnapshot()
  if (!snapshot) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="text-sm text-neutral-500">読み込み中…</p>
    )
  }
  return <SettingsBody snapshot={snapshot} initialFeedback={initialFeedback} onAccountChanged={onAccountChanged} />
}

function SettingsBody({ snapshot, initialFeedback, onAccountChanged }: LoaderProps & { snapshot: Snapshot }) {
  const repository = useRepository()
  const [isBusy, setIsBusy] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(initialFeedback)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
  if (!actor) return <p role="alert" className="text-sm text-red-700">操作するメンバーが見つかりません</p>
  const isParent = actor.role === 'parent'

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
          onAccountChanged={onAccountChanged}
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

      <AccountSection />
      <PwaGuideSection />
    </div>
  )
}
