import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { z } from 'zod'
import { readError } from '../api/client'
import { useAuth } from '../auth/context'
import Field from '../components/Field'
import PasswordField from '../components/PasswordField'

const schema = z.object({
  email: z.string().trim().pipe(z.email('Enter a valid email address.')),
  password: z.string().min(1, 'Enter your password.'),
})

export default function OperatorLoginPage() {
  const { user, login, logout } = useAuth()
  const from: string | undefined = useLocation().state?.from
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })

  if (user?.role === 'operator') return <Navigate to={from ?? '/operator'} replace />

  const onSubmit = handleSubmit(async (values) => {
    try {
      await login(values)
    } catch (error) {
      setError('root', { message: readError(error).message })
    }
  })

  return (
    <section className="mx-auto flex max-w-sm flex-col gap-4">
      <h1 className="text-3xl">Operator log in</h1>
      {user ? (
        <div className="card flex flex-col items-start gap-2">
          <p>You’re logged in as a student. Log out to use an operator account.</p>
          <button type="button" className="btn-primary" onClick={() => void logout().catch(() => {})}>Log out</button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <Field id="email" type="email" label="Email" autoComplete="email" error={errors.email?.message} {...register('email')} />
          <PasswordField id="password" label="Password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
          {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
          <button type="submit" className="btn-primary" disabled={isSubmitting}>
            {isSubmitting ? 'Logging in…' : 'Log in'}
          </button>
        </form>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        <Link to="/welcome" className="underline">Back to role selection</Link>
        <Link to="/login" className="underline">Student log in</Link>
      </div>
    </section>
  )
}
