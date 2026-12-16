import type { SupabaseClient } from '@supabase/supabase-js'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthProvider } from '../../auth'
import { RepositoryProvider } from '../../hooks'
import { createRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage, Repository } from '../../repository'
import { SettingsScreen } from '.'

const clock = { now: () => new Date('2026-12-13T03:00:00Z') }
const [CHILD_A, CHILD_B] = SEED_CHILD_IDS

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>()
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) }
}

/** 指定メンバーを「アカウント発行済み」に見せる。発行は Edge Function の責務で、デモ Repository には手段がないため */
function withIssuedAccounts(base: Repository, issued: Set<string>): Repository {
  return new Proxy(base, {
    get(target, property) {
      if (property !== 'getSnapshot') {
        const value = Reflect.get(target, property)
        return typeof value === 'function' ? value.bind(target) : value
      }
      return async () => {
        const snapshot = await target.getSnapshot()
        return {
          ...snapshot,
          members: snapshot.members.map((member) => (issued.has(member.id) ? { ...member, user_id: `user-${member.id}` } : member)),
        }
      }
    },
  })
}

function setup(actorMemberId: string, { supabase = true, issued = new Set<string>() } = {}) {
  const invoke = vi.fn().mockResolvedValue({ data: { ok: true }, error: null })
  const signOut = vi.fn().mockResolvedValue({ error: null })
  const client = {
    functions: { invoke },
    auth: {
      signOut,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      getSession: async () => ({ data: { session: null } }),
    },
  } as unknown as SupabaseClient
  const repository = withIssuedAccounts(createRepository({ actorMemberId, storage: memoryStorage(), clock }), issued)
  const screenTree = (
    <RepositoryProvider repository={repository}>
      <SettingsScreen />
    </RepositoryProvider>
  )
  render(supabase ? <AuthProvider client={client}>{screenTree}</AuthProvider> : screenTree)
  return { invoke, signOut, issued }
}

const issueButtons = () => screen.queryAllByRole('button', { name: /のアカウント発行$/ })
const resetButtons = () => screen.queryAllByRole('button', { name: /のパスワード再設定$/ })

describe('設定画面：アカウント操作', () => {
  it('子の画面にはアカウント発行・再設定が出ない', async () => {
    setup(CHILD_A)
    await screen.findByRole('button', { name: 'ログアウト' })
    expect(issueButtons()).toHaveLength(0)
    expect(resetButtons()).toHaveLength(0)
  })

  it('発行済みのメンバーには発行ボタンが出ず、再設定が出る', async () => {
    setup(SEED_PARENT_ID, { issued: new Set([CHILD_A]) })
    await screen.findByRole('region', { name: 'メンバー' })
    const [resetButton] = resetButtons()
    expect(resetButtons()).toHaveLength(1)
    const issuedName = resetButton.textContent!.replace('のパスワード再設定', '')
    expect(screen.queryByRole('button', { name: `${issuedName}のアカウント発行` })).not.toBeInTheDocument()
  })

  it('未発行のメンバーには再設定が出ない', async () => {
    setup(SEED_PARENT_ID)
    await screen.findByRole('region', { name: 'メンバー' })
    expect(resetButtons()).toHaveLength(0)
    expect(issueButtons().length).toBeGreaterThan(1)
  })

  it('ユーザー名の形式が不正なら送信前にエラーを出し invoke を呼ばない', async () => {
    const { invoke } = setup(SEED_PARENT_ID)
    await userEvent.click((await screen.findAllByRole('button', { name: /のアカウント発行$/ }))[0])
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('ユーザー名'), 'Bad Name')
    await userEvent.type(within(dialog).getByLabelText('パスワード'), 'long-enough-pw')
    await userEvent.click(within(dialog).getByRole('button', { name: '発行する' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('ユーザー名は')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('パスワードが短ければ送信前にエラーを出し invoke を呼ばない', async () => {
    const { invoke } = setup(SEED_PARENT_ID)
    await userEvent.click((await screen.findAllByRole('button', { name: /のアカウント発行$/ }))[0])
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('ユーザー名'), 'hanako')
    await userEvent.type(within(dialog).getByLabelText('パスワード'), 'short')
    await userEvent.click(within(dialog).getByRole('button', { name: '発行する' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('8文字以上')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('アカウント発行に成功すると invoke を呼び、ダイアログを閉じて一覧を再取得する', async () => {
    const { invoke, issued } = setup(SEED_PARENT_ID)
    const [firstButton] = await screen.findAllByRole('button', { name: /のアカウント発行$/ })
    const memberName = firstButton.textContent!.replace('のアカウント発行', '')
    // 再取得後の一覧では発行済みになる想定（本物は Edge Function が user_id を埋める）
    invoke.mockImplementation(async (_name: string, { body }: { body: { member_id: string } }) => {
      issued.add(body.member_id)
      return { data: { ok: true }, error: null }
    })
    await userEvent.click(firstButton)
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('ユーザー名'), 'hanako')
    await userEvent.type(within(dialog).getByLabelText('パスワード'), 'long-enough-pw')
    await userEvent.click(within(dialog).getByRole('button', { name: '発行する' }))
    expect(await screen.findByRole('button', { name: `${memberName}のパスワード再設定` })).toBeInTheDocument()
    expect(invoke).toHaveBeenCalledWith('admin-account', {
      body: { action: 'create', member_id: expect.any(String), username: 'hanako', password: 'long-enough-pw' },
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('アカウントを発行したよ')
  })

  it('ユーザー名の重複は応答コードに応じた日本語で出し、パスワード欄を空にする', async () => {
    const { invoke } = setup(SEED_PARENT_ID)
    const response = new Response(JSON.stringify({ error: { code: 'username_taken', message: 'x' } }), { status: 409 })
    invoke.mockResolvedValue({ data: null, error: Object.assign(new Error('non-2xx'), { context: response }) })
    await userEvent.click((await screen.findAllByRole('button', { name: /のアカウント発行$/ }))[0])
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('ユーザー名'), 'hanako')
    await userEvent.type(within(dialog).getByLabelText('パスワード'), 'long-enough-pw')
    await userEvent.click(within(dialog).getByRole('button', { name: '発行する' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('すでに使われている')
    expect(within(dialog).getByLabelText('パスワード')).toHaveValue('')
  })

  it('パスワード再設定は新しいパスワードだけを送る', async () => {
    const { invoke } = setup(SEED_PARENT_ID, { issued: new Set([CHILD_B]) })
    await userEvent.click((await screen.findAllByRole('button', { name: /のパスワード再設定$/ }))[0])
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('新しいパスワード'), 'brand-new-pw')
    await userEvent.click(within(dialog).getByRole('button', { name: '再設定する' }))
    expect(await screen.findByRole('status')).toHaveTextContent('パスワードを再設定したよ')
    expect(invoke).toHaveBeenCalledWith('admin-account', {
      body: { action: 'reset_password', member_id: CHILD_B, password: 'brand-new-pw' },
    })
  })

  it('Supabase モードではログアウトが有効で、押すと signOut する', async () => {
    const { signOut } = setup(CHILD_A)
    const button = await screen.findByRole('button', { name: 'ログアウト' })
    expect(button).toBeEnabled()
    await userEvent.click(button)
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('デモモードではログアウト・アカウント発行が無効表示', async () => {
    setup(SEED_PARENT_ID, { supabase: false })
    expect(await screen.findByRole('button', { name: 'ログアウト' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'アカウントを発行' })).toBeDisabled()
    expect(issueButtons()).toHaveLength(0)
  })

  it('PWA の案内に、ホーム画面のアプリ側で一度ログインする旨がある', async () => {
    setup(CHILD_A)
    expect(await screen.findByText(/ホーム画面のアプリ側で一度ログイン/)).toBeInTheDocument()
  })
})
