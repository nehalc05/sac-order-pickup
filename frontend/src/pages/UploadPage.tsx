import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { readError } from '../api/client'
import Field from '../components/Field'
import LoadState from '../components/LoadState'
import { deletePrintJob, getPrintJobs, uploadPrintJob } from '../print/printApi'
import { formatPrice } from '../products/money'
import { useFetch } from '../products/useFetch'

const MAX_BYTES = 20 * 1024 * 1024

const schema = z.object({
  file: z
    .custom<FileList>()
    .refine((files) => files?.length === 1, 'Choose a PDF.')
    .refine((files) => !files?.[0] || files[0].name.toLowerCase().endsWith('.pdf'), 'Only PDF files can be printed.')
    .refine((files) => !files?.[0] || files[0].size <= MAX_BYTES, 'The file must be 20 MB or smaller.'),
  copies: z
    .string()
    .regex(/^\d+$/, 'Enter a number from 1 to 50.')
    .refine((v) => Number(v) >= 1 && Number(v) <= 50, 'Enter a number from 1 to 50.'),
  colour: z.enum(['bw', 'colour']),
})

export default function UploadPage() {
  const jobs = useFetch('print-jobs', getPrintJobs)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const {
    register,
    handleSubmit,
    reset,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { copies: '1', colour: 'bw' as const } })

  const onSubmit = handleSubmit(async ({ file, copies, colour }) => {
    setNotice('')
    setError('')
    try {
      const job = await uploadPrintJob(file[0], Number(copies), colour === 'colour')
      setNotice(`Added ${job.original_filename}.`)
      reset()
      jobs.retry()
    } catch (e) {
      const { message, details } = readError(e)
      let shown = false
      for (const { field, message } of details) {
        if (field === 'file' || field === 'copies' || field === 'colour') {
          setFieldError(field, { message })
          shown = true
        }
      }
      if (!shown) setError(message)
    }
  })

  async function remove(id: number) {
    setNotice('')
    setError('')
    setRemoving(true)
    try {
      await deletePrintJob(id)
      jobs.retry()
    } catch (e) {
      setError(readError(e).message)
    } finally {
      setRemoving(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Print a PDF</h1>
      <form onSubmit={onSubmit} noValidate className="card flex flex-col gap-4">
        <Field id="file" type="file" accept="application/pdf,.pdf" label="PDF file" error={errors.file?.message} {...register('file')} />
        <p className="text-sm text-muted">Up to 20 MB and 100 pages. No password-protected files.</p>
        <Field id="copies" type="number" min={1} max={50} label="Copies" error={errors.copies?.message} {...register('copies')} />
        <fieldset className="flex flex-col gap-2">
          <legend className="font-semibold">Colour</legend>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" value="bw" {...register('colour')} />
            Black and white, ₹2 per page
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" value="colour" {...register('colour')} />
            Colour, ₹5 per page
          </label>
          {errors.colour && <p className="text-sm text-danger">{errors.colour.message}</p>}
        </fieldset>
        <button type="submit" className="btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Uploading…' : 'Upload PDF'}
        </button>
      </form>

      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}

      <h2 className="text-xl">Your print jobs</h2>
      {!jobs.data ? (
        <LoadState error={jobs.error} retry={jobs.retry} />
      ) : jobs.data.items.length === 0 ? (
        <p className="text-muted">No PDFs yet. Upload one above.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {jobs.data.items.map((job) => (
              <li key={job.id} className="card flex flex-col gap-1">
                <div className="flex justify-between gap-3">
                  <span className="min-w-0 break-words font-semibold">{job.original_filename}</span>
                  <span className="font-bold">{formatPrice(job.charge)}</span>
                </div>
                <p className="text-sm text-muted">
                  Pages: {job.page_count}, copies: {job.copies}, {job.colour ? 'colour' : 'black and white'}
                </p>
                <button type="button" className="btn self-end underline" disabled={removing} onClick={() => remove(job.id)} aria-label={`Remove ${job.original_filename}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <Link to="/checkout" className="btn-primary">Go to checkout</Link>
        </>
      )}
    </section>
  )
}
