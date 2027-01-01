import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { toApiError } from '../api/client'
import type { ApiError } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import ThemeToggle from '../components/ThemeToggle'
import { useAuth } from '../auth/useAuth'

export default function OperatorLogin() {
  const { operatorLogin } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const me = await operatorLogin(email.trim(), password)
      const from = (location.state as { from?: string } | null)?.from
      if (me.must_change_password) {
        navigate('/operator/change-password', { replace: true })
      } else {
        navigate(from && from.startsWith('/operator') && from !== '/operator/login' ? from : '/operator', {
          replace: true,
        })
      }
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl">Operator log in</h1>
        <ThemeToggle />
      </div>
      <form className="card flex flex-col gap-3" onSubmit={handleSubmit}>
        <label className="flex flex-col gap-1">
          Operator email
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="email"
            name="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Password
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Signing in...' : 'Log in'}
        </button>
        <ApiErrorNotice error={error} />
      </form>
      <div className="flex flex-wrap gap-4">
        <Link to="/welcome" className="text-sm underline">Back to role selection</Link>
        <Link to="/" className="text-sm underline">Student area</Link>
      </div>
    </main>
  )
}
