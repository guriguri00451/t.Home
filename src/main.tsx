import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Root } from './App'
import { supabase } from './lib/supabase'
import { createRepository, SEED_PARENT_ID } from './repository'
import './index.css'

function createDemoRepositoryFor(actorMemberId: string) {
  return createRepository({ actorMemberId })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root supabaseClient={supabase} createDemoRepositoryFor={createDemoRepositoryFor} demoActorMemberId={SEED_PARENT_ID} />
  </StrictMode>,
)
