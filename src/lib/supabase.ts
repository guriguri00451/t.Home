import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/** env の読み取りはここだけ。どちらか欠けていたら null を返し、呼び出し側はデモモードとして扱う。 */
export function createSupabaseClient(env: { url?: string; anonKey?: string }): SupabaseClient | null {
  if (!env.url || !env.anonKey) return null
  return createClient(env.url, env.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  })
}

export const supabase = createSupabaseClient({
  url: import.meta.env.VITE_SUPABASE_URL,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
})
