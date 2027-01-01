import { createContext } from 'react'
import type { ApiUser, MeResponse } from '../api/client'

export interface AuthState {
  user: ApiUser | null
  mustChangePassword: boolean
  loading: boolean
  studentLogin: (email: string, code: string) => Promise<void>
  operatorLogin: (email: string, password: string) => Promise<MeResponse>
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)
