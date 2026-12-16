import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemberRuleError } from '../domain/memberRules'
import { LOCAL_STORAGE_KEY, LocalRepository } from './LocalRepository'
import type { KeyValueStorage } from './LocalRepository'
import { SEED_CHILD_IDS, SEED_PARENT_ID } from './seed'
import { DuplicateLogError, RepositoryError } from './types'

const PARENT = SEED_PARENT_ID
const [CHILD_A, CHILD_B] = SEED_CHILD_IDS
const WASHING = 'chore-family-1'
const DISHES = 'chore-family-2'
const CLEANING = 'chore-family-3'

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

interface Fixture {
  storage: MemoryStorage
  clock: { current: Date; now(): Date }
  as(memberId: string): LocalRepository
}

function createFixture(): Fixture {
  const storage = new MemoryStorage()
  const clock = { current: NOON_JST, now() { return this.current } }
  let sequence = 0
  const generateId = () => `id-${++sequence}`
  return {
    storage,
    clock,
    as: (memberId) => new LocalRepository({ actorMemberId: memberId, storage, clock, generateId }),
  }
}

/** storage を直接書き換えて、API からは作れない状態（支払い済み月に pending が残る等）を用意する */
function tamper(storage: MemoryStorage, edit: (state: any) => void) {
  const state = JSON.parse(storage.getItem(LOCAL_STORAGE_KEY)!)
  edit(state)
  storage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state))
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code })
}

let fx: Fixture
beforeEach(() => {
  fx = createFixture()
})

describe('初期データ', () => {
  it('初回起動で3人（親1・子2）、家事3つと標準の金額（自分の当番20円・他50円）が入る', async () => {
    const snapshot = await fx.as(PARENT).getSnapshot()

    expect(snapshot.members.map((member) => member.role)).toEqual(['parent', 'child', 'child'])
    expect(snapshot.chores).toHaveLength(3)
    expect(snapshot.household).toMatchObject({ own_duty_amount_yen: 20, other_amount_yen: 50 })
  })

  it('2回目以降の起動では既存データを初期化しない', async () => {
    await fx.as(PARENT).recordLog({ choreId: WASHING })

    const snapshot = await fx.as(CHILD_A).getSnapshot()

    expect(snapshot.logs).toHaveLength(1)
  })

  it('保存データが壊れていたら黙って初期化せずエラーにする', async () => {
    fx.storage.setItem(LOCAL_STORAGE_KEY, '{broken')

    await expectCode(fx.as(PARENT).getSnapshot(), 'corrupt_storage')
  })
})

describe('記録（子と親）', () => {
  it('子の記録は確認待ちで、金額は家事の設定値になる', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    expect(log).toMatchObject({ member_id: CHILD_A, status: 'pending', amount_yen: 50, log_date: '2026-12-13' })
  })

  it('子が approved で記録することはできない（常に pending）', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: DISHES })

    expect(log.status).not.toBe('approved')
    expect(log.reviewed_by).toBeNull()
  })

  it('子が自分で承認・まとめて承認しようとすると forbidden', async () => {
    const child = fx.as(CHILD_A)
    const log = await child.recordLog({ choreId: WASHING })

    await expectCode(child.approveLog(log.id), 'forbidden')
    await expectCode(child.approveLogs([log.id]), 'forbidden')
  })

  it('親の記録は承認済みで reviewed_by が本人になる', async () => {
    const log = await fx.as(PARENT).recordLog({ choreId: WASHING })

    expect(log).toMatchObject({ status: 'approved', reviewed_by: PARENT, amount_yen: 50 })
  })

  it('親は代理記録でき、やった人の記録になる', async () => {
    const log = await fx.as(PARENT).recordLog({ choreId: WASHING, memberId: CHILD_A })

    expect(log).toMatchObject({ member_id: CHILD_A, status: 'approved' })
  })

  // シードの当番表: 洗濯は月曜が CHILD_A、木曜が CHILD_B。2026-12-07 は月曜
  it('自分が当番の曜日に記録すると自分の当番の額になる', async () => {
    await expect(fx.as(CHILD_A).recordLog({ choreId: WASHING, logDate: '2026-12-07' })).resolves.toMatchObject({ amount_yen: 20 })
  })

  it('他の人が当番の曜日に記録すると他の人の額になる', async () => {
    await expect(fx.as(CHILD_B).recordLog({ choreId: WASHING, logDate: '2026-12-07' })).resolves.toMatchObject({ amount_yen: 50 })
  })

  it('親の代理記録は、やった人の当番かどうかで金額が決まる', async () => {
    await expect(
      fx.as(PARENT).recordLog({ choreId: WASHING, memberId: CHILD_A, logDate: '2026-12-07' }),
    ).resolves.toMatchObject({ amount_yen: 20 })
  })

  it('子は他のメンバーの分を記録できない', async () => {
    await expectCode(fx.as(CHILD_A).recordLog({ choreId: WASHING, memberId: CHILD_B }), 'forbidden')
  })

  it('承認制OFFの世帯では子の記録も承認済みになる', async () => {
    await fx.as(PARENT).setRequireApproval(false)

    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    expect(log.status).toBe('approved')
  })

  it('子は承認制を変更できない', async () => {
    await expectCode(fx.as(CHILD_A).setRequireApproval(false), 'forbidden')
  })

  it('無効化された家事は記録できない', async () => {
    await fx.as(PARENT).updateChore(WASHING, { is_active: false })

    await expectCode(fx.as(CHILD_A).recordLog({ choreId: WASHING }), 'inactive')
  })
})

describe('記録日の範囲', () => {
  it('7日前までは記録できる', async () => {
    await expect(fx.as(CHILD_A).recordLog({ choreId: WASHING, logDate: '2026-12-06' })).resolves.toMatchObject({
      log_date: '2026-12-06',
    })
  })

  it('8日前と未来日は拒否される', async () => {
    await expectCode(fx.as(CHILD_A).recordLog({ choreId: WASHING, logDate: '2026-12-05' }), 'out_of_range')
    await expectCode(fx.as(CHILD_A).recordLog({ choreId: WASHING, logDate: '2026-12-14' }), 'out_of_range')
  })

  it('JSTの日付境界：UTC では前日でも JST 0:30 なら翌日が今日になる', async () => {
    fx.clock.current = new Date('2026-12-13T15:30:00Z') // JST 12/14 00:30

    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    expect(log.log_date).toBe('2026-12-14')
  })
})

describe('重複', () => {
  it('同じ日の同じ家事は、別メンバーでも DuplicateLogError で既存 log が返る', async () => {
    const first = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    const error = await fx.as(CHILD_B).recordLog({ choreId: WASHING }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(DuplicateLogError)
    expect((error as DuplicateLogError).existing).toEqual(first)
  })

  it('却下後は同じ家事・同じ日を再記録できる', async () => {
    const first = await fx.as(CHILD_A).recordLog({ choreId: WASHING })
    await fx.as(PARENT).rejectLog(first.id, 'まだ汚れてた')

    await expect(fx.as(CHILD_B).recordLog({ choreId: WASHING })).resolves.toMatchObject({ member_id: CHILD_B })
  })

  it('別の日なら同じ家事を記録できる', async () => {
    await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    await expect(fx.as(CHILD_A).recordLog({ choreId: WASHING, logDate: '2026-12-12' })).resolves.toBeDefined()
  })
})

describe('承認・却下・取り消し', () => {
  it('親が承認すると approved になり reviewed_by が入る', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    await fx.as(PARENT).approveLog(log.id)

    const [stored] = (await fx.as(PARENT).getSnapshot()).logs
    expect(stored).toMatchObject({ status: 'approved', reviewed_by: PARENT })
  })

  it('却下は理由を保存する', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    await fx.as(PARENT).rejectLog(log.id, 'やってない')

    const [stored] = (await fx.as(PARENT).getSnapshot()).logs
    expect(stored).toMatchObject({ status: 'rejected', reject_reason: 'やってない' })
  })

  it('まとめて承認：1件でも拒否されたら何も承認されない', async () => {
    const pending = await fx.as(CHILD_A).recordLog({ choreId: WASHING })
    const alreadyApproved = await fx.as(PARENT).recordLog({ choreId: DISHES })

    await expectCode(fx.as(PARENT).approveLogs([pending.id, alreadyApproved.id]), 'invalid_status')

    const stored = (await fx.as(PARENT).getSnapshot()).logs.find((log) => log.id === pending.id)
    expect(stored?.status).toBe('pending')
  })

  it('まとめて承認：全件承認される', async () => {
    const first = await fx.as(CHILD_A).recordLog({ choreId: WASHING })
    const second = await fx.as(CHILD_A).recordLog({ choreId: DISHES })

    await fx.as(PARENT).approveLogs([first.id, second.id])

    const statuses = (await fx.as(PARENT).getSnapshot()).logs.map((log) => log.status)
    expect(statuses).toEqual(['approved', 'approved'])
  })

  it('子は自分の確認待ちを取り消せる（削除される）', async () => {
    const child = fx.as(CHILD_A)
    const log = await child.recordLog({ choreId: WASHING })

    await child.cancelLog(log.id)

    expect((await child.getSnapshot()).logs).toHaveLength(0)
  })

  it('子は承認済みの記録を取り消せない', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })
    await fx.as(PARENT).approveLog(log.id)

    await expectCode(fx.as(CHILD_A).cancelLog(log.id), 'forbidden')
  })

  it('子は他人の確認待ちを取り消せない', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    await expectCode(fx.as(CHILD_B).cancelLog(log.id), 'forbidden')
  })

  it('親は承認済みを取り消すと rejected で残り、理由が入る', async () => {
    const log = await fx.as(PARENT).recordLog({ choreId: WASHING })

    await fx.as(PARENT).cancelLog(log.id, '間違い')

    const [stored] = (await fx.as(PARENT).getSnapshot()).logs
    expect(stored).toMatchObject({ status: 'rejected', reject_reason: '間違い' })
  })
})

describe('支払い済みロック', () => {
  async function paidChildA() {
    await fx.as(PARENT).recordLog({ choreId: WASHING, memberId: CHILD_A })
    await fx.as(PARENT).markPaid(CHILD_A, '2026-12-01')
  }

  it('支払い済みのメンバー月には記録を追加できない', async () => {
    await paidChildA()

    await expectCode(fx.as(CHILD_A).recordLog({ choreId: DISHES }), 'paid_locked')
    await expectCode(fx.as(PARENT).recordLog({ choreId: DISHES, memberId: CHILD_A }), 'paid_locked')
  })

  it('支払い済みメンバーの記録は取り消せない', async () => {
    await paidChildA()
    const log = (await fx.as(PARENT).getSnapshot()).logs[0]

    await expectCode(fx.as(PARENT).cancelLog(log.id), 'paid_locked')
  })

  it('同じ月の未払いメンバーは変更できる', async () => {
    await paidChildA()

    await expect(fx.as(CHILD_B).recordLog({ choreId: DISHES })).resolves.toBeDefined()
  })

  it('別の月は支払い済みでも記録できる', async () => {
    await paidChildA()

    fx.clock.current = new Date('2027-01-05T03:00:00Z')
    await expect(fx.as(CHILD_A).recordLog({ choreId: WASHING })).resolves.toMatchObject({ log_date: '2027-01-05' })
  })

  it('支払いを取り消すと再び変更できる', async () => {
    await paidChildA()

    await fx.as(PARENT).cancelPayout(CHILD_A, '2026-12-01')

    await expect(fx.as(CHILD_A).recordLog({ choreId: DISHES })).resolves.toBeDefined()
  })

  it('支払い済みメンバーの確認待ち（storage 改変で再現）は承認も却下もできない', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })
    tamper(fx.storage, (state) => {
      state.payouts.push({
        id: 'p', household_id: 'household-1', member_id: CHILD_A, month: '2026-12-01',
        amount_yen: 0, paid_at: '2026-12-13T00:00:00Z', paid_by: PARENT,
      })
    })

    await expectCode(fx.as(PARENT).approveLog(log.id), 'paid_locked')
    await expectCode(fx.as(PARENT).rejectLog(log.id), 'paid_locked')
    await expectCode(fx.as(CHILD_A).cancelLog(log.id), 'paid_locked')
  })
})

describe('支払い', () => {
  it('子は支払い済みにできない', async () => {
    await expectCode(fx.as(CHILD_A).markPaid(CHILD_A, '2026-12-01'), 'forbidden')
  })

  it('承認済み合計がスナップショットされ、paid_by が入る', async () => {
    await fx.as(PARENT).recordLog({ choreId: WASHING, memberId: CHILD_A })
    await fx.as(PARENT).recordLog({ choreId: DISHES, memberId: CHILD_A })

    const payout = await fx.as(PARENT).markPaid(CHILD_A, '2026-12-13')

    expect(payout).toMatchObject({ amount_yen: 100, month: '2026-12-01', paid_by: PARENT, member_id: CHILD_A })
  })

  it('確認待ちが残る月は、解決方法を選ばないと支払い済みにできない', async () => {
    await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    await expectCode(fx.as(PARENT).markPaid(CHILD_A, '2026-12-01'), 'pending_logs_remain')
    expect((await fx.as(PARENT).getSnapshot()).payouts).toHaveLength(0)
  })

  it('「まとめて承認して支払い」は確認待ちを承認して金額に含める', async () => {
    await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    const payout = await fx.as(PARENT).markPaid(CHILD_A, '2026-12-01', 'approve_pending')

    expect(payout.amount_yen).toBe(50)
    expect((await fx.as(PARENT).getSnapshot()).logs[0].status).toBe('approved')
  })

  it('「却下して支払い」は確認待ちを却下して金額に含めない', async () => {
    await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    const payout = await fx.as(PARENT).markPaid(CHILD_A, '2026-12-01', 'reject_pending')

    expect(payout.amount_yen).toBe(0)
    expect((await fx.as(PARENT).getSnapshot()).logs[0].status).toBe('rejected')
  })

  it('二重に支払い済みにできない／未払いの月は取り消せない', async () => {
    await fx.as(PARENT).markPaid(CHILD_A, '2026-12-01')

    await expectCode(fx.as(PARENT).markPaid(CHILD_A, '2026-12-01'), 'already_paid')
    await expectCode(fx.as(PARENT).cancelPayout(CHILD_B, '2026-12-01'), 'not_paid')
  })

  it('子は支払いを取り消せない', async () => {
    await fx.as(PARENT).markPaid(CHILD_A, '2026-12-01')

    await expectCode(fx.as(CHILD_A).cancelPayout(CHILD_A, '2026-12-01'), 'forbidden')
  })
})

describe('家事とメンバーの編集', () => {
  it('子は自分の色・絵文字は変えられるが、名前は変えられない', async () => {
    await expect(fx.as(CHILD_A).updateMember(CHILD_A, { color: '#000000' })).resolves.toMatchObject({ color: '#000000' })
    await expect(fx.as(CHILD_A).updateMember(CHILD_A, { name: '新しい名前' })).rejects.toBeInstanceOf(MemberRuleError)
  })

  it('子は他のメンバーを編集できない', async () => {
    await expect(fx.as(CHILD_A).updateMember(CHILD_B, { color: '#000000' })).rejects.toBeInstanceOf(MemberRuleError)
  })

  it('最後の親を子にする・無効化する更新は拒否される', async () => {
    await expect(fx.as(PARENT).updateMember(PARENT, { role: 'child' })).rejects.toMatchObject({ code: 'last_parent' })
    await expect(fx.as(PARENT).updateMember(PARENT, { is_active: false })).rejects.toMatchObject({ code: 'last_parent' })
  })

  it('子は家事を追加できない', async () => {
    await expect(fx.as(CHILD_A).createChore({ name: 'x', icon: 'x' })).rejects.toBeInstanceOf(MemberRuleError)
  })

  it('子は家事を編集できない', async () => {
    await expect(fx.as(CHILD_A).updateChore(WASHING, { name: 'x' })).rejects.toMatchObject({ code: 'not_parent' })
  })

  it('親が金額を変えても、過去の記録の金額は変わらない', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    await fx.as(PARENT).setAmountSettings({ other_amount_yen: 80 })

    const stored = (await fx.as(PARENT).getSnapshot()).logs.find((item) => item.id === log.id)
    expect(stored?.amount_yen).toBe(50)
    await expect(fx.as(CHILD_B).recordLog({ choreId: WASHING, logDate: '2026-12-12' })).resolves.toMatchObject({ amount_yen: 80 })
  })

  it('子は金額設定を変えられない', async () => {
    await expect(fx.as(CHILD_A).setAmountSettings({ other_amount_yen: 80 })).rejects.toMatchObject({ code: 'not_parent' })
  })

  it('新しい家事の sort_order は末尾になる', async () => {
    const chore = await fx.as(PARENT).createChore({ name: '洗車', icon: '🚗' })

    expect(chore).toMatchObject({ sort_order: 3 })
  })
})

describe('廃止した「自分の家事」の読み込み', () => {
  const legacyChore = (id: string, ownerMemberId: string | null) => ({
    id, household_id: 'household-1', name: id, icon: '✨', owner_member_id: ownerMemberId, amount_yen: 20, sort_order: 9, is_active: true,
  })

  async function loadWithLegacyState(extra: { chores: unknown[]; logs: unknown[] }) {
    const seedSnapshot = await fx.as(PARENT).getSnapshot()
    const state = JSON.parse(fx.storage.getItem(LOCAL_STORAGE_KEY) ?? '{}')
    state.chores = [...state.chores.map((chore: object) => ({ ...chore, owner_member_id: null })), ...extra.chores]
    state.logs = extra.logs
    fx.storage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state))
    expect(seedSnapshot.chores).toHaveLength(3)
    return fx.as(PARENT).getSnapshot()
  }

  it('記録のない個人の家事は読み込み時に消える', async () => {
    const snapshot = await loadWithLegacyState({ chores: [legacyChore('chore-personal-2', CHILD_A)], logs: [] })

    expect(snapshot.chores.map((chore) => chore.id)).toEqual([WASHING, DISHES, CLEANING])
  })

  it('記録のある個人の家事は無効にして残す（履歴の名前・金額を引けるように）', async () => {
    const log = { id: 'l1', household_id: 'household-1', member_id: CHILD_A, chore_id: 'chore-personal-2', log_date: '2026-12-10', amount_yen: 20, status: 'approved', reviewed_by: PARENT, reviewed_at: '2026-12-10T00:00:00Z', reject_reason: null, note: null, created_at: '2026-12-10T00:00:00Z' }
    const snapshot = await loadWithLegacyState({ chores: [legacyChore('chore-personal-2', CHILD_A)], logs: [log] })

    expect(snapshot.chores.find((chore) => chore.id === 'chore-personal-2')).toMatchObject({ is_active: false })
  })

  it('金額設定が無い古いデータは標準額で読み、家事ごとの金額は読み捨てる', async () => {
    await fx.as(PARENT).getSnapshot()
    const state = JSON.parse(fx.storage.getItem(LOCAL_STORAGE_KEY) ?? '{}')
    delete state.household.own_duty_amount_yen
    delete state.household.other_amount_yen
    state.chores = state.chores.map((chore: object) => ({ ...chore, amount_yen: 999 }))
    fx.storage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state))

    const snapshot = await fx.as(PARENT).getSnapshot()

    expect(snapshot.household).toMatchObject({ own_duty_amount_yen: 20, other_amount_yen: 50 })
    expect(snapshot.chores.every((chore) => !('amount_yen' in chore))).toBe(true)
  })

  it('読み込み後の家事は owner_member_id を持たない', async () => {
    const snapshot = await loadWithLegacyState({ chores: [], logs: [] })

    expect(snapshot.chores.every((chore) => !('owner_member_id' in chore))).toBe(true)
  })
})

describe('メンバー追加', () => {
  const NEW_MEMBER = { name: 'メンバー4', color: '#112233', emoji: '🐰', role: 'child' as const }

  it('親は追加でき、sort_order は末尾・user_id は null になる', async () => {
    const member = await fx.as(PARENT).addMember(NEW_MEMBER)

    expect(member).toMatchObject({ name: 'メンバー4', role: 'child', user_id: null, sort_order: 3, is_active: true })
    expect((await fx.as(PARENT).getSnapshot()).members).toHaveLength(4)
  })

  it('追加したメンバーで操作できる', async () => {
    const member = await fx.as(PARENT).addMember(NEW_MEMBER)

    await expect(fx.as(member.id).recordLog({ choreId: WASHING })).resolves.toMatchObject({ member_id: member.id })
  })

  it('子は追加できない', async () => {
    await expect(fx.as(CHILD_A).addMember(NEW_MEMBER)).rejects.toBeInstanceOf(MemberRuleError)
  })

  it('不正な入力は拒否され、保存されない', async () => {
    await expect(fx.as(PARENT).addMember({ ...NEW_MEMBER, name: '' })).rejects.toMatchObject({ code: 'invalid_member' })
    expect((await fx.as(PARENT).getSnapshot()).members).toHaveLength(3)
  })
})

describe('subscribe', () => {
  it('変更のたびに通知され、解除すると届かない', async () => {
    const listener = vi.fn()
    const unsubscribe = fx.as(PARENT).subscribe(listener)

    await fx.as(PARENT).recordLog({ choreId: WASHING })
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    await fx.as(PARENT).recordLog({ choreId: DISHES })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('操作メンバーを切り替えた別インスタンスの変更も通知される', async () => {
    const listener = vi.fn()
    fx.as(PARENT).subscribe(listener)

    await fx.as(CHILD_A).recordLog({ choreId: CLEANING })

    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('失敗した操作は通知も保存もしない', async () => {
    const listener = vi.fn()
    fx.as(PARENT).subscribe(listener)
    await fx.as(PARENT).getSnapshot() // 初回の seed 保存を済ませてから比較する
    const before = fx.storage.getItem(LOCAL_STORAGE_KEY)

    await expect(fx.as(CHILD_A).recordLog({ choreId: WASHING, memberId: CHILD_B })).rejects.toBeInstanceOf(RepositoryError)

    expect(listener).not.toHaveBeenCalled()
    expect(fx.storage.getItem(LOCAL_STORAGE_KEY)).toBe(before)
  })
})

describe('当番表', () => {
  const dutyOf = async (choreId: string, weekday: number) =>
    (await fx.as(PARENT).getSnapshot()).duties.find((duty) => duty.chore_id === choreId && duty.weekday === weekday)

  it('初期データに当番の例が入っている', async () => {
    expect((await fx.as(PARENT).getSnapshot()).duties.length).toBeGreaterThan(0)
  })

  it('親は当番を設定でき、同じ家事・曜日なら上書きされる', async () => {
    await fx.as(PARENT).setDuty(WASHING, 3, CHILD_A)
    await fx.as(PARENT).setDuty(WASHING, 3, CHILD_B)

    const matches = (await fx.as(PARENT).getSnapshot()).duties.filter((duty) => duty.chore_id === WASHING && duty.weekday === 3)
    expect(matches.map((duty) => duty.member_id)).toEqual([CHILD_B])
  })

  it('null を渡すと当番が外れる', async () => {
    await fx.as(PARENT).setDuty(WASHING, 1, null)

    expect(await dutyOf(WASHING, 1)).toBeUndefined()
  })

  it('子は当番を変えられない', async () => {
    await expectCode(fx.as(CHILD_A).setDuty(WASHING, 3, CHILD_A), 'forbidden')
  })

  it('不正な曜日は invalid_input で保存されない', async () => {
    await expectCode(fx.as(PARENT).setDuty(WASHING, 9, CHILD_A), 'invalid_input')
  })

  it('当番表の追加前に保存されたデータ（duties なし）は空の当番表として読める', async () => {
    await fx.as(PARENT).getSnapshot()
    tamper(fx.storage, (state) => {
      delete state.duties
    })

    expect((await fx.as(PARENT).getSnapshot()).duties).toEqual([])
  })

  it('当番の変更は購読者に通知される', async () => {
    const listener = vi.fn()
    fx.as(PARENT).subscribe(listener)

    await fx.as(PARENT).setDuty(WASHING, 3, CHILD_A)

    expect(listener).toHaveBeenCalledTimes(1)
  })
})
