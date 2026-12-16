import type { SupabaseClient } from '@supabase/supabase-js'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../../auth'
import { LoginScreen } from '.'

function renderLogin(signInResult: unknown = { error: null }) {
  const signInWithPassword =
    signInResult instanceof Error ? vi.fn().mockRejectedValue(signInResult) : vi.fn().mockResolvedValue(signInResult)
  const client = {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signInWithPassword,
    },
  } as unknown as SupabaseClient
  render(
    <AuthProvider client={client}>
      <LoginScreen />
    </AuthProvider>,
  )
  return { signInWithPassword }
}

async function submit(username: string, password: string) {
  const usernameInput = await screen.findByLabelText('ユーザー名')
  await userEvent.clear(usernameInput)
  if (username) await userEvent.type(usernameInput, username)
  if (password) await userEvent.type(screen.getByLabelText('パスワード'), password)
  await userEvent.click(screen.getByRole('button', { name: 'ログイン' }))
}

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('LoginScreen', () => {
  it('sets autocomplete hints for password managers', async () => {
    renderLogin()
    expect(await screen.findByLabelText('ユーザー名')).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByLabelText('パスワード')).toHaveAttribute('autocomplete', 'current-password')
  })

  it('prefills the last used username', async () => {
    localStorage.setItem('kaji.lastUsername', 'hanako')
    renderLogin()
    expect(await screen.findByLabelText('ユーザー名')).toHaveValue('hanako')
  })

  it('remembers the username after a successful sign-in', async () => {
    renderLogin()
    await submit('taro', 'secret')
    expect(localStorage.getItem('kaji.lastUsername')).toBe('taro')
  })

  it('does not remember the username when sign-in fails', async () => {
    renderLogin({ error: { message: 'Invalid login credentials' } })
    await submit('taro', 'wrong')
    expect(localStorage.getItem('kaji.lastUsername')).toBeNull()
  })

  it('shows the single generic message when credentials are rejected', async () => {
    renderLogin({ error: { message: 'Invalid login credentials' } })
    await submit('taro', 'wrong')
    expect(await screen.findByRole('alert')).toHaveTextContent('ユーザー名またはパスワードが違います')
  })

  it('shows the same message when the request itself throws', async () => {
    renderLogin(new Error('network down'))
    await submit('taro', 'secret')
    expect(await screen.findByRole('alert')).toHaveTextContent('ユーザー名またはパスワードが違います')
  })

  it('shows the same message and skips the request when fields are empty', async () => {
    const { signInWithPassword } = renderLogin()
    await submit('', '')
    expect(await screen.findByRole('alert')).toHaveTextContent('ユーザー名またはパスワードが違います')
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('still renders and signs in when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const { signInWithPassword } = renderLogin()
    await submit('taro', 'secret')
    expect(signInWithPassword).toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
