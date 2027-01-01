import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, getCurrentOrder, getOrder, toApiError } from '../api/client'
import type { OrderDetail } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import StatusBadge from '../components/StatusBadge'
import { formatCountdown, formatDateTime, secondsRemaining } from '../utils/format'

export default function OrderStatus({ current = false }: { current?: boolean }) {
  const { id } = useParams()
  const orderId = Number(id)
  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const fetchOrder = useCallback(async () => {
    if (!current && !Number.isInteger(orderId)) {
      throw new ApiError('NOT_FOUND', 'Order not found.')
    }
    return current ? getCurrentOrder() : getOrder(orderId)
  }, [current, orderId])

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchOrder()
        if (!active) return
        setOrder(result)
        setError(null)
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

  const load = useCallback(async () => {
    try {
      const result = await fetchOrder()
      setOrder(result)
      setError(null)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setLoading(false)
    }
  }, [fetchOrder])

  useEffect(() => {
    if (!order || order.status !== 'pending_payment') return
    const timer = window.setInterval(() => {
      setNow(Date.now())
      void load()
    }, 2000)
    return () => window.clearInterval(timer)
  }, [order, load])

  const remaining = order?.reserved_until ? secondsRemaining(order.reserved_until, now) : 0

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl">Order status</h1>
        <button type="button" className="btn border border-line bg-surface" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {loading && <p>Loading order...</p>}
      <ApiErrorNotice error={error} />
      {current && error?.code === 'NOT_FOUND' && (
        <div className="card flex flex-col gap-3">
          <p>You have no active order.</p>
          <Link to="/" className="btn btn-primary self-start">Browse products</Link>
        </div>
      )}

      {order && (
        <>
          <div className="card bg-soft flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl">Order #{order.id}</h2>
              <StatusBadge status={order.status} />
            </div>
            <p>Total: <strong>₹{order.total}</strong></p>
            <p className="text-sm">Placed {formatDateTime(order.created_at)}</p>
            {order.pickup_estimate && (
              <p>Pickup estimate: <strong>{formatDateTime(order.pickup_estimate)}</strong></p>
            )}
            {order.status === 'pending_payment' && remaining > 0 && (
              <p>Stock hold ends in <strong>{formatCountdown(remaining)}</strong>.</p>
            )}
            {order.status === 'pending_payment' && remaining === 0 && (
              <p>The stock hold has expired. Return to the cart to start checkout again.</p>
            )}
            {order.status === 'payment_failed' && (
              <p>Payment failed. Your cart is unchanged, so you can start checkout again from the cart.</p>
            )}
            {order.status === 'refund_required' && (
              <p>The shop will contact you about your payment and refund.</p>
            )}
            {order.status === 'paid' && <p>Payment confirmed. We will start preparing your order soon.</p>}
            {order.status === 'preparing' && <p>Your order is being prepared.</p>}
            {order.status === 'ready' && <p>Your order is ready for pickup at the counter.</p>}
            {order.status === 'collected' && <p>This order has been collected. Thank you!</p>}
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
              <ul className="flex flex-col gap-1">
                {order.print_jobs.map((job) => (
                  <li key={job.id} className="flex justify-between gap-3">
                    <span>{job.original_filename} ({job.copies} × {job.colour ? 'colour' : 'B&W'})</span>
                    <span>₹{job.charge}</span>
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
