import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { z } from 'zod'
import { readError } from '../api/client'
import { requestOtp } from '../auth/authApi'
import { useAuth } from '../auth/context'
import Field from '../components/Field'

const emailSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('Enter a valid email address.'))
    .refine((v) => v.endsWith('@mail.jiit.ac.in'), 'Use your @mail.jiit.ac.in email.'),
})
const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') })

function EmailStep({ onSent }: { onSent: (email: string) => void }) {
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: '' },
  })

  const onSubmit = handleSubmit(async ({ email }) => {
    try {
      await requestOtp(email)
      onSent(email)
    } catch (error) {
      const { message, details } = readError(error)
      setError('email', { message: details.find((d) => d.field === 'email')?.message ?? message })
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <Field id="email" type="email" label="College email" autoComplete="email" error={errors.email?.message} {...register('email')} />
      <button type="submit" className="btn-primary" disabled={isSubmitting}>
        {isSubmitting ? 'Sending…' : 'Send code'}
      </button>
    </form>
  )
}

function CodeStep({ email, onBack }: { email: string; onBack: () => void }) {
  const { verifyOtp } = useAuth()
  const [notice, setNotice] = useState('')
  const [sending, setSending] = useState(false)
  const { register, handleSubmit, setError, clearErrors, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(codeSchema),
    defaultValues: { code: '' },
  })

  const onSubmit = handleSubmit(async ({ code }) => {
    try {
      await verifyOtp({ email, code })
    } catch (error) {
      setError('root', { message: readError(error).message })
    }
  })

  async function resend() {
    setSending(true)
    setNotice('')
    clearErrors()
    try {
      await requestOtp(email)
      setNotice('Code requested. Check your inbox.')
    } catch (error) {
      setError('root', { message: readError(error).message })
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <p>Enter the code sent to {email}. It works for 10 minutes.</p>
      <Field id="code" label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} error={errors.code?.message} {...register('code')} />
      {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="submit" className="btn-primary" disabled={isSubmitting}>
        {isSubmitting ? 'Checking…' : 'Log in'}
      </button>
      <button type="button" className="btn underline" onClick={resend} disabled={sending}>Send a new code</button>
      <button type="button" className="btn underline" onClick={onBack}>Use a different email</button>
    </form>
  )
}

export default function LoginPage() {
  const { user } = useAuth()
  const location = useLocation()
  const from: string | undefined = location.state?.from
  const isRegister = location.pathname === '/register'
  const [email, setEmail] = useState('')

  if (user) return <Navigate to={user.role === 'operator' ? '/operator' : (from ?? '/shop')} replace />

  return (
    <section className="mx-auto flex max-w-sm flex-col gap-4">
      <h1 className="text-3xl">{isRegister ? 'Create account' : 'Log in'}</h1>
      {email ? <CodeStep email={email} onBack={() => setEmail('')} /> : <EmailStep onSent={setEmail} />}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <Link to="/welcome" className="underline">Back to role selection</Link>
        {isRegister ? (
          <Link to="/login" className="underline">Already have an account? Log in</Link>
        ) : (
          <Link to="/register" className="underline">Create account</Link>
        )}
      </div>
    </section>
  )
}
