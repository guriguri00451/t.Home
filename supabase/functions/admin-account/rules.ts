// Deno 依存のない純粋関数。vitest（Node）でもそのままテストできるよう、import は持たない。

export const USERNAME_PATTERN = /^[a-z0-9_-]{3,20}$/
export const PASSWORD_MIN_LENGTH = 8
// bcrypt は 72 バイトで切れるため、それを超える入力を弾く（文字数ではなくバイト数で見る）
export const PASSWORD_MAX_BYTES = 72
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type RuleErrorCode =
  | 'invalid_request'
  | 'invalid_username'
  | 'invalid_password'
  | 'invalid_member_id'
  | 'forbidden'
  | 'already_has_account'
  | 'no_account'

export type RuleResult = { ok: true } | { ok: false; code: RuleErrorCode; message: string }

export type CreateRequest = { action: 'create'; memberId: string; username: string; password: string }
export type ResetPasswordRequest = { action: 'reset_password'; memberId: string; password: string }
export type AccountRequest = CreateRequest | ResetPasswordRequest

export type MemberRow = {
  household_id: string
  role: string
  is_active: boolean
  user_id: string | null
}

const fail = (code: RuleErrorCode, message: string): RuleResult => ({ ok: false, code, message })
const OK: RuleResult = { ok: true }

export function validateUsername(username: unknown): RuleResult {
  if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) {
    return fail('invalid_username', 'ユーザー名は半角の小文字英数字・「_」「-」で3〜20文字にしてください')
  }
  return OK
}

export function validatePassword(password: unknown): RuleResult {
  if (typeof password !== 'string' || [...password].length < PASSWORD_MIN_LENGTH) {
    return fail('invalid_password', `パスワードは${PASSWORD_MIN_LENGTH}文字以上にしてください`)
  }
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    return fail('invalid_password', 'パスワードが長すぎます')
  }
  return OK
}

export function validateMemberId(memberId: unknown): RuleResult {
  if (typeof memberId !== 'string' || !UUID_PATTERN.test(memberId)) {
    return fail('invalid_member_id', 'メンバーの指定が正しくありません')
  }
  return OK
}

/** 本文（JSON を parse した値）を検査して、型の付いたリクエストに変換する */
export function parseRequest(
  body: unknown,
): { ok: true; request: AccountRequest } | Exclude<RuleResult, { ok: true }> {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, code: 'invalid_request', message: 'リクエストの形式が正しくありません' }
  }
  const { action, member_id: memberId, username, password } = body as Record<string, unknown>
  if (action !== 'create' && action !== 'reset_password') {
    return { ok: false, code: 'invalid_request', message: '操作の種類が正しくありません' }
  }
  const checks = [validateMemberId(memberId), validatePassword(password)]
  if (action === 'create') checks.push(validateUsername(username))
  const failed = checks.find((result) => !result.ok)
  if (failed && !failed.ok) return failed
  if (action === 'create') {
    return { ok: true, request: { action, memberId: memberId as string, username: username as string, password: password as string } }
  }
  return { ok: true, request: { action, memberId: memberId as string, password: password as string } }
}

/**
 * 呼び出し元（caller）が対象メンバー（target）に対して操作してよいかの判定。
 * caller が null（members に行が無い＝user_id 未紐づけ）も forbidden にする。
 * 他世帯のメンバーの存在を漏らさないよう、別世帯は forbidden で統一する。
 */
export function authorize(
  action: AccountRequest['action'],
  caller: MemberRow | null,
  target: MemberRow | null,
): RuleResult {
  const forbidden = fail('forbidden', 'この操作をする権限がありません')
  if (!caller || caller.role !== 'parent' || !caller.is_active) return forbidden
  if (!target || target.household_id !== caller.household_id) return forbidden
  if (action === 'create' && target.user_id !== null) {
    return fail('already_has_account', 'このメンバーにはすでにアカウントがあります')
  }
  if (action === 'reset_password' && target.user_id === null) {
    return fail('no_account', 'このメンバーにはまだアカウントがありません')
  }
  return OK
}

export const usernameToEmail = (username: string): string => `${username}@kaji.invalid`

export type AuthCreateErrorKind = 'username_taken' | 'weak_password' | 'other'

/**
 * auth.admin.createUser のエラーを分類する。
 * status 422 だけでは重複と断定できない（weak_password なども 422）ので、code だけで見る。
 */
export function classifyCreateUserError(error: { code?: string } | null | undefined): AuthCreateErrorKind {
  if (error?.code === 'email_exists' || error?.code === 'user_already_exists') return 'username_taken'
  if (error?.code === 'weak_password') return 'weak_password'
  return 'other'
}
