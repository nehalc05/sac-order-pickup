import { FileText, FileUp, LogOut, ShoppingCart, Store } from 'lucide-react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import ThemeToggle from '../components/ThemeToggle'
import { useAuth } from '../auth/useAuth'

const links = [
  { to: '/', label: 'Shop', icon: Store },
  { to: '/upload', label: 'Print', icon: FileUp },
  { to: '/cart', label: 'Cart', icon: ShoppingCart },
  { to: '/orders/current', label: 'Order', icon: FileText },
]

export default function StudentLayout() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()

  async function handleLogout() {
    await signOut()
    navigate('/')
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <header className="flex items-center justify-between gap-3 p-4">
        <Link to="/" className="font-display text-xl font-bold">SAC Order &amp; Pickup</Link>
        <div className="flex items-center gap-2">
          {user ? (
            <>
              <span className="text-sm text-muted">{user.full_name}</span>
              <button type="button" className="btn border border-line bg-surface" onClick={handleLogout}>
                <LogOut size={18} />
                Log out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn">Log in</Link>
              <Link to="/register" className="btn">Create account</Link>
            </>
          )}
          <ThemeToggle />
        </div>
      </header>
      <main className="flex-1 p-4">
        <Outlet />
      </main>
      <nav aria-label="Main" className="sticky bottom-0 grid grid-cols-4 gap-2 border-t border-line bg-surface p-2">
        {links.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `btn ${isActive ? 'bg-brand' : ''}`}>
            <Icon size={20} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
