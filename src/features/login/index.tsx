import { useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { APP_NAME } from '../../config'
import { readLastUsername, toLoginEmail, writeLastUsername } from './username'

const FAILURE_MESSAGE = 'ユーザー名またはパスワードが違います'

export function LoginScreen() {
  const { client } = useAuth()
  const [username, setUsername] = useState(readLastUsername)
  const [password, setPassword] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const name = username.trim()
    if (!name || !password) {
      setHasFailed(true)
      return
    }
    setIsBusy(true)
    setHasFailed(false)
    try {
      const { error } = await client.auth.signInWithPassword({ email: toLoginEmail(name), password })
      if (error) {
        // 通信失敗も含め、どちらが違うかを悟らせない1種類のメッセージにする
        setHasFailed(true)
      } else {
        writeLastUsername(name)
      }
    } catch {
      setHasFailed(true)
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-4 px-4 py-8">
      <h1 className="text-center text-2xl font-extrabold">{APP_NAME}</h1>
      <form className="panel space-y-3 p-4" aria-label="ログイン" onSubmit={submit}>
        <label className="block text-sm font-bold">
          ユーザー名
          <input
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 text-base font-normal"
            style={{ minHeight: 'var(--tap-height)' }}
          />
        </label>
        <label className="block text-sm font-bold">
          パスワード
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 text-base font-normal"
            style={{ minHeight: 'var(--tap-height)' }}
          />
        </label>
        {hasFailed && (
          <p role="alert" className="text-sm text-red-700">
            {FAILURE_MESSAGE}
          </p>
        )}
        <button
          type="submit"
          disabled={isBusy}
          className="w-full rounded-lg bg-[var(--accent)] font-bold text-white disabled:opacity-60"
          style={{ minHeight: 'var(--tap-height)' }}
        >
          {isBusy ? 'ログイン中…' : 'ログイン'}
        </button>
      </form>
    </main>
  )
}
