import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RepositoryProvider } from '../../hooks'
import { createRepository,SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage, Repository } from '../../repository'
import { TodayScreen } from '.'

const TODAY = '2026-12-13'
const clock = { now: () => new Date('2026-12-13T03:00:00Z') }
const [CHILD_A, CHILD_B] = SEED_CHILD_IDS

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>()
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) }
}

function setup(actorMemberId: string) {
  const storage = memoryStorage()
  const repositoryFor = (id: string): Repository => createRepository({ actorMemberId: id, storage, clock })
  const repository = repositoryFor(actorMemberId)
  render(
    <RepositoryProvider repository={repository}>
      <TodayScreen today={TODAY} />
    </RepositoryProvider>,
  )
  return { repository, repositoryFor }
}

describe('今日画面', () => {
  it('子がカードを1タップすると確認待ちになり、確認待ち額が出る', async () => {
    setup(CHILD_A)
    await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
    const card = await screen.findByTestId('chore-card-chore-family-1')
    expect(within(card).getByText(/確認待ち/)).toBeInTheDocument()
    expect(screen.getByText('確認待ち +50円')).toBeInTheDocument()
    expect(screen.getByText('今月 0円')).toBeInTheDocument()
  })

  it('親が記録すると +50円 が出て、合計に入る', async () => {
    setup(SEED_PARENT_ID)
    await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
    expect(await screen.findByText('今月 50円')).toBeInTheDocument()
    const card = screen.getByTestId('chore-card-chore-family-1')
    expect(within(card).getByText('+50円')).toBeInTheDocument()
    expect(screen.queryByText(/確認待ち \+/)).not.toBeInTheDocument()
  })

  it('他の人が記録済みのカードは「○○がやったよ」で押せない', async () => {
    const { repositoryFor } = setup(CHILD_A)
    await screen.findByRole('button', { name: /洗濯を記録する/ })
    await repositoryFor(CHILD_B).recordLog({ choreId: 'chore-family-1' })
    expect(await screen.findByText(/メンバー3がやったよ/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /洗濯を記録する/ })).not.toBeInTheDocument()
  })

  it('記録の瞬間に重複が起きたら「○○がやったよ」を出す', async () => {
    const storage = memoryStorage()
    const make = (id: string): Repository => createRepository({ actorMemberId: id, storage, clock })
    const real = make(CHILD_A)
    const staleSnapshot = await real.getSnapshot()
    // 画面は古いスナップショットのまま（＝他の人の記録に気づいていない）押す状況を作る
    const stale: Repository = Object.assign(Object.create(real) as Repository, {
      getSnapshot: async () => staleSnapshot,
    })
    render(
      <RepositoryProvider repository={stale}>
        <TodayScreen today={TODAY} />
      </RepositoryProvider>,
    )
    const button = await screen.findByRole('button', { name: /洗濯を記録する/ })
    await make(CHILD_B).recordLog({ choreId: 'chore-family-1' })
    await userEvent.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent('メンバー3がやったよ')
  })

  it('自分の確認待ちは取り消せる', async () => {
    setup(CHILD_A)
    await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
    await userEvent.click(await screen.findByRole('button', { name: '取り消す' }))
    expect(await screen.findByRole('button', { name: /洗濯を記録する/ })).toBeInTheDocument()
  })

  it('3つ全部埋まるとコンプリート表示が出る', async () => {
    const { repositoryFor } = setup(CHILD_A)
    await screen.findByRole('button', { name: /洗濯を記録する/ })
    await repositoryFor(CHILD_B).recordLog({ choreId: 'chore-family-1' })
    await repositoryFor(CHILD_B).recordLog({ choreId: 'chore-family-2' })
    expect(screen.queryByText(/コンプリート/)).not.toBeInTheDocument()
    await repositoryFor(SEED_PARENT_ID).recordLog({ choreId: 'chore-family-3' })
    expect(await screen.findByText(/今日の家事コンプリート！/)).toBeInTheDocument()
  })

  it('お願いを「やった！」で報告すると確認待ちになる', async () => {
    const { repositoryFor } = setup(CHILD_A)
    await screen.findByRole('button', { name: /洗濯を記録する/ })
    await repositoryFor(SEED_PARENT_ID).createRequest({ title: '車を洗う', rewardYen: 300 })
    await userEvent.click(await screen.findByRole('button', { name: '車を洗うをやった！' }))
    expect(await screen.findByRole('button', { name: '車を洗うの報告を取り消す' })).toBeInTheDocument()
    expect(screen.getByText('確認待ち +300円')).toBeInTheDocument()
  })

  it('親には「やった！」を出さず、他の子の個人の家事も出さない', async () => {
    const { repositoryFor } = setup(SEED_PARENT_ID)
    await screen.findByRole('button', { name: /洗濯を記録する/ })
    await repositoryFor(SEED_PARENT_ID).createRequest({ title: '車を洗う', rewardYen: 300 })
    expect(screen.queryByRole('button', { name: /やった！/ })).not.toBeInTheDocument()
  })

  it('却下された記録は理由を出して再記録できる', async () => {
    const { repositoryFor } = setup(CHILD_A)
    const log = await repositoryFor(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    await repositoryFor(SEED_PARENT_ID).rejectLog(log.id, '洗い残し')
    expect(await screen.findByText(/洗い残し/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /洗濯を記録する/ })).toBeInTheDocument()
  })

  it('承認されると「承認されたよ +50円」に変わる', async () => {
    const { repositoryFor } = setup(CHILD_A)
    const log = await repositoryFor(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    await repositoryFor(SEED_PARENT_ID).approveLog(log.id)
    expect(await screen.findByText('承認されたよ')).toBeInTheDocument()
    expect(screen.getByText('今月 50円')).toBeInTheDocument()
  })
})
