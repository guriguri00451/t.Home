import type { SupabaseClient } from '@supabase/supabase-js'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthGate, AuthProvider } from '.'

type Listener = (event: string, session: object | null) => void

function createFakeClient(initialSession: object | null) {
  let listener: Listener = () => {}
  const unsubscribe = vi.fn()
  const signInWithPassword = vi.fn().mockResolvedValue({ error: null })
  const client = {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: initialSession } }),
      onAuthStateChange: vi.fn((callback: Listener) => {
        listener = callback
        return { data: { subscription: { unsubscribe } } }
      }),
      signInWithPassword,
    },
  } as unknown as SupabaseClient
  return { client, emit: (event: string, session: object | null) => act(() => listener(event, session)), unsubscribe, signInWithPassword }
}

function renderGate(client: SupabaseClient) {
  return render(
    <AuthProvider client={client}>
      <AuthGate>
        <p>ホーム画面</p>
      </AuthGate>
    </AuthProvider>,
  )
}

afterEach(() => localStorage.clear())

describe('AuthGate', () => {
  it('shows the app without the login screen when a session exists', async () => {
    const { client } = createFakeClient({ user: {} })
    renderGate(client)
    expect(await screen.findByText('ホーム画面')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'ログイン' })).not.toBeInTheDocument()
  })

  it('shows the login screen when there is no session', async () => {
    const { client } = createFakeClient(null)
    renderGate(client)
    expect(await screen.findByRole('form', { name: 'ログイン' })).toBeInTheDocument()
  })

  it('stays signed in when a token refresh event carries a session', async () => {
    const { client, emit } = createFakeClient({ user: {} })
    renderGate(client)
    await screen.findByText('ホーム画面')
    await emit('TOKEN_REFRESHED', { user: {} })
    expect(screen.getByText('ホーム画面')).toBeInTheDocument()
  })

  it('stays signed in when an auth event arrives with no session but is not SIGNED_OUT (e.g. refresh fetch failure)', async () => {
    const { client, emit } = createFakeClient({ user: {} })
    renderGate(client)
    await screen.findByText('ホーム画面')
    await emit('TOKEN_REFRESHED', null)
    expect(screen.getByText('ホーム画面')).toBeInTheDocument()
  })

  it('shows the app when SIGNED_IN arrives from the auth listener', async () => {
    const { client, emit } = createFakeClient({ user: {} })
    renderGate(client)
    await emit('SIGNED_IN', { user: {} })
    expect(await screen.findByText('ホーム画面')).toBeInTheDocument()
  })

  it('returns to the login screen on SIGNED_OUT', async () => {
    const { client, emit } = createFakeClient({ user: {} })
    renderGate(client)
    await screen.findByText('ホーム画面')
    await emit('SIGNED_OUT', null)
    expect(await screen.findByRole('form', { name: 'ログイン' })).toBeInTheDocument()
  })

  it('shows the app after SIGNED_IN from the login screen', async () => {
    const { client, emit } = createFakeClient(null)
    renderGate(client)
    await screen.findByRole('form', { name: 'ログイン' })
    await emit('SIGNED_IN', { user: {} })
    expect(screen.getByText('ホーム画面')).toBeInTheDocument()
  })

  it('unsubscribes from auth changes on unmount', async () => {
    const { client, unsubscribe } = createFakeClient(null)
    const { unmount } = renderGate(client)
    await screen.findByRole('form', { name: 'ログイン' })
    unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })
})

describe('AuthProvider without a client', () => {
  it('throws a specific error instead of silently rendering', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<AuthProvider>x</AuthProvider>)).toThrow('Supabase が未設定です')
  })
})

describe('login submit via gate', () => {
  it('signs in with the username converted to the kaji.invalid email', async () => {
    const { client, signInWithPassword } = createFakeClient(null)
    renderGate(client)
    await userEvent.type(await screen.findByLabelText('ユーザー名'), 'taro')
    await userEvent.type(screen.getByLabelText('パスワード'), 'secret')
    await userEvent.click(screen.getByRole('button', { name: 'ログイン' }))
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'taro@kaji.invalid', password: 'secret' })
  })
})
