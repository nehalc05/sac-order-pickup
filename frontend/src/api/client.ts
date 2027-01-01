import axios, { AxiosError } from 'axios'

export interface ApiErrorDetail {
  field: string
  message: string
}

export interface ApiErrorBody {
  error: {
    code: string
    message: string
    details: ApiErrorDetail[]
  }
}

export interface ApiUser {
  id: number
  full_name: string
  email: string
  role: string
}

export interface AuthResponse {
  user: ApiUser
  csrf_token: string
}

export interface MeResponse extends AuthResponse {
  must_change_password: boolean
}

export interface OtpRequestResponse {
  status: 'sent'
}

export class ApiError extends Error {
  code: string
  details: ApiErrorDetail[]

  constructor(code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.details = details
  }
}

let csrfToken = ''

export function setCsrfToken(token: string) {
  csrfToken = token
}

export function clearCsrfToken() {
  csrfToken = ''
}

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
})

api.interceptors.request.use((config) => {
  const method = (config.method ?? 'get').toUpperCase()
  if (csrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    config.headers.set('X-CSRF-Token', csrfToken)
  }
  return config
})

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error
  }
  if (error instanceof AxiosError) {
    const data = error.response?.data as Partial<ApiErrorBody> | undefined
    const body = data?.error
    if (body && typeof body.code === 'string' && typeof body.message === 'string') {
      const details = Array.isArray(body.details) ? body.details : []
      return new ApiError(body.code, body.message, details)
    }
  }
  return new ApiError('INTERNAL_ERROR', 'Something went wrong. Please try again.')
}

export async function requestOtp(email: string): Promise<OtpRequestResponse> {
  try {
    const { data } = await api.post<OtpRequestResponse>('/auth/otp/request', { email })
    return data
  } catch (error) {
    throw toApiError(error)
  }
}

export async function verifyOtp(email: string, code: string): Promise<AuthResponse> {
  try {
    const { data } = await api.post<AuthResponse>('/auth/otp/verify', { email, code })
    setCsrfToken(data.csrf_token)
    return data
  } catch (error) {
    throw toApiError(error)
  }
}

export async function fetchMe(): Promise<MeResponse> {
  try {
    const { data } = await api.get<MeResponse>('/auth/me')
    setCsrfToken(data.csrf_token)
    return data
  } catch (error) {
    throw toApiError(error)
  }
}

export async function logout(): Promise<void> {
  try {
    await api.post('/auth/logout')
  } catch (error) {
    throw toApiError(error)
  } finally {
    clearCsrfToken()
  }
}
