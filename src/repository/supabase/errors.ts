import type { Log } from '../../domain/types'
import { DuplicateLogError, RepositoryError } from '../types'
import type { RepositoryErrorCode } from '../types'

export interface DbErrorLike {
  code?: string
  message?: string
}

const REPOSITORY_ERROR_CODES: ReadonlySet<string> = new Set<RepositoryErrorCode>([
  'not_found',
  'forbidden',
  'out_of_range',
  'paid_locked',
  'invalid_input',
  'invalid_status',
  'inactive',
  'already_paid',
  'not_paid',
  'pending_logs_remain',
  'corrupt_storage',
])

const UNIQUE_VIOLATION = '23505'
const DUPLICATE_MESSAGE = 'duplicate'

export function isDuplicateError(error: DbErrorLike): boolean {
  return error.code === UNIQUE_VIOLATION || error.message === DUPLICATE_MESSAGE
}

/**
 * DB のエラーを Repository の契約（architecture.md 10）のエラーに変換する。
 * 重複は既存 log を取り直して DuplicateLogError にする（recordLog 専用。findExistingLog を渡したときだけ）。
 * findExistingLog が null の書き込み（payouts など）では、23505 が出ても DuplicateLogError にしない。
 * 取り直せない（消えた・見えない）ときは呼び出し側が再試行できるよう、元のエラーをそのまま返す。
 * 契約外のエラー（通信断・想定外の制約違反）は message を保った Error にして素通しする。
 */
export async function toRepositoryError(
  error: DbErrorLike,
  findExistingLog: (() => Promise<Log | null>) | null,
): Promise<Error> {
  if (findExistingLog && isDuplicateError(error)) {
    const existing = await findExistingLog()
    if (existing) return new DuplicateLogError(existing)
    return new Error(`重複を検知しましたが既存の記録を取得できませんでした: ${error.message ?? ''}`)
  }
  const message = error.message ?? ''
  if (REPOSITORY_ERROR_CODES.has(message)) {
    return new RepositoryError(message as RepositoryErrorCode, message)
  }
  return new Error(message || `DB エラー（code: ${error.code ?? 'unknown'}）`)
}
