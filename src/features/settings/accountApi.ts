import type { SupabaseClient } from '@supabase/supabase-js'
import { useMemo } from 'react'
import { useAuth } from '../../auth'
// Deno 依存のない純粋関数なので画面からも再利用する（検査ロジックを二重に持たない）
import { validatePassword, validateUsername } from '../../../supabase/functions/admin-account/rules'

export { validatePassword, validateUsername }

export interface AccountActions {
  signOut: () => Promise<void>
  createAccount: (memberId: string, username: string, password: string) => Promise<void>
  resetPassword: (memberId: string, password: string) => Promise<void>
}

const MESSAGE_BY_CODE: Record<string, string> = {
  username_taken: 'このユーザー名はすでに使われているよ。別の名前にしてね',
  invalid_username: 'ユーザー名は半角の小文字英数字・「_」「-」で3〜20文字にしてね',
  invalid_password: 'パスワードが使えないよ（短すぎる・長すぎる・弱すぎるのどれか）。別のものにしてね',
  already_has_account: 'このメンバーにはすでにアカウントがあるよ。画面を開き直してね',
  no_account: 'このメンバーにはまだアカウントがないよ。画面を開き直してね',
  forbidden: 'この操作は親だけができるよ',
  unauthorized: 'ログインし直してからもう一度試してね',
  invalid_member_id: 'メンバーの指定が正しくないよ',
  invalid_request: 'リクエストの形式が正しくないよ',
}
const FALLBACK_MESSAGE = 'うまくいかなかったよ。少し待ってからもう一度試してね'

/** Edge Function のエラー応答（{ error: { code } }）を日本語の文にする。応答が読めないときは通信失敗として扱う */
async function toAccountErrorMessage(error: unknown): Promise<string> {
  const response = (error as { context?: unknown } | null)?.context
  if (response instanceof Response) {
    try {
      const body = (await response.json()) as { error?: { code?: string } }
      const code = body.error?.code
      if (code && MESSAGE_BY_CODE[code]) return MESSAGE_BY_CODE[code]
    } catch {
      // 本文が JSON でなければ下の既定文言にする
    }
    return FALLBACK_MESSAGE
  }
  return '通信できなかったよ。電波を確認してもう一度試してね'
}

async function invokeAdminAccount(client: SupabaseClient, body: Record<string, string>): Promise<void> {
  const { error } = await client.functions.invoke('admin-account', { body })
  if (error) throw new Error(await toAccountErrorMessage(error))
}

/** デモモード（AuthProvider なし）では null。useAuth は Provider 外で throw するので、ここで吸収する */
export function useAccountActions(): AccountActions | null {
  let client: SupabaseClient | null = null
  try {
    client = useAuth().client
  } catch {
    // AuthProvider の外＝デモモード。アカウント操作は出さない
  }
  return useMemo(
    () =>
      client && {
        signOut: async () => {
          const { error } = await client.auth.signOut()
          if (error) throw new Error('ログアウトできなかったよ。もう一度試してね')
        },
        createAccount: (memberId, username, password) =>
          invokeAdminAccount(client, { action: 'create', member_id: memberId, username, password }),
        resetPassword: (memberId, password) =>
          invokeAdminAccount(client, { action: 'reset_password', member_id: memberId, password }),
      },
    [client],
  )
}
