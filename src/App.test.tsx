import { render, screen } from '@testing-library/react'
import { App } from './App'
import { APP_NAME } from './config'
import { createRepository, SEED_PARENT_ID } from './repository'
import type { KeyValueStorage } from './repository'

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>()
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) }
}

describe('App', () => {
  it('renders the app name as a heading', async () => {
    const storage = memoryStorage()
    render(
      <App
        createRepositoryFor={(actorMemberId) => createRepository({ actorMemberId, storage })}
        initialActorMemberId={SEED_PARENT_ID}
      />,
    )
    expect(await screen.findByRole('heading', { name: APP_NAME })).toBeInTheDocument()
  })
})
