import axios, { AxiosError } from 'axios'

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
  withCredentials: true,
})

let csrfToken: string | null = null
let onExpired = () => {}

export function setCsrfToken(token: string | null) {
  csrfToken = token
}

export function setSessionExpiredHandler(handler: () => void) {
  onExpired = handler
}

api.interceptors.request.use((config) => {
  const method = config.method?.toUpperCase() ?? 'GET'
  if (csrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    config.headers.set('X-CSRF-Token', csrfToken)
  }
  return config
})

api.interceptors.response.use(undefined, (error: AxiosError) => {
  // On these, 401 means a wrong code or password, not an expired session
  const wrongSecret = ['/auth/login', '/auth/otp/verify', '/auth/change-password']
  if (error.response?.status === 401 && !wrongSecret.includes(error.config?.url ?? '')) onExpired()
  return Promise.reject(error)
})

type ErrorBody = {
  error?: { code: string; message: string; details?: { field: string; message: string }[] }
}

export function readError(error: unknown) {
  const body = axios.isAxiosError<ErrorBody>(error) ? error.response?.data?.error : undefined
  return {
    code: body?.code,
    message: body?.message ?? 'Couldn’t reach the server. Check your connection and try again.',
    details: body?.details ?? [],
  }
}
