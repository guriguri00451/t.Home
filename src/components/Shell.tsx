import { useState } from 'react'
import { APP_NAME } from '../config'
import { launchTab, tabsForRole } from '../auth/tabs'
import type { TabId } from '../auth/tabs'
import { AdminScreen } from '../features/admin'
import { HistoryScreen } from '../features/history'
import { HomeScreen } from '../features/home'
import { SettingsScreen } from '../features/settings'
import { useSnapshot } from '../hooks'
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
  onSelectActor: (memberId: string) => void
}

/** 操作メンバーごとに key で作り直される前提（起動タブ・選択タブをメンバー切替でリセットする）。 */
export function Shell({ onSelectActor }: Props) {
  const { snapshot, error } = useSnapshot()
  if (!snapshot) {
    return error ? (
      <p role="alert" className="p-4 text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="p-4 text-sm text-neutral-500">読み込み中…</p>
    )
  }
  return <ShellBody snapshot={snapshot} onSelectActor={onSelectActor} />
}

export function countPendingLogs(snapshot: Snapshot): number {
  return snapshot.logs.filter((log) => log.status === 'pending').length
}

function ShellBody({ snapshot, onSelectActor }: { snapshot: Snapshot; onSelectActor: (memberId: string) => void }) {
  const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
  const pendingCount = countPendingLogs(snapshot)
  // 起動タブは最初の1回だけ決める。以降は承認待ちが増減しても勝手に画面を切り替えない
  const [selectedTab, setSelectedTab] = useState<TabId | null>(null)
  const [initialTab] = useState(() => (actor ? launchTab(actor.role, pendingCount) : 'home'))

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
        <DemoBar members={snapshot.members} actorMemberId={actor.id} onSelect={onSelectActor} />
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
