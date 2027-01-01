import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import type { User } from './authApi'
import { useAuth } from './context'

export default function RequireRole({ role }: { role: User['role'] }) {
  const { user, status, retry, mustChangePassword } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <p className="p-4">Checking your login…</p>

  if (status === 'error') {
    return (
      <div className="flex flex-col items-start gap-3 p-4">
        <p role="alert">Couldn’t reach the server.</p>
        <button type="button" className="btn-primary" onClick={retry}>Try again</button>
      </div>
    )
  }

  if (!user) {
    const to = role === 'operator' ? '/operator/login' : '/login'
    return <Navigate to={to} replace state={{ from: location.pathname }} />
  }

  if (user.role !== role) {
    return (
      <div className="flex flex-col items-start gap-3 p-4">
        <p>Your account can’t open this page.</p>
        <Link to="/shop" className="btn-primary">Go to the shop</Link>
      </div>
    )
  }

  if (role === 'operator' && mustChangePassword && location.pathname !== '/operator/change-password') {
    return <Navigate to="/operator/change-password" replace />
  }

  return <Outlet />
}
