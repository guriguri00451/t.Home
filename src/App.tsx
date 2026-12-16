import type { SupabaseClient } from '@supabase/supabase-js'
import { useMemo, useState } from 'react'
import { AuthGate, AuthProvider, SupabaseApp } from './auth'
import { Shell } from './components/Shell'
import { RepositoryProvider } from './hooks'
import type { Repository } from './repository'

interface Props {
  /** 操作メンバーごとの Repository を作る。実装の選択は main.tsx 側（画面は実装を知らない） */
  createRepositoryFor: (actorMemberId: string) => Repository
  initialActorMemberId: string
  /** false なら（Supabase モード）メンバー切替とデモ表示を出さない */
  canSwitchActor?: boolean
  onSignOut?: () => void
}

export function App({ createRepositoryFor, initialActorMemberId, canSwitchActor = true, onSignOut }: Props) {
  const [actorMemberId, setActorMemberId] = useState(initialActorMemberId)
  const repository = useMemo(() => createRepositoryFor(actorMemberId), [createRepositoryFor, actorMemberId])

  return (
    <RepositoryProvider repository={repository}>
      <Shell key={actorMemberId} onSelectActor={canSwitchActor ? setActorMemberId : undefined} onSignOut={onSignOut} />
    </RepositoryProvider>
  )
}

interface RootProps {
  /** null ならデモモード（env 判定は lib/supabase.ts だけが持つ） */
  supabaseClient: SupabaseClient | null
  createDemoRepositoryFor: (actorMemberId: string) => Repository
  demoActorMemberId: string
}

export function Root({ supabaseClient, createDemoRepositoryFor, demoActorMemberId }: RootProps) {
  if (!supabaseClient) {
    return <App createRepositoryFor={createDemoRepositoryFor} initialActorMemberId={demoActorMemberId} />
  }
  return (
    <AuthProvider client={supabaseClient}>
      <AuthGate>
        <SupabaseApp />
      </AuthGate>
    </AuthProvider>
  )
}
