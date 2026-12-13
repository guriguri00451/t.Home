import { render, screen } from '@testing-library/react'
import { App } from './App'
import { APP_NAME } from './config'

describe('App', () => {
  it('renders the app name as a heading', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: APP_NAME })).toBeInTheDocument()
  })
})
