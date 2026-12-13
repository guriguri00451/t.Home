import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import type { Repository } from '../repository'

const RepositoryContext = createContext<Repository | null>(null)

export function RepositoryProvider({ repository, children }: { repository: Repository; children: ReactNode }) {
  return <RepositoryContext.Provider value={repository}>{children}</RepositoryContext.Provider>
}

export function useRepository(): Repository {
  const repository = useContext(RepositoryContext)
  if (!repository) throw new Error('useRepository は RepositoryProvider の内側で使ってください')
  return repository
}
