import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { readError } from '../api/client'
import { useAuth } from '../auth/context'
import Field from '../components/Field'
import LogoutButton from '../components/LogoutButton'

const schema = z
  .object({
    current_password: z.string().min(1, 'Enter your current password.'),
    new_password: z.string().min(8, 'Use at least 8 characters.').max(128, 'Use 128 characters or fewer.'),
    confirm: z.string(),
  })
  .refine((v) => v.new_password !== v.current_password, { path: ['new_password'], message: 'Choose a different password.' })
  .refine((v) => v.confirm === v.new_password, { path: ['confirm'], message: 'Passwords don’t match.' })

export default function ChangePasswordPage() {
  const { changePassword } = useAuth()
  const navigate = useNavigate()
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { current_password: '', new_password: '', confirm: '' },
  })

  const onSubmit = handleSubmit(async ({ current_password, new_password }) => {
    try {
      await changePassword({ current_password, new_password })
      navigate('/operator', { replace: true })
    } catch (error) {
      const { code, message, details } = readError(error)
      const detail = details.find((d) => d.field === 'new_password')
      if (detail) setError('new_password', { message: detail.message })
      else if (code === 'NOT_AUTHENTICATED') setError('current_password', { message })
      else setError('root', { message })
    }
  })

  return (
    <section className="mx-auto flex max-w-sm flex-col gap-4">
      <h1 className="text-3xl">Change password</h1>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Field id="current_password" type="password" label="Current password" autoComplete="current-password" error={errors.current_password?.message} {...register('current_password')} />
        <Field id="new_password" type="password" label="New password" autoComplete="new-password" error={errors.new_password?.message} {...register('new_password')} />
        <Field id="confirm" type="password" label="Confirm new password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
        {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
        <button type="submit" className="btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Change password'}
        </button>
      </form>
      <div><LogoutButton /></div>
    </section>
  )
}
