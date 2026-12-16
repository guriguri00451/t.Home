import { useCallback, useMemo } from 'react'
import { App } from '../App'
import { SupabaseRepository } from '../repository/supabase/SupabaseRepository'
import { useAuth } from './AuthProvider'

/** ログイン後の本体。操作メンバーは SupabaseRepository が auth user から決める（切り替えはない）。 */
export function SupabaseApp() {
  const { client } = useAuth()
  const repository = useMemo(() => new SupabaseRepository(client), [client])
  const createRepositoryFor = useCallback(() => repository, [repository])
  const signOut = useCallback(() => void client.auth.signOut(), [client])
  return <App createRepositoryFor={createRepositoryFor} initialActorMemberId="" canSwitchActor={false} onSignOut={signOut} />
}
