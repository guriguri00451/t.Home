import { ClipboardCheck, History, House, Settings } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { TAB_LABELS } from '../auth/tabs'
import type { TabId } from '../auth/tabs'
import { IconLabel } from './IconButton'

const TAB_ICON_SIZE = 24

const TAB_ICONS: Record<TabId, LucideIcon> = {
  admin: ClipboardCheck,
  home: House,
  history: History,
  settings: Settings,
}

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
      <div className="flex">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            title={TAB_LABELS[tab]}
            aria-current={tab === activeTab ? 'page' : undefined}
            onClick={() => onSelect(tab)}
            className="tab-button relative flex flex-1 items-center justify-center"
          >
            <IconLabel icon={TAB_ICONS[tab]} label={TAB_LABELS[tab]} size={TAB_ICON_SIZE} />
            {tab === 'admin' && adminBadgeCount > 0 && (
              <span
                aria-label={`承認待ち ${adminBadgeCount}件`}
                className="absolute top-0.5 left-1/2 ml-2 rounded-full bg-[var(--coin)] px-1.5 text-xs font-extrabold text-[var(--ink)] ring-2 ring-[var(--card)]"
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
