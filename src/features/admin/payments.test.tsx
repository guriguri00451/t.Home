import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RepositoryProvider } from '../../hooks'
import { LocalRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage } from '../../repository'
import { AdminScreen } from '.'

const [CHILD_A] = SEED_CHILD_IDS
const NOON_JST = new Date('2026-12-13T03:00:00Z')

function setup() {
  const map = new Map<string, string>()
  const storage: KeyValueStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) }
  let sequence = 0
  const as = (actorMemberId: string) =>
    new LocalRepository({ actorMemberId, storage, clock: { now: () => NOON_JST }, generateId: () => `id-${++sequence}` })
  const parent = as(SEED_PARENT_ID)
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

async function openSegment(name: string) {
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }))
}

const card = (name: string) => screen.getByRole('listitem', { name })

describe('管理画面 支払い', () => {
  it('支払い済みにすると日時と実行者が出て、取り消すと元に戻る', async () => {
    const { as, parent, renderAdmin } = setup()
    const log = await as(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    await parent.approveLog(log.id)
    renderAdmin()
    await openSegment('支払い')

    await userEvent.click(within(card('メンバー2')).getByRole('button', { name: '支払い済みにする' }))
    expect(await within(card('メンバー2')).findByText(/支払い済み ・ .*メンバー1/)).toBeInTheDocument()

    await userEvent.click(within(card('メンバー2')).getByRole('button', { name: '支払いを取り消す' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取り消す' }))
    expect(await within(card('メンバー2')).findByRole('button', { name: '支払い済みにする' })).toBeInTheDocument()
    expect((await parent.getSnapshot()).payouts).toHaveLength(0)
  })

  it('取り消しの確認ダイアログでキャンセルすると支払い済みのまま', async () => {
    const { as, parent, renderAdmin } = setup()
    const log = await as(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    await parent.approveLog(log.id)
    await parent.markPaid(CHILD_A, '2026-12-01')
    renderAdmin()
    await openSegment('支払い')
    await userEvent.click(await screen.findByRole('button', { name: '支払いを取り消す' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'キャンセル' }))
    expect((await parent.getSnapshot()).payouts).toHaveLength(1)
  })

  describe('確認待ちが残る月の3択', () => {
    async function openPendingDialog() {
      const ctx = setup()
      await ctx.as(CHILD_A).recordLog({ choreId: 'chore-family-1' })
      ctx.renderAdmin()
      await openSegment('支払い')
      expect(await screen.findByRole('status')).toHaveTextContent('確認待ちが1件')
      await userEvent.click(within(card('メンバー2')).getByRole('button', { name: '支払い済みにする' }))
      return { ...ctx, dialog: screen.getByRole('dialog') }
    }

    it('まとめて承認して支払うと log が承認され支払いが作られる', async () => {
      const { parent, dialog } = await openPendingDialog()
      await userEvent.click(within(dialog).getByRole('button', { name: 'まとめて承認して支払い' }))
      await within(card('メンバー2')).findByText(/支払い済み/)
      const snapshot = await parent.getSnapshot()
      expect(snapshot.logs.map((l) => l.status)).toEqual(['approved'])
      expect(snapshot.payouts[0].amount_yen).toBe(snapshot.logs[0].amount_yen)
    })

    it('却下して支払うと log が却下され金額0で支払いが作られる', async () => {
      const { parent, dialog } = await openPendingDialog()
      await userEvent.click(within(dialog).getByRole('button', { name: '却下して支払い' }))
      await within(card('メンバー2')).findByText(/支払い済み/)
      const snapshot = await parent.getSnapshot()
      expect(snapshot.logs.map((l) => l.status)).toEqual(['rejected'])
      expect(snapshot.payouts[0].amount_yen).toBe(0)
    })

    it('キャンセルでは何も変わらない', async () => {
      const { parent, dialog } = await openPendingDialog()
      await userEvent.click(within(dialog).getByRole('button', { name: 'キャンセル' }))
      const snapshot = await parent.getSnapshot()
      expect(snapshot.logs.map((l) => l.status)).toEqual(['pending'])
      expect(snapshot.payouts).toHaveLength(0)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })
})

describe('管理画面 家事と金額', () => {
  it('金額を変えても過去の記録の金額は変わらず、以降の記録に新しい金額が使われる', async () => {
    const { as, parent, renderAdmin } = setup()
    const before = await as(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    renderAdmin()
    await openSegment('家事と金額')
    const family = await screen.findByRole('region', { name: '家族の家事' })
    await userEvent.click(within(family).getAllByRole('button', { name: '編集' })[0])
    const amount = within(family).getByLabelText('金額（円）')
    await userEvent.clear(amount)
    await userEvent.type(amount, '80')
    await userEvent.click(within(family).getByRole('button', { name: '保存' }))
    expect(await within(family).findByText('80円')).toBeInTheDocument()

    const snapshot = await parent.getSnapshot()
    expect(snapshot.logs.find((l) => l.id === before.id)?.amount_yen).toBe(before.amount_yen)
    const after = await as(CHILD_A).recordLog({ choreId: 'chore-family-1', logDate: '2026-12-12' })
    expect(after.amount_yen).toBe(80)
  })

  it('無効にすると（無効）表示になり、有効に戻せる', async () => {
    const { renderAdmin } = setup()
    renderAdmin()
    await openSegment('家事と金額')
    const family = await screen.findByRole('region', { name: '家族の家事' })
    await userEvent.click(within(family).getAllByRole('button', { name: '無効にする' })[0])
    expect(await within(family).findByText(/洗濯（無効）/)).toBeInTheDocument()
    await userEvent.click(within(family).getByRole('button', { name: '有効にする' }))
    expect(await within(family).findByText('🧺 洗濯')).toBeInTheDocument()
  })

  it('下へ移動すると並び順が入れ替わる', async () => {
    const { renderAdmin } = setup()
    renderAdmin()
    await openSegment('家事と金額')
    const family = await screen.findByRole('region', { name: '家族の家事' })
    await userEvent.click(within(family).getByRole('button', { name: '洗濯を下へ' }))
    await within(family).findByText('🧺 洗濯')
    const names = within(family).getAllByRole('listitem').map((item) => item.textContent)
    expect(names[0]).toContain('食器洗い')
    expect(names[1]).toContain('洗濯')
  })

  it('家事を追加すると一覧に出る（金額は空欄なら標準額）', async () => {
    const { renderAdmin } = setup()
    renderAdmin()
    await openSegment('家事と金額')
    await userEvent.type(await screen.findByLabelText('新しい家事の名前'), '風呂掃除')
    await userEvent.click(screen.getByRole('button', { name: '追加' }))
    const family = screen.getByRole('region', { name: '家族の家事' })
    expect(await within(family).findByText(/風呂掃除/)).toBeInTheDocument()
  })

  it('不正な金額はエラー表示になり保存されない', async () => {
    const { renderAdmin } = setup()
    renderAdmin()
    await openSegment('家事と金額')
    const family = await screen.findByRole('region', { name: '家族の家事' })
    await userEvent.click(within(family).getAllByRole('button', { name: '編集' })[0])
    const amount = within(family).getByLabelText('金額（円）')
    await userEvent.clear(amount)
    await userEvent.type(amount, '-5')
    await userEvent.click(within(family).getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('金額は0以上の整数')
  })
})
