import { LogOut } from 'lucide-react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import ThemeToggle from '../components/ThemeToggle'
import { useAuth } from '../auth/useAuth'

const links = [
  { to: '/operator', label: 'Orders' },
  { to: '/operator/counter-sale', label: 'Counter sale' },
  { to: '/operator/products', label: 'Products' },
  { to: '/operator/inventory', label: 'Inventory' },
  { to: '/operator/sales', label: 'Sales' },
]

export default function OperatorLayout() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()

  async function handleLogout() {
    await signOut()
    navigate('/operator/login')
  }

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <aside className="flex flex-col gap-4 border-line bg-surface p-4 md:border-r">
        <div className="flex items-center justify-between">
          <span className="font-display text-xl font-bold">SAC Counter</span>
          <ThemeToggle />
        </div>
        <p className="text-sm text-muted">{user?.email}</p>
        <nav aria-label="Operator" className="flex flex-wrap gap-2 md:flex-col">
          {links.map(({ to, label }) => (
            <NavLink key={to} to={to} end className={({ isActive }) => `btn md:justify-start ${isActive ? 'bg-brand' : ''}`}>
              {label}
            </NavLink>
          ))}
        </nav>
        <button type="button" className="btn border border-line bg-surface md:justify-start" onClick={handleLogout}>
          <LogOut size={18} />
          Log out
        </button>
      </aside>
      <main className="p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  )
}
