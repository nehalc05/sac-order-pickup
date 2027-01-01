import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, changeOrderStatus, getOperatorOrder, toApiError } from '../api/client'
import type { OperatorOrderDetail as OperatorOrder } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import StatusBadge from '../components/StatusBadge'
import { formatDateTime } from '../utils/format'

const NEXT_ACTION: Record<string, { status: 'preparing' | 'ready' | 'collected'; label: string }> = {
  paid: { status: 'preparing', label: 'Start preparing' },
  preparing: { status: 'ready', label: 'Mark ready for pickup' },
  ready: { status: 'collected', label: 'Mark collected' },
}

export default function OperatorOrderDetail() {
  const { id } = useParams()
  const orderId = Number(id)
  const [order, setOrder] = useState<OperatorOrder | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const fetchOrder = useCallback(async () => {
    if (!Number.isInteger(orderId)) {
      throw new ApiError('NOT_FOUND', 'Order not found.')
    }
    return getOperatorOrder(orderId)
  }, [orderId])

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchOrder()
        if (!active) return
        setError(null)
        setOrder(result)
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
  }, [fetchOrder])

  async function handleTransition(status: 'preparing' | 'ready' | 'collected') {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const updated = await changeOrderStatus(orderId, status)
      setOrder(updated)
      setNotice(`Order marked ${status.replace('_', ' ')}.`)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  const action = order ? NEXT_ACTION[order.status] : undefined

  return (
    <section className="flex flex-col gap-4">
      <Link to="/operator" className="text-sm underline">Back to queue</Link>
      <h1 className="text-3xl">Order details</h1>
      <ApiErrorNotice error={error} />
      {notice && <p role="status" className="card bg-soft">{notice}</p>}
      {loading && <p>Loading order...</p>}

      {order && (
        <>
          <div className="card bg-soft flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl">Order #{order.id}</h2>
              <StatusBadge status={order.status} />
            </div>
            <p>Student: <strong>{order.student}</strong></p>
            <p>Total: <strong>₹{order.total}</strong></p>
            <p className="text-sm">Created {formatDateTime(order.created_at)}</p>
            {order.reserved_until && <p className="text-sm">Reserved until {formatDateTime(order.reserved_until)}</p>}
            {order.pickup_estimate && <p className="text-sm">Pickup estimate {formatDateTime(order.pickup_estimate)}</p>}
            {order.status === 'refund_required' && (
              <p className="font-semibold">
                Refund required — resolve this payment outside the normal order flow.
              </p>
            )}
            {action && (
              <button
                type="button"
                className="btn btn-primary self-start"
                disabled={busy}
                onClick={() => void handleTransition(action.status)}
              >
                {busy ? 'Updating...' : action.label}
              </button>
            )}
          </div>

          <div className="card flex flex-col gap-2">
            <h2 className="text-xl">Items</h2>
            {order.items.length === 0 ? (
              <p className="text-sm text-muted">No shop items in this order.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {order.items.map((item) => (
                  <li key={item.product_id} className="flex justify-between gap-3">
                    <span>{item.name} × {item.quantity} (₹{item.unit_price} each)</span>
                    <span>₹{item.line_total}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {order.print_jobs.length > 0 && (
            <div className="card flex flex-col gap-2">
              <h2 className="text-xl">Print jobs</h2>
              <ul className="flex flex-col gap-2">
                {order.print_jobs.map((job) => (
                  <li key={job.id} className="flex flex-col gap-1">
                    <span>{job.original_filename} — {job.copies} × {job.colour ? 'colour' : 'B&W'} — ₹{job.charge}</span>
                    <a
                      className="btn border border-line bg-surface self-start"
                      href={job.file_url ?? `/api/print-jobs/${job.id}/file`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open PDF
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  )
}
