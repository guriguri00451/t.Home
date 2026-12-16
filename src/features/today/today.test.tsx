import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RepositoryProvider } from '../../hooks'
import { createRepository, DuplicateLogError, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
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
  it('子がカードを1タップすると確認待ちになる', async () => {
    setup(CHILD_A)
    await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
    const card = await screen.findByTestId('chore-card-chore-family-1')
    expect(within(card).getByText(/確認待ち/)).toBeInTheDocument()
  })

  it('親が記録すると +50円 が出る', async () => {
    setup(SEED_PARENT_ID)
    await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
    const card = await screen.findByTestId('chore-card-chore-family-1')
    expect(await within(card).findByText('+50円')).toBeInTheDocument()
  })

  it('親が記録しても上のバナーには +50円 を出さない', async () => {
    setup(SEED_PARENT_ID)
    await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
    await within(await screen.findByTestId('chore-card-chore-family-1')).findByText('+50円')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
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

  it('「1回だけ」の家事は日付つきで残りに出る', async () => {
    const { repositoryFor } = setup(CHILD_A)
    await screen.findByRole('button', { name: /洗濯を記録する/ })
    await repositoryFor(SEED_PARENT_ID).createChore({
      name: '窓拭き', icon: '🪟', schedule: { kind: 'once', date: '2026-12-20' },
    })
    expect(await screen.findByRole('button', { name: /窓拭きを記録する（50円）/ })).toBeInTheDocument()
    expect(screen.getByText(/1回だけ（12\/20）/)).toBeInTheDocument()
  })

  it('「1回だけ」の家事は前の日に誰かがやっていたら出ない', async () => {
    const { repositoryFor } = setup(CHILD_A)
    await screen.findByRole('button', { name: /洗濯を記録する/ })
    const chore = await repositoryFor(SEED_PARENT_ID).createChore({
      name: '窓拭き', icon: '🪟', schedule: { kind: 'once', date: '2026-12-10' },
    })
    await repositoryFor(SEED_PARENT_ID).recordLog({ choreId: chore.id, logDate: '2026-12-10' })
    await screen.findByRole('button', { name: /洗濯を記録する/ })
    expect(screen.queryByRole('button', { name: /窓拭き/ })).not.toBeInTheDocument()
  })

  it('親には「やった！」を出さない', async () => {
    setup(SEED_PARENT_ID)
    await screen.findByRole('button', { name: /洗濯を記録する/ })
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
  })

  it('残りの家事は自分の当番が先頭に来て、当番であることが出る', async () => {
    setup(CHILD_A) // 2026-12-13（日）は掃除が CHILD_A の当番
    const remaining = await screen.findByRole('region', { name: '今日の家事' })
    const [first] = within(remaining).getAllByRole('button', { name: /を記録する/ })
    expect(first).toHaveAccessibleName(/^掃除を記録する/)
  })

  it('記録した家事は残りの家事から完了へ移る', async () => {
    setup(CHILD_A)
    await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
    const done = await screen.findByRole('region', { name: '今日の家事' })
    expect(within(done).getByTestId('chore-card-chore-family-1')).toBeInTheDocument()
  })

  it('親は自分が記録した家事を、承認済みでも取り消して残りに戻せる', async () => {
    setup(SEED_PARENT_ID)
    await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
    await userEvent.click(await screen.findByRole('button', { name: '取り消す' }))
    expect(await screen.findByRole('button', { name: /洗濯を記録する/ })).toBeInTheDocument()
  })

  it('子は承認済みの家事を取り消せない', async () => {
    const { repositoryFor } = setup(CHILD_A)
    const log = await repositoryFor(CHILD_A).recordLog({ choreId: 'chore-family-1' })
    await repositoryFor(SEED_PARENT_ID).approveLog(log.id)
    await screen.findByText('承認されたよ')
    expect(screen.queryByRole('button', { name: '取り消す' })).not.toBeInTheDocument()
  })

  describe('楽観的な反映', () => {
    type RecordLog = Repository['recordLog']
    type CancelLog = Repository['cancelLog']

    /** recordLog / cancelLog だけ差し替えた Repository で画面を出す */
    function setupWith(actorMemberId: string, overrides: { recordLog?: RecordLog; cancelLog?: CancelLog }) {
      const real = createRepository({ actorMemberId, storage: memoryStorage(), clock })
      const repository: Repository = Object.assign(Object.create(real) as Repository, overrides)
      render(
        <RepositoryProvider repository={repository}>
          <TodayScreen today={TODAY} />
        </RepositoryProvider>,
      )
      return { real }
    }
    const never = <T,>() => new Promise<T>(() => {})

    it('recordLog が返らなくても、タップ直後に確認待ちのカードが出る（子）', async () => {
      setupWith(CHILD_A, { recordLog: () => never() })
      await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
      const card = screen.getByTestId('chore-card-chore-family-1')
      expect(within(card).getByText(/確認待ち/)).toBeInTheDocument()
      expect(within(card).getByText('送信中…')).toBeInTheDocument()
    })

    it('recordLog が返らなくても、タップ直後に +金額 のカードが出る（親）', async () => {
      setupWith(SEED_PARENT_ID, { recordLog: () => never() })
      await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
      expect(within(screen.getByTestId('chore-card-chore-family-1')).getByText('+50円')).toBeInTheDocument()
    })

    it('通信中でも別の家事は押せて、2つ目の recordLog も呼ばれる', async () => {
      const recordLog = vi.fn<RecordLog>(() => never())
      setupWith(CHILD_A, { recordLog })
      await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
      const [next] = screen.getAllByRole('button', { name: /を記録する/ })
      expect(next).toBeEnabled()
      await userEvent.click(next)
      expect(recordLog).toHaveBeenCalledTimes(2)
    })

    it('同じ家事を連打しても recordLog は1回', async () => {
      const recordLog = vi.fn<RecordLog>(() => never())
      setupWith(CHILD_A, { recordLog })
      const button = await screen.findByRole('button', { name: /洗濯を記録する/ })
      await userEvent.dblClick(button)
      expect(recordLog).toHaveBeenCalledTimes(1)
    })

    it('recordLog が失敗したら元の未完了カードに戻ってエラーが出る', async () => {
      setupWith(CHILD_A, { recordLog: () => Promise.reject(new Error('通信に失敗しました')) })
      await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
      expect(await screen.findByRole('alert')).toHaveTextContent('通信に失敗しました')
      expect(screen.getByRole('button', { name: /洗濯を記録する/ })).toBeInTheDocument()
      expect(screen.queryByTestId('chore-card-chore-family-1')).not.toBeInTheDocument()
    })

    it('DuplicateLogError なら巻き戻して「○○がやったよ」を出す', async () => {
      const real = createRepository({ actorMemberId: CHILD_A, storage: memoryStorage(), clock })
      const other = createRepository({ actorMemberId: CHILD_B, storage: memoryStorage(), clock })
      const existing = await other.recordLog({ choreId: 'chore-family-1' })
      // 重複を返す Repository で、画面は他人の記録をまだ知らない状況
      const duplicate: Repository = Object.assign(Object.create(real) as Repository, {
        recordLog: () => Promise.reject(new DuplicateLogError(existing)),
      })
      render(
        <RepositoryProvider repository={duplicate}>
          <TodayScreen today={TODAY} />
        </RepositoryProvider>,
      )
      await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
      expect(await screen.findByRole('alert')).toHaveTextContent('メンバー3がやったよ')
      expect(screen.queryByTestId('chore-card-chore-family-1')).not.toBeInTheDocument()
    })

    it('cancelLog が返らなくても、押した瞬間に未完了へ戻る', async () => {
      setupWith(CHILD_A, { cancelLog: () => never() })
      await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
      await userEvent.click(await screen.findByRole('button', { name: '取り消す' }))
      expect(screen.getByRole('button', { name: /洗濯を記録する/ })).toBeInTheDocument()
      expect(screen.queryByTestId('chore-card-chore-family-1')).not.toBeInTheDocument()
    })

    it('cancelLog が失敗したら完了に戻ってエラーが出る', async () => {
      setupWith(CHILD_A, { cancelLog: () => Promise.reject(new Error('取り消せませんでした')) })
      await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
      await userEvent.click(await screen.findByRole('button', { name: '取り消す' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('取り消せませんでした')
      expect(await screen.findByTestId('chore-card-chore-family-1')).toBeInTheDocument()
    })

    it('実データが来たら楽観状態は捨てられ、カードは1枚だけになる', async () => {
      setup(CHILD_A)
      await userEvent.click(await screen.findByRole('button', { name: /洗濯を記録する/ }))
      await waitFor(() => expect(screen.queryByText('送信中…')).not.toBeInTheDocument())
      expect(screen.getAllByTestId('chore-card-chore-family-1')).toHaveLength(1)
      expect(screen.getAllByText(/確認待ち/)).toHaveLength(1)
    })
  })
})
