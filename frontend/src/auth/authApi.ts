import { api } from '../api/client'

export type User = {
  id: number
  full_name: string
  email: string
  role: 'student' | 'operator'
}

export type Session = { user: User; csrf_token: string; must_change_password?: boolean }

export type LoginInput = { email: string; password: string }
export type OtpInput = { email: string; code: string }
export type PasswordInput = { current_password: string; new_password: string }

export const getMe = async () => (await api.get<Session>('/auth/me')).data
export const requestOtp = async (email: string) => {
  await api.post('/auth/otp/request', { email })
}
export const verifyOtp = async (input: OtpInput) => (await api.post<Session>('/auth/otp/verify', input)).data
export const login = async (input: LoginInput) => (await api.post<Session>('/auth/login', input)).data
export const changePassword = async (input: PasswordInput) => {
  await api.post('/auth/change-password', input)
}
export const logout = async () => {
  await api.post('/auth/logout')
}
