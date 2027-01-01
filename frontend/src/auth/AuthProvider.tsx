import { useEffect, useState, type ReactNode } from 'react'
import { readError, setCsrfToken, setSessionExpiredHandler } from '../api/client'
import * as authApi from './authApi'
import { AuthContext, type Auth } from './context'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<authApi.User | null>(null)
  const [status, setStatus] = useState<Auth['status']>('loading')
  const [attempt, setAttempt] = useState(0)

  function start(session: authApi.Session) {
    setCsrfToken(session.csrf_token)
    setUser(session.user)
    setStatus('ready')
    return session.user
  }

  function end() {
    setCsrfToken(null)
    setUser(null)
  }

  useEffect(() => {
    setSessionExpiredHandler(end)
    let cancelled = false
    authApi
      .getMe()
      .then((session) => {
        if (!cancelled) start(session)
      })
      .catch((error) => {
        if (!cancelled) setStatus(readError(error).code === 'NOT_AUTHENTICATED' ? 'ready' : 'error')
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const auth: Auth = {
    user,
    status,
    login: async (input) => start(await authApi.login(input)),
    register: async (input) => start(await authApi.register(input)),
    logout: async () => {
      await authApi.logout()
      end()
    },
    retry: () => {
      setStatus('loading')
      setAttempt((n) => n + 1)
    },
  }

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>
}
