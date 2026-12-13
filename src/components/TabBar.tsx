import { TAB_LABELS } from '../auth/tabs'
import type { TabId } from '../auth/tabs'

interface Props {
  tabs: TabId[]
  activeTab: TabId
  onSelect: (tab: TabId) => void
  /** 管理タブに出す承認待ち件数 */
  adminBadgeCount: number
}

export function TabBar({ tabs, activeTab, onSelect, adminBadgeCount }: Props) {
  return (
    <nav aria-label="メインメニュー" className="tab-bar">
      <div className="mx-auto flex max-w-xl">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            aria-current={tab === activeTab ? 'page' : undefined}
            onClick={() => onSelect(tab)}
            className="tab-button relative flex flex-1 items-center justify-center gap-1 text-sm aria-[current=page]:font-bold aria-[current=page]:text-[var(--accent)]"
          >
            {TAB_LABELS[tab]}
            {tab === 'admin' && adminBadgeCount > 0 && (
              <span
                aria-label={`承認待ち ${adminBadgeCount}件`}
                className="rounded-full bg-red-600 px-1.5 text-xs font-bold text-white"
              >
                {adminBadgeCount}
              </span>
            )}
          </button>
        ))}
      </div>
    </nav>
  )
}
