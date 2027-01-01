import { useState } from 'react'
import { readError } from '../api/client'
import { useAuth } from '../auth/context'

export default function LogoutButton() {
  const { logout } = useAuth()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleClick() {
    setBusy(true)
    setError('')
    try {
      await logout()
    } catch (e) {
      setError(readError(e).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="btn" onClick={handleClick} disabled={busy}>Log out</button>
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </>
  )
}
