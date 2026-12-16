import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { createRepository, SEED_PARENT_ID } from './repository'
import './index.css'

function createRepositoryFor(actorMemberId: string) {
  return createRepository({ actorMemberId })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App createRepositoryFor={createRepositoryFor} initialActorMemberId={SEED_PARENT_ID} />
  </StrictMode>,
)
