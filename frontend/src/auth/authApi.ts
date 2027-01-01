import { api } from '../api/client'

export type User = {
  id: number
  full_name: string
  email: string
  role: 'student' | 'operator'
}

export type Session = { user: User; csrf_token: string }

export type LoginInput = { email: string; password: string }
export type RegisterInput = LoginInput & { full_name: string }

export const getMe = async () => (await api.get<Session>('/auth/me')).data
export const login = async (input: LoginInput) => (await api.post<Session>('/auth/login', input)).data
export const register = async (input: RegisterInput) => (await api.post<Session>('/auth/register', input)).data
export const logout = async () => {
  await api.post('/auth/logout')
}
