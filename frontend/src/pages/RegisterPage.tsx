import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { Link, Navigate } from 'react-router-dom'
import { z } from 'zod'
import { readError } from '../api/client'
import { useAuth } from '../auth/context'
import Field from '../components/Field'

const schema = z.object({
  full_name: z.string().trim().min(2, 'Enter at least 2 characters.').max(100, 'Use 100 characters or fewer.'),
  email: z.string().trim().pipe(z.email('Enter a valid email address.')),
  password: z.string().min(8, 'Use at least 8 characters.').max(128, 'Use 128 characters or fewer.'),
})

export default function RegisterPage() {
  const { user, register: createAccount } = useAuth()
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { full_name: '', email: '', password: '' } })

  if (user) return <Navigate to="/" replace />

  const onSubmit = handleSubmit(async (values) => {
    try {
      await createAccount(values)
    } catch (error) {
      const { code, message, details } = readError(error)
      if (code === 'CONFLICT') return setError('email', { message })
      const known = details.filter((d) => d.field in schema.shape)
      known.forEach((d) => setError(d.field as keyof typeof values, { message: d.message }))
      if (known.length === 0) setError('root', { message })
    }
  })

  return (
    <section className="mx-auto flex max-w-sm flex-col gap-4">
      <h1 className="text-3xl">Create account</h1>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Field id="full_name" label="Full name" autoComplete="name" error={errors.full_name?.message} {...register('full_name')} />
        <Field id="email" type="email" label="Email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <Field id="password" type="password" label="Password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
        {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
        <button type="submit" className="btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p>Already have an account? <Link to="/login" className="font-semibold underline">Log in</Link></p>
    </section>
  )
}
