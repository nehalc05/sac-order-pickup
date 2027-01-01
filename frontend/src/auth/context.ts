import { createContext, useContext } from 'react'
import type { LoginInput, OtpInput, PasswordInput, User } from './authApi'

export type Auth = {
  user: User | null
  status: 'loading' | 'ready' | 'error'
  login: (input: LoginInput) => Promise<User>
  verifyOtp: (input: OtpInput) => Promise<User>
  mustChangePassword: boolean
  changePassword: (input: PasswordInput) => Promise<void>
  logout: () => Promise<void>
  retry: () => void
}

export const AuthContext = createContext<Auth | null>(null)

export function useAuth() {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth must be used inside AuthProvider')
  return auth
}
