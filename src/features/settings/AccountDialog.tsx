import { useState } from 'react'
import { validatePassword, validateUsername } from './accountApi'

interface Props {
  memberName: string
  /** create はユーザー名も入力する。reset_password はパスワードだけ */
  mode: 'create' | 'reset_password'
  onSubmit: (values: { username: string; password: string }) => Promise<void>
  onClose: () => void
}

export function AccountDialog({ memberName, mode, onSubmit, onClose }: Props) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)
  const title = mode === 'create' ? `${memberName}のアカウント発行` : `${memberName}のパスワード再設定`

  async function submit() {
    // 送信前に弾く。サーバー側でも同じ検査をするが、通信前に分かるものは通信しない
    const failed = [mode === 'create' ? validateUsername(username) : null, validatePassword(password)].find(
      (result) => result && !result.ok,
    )
    if (failed && !failed.ok) {
      setErrorMessage(failed.message)
      return
    }
    setIsSending(true)
    setErrorMessage(null)
    try {
      await onSubmit({ username, password })
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : String(cause))
    } finally {
      // 成功・失敗どちらでもパスワードを画面に残さない
      setPassword('')
      setIsSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <h3 className="font-bold">{title}</h3>
        {mode === 'create' && (
          <label className="block space-y-1 text-sm">
            ユーザー名
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoCapitalize="none"
              autoComplete="off"
              className="w-full rounded-lg border border-neutral-300 px-2"
              style={{ minHeight: 44 }}
            />
          </label>
        )}
        <label className="block space-y-1 text-sm">
          {mode === 'create' ? 'パスワード' : '新しいパスワード'}
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            className="w-full rounded-lg border border-neutral-300 px-2"
            style={{ minHeight: 44 }}
          />
        </label>
        {errorMessage && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{errorMessage}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-glass px-3" style={{ minHeight: 44 }} onClick={onClose} disabled={isSending}>
            キャンセル
          </button>
          <button type="submit" className="btn-primary px-4 disabled:opacity-50" style={{ minHeight: 44 }} disabled={isSending}>
            {mode === 'create' ? '発行する' : '再設定する'}
          </button>
        </div>
      </form>
    </div>
  )
}
