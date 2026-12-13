import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemberRuleError } from '../domain/memberRules'
import { RequestTransitionError } from '../domain/requests'
import { LOCAL_STORAGE_KEY, LocalRepository } from './LocalRepository'
import type { KeyValueStorage } from './LocalRepository'
import { SEED_CHILD_IDS, SEED_PARENT_ID } from './seed'
import { DuplicateLogError, RepositoryError } from './types'

const PARENT = SEED_PARENT_ID
const [CHILD_A, CHILD_B] = SEED_CHILD_IDS
const WASHING = 'chore-family-1'
const DISHES = 'chore-family-2'
const CLEANING = 'chore-family-3'
const PERSONAL_A = 'chore-personal-2'
const PERSONAL_B = 'chore-personal-3'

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
  it('初回起動で3人（親1・子2）、家族家事3つ、個人の家事3つが入る', async () => {
    const snapshot = await fx.as(PARENT).getSnapshot()

    expect(snapshot.members.map((member) => member.role)).toEqual(['parent', 'child', 'child'])
    expect(snapshot.chores.filter((chore) => chore.owner_member_id === null).map((chore) => chore.amount_yen)).toEqual([50, 50, 50])
    expect(snapshot.chores.filter((chore) => chore.owner_member_id !== null).map((chore) => chore.amount_yen)).toEqual([20, 20, 20])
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

  it('子は他のメンバーの分を記録できない', async () => {
    await expectCode(fx.as(CHILD_A).recordLog({ choreId: WASHING, memberId: CHILD_B }), 'forbidden')
  })

  it('個人の家事は持ち主しか記録できない', async () => {
    await expectCode(fx.as(CHILD_A).recordLog({ choreId: PERSONAL_B }), 'forbidden')
    await expect(fx.as(CHILD_A).recordLog({ choreId: PERSONAL_A })).resolves.toMatchObject({ amount_yen: 20 })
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
    await fx.as(PARENT).recordLog({ choreId: PERSONAL_A, memberId: CHILD_A })

    const payout = await fx.as(PARENT).markPaid(CHILD_A, '2026-12-13')

    expect(payout).toMatchObject({ amount_yen: 70, month: '2026-12-01', paid_by: PARENT, member_id: CHILD_A })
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

describe('依頼', () => {
  const REQUEST = { title: 'お風呂掃除', rewardYen: 100 }

  it('子は依頼を作れない', async () => {
    await expectCode(fx.as(CHILD_A).createRequest(REQUEST), 'not_parent')
  })

  it('不正な報酬・担当は拒否される', async () => {
    await expectCode(fx.as(PARENT).createRequest({ ...REQUEST, rewardYen: -1 }), 'invalid_input')
    await expectCode(fx.as(PARENT).createRequest({ ...REQUEST, title: '  ' }), 'invalid_input')
    await expectCode(fx.as(PARENT).createRequest({ ...REQUEST, assigneeId: PARENT }), 'invalid_input')
  })

  it('報告→承認で request が done、log が approved になり金額が入る', async () => {
    const request = await fx.as(PARENT).createRequest(REQUEST)
    const log = await fx.as(CHILD_A).reportRequest(request.id)

    expect(log).toMatchObject({ status: 'pending', amount_yen: 100, request_id: request.id, chore_id: null })

    await fx.as(PARENT).approveLog(log.id)

    const snapshot = await fx.as(PARENT).getSnapshot()
    expect(snapshot.requests[0]).toMatchObject({ status: 'done', claimed_by: CHILD_A })
    expect(snapshot.logs[0]).toMatchObject({ status: 'approved', amount_yen: 100 })
  })

  it('差し戻しで request が open に戻り、log は rejected になる', async () => {
    const request = await fx.as(PARENT).createRequest(REQUEST)
    const log = await fx.as(CHILD_A).reportRequest(request.id)

    await fx.as(PARENT).rejectLog(log.id, 'まだ')

    const snapshot = await fx.as(PARENT).getSnapshot()
    expect(snapshot.requests[0]).toMatchObject({ status: 'open', claimed_by: null })
    expect(snapshot.logs[0].status).toBe('rejected')
  })

  it('差し戻し後は別の子が再度報告できる', async () => {
    const request = await fx.as(PARENT).createRequest(REQUEST)
    const log = await fx.as(CHILD_A).reportRequest(request.id)
    await fx.as(PARENT).rejectLog(log.id)

    await expect(fx.as(CHILD_B).reportRequest(request.id)).resolves.toMatchObject({ member_id: CHILD_B })
  })

  it('報告の取り消しで log が削除され、request が open に戻る', async () => {
    const request = await fx.as(PARENT).createRequest(REQUEST)
    await fx.as(CHILD_A).reportRequest(request.id)

    await fx.as(CHILD_A).cancelReport(request.id)

    const snapshot = await fx.as(PARENT).getSnapshot()
    expect(snapshot.logs).toHaveLength(0)
    expect(snapshot.requests[0]).toMatchObject({ status: 'open', claimed_by: null })
  })

  it('子が cancelLog で依頼の報告を取り消しても request が open に戻る', async () => {
    const request = await fx.as(PARENT).createRequest(REQUEST)
    const log = await fx.as(CHILD_A).reportRequest(request.id)

    await fx.as(CHILD_A).cancelLog(log.id)

    const snapshot = await fx.as(PARENT).getSnapshot()
    expect(snapshot.logs).toHaveLength(0)
    expect(snapshot.requests[0].status).toBe('open')
  })

  it('承認済みの依頼記録を親が取り消すと request は cancelled になる', async () => {
    const request = await fx.as(PARENT).createRequest(REQUEST)
    const log = await fx.as(CHILD_A).reportRequest(request.id)
    await fx.as(PARENT).approveLog(log.id)

    await fx.as(PARENT).cancelLog(log.id, '違った')

    const snapshot = await fx.as(PARENT).getSnapshot()
    expect(snapshot.requests[0].status).toBe('cancelled')
    expect(snapshot.logs[0]).toMatchObject({ status: 'rejected', reject_reason: '違った' })
  })

  it('指名外の子は報告できない', async () => {
    const request = await fx.as(PARENT).createRequest({ ...REQUEST, assigneeId: CHILD_A })

    await expect(fx.as(CHILD_B).reportRequest(request.id)).rejects.toBeInstanceOf(RequestTransitionError)
    await expect(fx.as(CHILD_A).reportRequest(request.id)).resolves.toBeDefined()
  })

  it('親は報告できない', async () => {
    const request = await fx.as(PARENT).createRequest(REQUEST)

    await expect(fx.as(PARENT).reportRequest(request.id)).rejects.toBeInstanceOf(RequestTransitionError)
  })

  it('open の依頼は取り下げられ、取り下げ後は報告できない', async () => {
    const request = await fx.as(PARENT).createRequest(REQUEST)

    await fx.as(PARENT).withdrawRequest(request.id)

    expect((await fx.as(PARENT).getSnapshot()).requests[0].status).toBe('cancelled')
    await expect(fx.as(CHILD_A).reportRequest(request.id)).rejects.toBeInstanceOf(RequestTransitionError)
  })

  it('複製は内容を引き継いだ新しい open の依頼になり、期限は引き継がない', async () => {
    const original = await fx.as(PARENT).createRequest({ ...REQUEST, assigneeId: CHILD_A, dueDate: '2026-12-20', note: 'メモ' })

    const copy = await fx.as(PARENT).duplicateRequest(original.id, { rewardYen: 120 })

    expect(copy).toMatchObject({
      status: 'open', title: 'お風呂掃除', note: 'メモ', assignee_id: CHILD_A, reward_yen: 120, due_date: null,
    })
    expect(copy.id).not.toBe(original.id)
  })

  describe('支払い済みロック（依頼経由）', () => {
    it('支払い済みのメンバーは報告できない', async () => {
      const request = await fx.as(PARENT).createRequest(REQUEST)
      await fx.as(PARENT).markPaid(CHILD_A, '2026-12-01')

      await expectCode(fx.as(CHILD_A).reportRequest(request.id), 'paid_locked')
      await expect(fx.as(CHILD_B).reportRequest(request.id)).resolves.toBeDefined()
    })

    it('支払い済みの月の承認済み依頼記録は取り消せず、request も変わらない', async () => {
      const request = await fx.as(PARENT).createRequest(REQUEST)
      const log = await fx.as(CHILD_A).reportRequest(request.id)
      await fx.as(PARENT).approveLog(log.id)
      await fx.as(PARENT).markPaid(CHILD_A, '2026-12-01')

      await expectCode(fx.as(PARENT).cancelLog(log.id), 'paid_locked')

      expect((await fx.as(PARENT).getSnapshot()).requests[0].status).toBe('done')
    })

    it('支払い済みの月の報告は承認・却下・取り消しできない（storage 改変で再現）', async () => {
      const request = await fx.as(PARENT).createRequest(REQUEST)
      const log = await fx.as(CHILD_A).reportRequest(request.id)
      tamper(fx.storage, (state) => {
        state.payouts.push({
          id: 'p', household_id: 'household-1', member_id: CHILD_A, month: '2026-12-01',
          amount_yen: 0, paid_at: '2026-12-13T00:00:00Z', paid_by: PARENT,
        })
      })

      await expectCode(fx.as(PARENT).approveLog(log.id), 'paid_locked')
      await expectCode(fx.as(PARENT).rejectLog(log.id), 'paid_locked')
      await expectCode(fx.as(CHILD_A).cancelReport(request.id), 'paid_locked')
      await expectCode(fx.as(CHILD_A).cancelLog(log.id), 'paid_locked')

      const snapshot = await fx.as(PARENT).getSnapshot()
      expect(snapshot.requests[0].status).toBe('reported')
      expect(snapshot.logs).toHaveLength(1)
    })

    it('確認待ちの依頼報告を「承認して支払い」すると request も done になる', async () => {
      const request = await fx.as(PARENT).createRequest(REQUEST)
      await fx.as(CHILD_A).reportRequest(request.id)

      const payout = await fx.as(PARENT).markPaid(CHILD_A, '2026-12-01', 'approve_pending')

      expect(payout.amount_yen).toBe(100)
      expect((await fx.as(PARENT).getSnapshot()).requests[0].status).toBe('done')
    })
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

  it('子が追加する家事は金額20円に固定される', async () => {
    const chore = await fx.as(CHILD_A).createChore({ name: '部屋の片付け', icon: '🛏️', owner_member_id: CHILD_A, amount_yen: 9999 })

    expect(chore.amount_yen).toBe(20)
  })

  it('子は家族の家事を追加できない', async () => {
    await expect(
      fx.as(CHILD_A).createChore({ name: 'x', icon: 'x', owner_member_id: null }),
    ).rejects.toBeInstanceOf(MemberRuleError)
  })

  it('子は自分の家事の金額を変えられない', async () => {
    await expect(fx.as(CHILD_A).updateChore(PERSONAL_A, { amount_yen: 500 })).rejects.toMatchObject({ code: 'forbidden_column' })
  })

  it('親が金額を変えても、過去の記録の金額は変わらない', async () => {
    const log = await fx.as(CHILD_A).recordLog({ choreId: WASHING })

    await fx.as(PARENT).updateChore(WASHING, { amount_yen: 80 })

    const stored = (await fx.as(PARENT).getSnapshot()).logs.find((item) => item.id === log.id)
    expect(stored?.amount_yen).toBe(50)
    await expect(fx.as(CHILD_B).recordLog({ choreId: WASHING, logDate: '2026-12-12' })).resolves.toMatchObject({ amount_yen: 80 })
  })

  it('新しい家事の sort_order は末尾になる', async () => {
    const chore = await fx.as(PARENT).createChore({ name: '洗車', icon: '🚗', owner_member_id: null })

    expect(chore).toMatchObject({ sort_order: 6, amount_yen: 50 })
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

    await expect(fx.as(CHILD_A).recordLog({ choreId: PERSONAL_B })).rejects.toBeInstanceOf(RepositoryError)

    expect(listener).not.toHaveBeenCalled()
    expect(fx.storage.getItem(LOCAL_STORAGE_KEY)).toBe(before)
  })
})
