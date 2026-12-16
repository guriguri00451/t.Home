import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RepositoryProvider } from '../../hooks'
import { LocalRepository, SEED_CHILD_IDS, SEED_PARENT_ID } from '../../repository'
import type { KeyValueStorage } from '../../repository'
import { HistoryScreen } from './index'

const [CHILD_A, CHILD_B] = SEED_CHILD_IDS
const WASHING = 'chore-family-1'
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
  return { parent: as(SEED_PARENT_ID), childA: as(CHILD_A), childB: as(CHILD_B) }
}

function renderScreen(repository: LocalRepository) {
  return render(
    <RepositoryProvider repository={repository}>
      <HistoryScreen />
    </RepositoryProvider>,
  )
}

const newUser = () => userEvent.setup({ advanceTimers: () => {} })

describe('HistoryScreen', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOON_JST })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the selected week grouped by date, newest first', async () => {
    const { childA } = setup()
    await childA.recordLog({ choreId: WASHING, logDate: '2026-12-11' })
    await childA.recordLog({ choreId: WASHING, logDate: '2026-12-13' })
    const user = newUser()
    renderScreen(childA)

    await user.click(await screen.findByRole('button', { name: '12月13日〜19日の週を見る' }))
    expect(within(screen.getByRole('region', { name: '選んだ週の記録' })).queryByText('12月13日(日)')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '12月6日〜12日の週を見る' }))
    const week = screen.getByRole('region', { name: '選んだ週の記録' })
    expect(within(week).getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent)).toEqual(['12月11日(金)'])
  })

  it('shows only the tapped day in the day detail', async () => {
    const { childA } = setup()
    await childA.recordLog({ choreId: WASHING, logDate: '2026-12-11' })
    const user = newUser()
    renderScreen(childA)

    await user.click(await screen.findByRole('button', { name: '11日を見る' }))

    expect(within(screen.getByRole('region', { name: '選んだ日の記録' })).getByText(/洗濯/)).toBeInTheDocument()
  })

  it('offers backfill only from today to 7 days ago', async () => {
    const { childA } = setup()
    const user = newUser()
    renderScreen(childA)
    expect(await screen.findByRole('button', { name: '押し忘れを記録' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '6日を見る' })) // 7日前
    expect(screen.getByRole('button', { name: '押し忘れを記録' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '5日を見る' })) // 8日前
    expect(screen.queryByRole('button', { name: '押し忘れを記録' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '14日を見る' })) // 明日
    expect(screen.queryByRole('button', { name: '押し忘れを記録' })).not.toBeInTheDocument()
  })

  it('does not let a child choose who did the chore', async () => {
    const { childA } = setup()
    const user = newUser()
    renderScreen(childA)
    await user.click(await screen.findByRole('button', { name: '押し忘れを記録' }))

    expect(screen.queryByLabelText('やった人')).not.toBeInTheDocument()
  })

  it('lets a parent record on behalf of a child as approved', async () => {
    const { parent } = setup()
    const user = newUser()
    renderScreen(parent)
    await user.click(await screen.findByRole('button', { name: '10日を見る' }))
    await user.click(screen.getByRole('button', { name: '押し忘れを記録' }))
    await user.selectOptions(screen.getByLabelText('やった人'), CHILD_B)
    await user.selectOptions(screen.getByLabelText('家事'), WASHING)
    await user.click(screen.getByRole('button', { name: '記録する' }))

    const section = await screen.findByRole('region', { name: '選んだ日の記録' })
    await waitFor(() => expect(section).toHaveTextContent('メンバー3'))
    expect(section).toHaveTextContent('メンバー3')
    expect(section).toHaveTextContent('承認済み')
  })

  it('shows who already did it when a duplicate is recorded', async () => {
    const { childA, childB } = setup()
    await childB.recordLog({ choreId: WASHING })
    const user = newUser()
    renderScreen(childA)
    await user.click(await screen.findByRole('button', { name: '押し忘れを記録' }))
    await user.selectOptions(screen.getByLabelText('家事'), WASHING)
    await user.click(screen.getByRole('button', { name: '記録する' }))

    expect(await screen.findByRole('status')).toHaveTextContent('メンバー3がもう記録しているよ')
  })

  it('lets a child cancel only their own pending log', async () => {
    const { childA, childB } = setup()
    await childA.recordLog({ choreId: WASHING })
    await childB.recordLog({ choreId: 'chore-family-2' })
    const user = newUser()
    renderScreen(childA)

    expect(await screen.findAllByRole('button', { name: '取り消す' })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: '取り消す' }))
    // 当番欄にも名前が出るので、記録の欄に絞って見る
    const records = screen.getByRole('region', { name: '選んだ日の記録' })
    await waitFor(() => expect(within(records).queryByRole('img', { name: 'メンバー2' })).not.toBeInTheDocument())
    expect(within(records).getByRole('img', { name: 'メンバー3' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '取り消す' })).not.toBeInTheDocument()
  })

  it('lets a parent cancel with an optional reason and shows it dimmed', async () => {
    const { parent, childA } = setup()
    await childA.recordLog({ choreId: WASHING })
    const user = newUser()
    renderScreen(parent)
    await user.click(await screen.findByRole('button', { name: '取り消す' }))
    await user.type(screen.getByLabelText('理由（任意）'), '間違い')
    await user.click(screen.getByRole('button', { name: '取り消しを確定' }))

    expect(await screen.findByText('理由：間違い')).toBeInTheDocument()
    expect(screen.getByText('却下')).toBeInTheDocument()
  })

  it('disables cancel with a reason when the month is paid', async () => {
    const { parent, childA } = setup()
    const log = await childA.recordLog({ choreId: WASHING })
    await parent.approveLog(log.id)
    await parent.markPaid(CHILD_A, '2026-12-01')
    renderScreen(parent)

    expect(await screen.findByRole('button', { name: '取り消す' })).toBeDisabled()
    expect(screen.getByText('支払い済みの月なので変更できません')).toBeInTheDocument()
  })

})
