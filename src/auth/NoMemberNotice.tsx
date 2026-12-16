import { APP_NAME } from '../config'

interface Props {
  onSignOut: () => void
}

/** ログインはできたが、有効なメンバー（members.user_id = 自分）に紐づいていないときの行き止まり画面。 */
export function NoMemberNotice({ onSignOut }: Props) {
  return (
    <div className="p-6">
      <h1 className="text-lg font-extrabold">{APP_NAME}</h1>
      <p role="alert" className="mt-4 text-sm">
        このアカウントは、まだ家族のメンバーに紐づいていません（または無効になっています）。
        親に連絡して、メンバーとして登録してもらってください。
      </p>
      <button type="button" className="mt-4 rounded border border-neutral-400 px-3 py-2 text-sm" onClick={onSignOut}>
        ログアウト
      </button>
    </div>
  )
}
