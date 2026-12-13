import type { Role } from '../domain/types'

export type TabId = 'admin' | 'today' | 'month' | 'history' | 'settings'

export const TAB_LABELS: Record<TabId, string> = {
  admin: '管理',
  today: '今日',
  month: '今月',
  history: '履歴',
  settings: '設定',
}

const CHILD_TABS: TabId[] = ['today', 'month', 'history', 'settings']
// 親専用の画面は描画自体しない（権限は DB が持つので、表示制御はあくまで UX）
const PARENT_TABS: TabId[] = ['admin', ...CHILD_TABS]

export function tabsForRole(role: Role): TabId[] {
  return role === 'parent' ? PARENT_TABS : CHILD_TABS
}

/** 親は承認待ちがあれば管理から、なければ今日から。子は常に今日。 */
export function launchTab(role: Role, pendingCount: number): TabId {
  return role === 'parent' && pendingCount > 0 ? 'admin' : 'today'
}
