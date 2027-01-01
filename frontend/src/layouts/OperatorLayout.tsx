import { NavLink, Outlet } from 'react-router-dom'
import LogoutButton from '../components/LogoutButton'
import PageTransition from '../components/PageTransition'
import ThemeToggle from '../components/ThemeToggle'
import { getInventory } from '../operator/stockApi'
import { usePolled } from '../operator/usePolled'

const links = [
  { to: '/operator', label: 'Orders' },
  { to: '/operator/counter-sale', label: 'Counter sale' },
  { to: '/operator/products', label: 'Products' },
  { to: '/operator/inventory', label: 'Inventory' },
  { to: '/operator/sales', label: 'Sales' },
]

export default function OperatorLayout() {
  const low = usePolled('low-stock', getInventory).data?.low_stock_count ?? 0

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <aside className="flex flex-col gap-4 border-ink bg-surface p-4 md:border-r-[3px]">
        <div className="flex items-center justify-between">
          <span className="font-display text-xl font-bold">SAC Counter</span>
          <ThemeToggle />
        </div>
        <nav aria-label="Operator" className="flex flex-wrap gap-2 md:flex-col">
          {links.map(({ to, label }) => (
            <NavLink key={to} to={to} end className={({ isActive }) => `btn md:justify-start ${isActive ? 'bg-ink text-bg' : ''}`}>
              {label}
              {label === 'Inventory' && low > 0 && (
                <span className="rounded-full border border-current px-2 text-sm" aria-label={`${low} low on stock`}>{low}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <LogoutButton />
      </aside>
      <main className="p-4 md:p-8">
        <PageTransition><Outlet /></PageTransition>
      </main>
    </div>
  )
}
