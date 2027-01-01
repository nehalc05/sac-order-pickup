import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { readError } from '../api/client'
import type { OrderStatus } from '../checkout/checkoutApi'
import LoadState from '../components/LoadState'
import { statusLabels, time } from '../operator/labels'
import { getOperatorOrder, printFileUrl, setOrderStatus, type NextStatus } from '../operator/ordersApi'
import { usePolled } from '../operator/usePolled'
import { formatPrice } from '../products/money'

const steps: Partial<Record<OrderStatus, { next: NextStatus; label: string }>> = {
  paid: { next: 'preparing', label: 'Start preparing' },
  preparing: { next: 'ready', label: 'Mark ready' },
  ready: { next: 'collected', label: 'Mark collected' },
}

export default function OperatorOrderPage() {
  const id = Number(useParams().id)
  const order = usePolled(`order:${id}`, () => getOperatorOrder(id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function move(next: NextStatus) {
    setBusy(true)
    setError('')
    try {
      order.replace(await setOrderStatus(id, next))
    } catch (e) {
      setError(readError(e).message)
      order.refresh() // someone else may have changed it
    } finally {
      setBusy(false)
    }
  }

  const data = order.data
  if (!data) {
    return (
      <section className="flex max-w-2xl flex-col gap-4">
        <Link to="/operator" className="btn self-start underline">Back to queue</Link>
        <LoadState error={order.error} retry={order.refresh} />
      </section>
    )
  }
  const step = steps[data.status]

  return (
    <section className="flex max-w-2xl flex-col gap-4">
      <Link to="/operator" className="btn self-start underline">Back to queue</Link>
      <h1 className="text-3xl">Order {data.id}</h1>
      <div className="card bg-soft flex flex-col items-start gap-3">
        <p>Student: {data.student}</p>
        <p role="status" className="text-xl font-bold">{statusLabels[data.status]}</p>
        {data.pickup_estimate && <p>Pickup estimate: {time(data.pickup_estimate)}</p>}
        {data.status === 'refund_required' && <p className="text-danger">Contact the student about a refund.</p>}
        {error && <p role="alert" className="text-danger">{error}</p>}
        {order.error && <p role="alert" className="text-danger">Not updating: {order.error}</p>}
        {step && (
          <button type="button" className="btn-primary" disabled={busy} onClick={() => move(step.next)}>
            {step.label}
          </button>
        )}
      </div>

      <ul className="card flex flex-col gap-2">
        {data.items.map((item) => (
          <li key={item.product_id} className="flex justify-between gap-3">
            <span>{item.name}, quantity {item.quantity}</span>
            <span>{formatPrice(item.line_total)}</span>
          </li>
        ))}
        {data.print_jobs.map((job) => (
          <li key={`j${job.id}`} className="flex flex-col gap-1">
            <span className="flex justify-between gap-3">
              <span className="min-w-0 break-words">{job.original_filename}, copies {job.copies}, {job.colour ? 'colour' : 'black and white'}</span>
              <span>{formatPrice(job.charge)}</span>
            </span>
            <a href={printFileUrl(job.id)} target="_blank" rel="noreferrer" className="btn self-start border border-line" aria-label={`Open ${job.original_filename}`}>
              Open PDF
            </a>
          </li>
        ))}
        <li className="flex justify-between gap-3 border-t border-line pt-2 font-bold">
          <span>Total</span>
          <span>{formatPrice(data.total)}</span>
        </li>
      </ul>
    </section>
  )
}
