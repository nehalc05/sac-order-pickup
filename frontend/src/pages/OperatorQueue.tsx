import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listOperatorOrders, toApiError } from '../api/client'
import type { ApiError, OperatorOrderList } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import StatusBadge from '../components/StatusBadge'
import { formatDateTime } from '../utils/format'

const STATUS_FILTERS = [
  { value: '', label: 'All active' },
  { value: 'paid', label: 'Paid' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'ready', label: 'Ready' },
  { value: 'refund_required', label: 'Refund required' },
]

export default function OperatorQueue() {
  const [status, setStatus] = useState('')
  const [data, setData] = useState<OperatorOrderList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)

  const fetchOrders = useCallback(
    () => listOperatorOrders(status || undefined),
    [status],
  )

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchOrders()
        if (!active) return
        setError(null)
        setData(result)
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
  }, [fetchOrders])

  async function load() {
    try {
      const result = await fetchOrders()
      setError(null)
      setData(result)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Order queue</h1>
        <button type="button" className="btn border border-line bg-surface" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      <label className="flex flex-col gap-1 sm:max-w-xs">
        Filter by status
        <select
          className="min-h-11 rounded-xl border border-line bg-surface px-4"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          {STATUS_FILTERS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </label>

      <ApiErrorNotice error={error} />
      {loading && <p>Loading orders...</p>}
      {!loading && data && data.items.length === 0 && <p className="card">No orders in this queue.</p>}
      {data && data.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {data.items.map((order) => (
            <li key={order.id} className="card flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to={`/operator/orders/${order.id}`} className="font-semibold underline">
                  Order #{order.id}
                </Link>
                <StatusBadge status={order.status} />
              </div>
              <p>Student: {order.student}</p>
              <p>Total: ₹{order.total} · {order.item_count} item(s)</p>
              {order.has_print_jobs && <p className="text-sm font-semibold">Includes print jobs</p>}
              <p className="text-sm text-muted">Paid: {formatDateTime(order.paid_at)}</p>
              <p className="text-sm text-muted">Pickup estimate: {formatDateTime(order.pickup_estimate)}</p>
              <Link to={`/operator/orders/${order.id}`} className="btn btn-primary self-start">
                Open order
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
