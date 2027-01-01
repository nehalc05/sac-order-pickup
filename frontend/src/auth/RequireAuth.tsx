import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './useAuth'

export default function RequireAuth({
  role,
  children,
}: {
  role: 'student' | 'operator'
  children: ReactNode
}) {
  const { user, mustChangePassword, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return <p className="p-4">Checking session...</p>
  }
  if (!user) {
    return (
      <Navigate
        to={role === 'operator' ? '/operator/login' : '/login'}
        replace
        state={{ from: location.pathname }}
      />
    )
  }
  if (user.role !== role) {
    return <Navigate to={role === 'operator' ? '/' : '/operator'} replace />
  }
  if (role === 'operator' && mustChangePassword && location.pathname !== '/operator/change-password') {
    return <Navigate to="/operator/change-password" replace />
  }
  return <>{children}</>
}
