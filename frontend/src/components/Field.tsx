import type { ComponentProps } from 'react'

type Props = ComponentProps<'input'> & { label: string; error?: string }

export default function Field({ label, error, id, ...input }: Props) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">{label}</label>
      <input
        id={id}
        className="min-h-11 rounded-xl border border-line bg-surface px-3"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        {...input}
      />
      {error && <p id={`${id}-error`} className="text-sm text-danger">{error}</p>}
    </div>
  )
}
