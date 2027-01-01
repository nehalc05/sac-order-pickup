import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, toApiError } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { useAuth } from '../auth/useAuth'

export default function OperatorChangePassword() {
  const { changePassword } = useAuth()
  const navigate = useNavigate()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (newPassword !== confirmPassword) {
      setError(new ApiError('VALIDATION_ERROR', 'New passwords do not match.', [
        { field: 'confirm_password', message: 'Must match the new password.' },
      ]))
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setNotice('Password changed.')
      navigate('/operator', { replace: true })
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-4">
      <h1 className="text-3xl">Change operator password</h1>
      <p className="text-sm text-muted">
        You must set a new password before using the operator tools.
      </p>
      <form className="card flex flex-col gap-3" onSubmit={handleSubmit}>
        <label className="flex flex-col gap-1">
          Current password
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="password"
            name="current_password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          New password (minimum 8 characters)
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="password"
            name="new_password"
            autoComplete="new-password"
            minLength={8}
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Confirm new password
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="password"
            name="confirm_password"
            autoComplete="new-password"
            minLength={8}
            required
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
        </label>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Saving...' : 'Change password'}
        </button>
        <ApiErrorNotice error={error} />
        {notice && <p role="status">{notice}</p>}
      </form>
    </main>
  )
}
