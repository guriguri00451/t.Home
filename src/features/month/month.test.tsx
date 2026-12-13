import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSummaryText, summarizeMonth } from '../../domain/summary'
import { RepositoryProvider } from '../../hooks'
import { LocalRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage } from '../../repository'
import { MonthScreen } from './index'
import { formatMonthLabel, shiftMonth } from './months'

const [CHILD_A, CHILD_B] = SEED_CHILD_IDS
const WASHING = 'chore-family-1'
const DISHES = 'chore-family-2'
// 2026-12-13 12:00 JST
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

function setup() {
  const storage = new MemoryStorage()
  const clock = { now: () => NOON_JST }
  const as = (actorMemberId: string) => new LocalRepository({ actorMemberId, storage, clock })
  return { as, parent: as(SEED_PARENT_ID), childA: as(CHILD_A), childB: as(CHILD_B) }
}

function renderScreen(repository: LocalRepository) {
  return render(
    <RepositoryProvider repository={repository}>
      <MonthScreen />
    </RepositoryProvider>,
  )
}

describe('MonthScreen', () => {
  beforeEach(() => {
    // Date だけ固定する。Promise / setTimeout まで止めると非同期の取得が進まない
    vi.useFakeTimers({ toFake: ['Date'], now: NOON_JST })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows only approved amounts in the totals and pending separately', async () => {
    const { parent, childA } = setup()
    const approved = await childA.recordLog({ choreId: WASHING })
    await parent.approveLog(approved.id)
    await childA.recordLog({ choreId: DISHES })
    renderScreen(parent)

    expect(await screen.findByLabelText('家全体の合計')).toHaveTextContent(`${approved.amount_yen.toLocaleString('en-US')}円`)
    expect(screen.getByText(/確認待ち 1件/)).toBeInTheDocument()
  })

  it('copies text identical to buildSummaryText output', async () => {
    const { parent, childA } = setup()
    const log = await childA.recordLog({ choreId: WASHING })
    await parent.approveLog(log.id)
    // userEvent.setup() が navigator.clipboard を差し替えるので、setup の後に spy する
    const user = userEvent.setup({ advanceTimers: () => {} })
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    renderScreen(parent)
    await screen.findByLabelText('家全体の合計')

    const snapshot = await parent.getSnapshot()
    const expected = buildSummaryText(
      summarizeMonth({ ...snapshot, month: '2026-12-01' }),
      snapshot.members,
    )
    await user.click(screen.getByRole('button', { name: '月末サマリーをコピー' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expected))
    expect(await screen.findByRole('status')).toHaveTextContent('コピーしたよ')
  })

  it('ranks the top earner first with a paid badge after markPaid', async () => {
    const { parent, childA, childB } = setup()
    const a = await childA.recordLog({ choreId: WASHING })
    const b = await childB.recordLog({ choreId: 'chore-family-3' })
    await childA.recordLog({ choreId: DISHES, logDate: '2026-12-12' })
    await parent.approveLogs([a.id, b.id])
    const second = (await parent.getSnapshot()).logs.find((log) => log.member_id === CHILD_A && log.chore_id === DISHES)!
    await parent.approveLog(second.id)
    await parent.markPaid(CHILD_A, '2026-12-01')
    renderScreen(parent)

    const cards = within(await screen.findByRole('list')).getAllByRole('listitem')
    expect(cards[0]).toHaveTextContent('1位')
    expect(cards[0]).toHaveTextContent('メンバー2')
    expect(cards[0]).toHaveTextContent('支払い済み')
    expect(cards[1]).toHaveTextContent('未払い')
  })

  it('navigates to the previous month and disables moving past the current month', async () => {
    const { parent } = setup()
    renderScreen(parent)
    const user = userEvent.setup({ advanceTimers: () => {} })
    await screen.findByText('2026年12月')

    expect(screen.getByRole('button', { name: /翌月/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /前月/ }))
    expect(screen.getByText('2026年11月')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /翌月/ })).toBeEnabled()
  })
})

describe('months', () => {
  it('shifts across year boundaries', () => {
    expect(shiftMonth('2026-01-01', -1)).toBe('2025-12-01')
    expect(shiftMonth('2026-12-01', 1)).toBe('2027-01-01')
    expect(formatMonthLabel('2026-03-01')).toBe('2026年3月')
  })
})
