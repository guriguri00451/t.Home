// Supabase Edge Function（Deno）。アカウント発行・パスワード再設定。
// 判定ロジックは rules.ts に置き、ここは I/O（認証・DB・auth.admin）だけを担当する。
import { createClient } from 'npm:@supabase/supabase-js@2'
import { authorize, classifyCreateUserError, parseRequest, usernameToEmail, type MemberRow, type RuleErrorCode } from './rules.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type ErrorCode = RuleErrorCode | 'unauthorized' | 'method_not_allowed' | 'username_taken' | 'internal_error'

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  invalid_request: 400,
  invalid_username: 400,
  invalid_password: 400,
  invalid_member_id: 400,
  unauthorized: 401,
  method_not_allowed: 405,
  forbidden: 403,
  already_has_account: 409,
  no_account: 409,
  username_taken: 409,
  internal_error: 500,
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

// 内部の詳細・スタックは返さない。コードと短い日本語メッセージだけ
function errorResponse(code: ErrorCode, message: string): Response {
  return json({ error: { code, message } }, STATUS_BY_CODE[code])
}

const INTERNAL_ERROR_MESSAGE = 'サーバーでエラーが起きました。しばらくしてからもう一度お試しください'

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS })
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 'POST で呼び出してください')

  try {
    return await handle(req)
  } catch (error) {
    // キーやスタックが混ざり得るので、メッセージ本文は出さず種別だけログに残す
    console.error('admin-account failed:', error instanceof Error ? error.name : typeof error)
    return errorResponse('internal_error', INTERNAL_ERROR_MESSAGE)
  }
})

async function handle(req: Request): Promise<Response> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('admin-account: required env is missing')
    return errorResponse('internal_error', INTERNAL_ERROR_MESSAGE)
  }

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return errorResponse('unauthorized', 'ログインしてからお試しください')

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return errorResponse('invalid_request', 'リクエストの形式が正しくありません')
  }
  const parsed = parseRequest(body)
  if (!parsed.ok) return errorResponse(parsed.code, parsed.message)
  const request = parsed.request

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // JWT の検証は Auth サーバーに任せる（署名・期限を自前で見ない）
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  if (userError || !userData.user) return errorResponse('unauthorized', 'ログインしてからお試しください')

  const callerResult = await admin
    .from('members')
    .select('household_id, role, is_active, user_id')
    .eq('user_id', userData.user.id)
    .maybeSingle()
  const targetResult = await admin
    .from('members')
    .select('household_id, role, is_active, user_id')
    .eq('id', request.memberId)
    .maybeSingle()
  if (callerResult.error || targetResult.error) {
    console.error('admin-account: members lookup failed')
    return errorResponse('internal_error', INTERNAL_ERROR_MESSAGE)
  }

  const decision = authorize(
    request.action,
    callerResult.data as MemberRow | null,
    targetResult.data as MemberRow | null,
  )
  if (!decision.ok) return errorResponse(decision.code, decision.message)
  const target = targetResult.data as MemberRow

  if (request.action === 'reset_password') {
    const { error } = await admin.auth.admin.updateUserById(target.user_id!, { password: request.password })
    if (error) {
      console.error('admin-account: updateUserById failed')
      return errorResponse('internal_error', INTERNAL_ERROR_MESSAGE)
    }
    return json({ ok: true }, 200)
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: usernameToEmail(request.username),
    password: request.password,
    email_confirm: true,
  })
  if (createError || !created.user) {
    const kind = classifyCreateUserError(createError)
    if (kind === 'username_taken') {
      return errorResponse('username_taken', 'このユーザー名はすでに使われています。別の名前にしてください')
    }
    if (kind === 'weak_password') {
      return errorResponse('invalid_password', 'パスワードが弱すぎます。別のパスワードにしてください')
    }
    console.error('admin-account: createUser failed')
    return errorResponse('internal_error', INTERNAL_ERROR_MESSAGE)
  }

  // user_id is null を条件に入れて、同時 create の競合で別ユーザーを上書きしない
  const { data: linked, error: linkError } = await admin
    .from('members')
    .update({ user_id: created.user.id })
    .eq('id', request.memberId)
    .is('user_id', null)
    .select('id')
  if (linkError || !linked || linked.length !== 1) {
    // 紐づけ失敗時は孤児の auth ユーザーを残さない
    const { error: deleteError } = await admin.auth.admin.deleteUser(created.user.id)
    if (deleteError) console.error('admin-account: rollback deleteUser failed')
    if (!linkError) return errorResponse('already_has_account', 'このメンバーにはすでにアカウントがあります')
    console.error('admin-account: members link failed')
    return errorResponse('internal_error', INTERNAL_ERROR_MESSAGE)
  }
  return json({ ok: true }, 200)
}
