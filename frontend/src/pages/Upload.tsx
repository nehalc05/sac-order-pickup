import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, deletePrintJob, listPrintJobs, toApiError, uploadPrintJob } from '../api/client'
import type { PrintJobList } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { formatDateTime } from '../utils/format'

export default function Upload() {
  const fileInput = useRef<HTMLInputElement>(null)
  const [jobs, setJobs] = useState<PrintJobList | null>(null)
  const [copies, setCopies] = useState('1')
  const [colour, setColour] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const fetchJobs = useCallback(() => listPrintJobs(), [])

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchJobs()
        if (!active) return
        setError(null)
        setJobs(result)
      } catch (caught) {
        if (active) setError(toApiError(caught))
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()
    return () => {
      active = false
    }
  }, [fetchJobs])

  async function reload() {
    try {
      const result = await fetchJobs()
      setError(null)
      setJobs(result)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setLoading(false)
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const file = fileInput.current?.files?.[0]
    if (!file) {
      setError(new ApiError('VALIDATION_ERROR', 'Choose a PDF file to upload.', [{ field: 'file', message: 'Choose a PDF file.' }]))
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const job = await uploadPrintJob(file, Number(copies), colour)
      setNotice(`Uploaded ${job.original_filename}: ₹${job.charge}`)
      if (fileInput.current) fileInput.current.value = ''
      setCopies('1')
      setColour(false)
      await reload()
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(jobId: number) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      setJobs(await deletePrintJob(jobId))
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Print a PDF</h1>
      <p className="text-sm text-muted">
        PDF only, up to 20 MB and 100 pages, unencrypted. Black &amp; white ₹2.00 per page per copy; colour ₹5.00 per
        page per copy. Copies 1–50.
      </p>

      <form className="card flex flex-col gap-3" onSubmit={handleUpload}>
        <label className="flex flex-col gap-1">
          PDF file
          <input
            ref={fileInput}
            className="min-h-11 rounded-xl border border-line bg-surface px-4 py-2"
            type="file"
            name="file"
            accept="application/pdf,.pdf"
            required
          />
        </label>
        <label className="flex flex-col gap-1">
          Copies (1–50)
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="number"
            name="copies"
            min={1}
            max={50}
            required
            value={copies}
            onChange={(event) => setCopies(event.target.value)}
          />
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="colour"
            checked={colour}
            onChange={(event) => setColour(event.target.checked)}
          />
          Colour printing
        </label>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Uploading...' : 'Upload PDF'}
        </button>
      </form>

      <ApiErrorNotice error={error} />
      {notice && <p role="status" className="card bg-soft">{notice}</p>}

      <div className="flex items-center justify-between">
        <h2 className="text-xl">Your print jobs</h2>
        {jobs && <span className="font-semibold">Total: ₹{jobs.total}</span>}
      </div>
      {loading && <p>Loading print jobs...</p>}
      {!loading && jobs && jobs.items.length === 0 && <p className="card">No print jobs yet.</p>}
      {jobs && jobs.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {jobs.items.map((job) => (
            <li key={job.id} className="card flex flex-col gap-1">
              <p className="font-semibold">{job.original_filename}</p>
              <p className="text-sm text-muted">
                {job.page_count} page(s) × {job.copies} copies · {job.colour ? 'Colour' : 'B&W'} · ₹{job.unit_rate}/page
              </p>
              <p className="font-semibold">Charge: ₹{job.charge}</p>
              <p className="text-xs text-muted">Uploaded {formatDateTime(job.created_at)}</p>
              <button
                type="button"
                className="btn border border-line bg-surface self-start"
                disabled={busy}
                onClick={() => void handleDelete(job.id)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
