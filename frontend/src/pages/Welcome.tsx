import { GraduationCap, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import ThemeToggle from '../components/ThemeToggle'

export default function Welcome() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col p-4">
      <header className="flex items-center justify-between gap-3">
        <Link to="/welcome" className="font-display text-xl font-bold">SAC Order &amp; Pickup</Link>
        <ThemeToggle />
      </header>

      <section className="flex flex-1 flex-col justify-center gap-6 py-10">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="text-3xl sm:text-4xl">Welcome to SAC Order &amp; Pickup</h1>
          <p className="text-muted">Choose how you want to continue.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <article className="card bg-soft flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand">
                <GraduationCap size={24} />
              </span>
              <div>
                <h2 className="text-xl">Student</h2>
                <p className="text-sm text-muted">Order stationery and print PDFs.</p>
              </div>
            </div>
            <p className="text-sm text-muted">
              Use your college email and a one-time code to log in or create your account.
            </p>
            <Link to="/login" className="btn btn-primary mt-auto">Student Login</Link>
          </article>

          <article className="card bg-soft flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface">
                <ShieldCheck size={24} />
              </span>
              <div>
                <h2 className="text-xl">Operator</h2>
                <p className="text-sm text-muted">Counter, orders and inventory.</p>
              </div>
            </div>
            <p className="text-sm text-muted">
              Manage the order queue, counter sales, products and stock with your operator account.
            </p>
            <Link to="/operator/login" className="btn border border-line bg-surface mt-auto">Operator Login</Link>
          </article>
        </div>
      </section>

      <footer className="text-center text-sm text-muted">
        <Link to="/" className="underline">Browse the student shop</Link>
      </footer>
    </main>
  )
}
