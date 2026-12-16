import type { ReactNode } from 'react'
import { LoginScreen } from '../features/login'
import { useAuth } from './AuthProvider'

/** セッションがあれば children、なければログイン画面。判定中は何も出さない（getSession はローカル読み出しなので一瞬）。 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  if (status === 'loading') return null
  return status === 'signedIn' ? <>{children}</> : <LoginScreen />
}
