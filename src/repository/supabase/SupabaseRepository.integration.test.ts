// ローカル Supabase（seed 済み）に対する結合テスト。`npm run test:integration` で実行する。
// 接続先は vitest.integration.config.ts が解決する（ローカル限定）。リモートには接続しない。
import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { monthOf, toJstDateString } from '../../lib/jst'
import { DuplicateLogError, RepositoryError } from '../types'
import type { RepositoryErrorCode } from '../types'
import { SupabaseRepository } from './SupabaseRepository'

// SupabaseRepository.subscribe が document の visibilitychange を購読するので、node 環境用の最小スタブ
vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener: () => {}, removeEventListener: () => {} })

const SEED_PASSWORD = 'local-pass-1234'
const TARO_ID = '00000000-0000-0000-0000-0000000000c2'
const HANAKO_ID = '00000000-0000-0000-0000-0000000000c3'
const HOUSEHOLD_ID = '00000000-0000-0000-0000-0000000000b1'
const [WASH_ID, DISHES_ID, CLEAN_ID] = [1, 2, 3].map((n) => `00000000-0000-0000-0000-0000000000d${n}`)

const REALTIME_TIMEOUT_MS = 15_000
const REALTIME_RETRY_INTERVAL_MS = 700
const NO_EVENT_WAIT_MS = 2_000
const DAY_MS = 24 * 60 * 60 * 1000

const url = import.meta.env.SUPABASE_URL as string
const anonKey = import.meta.env.SUPABASE_ANON_KEY as string

interface Session {
  client: SupabaseClient
  repo: SupabaseRepository
}

const SIGN_IN_TIMEOUT_MS = 60_000
// 負荷時や reset 直後に auth が応答しないまま止まっても、1回の試行は必ず終わらせてリトライに回す
const REQUEST_TIMEOUT_MS = 8_000
const SIGN_IN_RETRY_INTERVAL_MS = 500

// supabase db reset 直後は auth コンテナが再起動中で、API が応答しても一時的にサインインできないことがある。
// 固定 sleep ではなく、成功するまで短い間隔でリトライし、時間切れなら最後のエラーを添えて失敗させる
// このテストが張るすべての HTTP リクエストにタイムアウトを付ける（無いと応答待ちで永久にハングしうる）
function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  return fetch(input, { ...init, signal })
}

async function signIn(name: string): Promise<Session> {
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchWithTimeout },
  })
  const deadline = Date.now() + SIGN_IN_TIMEOUT_MS
  let lastMessage = ''
  while (Date.now() < deadline) {
    try {
      const { error } = await client.auth.signInWithPassword({ email: `${name}@kaji.invalid`, password: SEED_PASSWORD })
      if (!error) {
        // 発行直後のトークンを REST が「JWT issued at future」で拒否することがある（reset 直後・高負荷時の時計ずれ）。
        // 読めるようになるまでを「サインイン完了」とする
        const probe = await client.from('households').select('id').limit(1)
        if (!probe.error && probe.data.length > 0) return { client, repo: new SupabaseRepository(client) }
        lastMessage = probe.error?.message ?? 'households が空です（seed 未投入）'
      } else {
        lastMessage = error.message
      }
    } catch (cause) {
      lastMessage = cause instanceof Error ? cause.message : String(cause)
    }
    await new Promise((resolve) => setTimeout(resolve, SIGN_IN_RETRY_INTERVAL_MS))
  }
  throw new Error(
    `[結合テストの準備に失敗] ${name} で ${SIGN_IN_TIMEOUT_MS}ms 以内にサインインできませんでした。` +
      `auth が起動していない可能性があります。supabase db reset 後は数十秒待って再実行してください（seed 未投入の場合も同様）。最後のエラー: ${lastMessage}`,
  )
}

const todayJst = () => toJstDateString(new Date())
const daysFromToday = (offset: number) => toJstDateString(new Date(Date.now() + offset * DAY_MS))

/** 期待したコードの RepositoryError で reject されることを確かめる */
async function expectRepositoryError(promise: Promise<unknown>, code: RepositoryErrorCode) {
  const error = await promise.then(
    () => null,
    (cause: unknown) => cause,
  )
  expect(error, `${code} で失敗するはずが成功した`).not.toBeNull()
  expect(error).toBeInstanceOf(RepositoryError)
  expect((error as RepositoryError).code).toBe(code)
}

describe('SupabaseRepository × local Supabase', () => {
  let mama: Session
  let taro: Session
  let baselineLogIds: Set<string>
  let baselinePayoutIds: Set<string>
  let baselineHousehold: { require_approval: boolean; own_duty_amount_yen: number; other_amount_yen: number }

  beforeAll(async () => {
    ;[mama, taro] = await Promise.all([signIn('mama'), signIn('taro')])
    const [logs, payouts, household] = await Promise.all([
      mama.client.from('logs').select('id'),
      mama.client.from('payouts').select('id'),
      mama.client.from('households').select('require_approval, own_duty_amount_yen, other_amount_yen').single(),
    ])
    baselineLogIds = new Set((logs.data ?? []).map((row) => row.id as string))
    baselinePayoutIds = new Set((payouts.data ?? []).map((row) => row.id as string))
    if (household.error || !household.data) throw new Error(`households を読めません: ${household.error?.message}`)
    baselineHousehold = household.data as typeof baselineHousehold
  })

  // テストが作った payouts → logs の順で消す（支払い済みの月の logs は trigger が削除を拒否するため）。seed の行は触らない
  afterEach(async () => {
    const { data: payouts } = await mama.client.from('payouts').select('id')
    const createdPayoutIds = (payouts ?? []).map((row) => row.id as string).filter((id) => !baselinePayoutIds.has(id))
    if (createdPayoutIds.length > 0) {
      const { error } = await mama.client.from('payouts').delete().in('id', createdPayoutIds)
      if (error) throw new Error(`payouts の後始末に失敗: ${error.message}`)
    }
    const { data: logs } = await mama.client.from('logs').select('id')
    const createdLogIds = (logs ?? []).map((row) => row.id as string).filter((id) => !baselineLogIds.has(id))
    if (createdLogIds.length > 0) {
      const { error } = await mama.client.from('logs').delete().in('id', createdLogIds)
      if (error) throw new Error(`logs の後始末に失敗: ${error.message}`)
    }
    const { error } = await mama.client.from('households').update(baselineHousehold).eq('id', HOUSEHOLD_ID)
    if (error) throw new Error(`households の復元に失敗: ${error.message}`)
  })

  afterAll(async () => {
    await Promise.all([mama.client.removeAllChannels(), taro.client.removeAllChannels()])
  })

  describe('record → approve → pay', () => {
    it('child record is pending, parent approves, markPaid locks the month, cancelPayout unlocks it', async () => {
      const recorded = await taro.repo.recordLog({ choreId: WASH_ID })
      expect(recorded).toMatchObject({ member_id: TARO_ID, status: 'pending', log_date: todayJst() })

      await mama.repo.approveLog(recorded.id)
      const approved = (await mama.repo.getSnapshot()).logs.find((log) => log.id === recorded.id)
      expect(approved?.status).toBe('approved')

      const payout = await mama.repo.markPaid(TARO_ID, monthOf(todayJst()))
      expect(payout).toMatchObject({ member_id: TARO_ID, month: monthOf(todayJst()), amount_yen: recorded.amount_yen })

      await expectRepositoryError(taro.repo.recordLog({ choreId: DISHES_ID }), 'paid_locked')

      await mama.repo.cancelPayout(TARO_ID, monthOf(todayJst()))
      const afterCancel = await taro.repo.recordLog({ choreId: DISHES_ID })
      expect(afterCancel.status).toBe('pending')
    })

    it('a household without require_approval records as approved straight away', async () => {
      await mama.repo.setRequireApproval(false)
      const recorded = await taro.repo.recordLog({ choreId: WASH_ID })
      expect(recorded.status).toBe('approved')
    })
  })

  describe('duplicates', () => {
    it('second record of the same chore on the same day throws DuplicateLogError carrying the existing log', async () => {
      const first = await taro.repo.recordLog({ choreId: WASH_ID })
      const error = await taro.repo.recordLog({ choreId: WASH_ID }).catch((cause: unknown) => cause)
      expect(error).toBeInstanceOf(DuplicateLogError)
      expect((error as DuplicateLogError).existing.id).toBe(first.id)
    })

    it('concurrent records (past the client-side check) resolve to one success and one DuplicateLogError from the DB', async () => {
      const results = await Promise.allSettled([
        taro.repo.recordLog({ choreId: CLEAN_ID }),
        taro.repo.recordLog({ choreId: CLEAN_ID }),
      ])
      const fulfilled = results.filter((result) => result.status === 'fulfilled')
      const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      expect(fulfilled).toHaveLength(1)
      expect(rejected).toHaveLength(1)
      expect(rejected[0].reason).toBeInstanceOf(DuplicateLogError)
    })
  })

  describe('invalid operations by a child', () => {
    it('recording for another member is forbidden', async () => {
      await expectRepositoryError(taro.repo.recordLog({ choreId: WASH_ID, memberId: HANAKO_ID }), 'forbidden')
    })

    it('recording 8 days ago is out_of_range', async () => {
      await expectRepositoryError(taro.repo.recordLog({ choreId: WASH_ID, logDate: daysFromToday(-8) }), 'out_of_range')
    })

    it('recording a future date is out_of_range', async () => {
      await expectRepositoryError(taro.repo.recordLog({ choreId: WASH_ID, logDate: daysFromToday(1) }), 'out_of_range')
    })

    it('DB itself rejects 8 days ago and the future even when the client-side check is bypassed', async () => {
      const insertAt = (logDate: string) =>
        taro.client.from('logs').insert({
          household_id: HOUSEHOLD_ID, member_id: TARO_ID, chore_id: WASH_ID, log_date: logDate, amount_yen: 0, status: 'pending',
        })
      expect((await insertAt(daysFromToday(-8))).error?.message).toBe('out_of_range')
      expect((await insertAt(daysFromToday(1))).error?.message).toBe('out_of_range')
    })

    it('DB ignores a child-supplied approved status and stores pending', async () => {
      const { data, error } = await taro.client
        .from('logs')
        .insert({
          household_id: HOUSEHOLD_ID, member_id: TARO_ID, chore_id: WASH_ID, log_date: todayJst(), amount_yen: 9999, status: 'approved',
        })
        .select()
        .single()
      expect(error).toBeNull()
      expect(data).toMatchObject({ status: 'pending', reviewed_by: null })
      expect(data?.amount_yen).not.toBe(9999)
    })

    it('DB refuses a child approving a log via direct update', async () => {
      const own = await taro.repo.recordLog({ choreId: WASH_ID })
      const { data, error } = await taro.client.from('logs').update({ status: 'approved' }).eq('id', own.id).select()
      // RLS（親だけ update）は行を見せないので 0 行で返るか、trigger が forbidden にする
      expect(error?.message ?? (data ?? []).length).toSatisfy((value: unknown) => value === 'forbidden' || value === 0)
    })

    it('child cannot approve (forbidden)', async () => {
      const own = await taro.repo.recordLog({ choreId: WASH_ID })
      await expectRepositoryError(taro.repo.approveLog(own.id), 'forbidden')
    })

    // updateChore / updateMember / setAmountSettings は domain の MemberRuleError をそのまま投げる（LocalRepository と同じ。RepositoryError には変換されない）
    it('chore update / household amounts / another member are refused by the domain rules', async () => {
      await expect(taro.repo.updateChore(WASH_ID, { name: 'のっとり' })).rejects.toMatchObject({ code: 'not_parent' })
      await expect(taro.repo.setAmountSettings({ own_duty_amount_yen: 999 })).rejects.toMatchObject({ code: 'not_parent' })
      await expect(taro.repo.updateMember(HANAKO_ID, { name: 'のっとり' })).rejects.toMatchObject({ code: 'not_self' })
    })

    it('duty change and require_approval are forbidden', async () => {
      await expectRepositoryError(taro.repo.setDuty(WASH_ID, 1, TARO_ID), 'forbidden')
      await expectRepositoryError(taro.repo.setRequireApproval(false), 'forbidden')
    })

    it('DB (RLS / trigger) refuses the same writes when the client-side checks are bypassed', async () => {
      // RLS で見えない行の update はエラーでなく 0 行になる
      const updatedRows = await Promise.all([
        taro.client.from('chores').update({ name: 'のっとり' }).eq('id', WASH_ID).select(),
        taro.client.from('households').update({ require_approval: false }).eq('id', HOUSEHOLD_ID).select(),
        taro.client.from('members').update({ name: 'のっとり' }).eq('id', HANAKO_ID).select(),
        taro.client.from('duties').update({ member_id: TARO_ID }).eq('chore_id', WASH_ID).select(),
      ])
      expect(updatedRows.map((result) => result.data ?? [])).toEqual([[], [], [], []])
      const dutyInsert = await taro.client.from('duties').insert({ household_id: HOUSEHOLD_ID, chore_id: WASH_ID, weekday: 1, member_id: TARO_ID })
      expect(dutyInsert.error).not.toBeNull()
      const choreInsert = await taro.client.from('chores').insert({ household_id: HOUSEHOLD_ID, name: 'のっとり', icon: 'x', sort_order: 99 })
      expect(choreInsert.error).not.toBeNull()
    })

    it('a child cannot change their own role or active flag (members_guard)', async () => {
      const { error } = await taro.client.from('members').update({ role: 'parent' }).eq('id', TARO_ID).select()
      expect(error?.message).toBe('forbidden')
    })
  })

  describe('bulk approval and markPaid resolution (RPC)', () => {
    async function recordThree() {
      return [
        await taro.repo.recordLog({ choreId: WASH_ID }),
        await taro.repo.recordLog({ choreId: DISHES_ID }),
        await taro.repo.recordLog({ choreId: CLEAN_ID }),
      ]
    }

    const statusesOf = async (ids: string[]) =>
      (await mama.repo.getSnapshot()).logs.filter((log) => ids.includes(log.id)).map((log) => log.status)

    it('approveLogs approves all pending logs in one call', async () => {
      const logs = await recordThree()
      await mama.repo.approveLogs(logs.map((log) => log.id))
      expect(await statusesOf(logs.map((log) => log.id))).toEqual(['approved', 'approved', 'approved'])
    })

    it('approve_logs RPC is all-or-nothing: an unknown id rolls the whole call back', async () => {
      const logs = await recordThree()
      const { error } = await mama.client.rpc('approve_logs', {
        ids: [...logs.map((log) => log.id), '00000000-0000-0000-0000-00000000ffff'],
      })
      expect(error?.message).toBe('not_found')
      expect(await statusesOf(logs.map((log) => log.id))).toEqual(['pending', 'pending', 'pending'])
    })

    it('markPaid without resolution while pending logs remain is pending_logs_remain (client and RPC)', async () => {
      await recordThree()
      await expectRepositoryError(mama.repo.markPaid(TARO_ID, monthOf(todayJst())), 'pending_logs_remain')
      const { error } = await mama.client.rpc('mark_paid', { member_id: TARO_ID, month: monthOf(todayJst()), resolution: null })
      expect(error?.message).toBe('pending_logs_remain')
    })

    it('markPaid with approve_pending approves the pending logs and counts them', async () => {
      const logs = await recordThree()
      const payout = await mama.repo.markPaid(TARO_ID, monthOf(todayJst()), 'approve_pending')
      expect(await statusesOf(logs.map((log) => log.id))).toEqual(['approved', 'approved', 'approved'])
      expect(payout.amount_yen).toBe(logs.reduce((sum, log) => sum + log.amount_yen, 0))
    })

    it('markPaid with reject_pending rejects the pending logs and pays zero', async () => {
      const logs = await recordThree()
      const payout = await mama.repo.markPaid(TARO_ID, monthOf(todayJst()), 'reject_pending')
      expect(await statusesOf(logs.map((log) => log.id))).toEqual(['rejected', 'rejected', 'rejected'])
      expect(payout.amount_yen).toBe(0)
    })

    it('a second markPaid for the same member and month is already_paid', async () => {
      await mama.repo.markPaid(TARO_ID, monthOf(todayJst()))
      await expectRepositoryError(mama.repo.markPaid(TARO_ID, monthOf(todayJst())), 'already_paid')
    })
  })

  describe('realtime subscribe', () => {
    /**
     * Repository.subscribe は購読確立（SUBSCRIBED）を知らせないので、確立前の書き込みを取りこぼしうる。
     * listener が呼ばれるまで一定間隔で書き込みを繰り返し、イベントが届いた時点で resolve する（固定 sleep にしない）
     */
    async function writeUntilNotified(isNotified: () => boolean, onNotified: Promise<void>, write: () => Promise<unknown>) {
      let isDone = false
      const writer = (async () => {
        while (!isDone) {
          await write()
          await new Promise((resolve) => setTimeout(resolve, REALTIME_RETRY_INTERVAL_MS))
        }
      })()
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Realtime のイベントが ${REALTIME_TIMEOUT_MS}ms 以内に届きませんでした`)), REALTIME_TIMEOUT_MS)
      })
      try {
        await Promise.race([onNotified, timeout])
      } finally {
        isDone = true
        clearTimeout(timer)
        await writer
      }
      expect(isNotified()).toBe(true)
    }

    it('own write calls own listener right after it succeeds, and a refetch from it already contains the write', async () => {
      let refetched: Promise<Awaited<ReturnType<typeof mama.repo.getSnapshot>>> | null = null
      const unsubscribe = mama.repo.subscribe(() => {
        refetched = mama.repo.getSnapshot()
      })
      try {
        const recorded = await mama.repo.recordLog({ choreId: DISHES_ID })
        // Realtime を待たずに、書き込みの戻りの時点で listener が呼ばれている
        expect(refetched).not.toBeNull()
        expect((await refetched!).logs.some((log) => log.id === recorded.id)).toBe(true)
      } finally {
        unsubscribe()
        await mama.client.removeAllChannels()
      }
    })

    it("a write by the parent calls the child's listener, and not after unsubscribe", async () => {
      let callCount = 0
      let notify: () => void = () => {}
      const onNotified = new Promise<void>((resolve) => {
        notify = resolve
      })
      const unsubscribe = taro.repo.subscribe(() => {
        callCount += 1
        notify()
      })
      // 世帯設定の更新は何度書いても無害で、実行のたびに変更イベントが出る
      let nextValue = !baselineHousehold.require_approval
      const write = async () => {
        await mama.repo.setRequireApproval(nextValue)
        nextValue = !nextValue
      }
      try {
        await writeUntilNotified(() => callCount > 0, onNotified, write)
      } finally {
        unsubscribe()
      }

      // removeChannel は非同期なので、解除の完了を待ってから数え直す
      await taro.client.removeAllChannels()
      callCount = 0
      await write()
      await write()
      await new Promise((resolve) => setTimeout(resolve, NO_EVENT_WAIT_MS))
      expect(callCount).toBe(0)
    })
  })
})
