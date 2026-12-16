import { describe, expect, it, vi } from 'vitest'
import { DuplicateLogError, RepositoryError } from '../types'
import type { RepositoryErrorCode } from '../types'
import { toRepositoryError } from './errors'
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
      getUser: vi.fn(async () =>
        userId ? { data: { user: { id: userId } }, error: null } : { data: { user: null }, error: { message: 'no session' } },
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

  it('subscribe calls the listener on a table change', () => {
    const { client, channel } = createMockClient()
    const listener = vi.fn()
    new SupabaseRepository(client as never).subscribe(listener)
    channel.on.mock.calls[0][2]()
    expect(listener).toHaveBeenCalledOnce()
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

  it('write methods reject as not implemented until S-009', async () => {
    const { client } = createMockClient()
    await expect(new SupabaseRepository(client as never).recordLog({ choreId: 'c1' })).rejects.toThrow('未実装')
  })
})
