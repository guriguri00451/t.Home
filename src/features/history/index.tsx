import { useSnapshot } from '../../hooks'
import { HistoryCalendar } from './HistoryCalendar'

/** 履歴はカレンダー1枚。日付を押すとその日、週ボタンを押すとその週の記録が下に出る。 */
export function HistoryScreen() {
  const { snapshot, error } = useSnapshot()

  if (!snapshot) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">データを読み込めませんでした：{error.message}</p>
    ) : (
      <p className="text-sm text-neutral-500">読み込み中…</p>
    )
  }

  const actor = snapshot.members.find((member) => member.id === snapshot.actorMemberId)
  if (!actor) return <p role="alert" className="text-sm text-red-700">操作メンバーが見つかりません</p>

  return <HistoryCalendar snapshot={snapshot} actor={actor} />
}
