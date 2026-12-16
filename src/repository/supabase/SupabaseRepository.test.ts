import { afterEach, describe, expect, it, vi } from 'vitest'
import { DuplicateLogError, RepositoryError } from '../types'
import type { RepositoryErrorCode } from '../types'
import { toRepositoryError } from './errors'
import { toJstDateString } from '../../lib/jst'
import { toChore, toDuty, toLog, toMember, toSnapshot } from './rows'
import { SupabaseRepository } from './SupabaseRepository'

const LOG_ROW = {
  id: 'log-1', household_id: 'h1', member_id: 'm1', chore_id: 'c1', log_date: '2026-12-13',
  amount_yen: '50', status: 'approved', reviewed_by: null, reviewed_at: null,
  reject_reason: null, note: undefined, created_at: '2026-12-13T00:00:00+00:00',
}
const MEMBER_ROW = {
  id: 'm1', household_id: 'h1', user_id: 'u1', role: 'parent', name: 'ママ',
  color: '#fff', emoji: '👩', sort_order: 0, is_active: true,
}
const HOUSEHOLD_ROW = {
  id: 'h1', name: 'うち', require_approval: true, own_duty_amount_yen: 10,
  other_amount_yen: 20, created_at: '2026-12-01T00:00:00+00:00',
}
const TABLE_ROWS: Record<string, unknown[]> = {
  households: [HOUSEHOLD_ROW],
  members: [MEMBER_ROW],
  chores: [{ id: 'c1', household_id: 'h1', name: '洗濯', icon: '🧺', sort_order: 0, is_active: true, schedule: { kind: 'daily' } }],
  duties: [{ id: 'd1', household_id: 'h1', chore_id: 'c1', weekday: 1, member_id: 'm1' }],
  logs: [LOG_ROW],
  payouts: [],
}

describe('row mapping', () => {
  it('toLog converts numeric strings to numbers and missing nullable columns to null', () => {
    const log = toLog(LOG_ROW)
    expect(log).toMatchObject({ amount_yen: 50, note: null, reviewed_by: null })
  })

  it('toLog throws corrupt_storage for an unknown status', () => {
    expect(() => toLog({ ...LOG_ROW, status: 'weird' })).toThrow(RepositoryError)
  })

  it('toChore keeps schedule and defaults a missing schedule to null', () => {
    expect(toChore(TABLE_ROWS.chores[0] as Record<string, unknown>).schedule).toEqual({ kind: 'daily' })
    expect(toChore({ ...(TABLE_ROWS.chores[0] as object), schedule: undefined }).schedule).toBeNull()
  })

  it('toDuty rejects a weekday outside 0-6', () => {
    expect(() => toDuty({ id: 'd', household_id: 'h', chore_id: 'c', weekday: 7, member_id: 'm' })).toThrow(RepositoryError)
  })

  it('toMember rejects an unknown role', () => {
    expect(() => toMember({ ...MEMBER_ROW, role: 'admin' })).toThrow(RepositoryError)
  })

  it('toSnapshot picks the member whose user_id matches the auth user as actor', () => {
    const rows = {
      households: [HOUSEHOLD_ROW],
      members: [{ ...MEMBER_ROW, id: 'm0', user_id: 'other' }, MEMBER_ROW],
      chores: [], duties: [], logs: [], payouts: [],
    }
    expect(toSnapshot(rows, 'u1').actorMemberId).toBe('m1')
  })

  it('toSnapshot throws forbidden when no member matches the auth user', () => {
    const rows = { households: [HOUSEHOLD_ROW], members: [MEMBER_ROW], chores: [], duties: [], logs: [], payouts: [] }
    expect(() => toSnapshot(rows, 'nobody')).toThrow(expect.objectContaining({ code: 'forbidden' }))
  })
})

describe('toRepositoryError', () => {
  const codes: RepositoryErrorCode[] = [
    'not_found', 'forbidden', 'out_of_range', 'paid_locked', 'invalid_input', 'invalid_status',
    'inactive', 'already_paid', 'not_paid', 'pending_logs_remain', 'corrupt_storage',
  ]
  it.each(codes)('maps message %s to RepositoryError with the same code', async (code) => {
    const error = await toRepositoryError({ code: 'P0001', message: code }, async () => null)
    expect(error).toBeInstanceOf(RepositoryError)
    expect((error as RepositoryError).code).toBe(code)
  })

  it.each([{ code: '23505', message: 'violates unique' }, { code: 'P0001', message: 'duplicate' }])(
    'refetches the existing log and returns DuplicateLogError for %o',
    async (dbError) => {
      const existing = toLog(LOG_ROW)
      const findExisting = vi.fn(async () => existing)
      const error = await toRepositoryError(dbError, findExisting)
      expect(findExisting).toHaveBeenCalledOnce()
      expect(error).toBeInstanceOf(DuplicateLogError)
      expect((error as DuplicateLogError).existing).toBe(existing)
    },
  )

  it('does not return DuplicateLogError for a unique violation when no refetch is given', async () => {
    const error = await toRepositoryError({ code: '23505', message: 'payouts_unique' }, null)
    expect(error).not.toBeInstanceOf(DuplicateLogError)
    expect(error.message).toBe('payouts_unique')
  })

  it('passes unknown errors through as plain Error with the message', async () => {
    const error = await toRepositoryError({ message: 'network down' }, async () => null)
    expect(error).not.toBeInstanceOf(RepositoryError)
    expect(error.message).toBe('network down')
  })
})

function createMockClient(options: { userId?: string | null } = {}) {
  const userId = options.userId === undefined ? 'u1' : options.userId
  const channel = {
    on: vi.fn(),
    subscribe: vi.fn(),
  }
  channel.on.mockReturnValue(channel)
  const client = {
    auth: {
      getUser: vi.fn(),
      getSession: vi.fn(async () =>
        userId ? { data: { session: { user: { id: userId } } }, error: null } : { data: { session: null }, error: { message: 'no session' } },
      ),
    },
    from: vi.fn((table: string) => ({
      select: vi.fn(async () => ({ data: TABLE_ROWS[table], error: null })),
    })),
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(async () => 'ok'),
  }
  return { client, channel }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('SupabaseRepository', () => {
  it('getSnapshot reads all 6 tables and builds a Snapshot for the signed-in member', async () => {
    const { client } = createMockClient()
    const snapshot = await new SupabaseRepository(client as never).getSnapshot()
    expect(client.from.mock.calls.map(([table]) => table).sort()).toEqual(
      ['chores', 'duties', 'households', 'logs', 'members', 'payouts'],
    )
    expect(snapshot.actorMemberId).toBe('m1')
    expect(snapshot.logs[0].amount_yen).toBe(50)
  })

  it('getSnapshot throws when not signed in', async () => {
    const { client } = createMockClient({ userId: null })
    await expect(new SupabaseRepository(client as never).getSnapshot()).rejects.toThrow('no session')
  })

  it('subscribe listens to postgres_changes on all 6 tables', () => {
    const { client, channel } = createMockClient()
    new SupabaseRepository(client as never).subscribe(() => {})
    expect(channel.on.mock.calls.map(([, filter]) => filter.table).sort()).toEqual(
      ['chores', 'duties', 'households', 'logs', 'members', 'payouts'],
    )
    expect(channel.subscribe).toHaveBeenCalledOnce()
  })

  it('multiple subscribers share one channel, which is removed only when the last one unsubscribes', () => {
    const { client } = createMockClient()
    const repo = new SupabaseRepository(client as never)
    const unsubscribeFirst = repo.subscribe(() => {})
    const unsubscribeSecond = repo.subscribe(() => {})
    expect(client.channel).toHaveBeenCalledOnce()
    unsubscribeFirst()
    expect(client.removeChannel).not.toHaveBeenCalled()
    unsubscribeSecond()
    expect(client.removeChannel).toHaveBeenCalledOnce()
  })

  it('re-subscribing after everyone left opens a channel with a new name', () => {
    const { client } = createMockClient()
    const repo = new SupabaseRepository(client as never)
    repo.subscribe(() => {})()
    repo.subscribe(() => {})()
    const [[firstName], [secondName]] = client.channel.mock.calls as unknown as [string][]
    expect(firstName).not.toBe(secondName)
  })

  it('getSnapshot uses getSession, not the server-verifying getUser', async () => {
    const { client } = createMockClient()
    await new SupabaseRepository(client as never).getSnapshot()
    expect(client.auth.getSession).toHaveBeenCalledOnce()
    expect(client.auth.getUser).not.toHaveBeenCalled()
  })

  it('three concurrent getSnapshot calls run one set of 6 selects', async () => {
    const { client } = createMockClient()
    const repo = new SupabaseRepository(client as never)
    const [a, b, c] = await Promise.all([repo.getSnapshot(), repo.getSnapshot(), repo.getSnapshot()])
    expect(client.from).toHaveBeenCalledTimes(6)
    expect(b).toBe(a)
    expect(c).toBe(a)
  })

  it('getSnapshot called after a write does not reuse a fetch that started before the write', async () => {
    const { client, writes } = writeRepoParts()
    void writes
    const repo = new SupabaseRepository(client as never)
    const stale = repo.getSnapshot()
    await repo.setDuty('c1', 2, null)
    const fresh = repo.getSnapshot()
    expect(fresh).not.toBe(stale)
    await Promise.all([stale, fresh])
  })

  it('a finished fetch is not reused by a later call', async () => {
    const { client } = createMockClient()
    const repo = new SupabaseRepository(client as never)
    await repo.getSnapshot()
    await repo.getSnapshot()
    expect(client.from).toHaveBeenCalledTimes(12)
  })

  it('a burst of Realtime events calls the listener once after the debounce', () => {
    vi.useFakeTimers()
    const { client, channel } = createMockClient()
    const listener = vi.fn()
    new SupabaseRepository(client as never).subscribe(listener)
    for (const call of channel.on.mock.calls) call[2]()
    expect(listener).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(listener).toHaveBeenCalledOnce()
  })

  it('a Realtime event after unsubscribe does not call the listener', () => {
    vi.useFakeTimers()
    const { client, channel } = createMockClient()
    const listener = vi.fn()
    const unsubscribe = new SupabaseRepository(client as never).subscribe(listener)
    channel.on.mock.calls[0][2]()
    unsubscribe()
    vi.advanceTimersByTime(1000)
    expect(listener).not.toHaveBeenCalled()
  })

  it('subscribe calls the listener when the page becomes visible again', () => {
    const { client } = createMockClient()
    const listener = vi.fn()
    const unsubscribe = new SupabaseRepository(client as never).subscribe(listener)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(listener).toHaveBeenCalledOnce()
    unsubscribe()
  })

  it('unsubscribe removes the channel and the visibilitychange listener', () => {
    const { client, channel } = createMockClient()
    const listener = vi.fn()
    const unsubscribe = new SupabaseRepository(client as never).subscribe(listener)
    unsubscribe()
    document.dispatchEvent(new Event('visibilitychange'))
    expect(client.removeChannel).toHaveBeenCalledWith(channel)
    expect(listener).not.toHaveBeenCalled()
  })
})

// --- 書き込み：クエリビルダーを記録するモック ---

interface RecordedCall {
  table?: string
  rpc?: string
  ops: [string, unknown[]][]
}

const CHILD_ROW = { ...MEMBER_ROW, id: 'm2', user_id: 'u2', role: 'child', name: 'たろう' }
const PENDING_LOG_ROW = { ...LOG_ROW, id: 'log-p', member_id: 'm2', status: 'pending', log_date: '2026-12-14' }
const WRITE_ROWS: Record<string, unknown[]> = {
  ...TABLE_ROWS,
  members: [MEMBER_ROW, CHILD_ROW],
  logs: [PENDING_LOG_ROW],
}
const PAYOUT_ROW = {
  id: 'p1', household_id: 'h1', member_id: 'm2', month: '2026-11-01', amount_yen: 100,
  paid_at: '2026-12-01T00:00:00+00:00', paid_by: 'm1',
}

type WriteResult = { data: unknown; error: { code?: string; message?: string } | null }

/** 書き込みのクエリは calls に記録し、results[table|rpc名] で返す値を決める。読み取り（select('*') だけ）は WRITE_ROWS */
function createWriteClient(
  userId: string,
  results: Record<string, WriteResult | ((ops: RecordedCall['ops']) => WriteResult)> = {},
) {
  const calls: RecordedCall[] = []
  const channelStub = { on: vi.fn(() => channelStub), subscribe: vi.fn() }
  const resolve = (call: RecordedCall, fallback: WriteResult): WriteResult => {
    const result = results[call.rpc ?? call.table ?? '']
    return typeof result === 'function' ? result(call.ops) : (result ?? fallback)
  }
  const builder = (call: RecordedCall) => {
    const proxy: Record<string, unknown> = {
      then: (onFulfilled: (value: WriteResult) => unknown, onRejected?: (reason: unknown) => unknown) => {
        const isRead = call.ops.length === 1 && call.ops[0][0] === 'select' && call.ops[0][1][0] === '*'
        const fallback = isRead ? { data: WRITE_ROWS[call.table!], error: null } : { data: [], error: null }
        const isWrite = call.ops.some(([op]) => ['insert', 'update', 'delete', 'upsert'].includes(op))
        if (isRead || isWrite || call.rpc) calls.push(call)
        return Promise.resolve(resolve(call, fallback)).then(onFulfilled, onRejected)
      },
    }
    for (const op of ['select', 'insert', 'update', 'delete', 'upsert', 'eq', 'neq', 'order', 'limit', 'single']) {
      proxy[op] = (...args: unknown[]) => {
        call.ops.push([op, args])
        return proxy
      }
    }
    return proxy
  }
  const client = {
    auth: { getSession: vi.fn(async () => ({ data: { session: { user: { id: userId } } }, error: null })) },
    from: vi.fn((table: string) => builder({ table, ops: [] })),
    rpc: vi.fn((name: string, args: unknown) => builder({ rpc: name, ops: [['rpc', [args]]] })),
    channel: vi.fn(() => channelStub),
    removeChannel: vi.fn(async () => 'ok'),
  }
  const writes = () => calls.filter((call) => !(call.ops.length === 1 && call.ops[0][1][0] === '*'))
  return { client, writes }
}

const opNames = (call: RecordedCall) => call.ops.map(([op]) => op)
const argsOf = (call: RecordedCall, op: string) => call.ops.find(([name]) => name === op)?.[1]

describe('SupabaseRepository writes', () => {
  const PARENT = 'u1'
  const CHILD = 'u2'
  const newRepo = (userId: string, results: Parameters<typeof createWriteClient>[1] = {}) => {
    const { client, writes } = createWriteClient(userId, results)
    return { repo: new SupabaseRepository(client as never), writes, client }
  }

  it('recordLog inserts into logs and returns the row from the DB', async () => {
    const { repo, writes } = newRepo(PARENT, {
      logs: (ops) => ({ data: ops.some(([op]) => op === 'insert') ? { ...LOG_ROW, id: 'new-log' } : WRITE_ROWS.logs, error: null }),
    })
    const log = await repo.recordLog({ choreId: 'c1', logDate: toDay() })
    expect(log.id).toBe('new-log')
    expect(writes().map((call) => [call.table, opNames(call)[0]])).toEqual([['logs', 'insert']])
  })

  it('recordLog throws DuplicateLogError without inserting when the domain finds an existing log', async () => {
    const { repo, writes } = newRepo(PARENT, {
      logs: { data: [{ ...LOG_ROW, log_date: toDay(), status: 'approved' }], error: null },
    })
    await expect(repo.recordLog({ choreId: 'c1', logDate: toDay() })).rejects.toBeInstanceOf(DuplicateLogError)
    expect(writes()).toEqual([])
  })

  it('recordLog turns a unique violation from the DB into DuplicateLogError with the refetched log', async () => {
    const { repo } = newRepo(PARENT, {
      logs: (ops) =>
        ops.some(([op]) => op === 'insert')
          ? { data: null, error: { code: '23505', message: 'unique' } }
          : { data: [{ ...LOG_ROW, id: 'existing' }], error: null },
    })
    const error = await repo.recordLog({ choreId: 'c1', logDate: toDay() }).catch((e) => e)
    expect(error).toBeInstanceOf(DuplicateLogError)
    expect(error.existing.id).toBe('existing')
  })

  it('recordLog maps a trigger message to RepositoryError', async () => {
    const { repo } = newRepo(PARENT, {
      logs: (ops) =>
        ops.some(([op]) => op === 'insert')
          ? { data: null, error: { code: 'P0001', message: 'paid_locked' } }
          : { data: [], error: null },
    })
    await expect(repo.recordLog({ choreId: 'c1', logDate: toDay() })).rejects.toMatchObject({ code: 'paid_locked' })
  })

  it('cancelLog by a child deletes their own pending log', async () => {
    const { repo, writes } = newRepo(CHILD, { logs: (ops) => ({ data: ops.some(([op]) => op === 'delete') ? [{ id: 'log-p' }] : WRITE_ROWS.logs, error: null }) })
    await repo.cancelLog('log-p')
    expect(writes().map((call) => [call.table, opNames(call)[0]])).toEqual([['logs', 'delete']])
  })

  it('cancelLog by a child throws forbidden when RLS deletes zero rows', async () => {
    const { repo } = newRepo(CHILD, { logs: (ops) => ({ data: ops.some(([op]) => op === 'delete') ? [] : WRITE_ROWS.logs, error: null }) })
    await expect(repo.cancelLog('log-p')).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('cancelLog by a parent updates status to rejected instead of deleting', async () => {
    const { repo, writes } = newRepo(PARENT, { logs: (ops) => ({ data: ops.some(([op]) => op === 'update') ? PENDING_LOG_ROW : WRITE_ROWS.logs, error: null }) })
    await repo.cancelLog('log-p', 'まちがい')
    const [call] = writes()
    expect(opNames(call)).toContain('update')
    expect(opNames(call)).not.toContain('delete')
    expect(argsOf(call, 'update')![0]).toMatchObject({ status: 'rejected', reviewed_by: 'm1', reject_reason: 'まちがい' })
  })

  it('approveLog updates logs with status approved', async () => {
    const { repo, writes } = newRepo(PARENT, { logs: (ops) => ({ data: ops.some(([op]) => op === 'update') ? PENDING_LOG_ROW : WRITE_ROWS.logs, error: null }) })
    await repo.approveLog('log-p')
    expect(argsOf(writes()[0], 'update')![0]).toMatchObject({ status: 'approved', reviewed_by: 'm1' })
  })

  it('rejectLog updates logs with status rejected and the reason', async () => {
    const { repo, writes } = newRepo(PARENT, { logs: (ops) => ({ data: ops.some(([op]) => op === 'update') ? PENDING_LOG_ROW : WRITE_ROWS.logs, error: null }) })
    await repo.rejectLog('log-p', 'だめ')
    expect(argsOf(writes()[0], 'update')![0]).toMatchObject({ status: 'rejected', reject_reason: 'だめ' })
  })

  it('approveLog by a child is refused before touching the DB', async () => {
    const { repo, writes } = newRepo(CHILD)
    await expect(repo.approveLog('log-p')).rejects.toMatchObject({ code: 'forbidden' })
    expect(writes()).toEqual([])
  })

  it('approveLogs calls the approve_logs RPC once with all ids', async () => {
    const { repo, writes } = newRepo(PARENT)
    await repo.approveLogs(['log-p'])
    expect(writes().map((call) => call.rpc)).toEqual(['approve_logs'])
    expect(argsOf(writes()[0], 'rpc')![0]).toEqual({ ids: ['log-p'] })
  })

  it('markPaid passes the resolution straight to the mark_paid RPC and returns the payout', async () => {
    const { repo, writes } = newRepo(PARENT, { mark_paid: { data: PAYOUT_ROW, error: null } })
    const payout = await repo.markPaid('m2', '2026-12-14', 'reject_pending')
    expect(argsOf(writes()[0], 'rpc')![0]).toEqual({ member_id: 'm2', month: '2026-12-01', resolution: 'reject_pending' })
    expect(payout.amount_yen).toBe(100)
  })

  it('markPaid refuses with pending_logs_remain when pending logs exist and no resolution is given', async () => {
    const { repo, writes } = newRepo(PARENT, { mark_paid: { data: PAYOUT_ROW, error: null } })
    await expect(repo.markPaid('m2', '2026-12-01')).rejects.toMatchObject({ code: 'pending_logs_remain' })
    expect(writes()).toEqual([])
  })

  it('markPaid does not turn a unique violation into DuplicateLogError', async () => {
    const { repo } = newRepo(PARENT, { mark_paid: { data: null, error: { code: '23505', message: 'payouts_unique' } } })
    const error = await repo.markPaid('m2', '2026-12-01', 'approve_pending').catch((e) => e)
    expect(error).not.toBeInstanceOf(DuplicateLogError)
    expect(error.message).toBe('payouts_unique')
  })

  it('cancelPayout does not turn a unique violation into DuplicateLogError', async () => {
    const { repo } = newRepo(PARENT, {
      payouts: (ops) =>
        ops.some(([op]) => op === 'delete')
          ? { data: null, error: { code: '23505', message: 'unique' } }
          : { data: [PAYOUT_ROW], error: null },
    })
    const error = await repo.cancelPayout('m2', '2026-11-01').catch((e) => e)
    expect(error).not.toBeInstanceOf(DuplicateLogError)
    expect(error.message).toBe('unique')
  })

  it('cancelPayout deletes the payout row', async () => {
    const { repo, writes } = newRepo(PARENT, { payouts: { data: [PAYOUT_ROW], error: null } })
    await repo.cancelPayout('m2', '2026-11-15')
    expect(writes().map((call) => [call.table, opNames(call)[0]])).toEqual([['payouts', 'delete']])
  })

  it('addMember inserts into members with user_id null', async () => {
    const { repo, writes } = newRepo(PARENT, { members: (ops) => ({ data: ops.some(([op]) => op === 'insert') ? { ...CHILD_ROW, user_id: null } : WRITE_ROWS.members, error: null }) })
    const member = await repo.addMember({ name: 'はなこ', color: '#aabbcc', emoji: '🐱', role: 'child' })
    expect(writes()[0].table).toBe('members')
    expect(argsOf(writes()[0], 'insert')![0]).toMatchObject({ name: 'はなこ', user_id: null, sort_order: 1 })
    expect(member.user_id).toBeNull()
  })

  it('updateMember updates only the patched columns on members', async () => {
    const { repo, writes } = newRepo(PARENT, { members: (ops) => ({ data: ops.some(([op]) => op === 'update') ? CHILD_ROW : WRITE_ROWS.members, error: null }) })
    await repo.updateMember('m2', { color: '#000000' })
    expect(writes()[0].table).toBe('members')
    expect(argsOf(writes()[0], 'update')![0]).toEqual({ color: '#000000' })
  })

  it('createChore inserts into chores', async () => {
    const choreRow = TABLE_ROWS.chores[0]
    const { repo, writes } = newRepo(PARENT, { chores: (ops) => ({ data: ops.some(([op]) => op === 'insert') ? choreRow : WRITE_ROWS.chores, error: null }) })
    await repo.createChore({ name: '洗濯', icon: '🧺' })
    expect(writes().map((call) => [call.table, opNames(call)[0]])).toEqual([['chores', 'insert']])
  })

  it('updateChore updates chores', async () => {
    const choreRow = TABLE_ROWS.chores[0]
    const { repo, writes } = newRepo(PARENT, { chores: (ops) => ({ data: ops.some(([op]) => op === 'update') ? choreRow : WRITE_ROWS.chores, error: null }) })
    await repo.updateChore('c1', { name: '洗濯もの' })
    expect(argsOf(writes()[0], 'update')![0]).toEqual({ name: '洗濯もの' })
  })

  it('setRequireApproval and setAmountSettings update households', async () => {
    const results = { households: (ops: RecordedCall['ops']) => ({ data: ops.some(([op]) => op === 'update') ? HOUSEHOLD_ROW : [HOUSEHOLD_ROW], error: null }) }
    const { repo, writes } = newRepo(PARENT, results)
    await repo.setRequireApproval(false)
    await repo.setAmountSettings({ own_duty_amount_yen: 30 })
    const updates = writes().filter((call) => call.table === 'households')
    expect(updates.map((call) => argsOf(call, 'update')![0])).toEqual([{ require_approval: false }, { own_duty_amount_yen: 30 }])
  })

  it('setDuty upserts when a member is given and deletes when null', async () => {
    const { repo, writes } = newRepo(PARENT)
    await repo.setDuty('c1', 2, 'm2')
    await repo.setDuty('c1', 2, null)
    expect(writes().map((call) => [call.table, opNames(call)[0]])).toEqual([['duties', 'upsert'], ['duties', 'delete']])
    expect(argsOf(writes()[0], 'upsert')![0]).toMatchObject({ chore_id: 'c1', weekday: 2, member_id: 'm2' })
  })

  it('setDuty by a child is refused without writing', async () => {
    const { repo, writes } = newRepo(CHILD)
    await expect(repo.setDuty('c1', 2, 'm2')).rejects.toMatchObject({ code: 'forbidden' })
    expect(writes()).toEqual([])
  })

  it('calls every listener immediately after a successful write', async () => {
    const { repo } = newRepo(PARENT)
    const first = vi.fn()
    const second = vi.fn()
    repo.subscribe(first)
    repo.subscribe(second)
    await repo.setDuty('c1', 2, null)
    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
  })

  it('does not call listeners when the write fails', async () => {
    const { repo } = newRepo(PARENT, { duties: { data: null, error: { code: 'P0001', message: 'forbidden' } } })
    const listener = vi.fn()
    repo.subscribe(listener)
    await expect(repo.setDuty('c1', 2, null)).rejects.toThrow()
    expect(listener).not.toHaveBeenCalled()
  })

  it('does not call a listener after it unsubscribed', async () => {
    const { repo } = newRepo(PARENT)
    const listener = vi.fn()
    repo.subscribe(listener)()
    await repo.setDuty('c1', 2, null)
    expect(listener).not.toHaveBeenCalled()
  })

  it('does not call getSnapshot again after writing (reads happen only before the write)', async () => {
    const { repo, client } = newRepo(PARENT, { mark_paid: { data: PAYOUT_ROW, error: null } })
    await repo.markPaid('m2', '2026-12-01', 'approve_pending')
    expect(client.auth.getSession).toHaveBeenCalledOnce()
  })
})

function writeRepoParts() {
  return createWriteClient('u1')
}

function toDay(): string {
  return toJstDateString(new Date())
}
