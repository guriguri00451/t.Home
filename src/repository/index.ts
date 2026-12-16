import { LocalRepository } from './LocalRepository'
import type { LocalRepositoryOptions } from './LocalRepository'
import type { Repository } from './types'

export { LocalRepository, LOCAL_STORAGE_KEY } from './LocalRepository'
export type { Clock, KeyValueStorage, LocalRepositoryOptions } from './LocalRepository'
export { SEED_CHILD_IDS, SEED_PARENT_ID } from './seed'
export { DuplicateLogError, RepositoryError } from './types'
export type * from './types'

/** デモ（localStorage）用。Supabase モードの組み立ては auth/SupabaseApp。切り替えの判定は lib/supabase.ts のクライアント有無だけ。 */
export function createRepository(options: LocalRepositoryOptions): Repository {
  return new LocalRepository(options)
}
