import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RepositoryProvider } from '../../hooks'
import { LocalRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage } from '../../repository'
import { HistoryScreen } from './index'

const [CHILD_A] = SEED_CHILD_IDS
// 2026-12-13（日）12:00 JST。seed では日曜の「掃除」が CHILD_A の当番
const NOON_JST = new Date('2026-12-13T03:00:00Z')

class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>()
  getItem(key: string) {
    return this.values.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.values.set(key, value)
  }
}

function setup(actorMemberId: string) {
  const storage = new MemoryStorage()
  const repository = new LocalRepository({ actorMemberId, storage, clock: { now: () => NOON_JST } })
  render(
    <RepositoryProvider repository={repository}>
      <HistoryScreen />
    </RepositoryProvider>,
  )
  return repository
}

describe('HistoryScreen のカレンダー（当番）', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOON_JST })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('今日の当番が初期表示され、自分の分には（自分）が付く', async () => {
    setup(CHILD_A)

    const detail = await screen.findByRole('region', { name: '選んだ日の当番' })
    expect(within(detail).getByText(/掃除：.*（自分）/)).toBeInTheDocument()
  })

  it('頻度を設定した家事が、該当する日の「予定の家事」に出る', async () => {
    const user = userEvent.setup()
    const repository = setup(SEED_PARENT_ID)
    await repository.updateChore('chore-family-1', { schedule: { kind: 'weekly', weekdays: [1] } })
    await screen.findByRole('region', { name: '選んだ日の予定の家事' })

    await user.click(screen.getByRole('button', { name: '14日を見る' }))

    expect(within(screen.getByRole('region', { name: '選んだ日の予定の家事' })).getByText(/洗濯/)).toBeInTheDocument()
  })

  it('別の日をタップするとその日の当番に切り替わる', async () => {
    const user = userEvent.setup()
    setup(CHILD_A)
    await screen.findByRole('region', { name: '選んだ日の当番' })

    await user.click(screen.getByRole('button', { name: '14日を見る' }))

    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('12月14日(月)')
    expect(within(screen.getByRole('region', { name: '選んだ日の当番' })).getByText(/洗濯/)).toBeInTheDocument()
  })

  it('当番がない曜日はその旨を出す', async () => {
    const user = userEvent.setup()
    setup(CHILD_A)
    await screen.findByRole('region', { name: '選んだ日の当番' })

    await user.click(screen.getByRole('button', { name: '16日を見る' })) // 水曜

    expect(screen.getByText('当番は決まっていません')).toBeInTheDocument()
  })

  it('月を切り替えるとカレンダーの月表示が変わる', async () => {
    const user = userEvent.setup()
    setup(CHILD_A)
    await screen.findByRole('heading', { name: '2026年12月' })

    await user.click(screen.getByRole('button', { name: '翌月' }))

    expect(screen.getByRole('heading', { name: '2027年1月' })).toBeInTheDocument()
  })

  it('当番表の編集ボタンは出ない（編集は管理タブ）', async () => {
    setup(SEED_PARENT_ID)
    await screen.findByRole('region', { name: '選んだ日の当番' })

    expect(screen.queryByRole('button', { name: '当番表を編集' })).not.toBeInTheDocument()
  })
})
