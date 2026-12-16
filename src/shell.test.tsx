import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, vi } from 'vitest'
import { App, Root } from './App'
import { createRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from './repository'
import type { KeyValueStorage, Repository } from './repository'

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>()
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) }
}

function setup() {
  const storage = memoryStorage()
  const factory = (actorMemberId: string): Repository => createRepository({ actorMemberId, storage })
  return {
    storage,
    factory,
    async seedPending(count: number) {
      // 日付は省略（今日）。家事を変えて同日重複を避ける
      for (let index = 0; index < count; index++) {
        await factory(SEED_CHILD_IDS[0]).recordLog({ choreId: `chore-family-${index + 1}` })
      }
    },
    renderApp(initialActor = SEED_PARENT_ID) {
      return render(<App createRepositoryFor={factory} initialActorMemberId={initialActor} />)
    },
  }
}

const tabNames = () => within(screen.getByRole('navigation', { name: 'メインメニュー' })).getAllByRole('button').map((b) => b.textContent)

// ホーム画面の中身（プレースホルダー文言）に依存せず、ホームタブが選択されていることで判定する
const expectHomeTabActive = () =>
  waitFor(() => expect(screen.getByRole('button', { name: 'ホーム' })).toHaveAttribute('aria-current', 'page'))

describe('shell', () => {
  it('親は承認待ちが0件ならホームタブから始まる', async () => {
    const { renderApp } = setup()
    renderApp()
    await expectHomeTabActive()
    expect(screen.getByRole('button', { name: 'ホーム' })).toHaveAttribute('aria-current', 'page')
  })

  it('親は承認待ちが1件以上なら管理タブから始まり、バッジに件数が出る', async () => {
    const { renderApp, seedPending } = setup()
    await seedPending(2)
    renderApp()
    expect(await screen.findByRole('group', { name: '管理メニュー' })).toBeInTheDocument()
    expect(screen.getByLabelText('承認待ち 2件')).toHaveTextContent('2')
  })

  it('親には管理タブを含む4タブ、子には管理を除く3タブが出る', async () => {
    const { renderApp } = setup()
    renderApp()
    await expectHomeTabActive()
    expect(tabNames()).toEqual(['管理', 'ホーム', '履歴', '設定'])
  })

  it('子に切り替えると管理タブが消え、ホームタブから始まる', async () => {
    const user = userEvent.setup()
    const { renderApp, seedPending } = setup()
    await seedPending(1)
    renderApp()
    await screen.findByRole('group', { name: '管理メニュー' })

    await user.selectOptions(screen.getByLabelText('操作するメンバー'), SEED_CHILD_IDS[0])

    await expectHomeTabActive()
    expect(tabNames()).toEqual(['ホーム', '履歴', '設定'])
    expect(screen.queryByLabelText(/承認待ち/)).not.toBeInTheDocument()
  })

  it('タブを押すと画面が切り替わる', async () => {
    const user = userEvent.setup()
    const { renderApp } = setup()
    renderApp()
    await expectHomeTabActive()
    await user.click(screen.getByRole('button', { name: '履歴' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '履歴' })).toHaveAttribute('aria-current', 'page'))
  })

  it('デモモード表示が出る', async () => {
    const { renderApp } = setup()
    renderApp()
    expect(await screen.findByText('デモモード')).toBeInTheDocument()
  })

  it('記録されて通知が来るとバッジが再取得で更新される', async () => {
    const { renderApp, factory } = setup()
    renderApp()
    await expectHomeTabActive()
    expect(screen.queryByLabelText(/承認待ち/)).not.toBeInTheDocument()

    await factory(SEED_CHILD_IDS[1]).recordLog({ choreId: 'chore-family-1' })

    expect(await screen.findByLabelText('承認待ち 1件')).toBeInTheDocument()
  })
})

const HOUSEHOLD_ROW = { id: 'h1', name: '家', require_approval: true, own_duty_amount_yen: 10, other_amount_yen: 20, created_at: '2026-01-01T00:00:00Z' }
const memberRow = (overrides: Record<string, unknown>) => ({
  id: 'm1', household_id: 'h1', user_id: 'u1', role: 'parent', name: 'ママ', color: '#e11', emoji: '👩', sort_order: 1, is_active: true,
  ...overrides,
})

/** Supabase の呼び出し口だけを持つ偽クライアント。signOut は SIGNED_OUT を流す。 */
function createFakeSupabase(options: { session: object | null; members: object[] }) {
  type Listener = (event: string, session: object | null) => void
  let listener: Listener = () => {}
  const signOut = vi.fn(async () => listener('SIGNED_OUT', null))
  const tables: Record<string, object[]> = {
    households: [HOUSEHOLD_ROW], members: options.members, chores: [], duties: [], logs: [], payouts: [],
  }
  const channel = { on: () => channel, subscribe: () => channel }
  const client = {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: options.session } }),
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } }, error: null }),
      onAuthStateChange: vi.fn((callback: Listener) => {
        listener = callback
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      }),
      signOut,
    },
    from: (table: string) => ({ select: async () => ({ data: tables[table], error: null }) }),
    channel: () => channel,
    removeChannel: vi.fn(),
  } as unknown as SupabaseClient
  return { client, signOut }
}

function renderRoot(client: SupabaseClient | null) {
  const factory = (actorMemberId: string): Repository => createRepository({ actorMemberId, storage: memoryStorage() })
  return render(<Root supabaseClient={client} createDemoRepositoryFor={factory} demoActorMemberId={SEED_PARENT_ID} />)
}

afterEach(() => localStorage.clear())

describe('root (mode switch)', () => {
  it('without a Supabase client starts the demo with member switching', async () => {
    renderRoot(null)
    expect(await screen.findByText('デモモード')).toBeInTheDocument()
    expect(screen.getByLabelText('操作するメンバー')).toBeInTheDocument()
  })

  it('with a Supabase client and no session shows the login screen, not the demo', async () => {
    const { client } = createFakeSupabase({ session: null, members: [memberRow({})] })
    renderRoot(client)
    expect(await screen.findByLabelText('パスワード')).toBeInTheDocument()
    expect(screen.queryByText('デモモード')).not.toBeInTheDocument()
  })

  it('after login shows the app as the linked member without the demo bar or member switcher', async () => {
    const { client } = createFakeSupabase({ session: { user: { id: 'u1' } }, members: [memberRow({})] })
    renderRoot(client)
    await expectHomeTabActive()
    expect(screen.queryByText('デモモード')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('操作するメンバー')).not.toBeInTheDocument()
  })

  it('shows guidance and a working logout when no member is linked to the account', async () => {
    const user = userEvent.setup()
    const { client, signOut } = createFakeSupabase({ session: { user: { id: 'u1' } }, members: [memberRow({ user_id: 'someone-else' })] })
    renderRoot(client)
    expect(await screen.findByText(/メンバーに紐づいていません/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'ログアウト' }))
    expect(signOut).toHaveBeenCalled()
    expect(await screen.findByLabelText('パスワード')).toBeInTheDocument()
  })

  it('shows the same guidance when the linked member is inactive', async () => {
    const { client } = createFakeSupabase({ session: { user: { id: 'u1' } }, members: [memberRow({ is_active: false })] })
    renderRoot(client)
    expect(await screen.findByText(/メンバーに紐づいていません/)).toBeInTheDocument()
  })
})
