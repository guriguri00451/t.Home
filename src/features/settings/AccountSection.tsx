import { CircleUser, Smartphone } from 'lucide-react'
import { IconHeading } from '../../components/IconButton'
export function AccountSection() {
  return (
    <section aria-label="アカウント" className="space-y-2">
      <IconHeading icon={CircleUser}>アカウント</IconHeading>
      <div className="rounded-2xl bg-white p-3">
        <button type="button" disabled className="rounded-lg border border-neutral-300 px-3 text-neutral-500" style={{ minHeight: 44 }}>
          ログアウト
        </button>
        <p className="mt-1 text-xs text-neutral-600">Supabase モードでのみ利用できます</p>
      </div>
    </section>
  )
}

export function PwaGuideSection() {
  return (
    <section aria-label="ホーム画面に追加" className="space-y-2">
      <IconHeading icon={Smartphone}>ホーム画面に追加</IconHeading>
      <ul className="space-y-2 rounded-2xl bg-white p-3 text-sm">
        <li>
          <b>iPhone：</b>Safari の共有ボタン → 「ホーム画面に追加」
        </li>
        <li>
          <b>Android：</b>表示されるインストールボタン、またはブラウザのメニュー → 「ホーム画面に追加」
        </li>
      </ul>
    </section>
  )
}
