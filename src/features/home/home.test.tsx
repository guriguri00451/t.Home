import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RepositoryProvider } from '../../hooks'
import { LocalRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage } from '../../repository'
import { MonthTotal } from './MonthTotal'
import { Podium } from './Podium'
import { RankingDetails } from './RankingDetails'

const [, CHILD_B] = SEED_CHILD_IDS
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

function setupParent() {
  const parent = new LocalRepository({ actorMemberId: SEED_PARENT_ID, storage: new MemoryStorage(), clock: { now: () => NOON_JST } })
  const renderPodium = () =>
    render(
      <RepositoryProvider repository={parent}>
        <Podium />
      </RepositoryProvider>,
    )
  return { parent, renderPodium }
}

describe('Podium', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOON_JST })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('1位を表彰台の真ん中に置く', async () => {
    const { parent, renderPodium } = setupParent()
    await parent.recordLog({ choreId: 'chore-family-1', memberId: CHILD_B })
    renderPodium()

    const steps = within(await screen.findByRole('region', { name: '今月のランキング' })).getAllByRole('listitem')
    expect(steps[1]).toHaveAccessibleName(/^1位 メンバー3/)
  })

  it('くわしくを開くと月のランキング画面が出る', async () => {
    const { parent } = setupParent()
    const user = userEvent.setup({ advanceTimers: () => {} })
    render(
      <RepositoryProvider repository={parent}>
        <RankingDetails />
      </RepositoryProvider>,
    )

    await user.click(await screen.findByRole('button', { name: 'くわしく' }))

    expect(screen.getByRole('navigation', { name: '月の切り替え' })).toBeInTheDocument()
  })
})

describe('MonthTotal', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOON_JST })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('承認済みの額だけを出し、確認待ちは足さない', async () => {
    const storage = new MemoryStorage()
    const child = new LocalRepository({ actorMemberId: CHILD_B, storage, clock: { now: () => NOON_JST } })
    const parent = new LocalRepository({ actorMemberId: SEED_PARENT_ID, storage, clock: { now: () => NOON_JST } })
    const approved = await child.recordLog({ choreId: 'chore-family-1' })
    await parent.approveLog(approved.id)
    await child.recordLog({ choreId: 'chore-family-2' })
    render(
      <RepositoryProvider repository={child}>
        <MonthTotal />
      </RepositoryProvider>,
    )

    expect(await screen.findByRole('region', { name: '今月の合計' })).toHaveTextContent(/^50円/)
  })
})
