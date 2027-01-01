import { createContext, useContext } from 'react'
import type { LoginInput, RegisterInput, User } from './authApi'

export type Auth = {
  user: User | null
  status: 'loading' | 'ready' | 'error'
  login: (input: LoginInput) => Promise<User>
  register: (input: RegisterInput) => Promise<User>
  logout: () => Promise<void>
  retry: () => void
}

export const AuthContext = createContext<Auth | null>(null)

export function useAuth() {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth must be used inside AuthProvider')
  return auth
}
