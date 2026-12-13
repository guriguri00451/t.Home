import { render, screen, within } from '@testing-library/react'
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

describe('管理画面 お願い', () => {
  async function openRequests(renderAdmin: () => unknown) {
    renderAdmin()
    await userEvent.click(await screen.findByRole('button', { name: 'お願い' }))
  }

  it('お願いを作成すると一覧に出る', async () => {
    const { parent, renderAdmin } = setup()
    await openRequests(renderAdmin)
    await userEvent.type(screen.getByLabelText('タイトル'), 'お風呂掃除')
    await userEvent.type(screen.getByLabelText('報酬（円）'), '100')
    await userEvent.selectOptions(screen.getByLabelText('担当'), CHILD_A)
    await userEvent.click(screen.getByRole('button', { name: 'お願いを作成' }))
    const list = within(await screen.findByRole('region', { name: 'お願い一覧' }))
    expect(await list.findByText('お風呂掃除')).toBeInTheDocument()
    expect((await parent.getSnapshot()).requests[0]).toMatchObject({ reward_yen: 100, assignee_id: CHILD_A })
  })

  it('タイトルが空だと作成されずエラーが出る', async () => {
    const { parent, renderAdmin } = setup()
    await openRequests(renderAdmin)
    await userEvent.type(screen.getByLabelText('報酬（円）'), '100')
    await userEvent.click(screen.getByRole('button', { name: 'お願いを作成' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('タイトル')
    expect((await parent.getSnapshot()).requests).toHaveLength(0)
  })

  it('取り下げるとステータスが取り下げになり、取り下げボタンが消える', async () => {
    const { parent, renderAdmin } = setup()
    const request = await parent.createRequest({ title: '窓拭き', rewardYen: 80 })
    await openRequests(renderAdmin)
    await userEvent.click(await screen.findByRole('button', { name: '取り下げ' }))
    await screen.findByText(/取り下げ ・/)
    expect(screen.queryByRole('button', { name: '取り下げ' })).not.toBeInTheDocument()
    expect((await parent.getSnapshot()).requests.find((r) => r.id === request.id)?.status).toBe('cancelled')
  })

  it('複製すると同じ内容の受付中のお願いが増える', async () => {
    const { parent, renderAdmin } = setup()
    await parent.createRequest({ title: '窓拭き', rewardYen: 80, assigneeId: CHILD_B })
    await openRequests(renderAdmin)
    await userEvent.click(await screen.findByRole('button', { name: '複製' }))
    const requests = (await parent.getSnapshot()).requests
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ title: '窓拭き', reward_yen: 80, assignee_id: CHILD_B, status: 'open' })
  })

  it('絞り込みで取り下げ済みだけを表示できる', async () => {
    const { parent, renderAdmin } = setup()
    const withdrawn = await parent.createRequest({ title: '窓拭き', rewardYen: 80 })
    await parent.withdrawRequest(withdrawn.id)
    await parent.createRequest({ title: '買い物', rewardYen: 50 })
    await openRequests(renderAdmin)
    await userEvent.selectOptions(await screen.findByLabelText('絞り込み'), 'cancelled')
    expect(screen.getByText('窓拭き')).toBeInTheDocument()
    expect(screen.queryByText('買い物')).not.toBeInTheDocument()
  })
})

describe('管理画面 セグメント', () => {
  it('4つのセグメントがあり、支払いと家事の枠に切り替えられる', async () => {
    const { renderAdmin } = setup()
    renderAdmin()
    const group = await screen.findByRole('group', { name: '管理メニュー' })
    expect(within(group).getAllByRole('button')).toHaveLength(4)
    await userEvent.click(within(group).getByRole('button', { name: '支払い' }))
    expect(within(group).getByRole('button', { name: '支払い' })).toHaveAttribute('aria-pressed', 'true')
  })
})
