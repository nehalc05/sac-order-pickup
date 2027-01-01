import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { requestOtp, toApiError } from '../api/client'
import type { ApiError } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { useAuth } from '../auth/useAuth'

export default function StudentEntry({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { studentLogin } = useAuth()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleRequestOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await requestOtp(email.trim())
      setCode('')
      setStep('code')
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await studentLogin(email.trim(), code.trim())
      const from = (location.state as { from?: string } | null)?.from
      navigate(from && from !== '/login' && from !== '/register' ? from : '/', { replace: true })
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  function changeEmail() {
    setError(null)
    setCode('')
    setStep('email')
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">{mode === 'login' ? 'Student log in' : 'Create account'}</h1>
      <div className="card bg-soft flex flex-col gap-3">
        <p>Students use their college email and a one-time code to access SAC.</p>
        {step === 'email' ? (
          <form className="flex flex-col gap-3" onSubmit={handleRequestOtp}>
            <label className="flex flex-col gap-1">
              College email
              <input
                className="min-h-11 rounded-xl border border-line bg-surface px-4"
                type="email"
                name="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Sending code...' : 'Send code'}
            </button>
          </form>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={handleVerifyOtp}>
            <p>We sent a 6-digit code to {email}.</p>
            <label className="flex flex-col gap-1">
              Login code
              <input
                className="min-h-11 rounded-xl border border-line bg-surface px-4"
                type="text"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Verifying...' : 'Verify code'}
            </button>
            <button className="btn border border-line bg-surface" type="button" onClick={changeEmail} disabled={busy}>
              Use a different email
            </button>
          </form>
        )}
        <ApiErrorNotice error={error} />
        <Link className="btn" to={mode === 'login' ? '/register' : '/login'}>
          {mode === 'login' ? 'Create account' : 'Already have an account? Log in'}
        </Link>
        <Link to="/welcome" className="text-sm underline">Back to role selection</Link>
      </div>
    </section>
  )
}
