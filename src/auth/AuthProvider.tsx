import type { SupabaseClient } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'

export type AuthStatus = 'loading' | 'signedIn' | 'signedOut'

interface AuthValue {
  status: AuthStatus
  client: SupabaseClient
}

const AuthContext = createContext<AuthValue | null>(null)

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth は AuthProvider の内側で使う必要があります')
  return value
}

interface Props {
  children: ReactNode
  /** テスト用の差し替え口。省略時は本物のクライアント（null＝デモモードなので呼び出し側で AuthProvider を使わない） */
  client?: SupabaseClient
}

/**
 * セッション状態を持つ。
 * - 起動時は getSession()（ローカル保存の読み出し）だけで判定し、ネットワークを待たない
 * - 署名済み→未署名に戻すのは SIGNED_OUT だけ。トークン更新の fetch 失敗などでは戻さない
 *   （電波が悪いだけでログアウト扱いになるのを防ぐ）
 */
export function AuthProvider({ children, client = supabase ?? undefined }: Props) {
  if (!client) throw new Error('Supabase が未設定です（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）')
  return <AuthSession client={client}>{children}</AuthSession>
}

function AuthSession({ client, children }: { client: SupabaseClient; children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')

  useEffect(() => {
    let isActive = true
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') setStatus('signedOut')
      else if (session) setStatus('signedIn')
      // それ以外（session なしの INITIAL_SESSION や更新失敗）では状態を変えない
    })
    client.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!isActive) return
        // onAuthStateChange が先に確定させていたら上書きしない
        setStatus((current) => (current !== 'loading' ? current : session ? 'signedIn' : 'signedOut'))
      })
      .catch(() => {
        if (isActive) setStatus((current) => (current === 'loading' ? 'signedOut' : current))
      })
    return () => {
      isActive = false
      data.subscription.unsubscribe()
    }
  }, [client])

  return <AuthContext.Provider value={{ status, client }}>{children}</AuthContext.Provider>
}
