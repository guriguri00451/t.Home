import { CircleUser, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { IconHeading } from '../../components/IconButton'
import { useAccountActions } from './accountApi'

export function AccountSection() {
  const actions = useAccountActions()
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  async function signOut() {
    setErrorMessage(null)
    try {
      await actions?.signOut()
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : String(cause))
    }
  }
  return (
    <section aria-label="アカウント" className="space-y-2">
      <IconHeading icon={CircleUser}>アカウント</IconHeading>
      <div className="panel p-3">
        <button
          type="button"
          disabled={!actions}
          onClick={() => void signOut()}
          className={`btn-glass px-3 ${actions ? '' : 'text-neutral-500'}`}
          style={{ minHeight: 44 }}
        >
          ログアウト
        </button>
        {!actions && <p className="mt-1 text-xs text-neutral-600">Supabase モードでのみ利用できます</p>}
        {errorMessage && <p role="alert" className="mt-1 text-sm text-red-800">{errorMessage}</p>}
      </div>
    </section>
  )
}

export function PwaGuideSection() {
  return (
    <section aria-label="ホーム画面に追加" className="space-y-2">
      <IconHeading icon={Smartphone}>ホーム画面に追加</IconHeading>
      <ul className="space-y-2 panel p-3 text-sm">
        <li>
          <b>iPhone：</b>Safari の共有ボタン → 「ホーム画面に追加」
        </li>
        <li>
          <b>Android：</b>表示されるインストールボタン、またはブラウザのメニュー → 「ホーム画面に追加」
        </li>
        <li>
          追加したあと、<b>ホーム画面のアプリ側で一度ログインしてね</b>（iPhone ではホーム画面のアプリと Safari で保存場所が別なので、ログインし直しが必要）
        </li>
      </ul>
    </section>
  )
}
