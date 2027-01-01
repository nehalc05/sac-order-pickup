import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  changePassword as apiChangePassword,
  fetchMe,
  loginOperator as apiLoginOperator,
  logout as apiLogout,
  verifyOtp,
} from '../api/client'
import type { ApiUser, MeResponse } from '../api/client'
import { AuthContext } from './AuthContext'
import type { AuthState } from './AuthContext'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ApiUser | null>(null)
  const [mustChangePassword, setMustChangePassword] = useState(false)
  const [loading, setLoading] = useState(true)

  async function refresh() {
    try {
      const me = await fetchMe()
      setUser(me.user)
      setMustChangePassword(me.must_change_password)
    } catch {
      setUser(null)
      setMustChangePassword(false)
    }
  }

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const me = await fetchMe()
        if (active) {
          setUser(me.user)
          setMustChangePassword(me.must_change_password)
        }
      } catch {
        if (active) {
          setUser(null)
          setMustChangePassword(false)
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  const value: AuthState = {
    user,
    mustChangePassword,
    loading,
    async studentLogin(email: string, code: string) {
      const auth = await verifyOtp(email, code)
      setUser(auth.user)
      setMustChangePassword(false)
    },
    async operatorLogin(email: string, password: string): Promise<MeResponse> {
      await apiLoginOperator(email, password)
      const me = await fetchMe()
      setUser(me.user)
      setMustChangePassword(me.must_change_password)
      return me
    },
    async changePassword(currentPassword: string, newPassword: string) {
      await apiChangePassword({
        current_password: currentPassword,
        new_password: newPassword,
      })
      const me = await fetchMe()
      setUser(me.user)
      setMustChangePassword(me.must_change_password)
    },
    async signOut() {
      try {
        await apiLogout()
      } finally {
        setUser(null)
        setMustChangePassword(false)
      }
    },
    refresh,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
