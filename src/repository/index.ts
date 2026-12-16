import { LocalRepository } from './LocalRepository'
import type { LocalRepositoryOptions } from './LocalRepository'
import type { Repository } from './types'

export { LocalRepository, LOCAL_STORAGE_KEY } from './LocalRepository'
export type { Clock, KeyValueStorage, LocalRepositoryOptions } from './LocalRepository'
export { SEED_CHILD_IDS, SEED_PARENT_ID } from './seed'
export { DuplicateLogError, RepositoryError } from './types'
export type * from './types'

/**
 * 実装を1つ選ぶ。SupabaseRepository は別フェーズなので、環境変数が入っていても
 * 今は Local（デモ）で起動する（CLAUDE.md「現在のスコープ」）。
 */
export function createRepository(options: LocalRepositoryOptions): Repository {
  if (import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY) {
    console.warn('Supabase の環境変数が設定されていますが、SupabaseRepository は未実装のためデモモードで起動します')
  }
  return new LocalRepository(options)
}
