import { FileUp, Package, ShoppingCart, Store } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/context'
import LogoutButton from '../components/LogoutButton'
import PageTransition from '../components/PageTransition'
import ThemeToggle from '../components/ThemeToggle'

const links = [
  { to: '/shop', label: 'Shop', icon: Store },
  { to: '/upload', label: 'Print', icon: FileUp },
  { to: '/cart', label: 'Cart', icon: ShoppingCart },
  { to: '/orders/current', label: 'Order', icon: Package },
]

export default function StudentLayout() {
  const { user } = useAuth()

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <header className="flex items-center justify-between gap-3 border-b-[3px] border-ink bg-surface p-4">
        <Link to="/" className="font-display text-xl font-bold">SAC Order &amp; Pickup</Link>
        <div className="flex gap-2">
          {user ? <LogoutButton /> : <Link to="/login" className="btn">Log in</Link>}
          <ThemeToggle />
        </div>
      </header>
      <main className="flex-1 p-4">
        <PageTransition><Outlet /></PageTransition>
      </main>
      <nav aria-label="Main" className="sticky bottom-0 grid grid-cols-4 gap-2 border-t-[3px] border-ink bg-surface p-2">
        {links.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end className={({ isActive }) => `btn px-2 ${isActive ? 'bg-ink text-bg' : ''}`}>
            <Icon size={20} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
