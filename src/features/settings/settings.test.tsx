import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RepositoryProvider } from '../../hooks'
import { createRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage } from '../../repository'
import { SettingsScreen } from '.'

const clock = { now: () => new Date('2026-12-13T03:00:00Z') }
const [CHILD_A] = SEED_CHILD_IDS

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>()
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) }
}

function setup(actorMemberId: string) {
  const repository = createRepository({ actorMemberId, storage: memoryStorage(), clock })
  render(
    <RepositoryProvider repository={repository}>
      <SettingsScreen />
    </RepositoryProvider>,
  )
  return repository
}

describe('設定画面', () => {
  it('最後の親を子にしようとするとエラーが出て、ロールは変わらない', async () => {
    const repository = setup(SEED_PARENT_ID)
    await userEvent.selectOptions(await screen.findByLabelText('メンバー1のロール'), 'child')
    await userEvent.click(screen.getByRole('button', { name: 'メンバー1の設定を保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('最後の親は子にも無効にもできないよ')
    const snapshot = await repository.getSnapshot()
    expect(snapshot.members.find((member) => member.id === SEED_PARENT_ID)?.role).toBe('parent')
  })

  it('子の画面には金額の入力欄がなく、金額は表示だけ', async () => {
    setup(CHILD_A)
    const amount = await screen.findByTestId('chore-amount-chore-personal-2')
    expect(amount).toHaveTextContent('20円')
    expect(screen.queryByLabelText(/金額/)).not.toBeInTheDocument()
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
  })

  it('子が追加した家事は20円固定になる', async () => {
    const repository = setup(CHILD_A)
    await userEvent.type(await screen.findByLabelText('新しい家事の名前'), '犬の散歩')
    await userEvent.click(screen.getByRole('button', { name: '家事を追加' }))
    const snapshot = await vi.waitFor(async () => {
      const current = await repository.getSnapshot()
      expect(current.chores.some((chore) => chore.name === '犬の散歩')).toBe(true)
      return current
    })
    expect(snapshot.chores.find((chore) => chore.name === '犬の散歩')?.amount_yen).toBe(20)
  })

  it('子が自分の家事をお休みにできる', async () => {
    const repository = setup(CHILD_A)
    await userEvent.click(await screen.findByRole('button', { name: /をお休みにする/ }))
    await vi.waitFor(async () => {
      const current = await repository.getSnapshot()
      expect(current.chores.find((chore) => chore.id === 'chore-personal-2')?.is_active).toBe(false)
    })
  })

  it('子にはメンバー管理も承認制もなく、ログアウトは無効', async () => {
    setup(CHILD_A)
    await screen.findByRole('button', { name: 'ログアウト' })
    expect(screen.getByRole('button', { name: 'ログアウト' })).toBeDisabled()
    expect(screen.queryByRole('region', { name: 'メンバー' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/承認してから/)).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'ホーム画面に追加' })).toBeInTheDocument()
  })

  it('親は承認制を切り替えられ、メンバーを追加でき、アカウント発行は無効', async () => {
    const repository = setup(SEED_PARENT_ID)
    await userEvent.click(await screen.findByLabelText(/承認してから/))
    await vi.waitFor(async () => expect((await repository.getSnapshot()).household.require_approval).toBe(false))

    const form = screen.getByRole('form', { name: 'メンバーを追加' })
    await userEvent.type(within(form).getByLabelText('新しいメンバーの名前'), 'ハナ')
    await userEvent.click(within(form).getByRole('button', { name: 'メンバーを追加' }))
    await vi.waitFor(async () => expect((await repository.getSnapshot()).members.some((member) => member.name === 'ハナ')).toBe(true))

    expect(screen.getByRole('button', { name: 'アカウントを発行' })).toBeDisabled()
    expect(screen.getByText(/「管理」タブの「家事・金額」/)).toBeInTheDocument()
  })
})
