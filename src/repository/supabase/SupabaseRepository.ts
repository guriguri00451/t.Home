import type { SupabaseClient } from '@supabase/supabase-js'
import type { AmountSettings } from '../../domain/amounts'
import type { ChorePatch, MemberPatch, NewChoreInput } from '../../domain/memberRules'
import type { Chore, DateString, Household, Log, Member, Payout } from '../../domain/types'
import type { AddMemberInput, PendingResolution, RecordLogInput, Repository, Snapshot } from '../types'
import { toRepositoryError } from './errors'
import type { DbErrorLike } from './errors'
import { toLog, toSnapshot } from './rows'
import type { SnapshotRows } from './rows'

/** spec 3章：購読対象は6テーブル全部（親が当番表や金額を変えたときも子の画面に反映するため） */
export const SUBSCRIBED_TABLES = ['households', 'members', 'chores', 'duties', 'logs', 'payouts'] as const

const CHANNEL_NAME = 'kaji-changes'

function notImplemented(method: string): Error {
  return new Error(`SupabaseRepository.${method} は未実装です（S-009）`)
}

export class SupabaseRepository implements Repository {
  constructor(private readonly client: SupabaseClient) {}

  async getSnapshot(): Promise<Snapshot> {
    const { data: auth, error: authError } = await this.client.auth.getUser()
    if (authError || !auth.user) {
      throw new Error(`ログイン情報を取得できません: ${authError?.message ?? 'ユーザーなし'}`)
    }
    const [households, members, chores, duties, logs, payouts] = await Promise.all(
      SUBSCRIBED_TABLES.map((table) => this.selectAll(table)),
    )
    const rows: SnapshotRows = { households, members, chores, duties, logs, payouts }
    return toSnapshot(rows, auth.user.id)
  }

  subscribe(listener: () => void): () => void {
    let channel = this.client.channel(CHANNEL_NAME)
    for (const table of SUBSCRIBED_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => listener())
    }
    channel.subscribe()

    // バックグラウンド中は Realtime が切れて取りこぼすので、表示に戻ったら取り直させる
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') listener()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      void this.client.removeChannel(channel)
    }
  }

  private async selectAll(table: (typeof SUBSCRIBED_TABLES)[number]): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.client.from(table).select('*')
    if (error) throw await this.translateError(error)
    return (data ?? []) as Record<string, unknown>[]
  }

  /** S-009 が書き込みメソッドで使う。重複時は条件に合う既存 log を取り直す */
  protected translateError(error: DbErrorLike, duplicateOf?: { choreId: string; logDate?: DateString }) {
    return toRepositoryError(error, async () => {
      if (!duplicateOf) return null
      let query = this.client.from('logs').select('*').eq('chore_id', duplicateOf.choreId).neq('status', 'rejected')
      if (duplicateOf.logDate) query = query.eq('log_date', duplicateOf.logDate)
      const { data, error: fetchError } = await query.order('created_at', { ascending: true }).limit(1)
      if (fetchError || !data || data.length === 0) return null
      return toLog(data[0] as Record<string, unknown>)
    })
  }

  // --- 書き込み：S-009 で実装する。メソッドごとに分けてある ---
  recordLog(_input: RecordLogInput): Promise<Log> {
    return Promise.reject(notImplemented('recordLog'))
  }
  cancelLog(_logId: string, _reason?: string | null): Promise<void> {
    return Promise.reject(notImplemented('cancelLog'))
  }
  approveLog(_logId: string): Promise<void> {
    return Promise.reject(notImplemented('approveLog'))
  }
  rejectLog(_logId: string, _reason?: string | null): Promise<void> {
    return Promise.reject(notImplemented('rejectLog'))
  }
  approveLogs(_logIds: readonly string[]): Promise<void> {
    return Promise.reject(notImplemented('approveLogs'))
  }
  markPaid(_memberId: string, _month: DateString, _resolution?: PendingResolution): Promise<Payout> {
    return Promise.reject(notImplemented('markPaid'))
  }
  cancelPayout(_memberId: string, _month: DateString): Promise<void> {
    return Promise.reject(notImplemented('cancelPayout'))
  }
  addMember(_input: AddMemberInput): Promise<Member> {
    return Promise.reject(notImplemented('addMember'))
  }
  updateMember(_memberId: string, _patch: MemberPatch): Promise<Member> {
    return Promise.reject(notImplemented('updateMember'))
  }
  createChore(_input: Omit<NewChoreInput, 'id' | 'sort_order'> & { sort_order?: number }): Promise<Chore> {
    return Promise.reject(notImplemented('createChore'))
  }
  updateChore(_choreId: string, _patch: ChorePatch): Promise<Chore> {
    return Promise.reject(notImplemented('updateChore'))
  }
  setRequireApproval(_isRequired: boolean): Promise<Household> {
    return Promise.reject(notImplemented('setRequireApproval'))
  }
  setAmountSettings(_patch: Partial<AmountSettings>): Promise<Household> {
    return Promise.reject(notImplemented('setAmountSettings'))
  }
  setDuty(_choreId: string, _weekday: number, _memberId: string | null): Promise<void> {
    return Promise.reject(notImplemented('setDuty'))
  }
}
