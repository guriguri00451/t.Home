import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RepositoryProvider } from '../../hooks'
import { LocalRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage, Repository } from '../../repository'
import { AdminScreen } from '.'

const [CHILD_A, CHILD_B] = SEED_CHILD_IDS
const NOON_JST = new Date('2026-12-13T03:00:00Z')

function setup() {
  const map = new Map<string, string>()
  const storage: KeyValueStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) }
  let sequence = 0
  const as = (actorMemberId: string) =>
    new LocalRepository({ actorMemberId, storage, clock: { now: () => NOON_JST }, generateId: () => `id-${++sequence}` })
  const parent: Repository = as(SEED_PARENT_ID)
  return {
    as,
    parent,
    renderAdmin: () =>
      render(
        <RepositoryProvider repository={parent}>
          <AdminScreen />
        </RepositoryProvider>,
      ),
  }
}

describe('管理画面 承認待ち', () => {
  it('承認で一覧から消える', async () => {
    const { as, renderAdmin } = setup()
    await as(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: '承認' }))
    expect(await screen.findByText('承認待ちはありません')).toBeInTheDocument()
  })

  it('却下は理由つきで記録され、一覧から消える', async () => {
    const { as, parent, renderAdmin } = setup()
    const log = await as(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: '却下' }))
    await userEvent.type(screen.getByLabelText('却下の理由（任意）'), 'まだ汚れてた')
    await userEvent.click(screen.getByRole('button', { name: '却下する' }))
    expect(await screen.findByText('承認待ちはありません')).toBeInTheDocument()
    const stored = (await parent.getSnapshot()).logs.find((l) => l.id === log.id)
    expect(stored).toMatchObject({ status: 'rejected', reject_reason: 'まだ汚れてた' })
  })

  it('まとめて承認の確認ダイアログに件数と合計が出て、確定で全件承認される', async () => {
    const { as, parent, renderAdmin } = setup()
    const first = await as(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    const second = await as(CHILD_B).recordLog({ choreId: 'chore-family-2' })
    const total = first.amount_yen + second.amount_yen
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: 'まとめて承認' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent(`2件、合計${total.toLocaleString('ja-JP')}円`)
    await userEvent.click(within(dialog).getByRole('button', { name: '承認する' }))
    expect(await screen.findByText('承認待ちはありません')).toBeInTheDocument()
    const statuses = (await parent.getSnapshot()).logs.map((l) => l.status)
    expect(statuses).toEqual(['approved', 'approved'])
  })

  it('確認ダイアログのキャンセルでは何も承認されない', async () => {
    const { as, renderAdmin } = setup()
    await as(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: 'まとめて承認' }))
    await userEvent.click(screen.getByRole('button', { name: 'キャンセル' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '承認' })).toBeInTheDocument()
  })
})

describe('管理画面 セグメント', () => {
  it('3つのセグメントがあり、支払いと家事の枠に切り替えられる', async () => {
    const { renderAdmin } = setup()
    renderAdmin()
    const group = await screen.findByRole('group', { name: '管理メニュー' })
    expect(within(group).getAllByRole('button')).toHaveLength(3)
    await userEvent.click(within(group).getByRole('button', { name: '支払い' }))
    expect(within(group).getByRole('button', { name: '支払い' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('管理画面 家事の頻度', () => {
  it('毎週・曜日を選んで保存すると家事に頻度が入る', async () => {
    const { parent, renderAdmin } = setup()
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: '家事と金額' }))
    const section = await screen.findByRole('region', { name: '家事' })
    await userEvent.click(within(section).getAllByRole('button', { name: '編集' })[0])
    // 「家事を追加」フォームにも同じ頻度ボタンがあるので、編集中のカードの中に絞る
    const editing = within(within(section).getByRole('button', { name: '保存' }).closest('li') as HTMLElement)
    await userEvent.click(editing.getByRole('button', { name: '毎週' }))
    await userEvent.click(editing.getByRole('button', { name: '月' }))
    await userEvent.click(editing.getByRole('button', { name: '保存' }))
    await screen.findByText('毎週 月')
    const chore = (await parent.getSnapshot()).chores.find((c) => c.id === 'chore-family-1')
    expect(chore?.schedule).toEqual({ kind: 'weekly', weekdays: [1] })
  })

  it('家事の追加で「1回だけ」を日付つきで作れる', async () => {
    const { parent, renderAdmin } = setup()
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: '家事と金額' }))
    const form = within(await screen.findByRole('region', { name: '家事を追加' }))
    await userEvent.type(form.getByLabelText('新しい家事の名前'), '窓拭き')
    await userEvent.click(form.getByRole('button', { name: '1回だけ' }))
    await userEvent.type(form.getByLabelText('1回だけの日付'), '2026-12-20')
    await userEvent.click(form.getByRole('button', { name: '追加' }))
    await waitFor(async () => {
      const created = (await parent.getSnapshot()).chores.find((chore) => chore.name === '窓拭き')
      expect(created).toMatchObject({ schedule: { kind: 'once', date: '2026-12-20' } })
    })
  })

  it('1回だけで日付が空のままだと追加されずエラーが出る', async () => {
    const { parent, renderAdmin } = setup()
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: '家事と金額' }))
    const form = within(await screen.findByRole('region', { name: '家事を追加' }))
    await userEvent.type(form.getByLabelText('新しい家事の名前'), '窓拭き')
    await userEvent.click(form.getByRole('button', { name: '1回だけ' }))
    await userEvent.click(form.getByRole('button', { name: '追加' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('頻度')
    expect((await parent.getSnapshot()).chores.some((chore) => chore.name === '窓拭き')).toBe(false)
  })
})

describe('管理画面 当番表', () => {
  // seed：洗濯の月曜は CHILD_A（メンバー2）の当番
  async function openDutyCell(cellName: RegExp) {
    await userEvent.click(await screen.findByRole('button', { name: '家事と金額' }))
    await userEvent.click(screen.getByRole('button', { name: cellName }))
    return screen.getByRole('group', { name: /曜日の家事$/ })
  }

  const ownerOf = async (parent: Repository, choreId: string, weekday: number) =>
    (await parent.getSnapshot()).duties.find((duty) => duty.chore_id === choreId && duty.weekday === weekday)?.member_id

  it('マスに担当する家事が出る', async () => {
    const { renderAdmin } = setup()
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: '家事と金額' }))

    expect(screen.getByRole('button', { name: 'メンバー2 月曜日の当番：洗濯' })).toBeInTheDocument()
  })

  it('空いている家事を選ぶとそのメンバーの当番になる', async () => {
    const { parent, renderAdmin } = setup()
    renderAdmin()
    const picker = await openDutyCell(/^メンバー2 水曜日の当番/)

    await userEvent.click(within(picker).getByRole('button', { name: /洗濯/ }))

    await waitFor(async () => expect(await ownerOf(parent, 'chore-family-1', 3)).toBe(CHILD_A))
  })

  it('自分の当番の家事をもう一度押すと解除される', async () => {
    const { parent, renderAdmin } = setup()
    renderAdmin()
    const picker = await openDutyCell(/^メンバー2 月曜日の当番/)

    await userEvent.click(within(picker).getByRole('button', { name: /洗濯/, pressed: true }))

    await waitFor(async () => expect(await ownerOf(parent, 'chore-family-1', 1)).toBeUndefined())
  })

  it('他の人の当番の家事を選ぶと付け替えになる', async () => {
    const { parent, renderAdmin } = setup()
    renderAdmin()
    const picker = await openDutyCell(/^メンバー3 月曜日の当番/)

    await userEvent.click(within(picker).getByRole('button', { name: /洗濯.*メンバー2から/ }))

    await waitFor(async () => expect(await ownerOf(parent, 'chore-family-1', 1)).toBe(CHILD_B))
  })
})
