import { NavLink, Outlet } from 'react-router-dom'
import LogoutButton from '../components/LogoutButton'
import ThemeToggle from '../components/ThemeToggle'

const links = [
  { to: '/operator', label: 'Orders' },
  { to: '/operator/counter-sale', label: 'Counter sale' },
  { to: '/operator/products', label: 'Products' },
  { to: '/operator/inventory', label: 'Inventory' },
  { to: '/operator/sales', label: 'Sales' },
]

export default function OperatorLayout() {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <aside className="flex flex-col gap-4 border-line bg-surface p-4 md:border-r">
        <div className="flex items-center justify-between">
          <span className="font-display text-xl font-bold">SAC Counter</span>
          <ThemeToggle />
        </div>
        <nav aria-label="Operator" className="flex flex-wrap gap-2 md:flex-col">
          {links.map(({ to, label }) => (
            <NavLink key={to} to={to} end className={({ isActive }) => `btn md:justify-start ${isActive ? 'bg-brand' : ''}`}>
              {label}
            </NavLink>
          ))}
        </nav>
        <LogoutButton />
      </aside>
      <main className="p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  )
}
