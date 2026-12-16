import { useState } from 'react'
import { APP_NAME } from '../config'
import { NoMemberNotice } from '../auth/NoMemberNotice'
import { launchTab, tabsForRole } from '../auth/tabs'
import type { TabId } from '../auth/tabs'
import { AdminScreen } from '../features/admin'
import { HistoryScreen } from '../features/history'
import { HomeScreen } from '../features/home'
import { SettingsScreen } from '../features/settings'
import { useSnapshot } from '../hooks'
import { RepositoryError } from '../repository'
import type { Snapshot } from '../repository'
import { DemoBar } from './DemoBar'
import { TabBar } from './TabBar'

const SCREENS: Record<TabId, () => React.JSX.Element> = {
  admin: AdminScreen,
  home: HomeScreen,
  history: HistoryScreen,
  settings: SettingsScreen,
}

interface Props {
  /** 渡されたときだけデモ用のメンバー切替（とデモモード表示）を出す */
  onSelectActor?: (memberId: string) => void
  /** 渡されたとき、メンバーに紐づいていないアカウント向けの案内にログアウトを出す */
  onSignOut?: () => void
}

/** 操作メンバーごとに key で作り直される前提（起動タブ・選択タブをメンバー切替でリセットする）。 */
export function Shell({ onSelectActor, onSignOut }: Props) {
  const { snapshot, error } = useSnapshot()
  if (!snapshot) {
    // toSnapshot は members に自分の行が無いと forbidden を投げる
    if (error instanceof RepositoryError && error.code === 'forbidden' && onSignOut) {
      return <NoMemberNotice onSignOut={onSignOut} />
    }
    return error ? (
      <p role="alert" className="p-4 text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="p-4 text-sm text-neutral-500">読み込み中…</p>
    )
  }
  return <ShellBody snapshot={snapshot} onSelectActor={onSelectActor} onSignOut={onSignOut} />
}

export function countPendingLogs(snapshot: Snapshot): number {
  return snapshot.logs.filter((log) => log.status === 'pending').length
}

function ShellBody({ snapshot, onSelectActor, onSignOut }: { snapshot: Snapshot } & Props) {
  const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
  const pendingCount = countPendingLogs(snapshot)
  // 起動タブは最初の1回だけ決める。以降は承認待ちが増減しても勝手に画面を切り替えない
  const [selectedTab, setSelectedTab] = useState<TabId | null>(null)
  const [initialTab] = useState(() => (actor ? launchTab(actor.role, pendingCount) : 'home'))

  if (actor && !actor.is_active && onSignOut) {
    return <NoMemberNotice onSignOut={onSignOut} />
  }
  if (!actor) {
    return <p role="alert" className="p-4 text-sm text-red-700">操作するメンバーが見つかりません</p>
  }
  const tabs = tabsForRole(actor.role)
  const activeTab = selectedTab && tabs.includes(selectedTab) ? selectedTab : initialTab
  const Screen = SCREENS[activeTab]

  return (
    <div className="app-shell" data-role={actor.role} style={{ '--member-color': actor.color } as React.CSSProperties}>
      <header className="app-header">
        <h1 className="flex items-center gap-2 px-3 py-2 text-lg font-extrabold tracking-wide">
          {/* 目印のコイン。中の「円」はアプリ名の「バンク」の記号 */}
          <span aria-hidden className="coin-chip h-7 w-7 justify-center p-0 text-sm">円</span>
          {APP_NAME}
        </h1>
        {onSelectActor && <DemoBar members={snapshot.members} actorMemberId={actor.id} onSelect={onSelectActor} />}
      </header>
      <main className="app-main">
        <Screen />
      </main>
      <TabBar
        tabs={tabs}
        activeTab={activeTab}
        onSelect={setSelectedTab}
        adminBadgeCount={actor.role === 'parent' ? pendingCount : 0}
      />
    </div>
  )
}
