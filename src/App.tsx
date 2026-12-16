import { useMemo, useState } from 'react'
import { Shell } from './components/Shell'
import { RepositoryProvider } from './hooks'
import type { Repository } from './repository'

interface Props {
  /** 操作メンバーごとの Repository を作る。実装の選択は main.tsx 側（画面は実装を知らない） */
  createRepositoryFor: (actorMemberId: string) => Repository
  initialActorMemberId: string
}

export function App({ createRepositoryFor, initialActorMemberId }: Props) {
  const [actorMemberId, setActorMemberId] = useState(initialActorMemberId)
  const repository = useMemo(() => createRepositoryFor(actorMemberId), [createRepositoryFor, actorMemberId])

  return (
    <RepositoryProvider repository={repository}>
      <Shell key={actorMemberId} onSelectActor={setActorMemberId} />
    </RepositoryProvider>
  )
}
